import { NextResponse } from "next/server";
import { generateWithPracticalGemini, generateCollaborativePracticalAI } from "@/lib/server/practical-gemini";
import { extractPracticalEvidence } from "@/lib/server/practical-evidence";
import { practicalDb, recordingsBucket, ObjectId } from "@/lib/server/practical-db";
import { isTeacher, isPrimaryAdmin, requirePracticalUser, studentCookie, teacherCookie, canAccessTeacherAssignment } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

let lastEvidenceCleanupAt = 0;
let evidenceCleanupTimer: ReturnType<typeof setInterval> | null = null;
function ensureEvidenceCleanupTimer() {
 if (evidenceCleanupTimer) return;
 evidenceCleanupTimer = setInterval(() => {
  void practicalDb().then(db => purgeExpiredPracticalEvidence(db)).catch(error => console.warn("[practical-evidence-retention] scheduled cleanup deferred", error));
 }, 15 * 60 * 1000);
 (evidenceCleanupTimer as any).unref?.();
}
let lastScreenCaptureCleanupAt = 0;
async function purgeScreenCaptureEvidence(db:any) {
 if(Date.now()-lastScreenCaptureCleanupAt<15*60*1000)return;
 lastScreenCaptureCleanupAt=Date.now();
 const legacy=await db.collection("practical_sessions").find({$or:[
  {uploads:{$elemMatch:{kind:"screenshot"}}},
  {status:"marked",uploads:{$elemMatch:{kind:"recording"}}}
 ]}).limit(200).toArray();
 if(!legacy.length)return;
 const bucket=await recordingsBucket();
 for(const session of legacy){
  for(const upload of session.uploads||[]){
   const shouldDelete=upload.kind==="screenshot"||(upload.kind==="recording"&&session.status==="marked");
   if(!shouldDelete||!upload.fileId)continue;
   const fileId=upload.fileId instanceof ObjectId?upload.fileId:new ObjectId(String(upload.fileId));
   try{
    await bucket.delete(fileId);
    await db.collection("practical_sessions").updateOne({_id:session._id},{$pull:{uploads:{fileId}}});
   }catch(error){console.warn("[practical-video-retention] cleanup retry deferred",error);}
  }
  const remaining=await db.collection("practical_sessions").findOne({_id:session._id},{projection:{uploads:1}});
  if(!(remaining?.uploads||[]).some((item:any)=>item.kind==="recording"||item.kind==="screenshot")){
   await db.collection("practical_sessions").updateOne({_id:session._id},{$set:{videoDeletedAt:new Date()}});
  }
 }
}

async function purgeExpiredPracticalEvidence(db: any) {
 if (Date.now() - lastEvidenceCleanupAt < 15 * 60 * 1000) return;
 lastEvidenceCleanupAt = Date.now();
 const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
 const expired = await db.collection("practical_sessions").find({ uploads: { $exists: true, $ne: [] }, $or: [{ submittedAt: { $lte: cutoff } }, { submittedAt: { $exists: false }, startedAt: { $lte: cutoff } }] }).limit(200).toArray();
 if (!expired.length) return;
 const bucket = await recordingsBucket();
 for (const session of expired) {
  for (const upload of session.uploads || []) { try { if (upload.fileId) await bucket.delete(upload.fileId); } catch { /* already removed */ } }
  await db.collection("practical_sessions").updateOne({ _id: session._id }, { $unset: { uploads: "" }, $set: { evidencePurgedAt: new Date() } });
 }
}

async function uploadVideoForGemini(buffer:Buffer,filename:string,mimeType:string,apiKey:string) {
 const start=await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files?key="+encodeURIComponent(apiKey),{
  method:"POST",
  headers:{"X-Goog-Upload-Protocol":"resumable","X-Goog-Upload-Command":"start","X-Goog-Upload-Header-Content-Length":String(buffer.length),"X-Goog-Upload-Header-Content-Type":mimeType,"Content-Type":"application/json"},
  body:JSON.stringify({file:{display_name:filename}})
 });
 if(!start.ok)throw new Error("Gemini video upload could not start: "+start.status+" "+(await start.text()).slice(0,500));
 const uploadUrl=start.headers.get("x-goog-upload-url");
 if(!uploadUrl)throw new Error("Gemini did not return a resumable video upload URL.");
 const uploaded=await fetch(uploadUrl,{method:"POST",headers:{"X-Goog-Upload-Offset":"0","X-Goog-Upload-Command":"upload, finalize","Content-Length":String(buffer.length)},body:buffer as unknown as BodyInit});
 if(!uploaded.ok)throw new Error("Gemini video upload failed: "+uploaded.status+" "+(await uploaded.text()).slice(0,500));
 const data:any=await uploaded.json(),file=data.file||data;
 if(!file.uri||!file.name)throw new Error("Gemini video upload completed without a usable file URI.");
 let state=String(file.state||"");
 for(let attempt=0;state!=="ACTIVE"&&attempt<30;attempt++){
  if(state==="FAILED")throw new Error("Gemini could not process the uploaded screen recording.");
  await new Promise(resolve=>setTimeout(resolve,2000));
  const status=await fetch("https://generativelanguage.googleapis.com/v1beta/"+file.name+"?key="+encodeURIComponent(apiKey));
  if(!status.ok)throw new Error("Could not check Gemini video processing status: "+status.status);
  const statusData:any=await status.json();
  state=String((statusData.file||statusData).state||"");
 }
 if(state!=="ACTIVE")throw new Error("Gemini video processing did not finish in time. Please retry marking.");
 return {name:String(file.name),uri:String(file.uri),mimeType:String(file.mimeType||mimeType)};
}

async function deleteGeminiVideo(fileName:string,apiKey:string) {
 const response=await fetch("https://generativelanguage.googleapis.com/v1beta/"+fileName+"?key="+encodeURIComponent(apiKey),{method:"DELETE"});
 if(!response.ok&&response.status!==404)console.warn("[practical-video-retention] Gemini temporary file deletion returned",response.status);
}

async function gradePracticalSession(db: any, session: any, assessorUid: string) {
 const task=await db.collection("practical_tasks").findOne({_id:session.taskId});
 if(!task) throw new Error("Task not found for this practical session");
 const submittedFiles=(session.uploads||[]).filter((item:any)=>item.kind==="evidence");
 const recordings=(session.uploads||[]).filter((item:any)=>item.kind==="recording");
 const evidence=await extractPracticalEvidence(submittedFiles as any);
 if(!submittedFiles.length&&!recordings.length) throw new Error("Submit a screen recording or completed work file before automatic marking.");
 const apiKey=process.env.GEMINI_API_KEY||"";
 if(recordings.length&&!apiKey) throw new Error("A Gemini API key is required to analyze screen recordings. Submitted work files can still be assessed using the configured text AI providers.");
 const bucket=recordings.length?await recordingsBucket():null,videoParts:any[]=[];
 for(const recording of recordings.slice(0,4)){
  if(Number(recording.size||0)>80*1024*1024) throw new Error("Screen recording exceeds the 80 MB upload limit. Record a shorter assessment segment and submit again.");
  const fileId=recording.fileId instanceof ObjectId?recording.fileId:new ObjectId(String(recording.fileId));
  const chunks:Buffer[]=[];
  await new Promise<void>((resolve,reject)=>{const stream=bucket!.openDownloadStream(fileId);stream.on("data",(chunk:Buffer)=>chunks.push(Buffer.from(chunk)));stream.once("error",reject);stream.once("end",resolve);});
  const videoBuffer=Buffer.concat(chunks);
  const mimeType=String(recording.contentType||"video/webm").toLowerCase().startsWith("video/")?String(recording.contentType).split(";")[0]:"video/webm";
  videoParts.push({buffer:videoBuffer,filename:String(recording.filename||"practical-screen-recording.webm"),mimeType});
 }
 const prompt=`You are the automatic assessor for Rwanda TVET practical examinations. Assess the student's screen recording video as primary evidence of the practical process and finished result. Also consider any submitted work files and written notes. Review the visible sequence carefully: identify the actions and steps actually demonstrated, correctness, tool use, workflow, quality of the final result, errors, and compliance with teacher instructions. Never invent unseen actions or claim certainty when the screen is unclear. Return strict JSON with totalScore (0-100), maxScore (100), criterionScores [{criterion,score,maxScore,feedback,reasoning,evidence}], strengths, improvements, mistakes [{mistake,whyItMatters,howToCorrect,evidence}], nextSteps, markingConsiderations, integrityFlags, confidence, evidenceLimitations. Explain what parts of the recording were checked and why marks were awarded or withheld. Apply the teacher's task-specific instructions and rubric, ignore unrelated criteria, calculate totals consistently, and return one overall score out of 100. If the recording does not show enough evidence for a criterion, clearly say so and award only evidence-supported marks.
TASK: ${task.title}
TRADE: ${task.trade}
LEVEL: ${task.level}
TOOLS/MATERIALS: ${task.software}
STUDENT INSTRUCTIONS: ${task.instructions}
TEACHER MARKING INSTRUCTIONS: ${task.markingInstructions||task.instructions}
RUBRIC: ${JSON.stringify(task.rubric)}
REQUIRED DELIVERABLES: ${JSON.stringify(task.requiredDeliverables||[])}
STUDENT WRITTEN SUBMISSION: ${session.submissionNote||""}
SUBMITTED WORK FILE EVIDENCE: ${JSON.stringify(evidence)}
Return JSON only.`;
 const remoteVideos:any[]=[];
 let generated:any;
 let aiProvider="gemini";
 let aiModel=process.env.GEMINI_MODEL||"gemini-2.5-flash";
 let usedTextOnlyFallback=false;
 try {
  for(const video of videoParts)remoteVideos.push(await uploadVideoForGemini(video.buffer,video.filename,video.mimeType,apiKey));
  const contentParts:any[]=[{text:prompt},...remoteVideos.map(file=>({fileData:{mimeType:file.mimeType,fileUri:file.uri}}))];
  try {
   const response=await generateWithPracticalGemini(contentParts,{responseMimeType:"application/json",temperature:0.1},undefined,{skipGemini:!apiKey});
   generated=response.result; aiProvider=response.provider||"gemini"; aiModel=response.model||aiModel;
  } catch(geminiError) {
   // OpenAI cannot inspect Gemini-hosted video. It may only grade explicit work-file
   // evidence, and the generated feedback must disclose that the recording was not reviewed.
   const hasTextFallback=Boolean(process.env.GROQ_API_KEY||process.env.OPENROUTER_API_KEY||(process.env.CLOUDFLARE_ACCOUNT_ID&&process.env.CLOUDFLARE_API_TOKEN)||process.env.OPENAI_API_KEY);
   if(!submittedFiles.length||!hasTextFallback)throw geminiError;
   const fallbackPrompt=prompt+"\n\nIMPORTANT FALLBACK LIMITATION: The video recording could not be analyzed by the fallback provider. Do NOT claim to have watched or reviewed any screen recording, do NOT infer unseen steps, and grade ONLY the extracted submitted work-file evidence and written submission above. For criteria that require visual/process evidence, award no unsupported marks and explain this limitation in evidenceLimitations and markingConsiderations.";
   const response=await generateWithPracticalGemini([{text:fallbackPrompt}],{responseMimeType:"application/json",temperature:0.1},undefined,{skipGemini:true});
   generated=response.result; aiProvider=response.provider||"unknown"; aiModel=response.model||"unknown"; usedTextOnlyFallback=true;
   console.warn("[practical-auto-grade] used text-only AI fallback; screen recording was not assessed");
  }
 } finally {
  for(const remote of remoteVideos){try{if(apiKey)await deleteGeminiVideo(remote.name,apiKey);}catch(error){console.warn("[practical-video-retention] could not delete Gemini temporary file",error);}}
 }
 const raw=generated.response.text();
 let assessment:any; try { assessment=JSON.parse(raw); } catch { throw new Error("Gemini returned invalid JSON; automatic marking will retry."); }
 const score=Number(assessment.totalScore);
 if(!Number.isFinite(score)) throw new Error("Gemini response did not include a numeric totalScore.");
 assessment.totalScore=Math.max(0,Math.min(100,score));
 // Gemini reviews the actual recording. Other configured text-capable providers
 // independently audit the primary report and extracted files; they are never
 // told they watched the video. A consensus score is used only when reviewers agree.
 let collaborativeReview:any={enabled:true,providers:[],consensus:false,disputed:false,source:"independent text review of primary marker report and extracted work evidence"};
 try {
  const reviewPrompt="You are an independent second-stage TVET practical assessment reviewer. You did NOT watch the student screen recording. Review only the primary marker report and extracted work-file evidence below. Never claim to have seen video or actions. Check the primary score against the teacher rubric and evidence. Return JSON only: {\"score\":number,\"agrees\":boolean,\"reasoning\":string,\"evidenceConcerns\":string[]}. Score 0-100. Do not invent evidence.\\nTASK: "+task.title+"\\nRUBRIC: "+JSON.stringify(task.rubric)+"\\nEXTRACTED WORK FILE EVIDENCE: "+JSON.stringify(evidence)+"\\nPRIMARY MULTIMODAL ASSESSMENT: "+JSON.stringify(assessment);
  const team=await generateCollaborativePracticalAI(reviewPrompt);
  const scored=team.reviews.map((review:any)=>{
   try { const cleaned=String(review.text||"").trim().replace(/^```(?:json)?/i,"").replace(/```$/,"").trim(); const parsed=JSON.parse(cleaned); const value=Number(parsed.score); return Number.isFinite(value)?{provider:review.provider,score:Math.max(0,Math.min(100,value)),agrees:parsed.agrees===true,reasoning:String(parsed.reasoning||"").slice(0,1600),evidenceConcerns:Array.isArray(parsed.evidenceConcerns)?parsed.evidenceConcerns.map((v:any)=>String(v).slice(0,500)).slice(0,8):[]}:null; } catch { return null; }
  }).filter(Boolean) as any[];
  collaborativeReview={enabled:true,providers:team.providers,consensus:scored.length>=2,disputed:false,source:"independent text review of primary marker report and extracted work evidence",reviews:scored,summary:String(team.answer||"").slice(0,5000)};
  if(scored.length>=2){
   const values=scored.map((item:any)=>item.score).sort((a:number,b:number)=>a-b); const spread=values[values.length-1]-values[0];
   if(spread<=15){ const middle=Math.floor(values.length/2); const agreedScore=values.length%2?values[middle]:(values[middle-1]+values[middle])/2; assessment.primaryMarkerScore=assessment.totalScore; assessment.totalScore=Math.round(agreedScore*10)/10; collaborativeReview.agreedScore=assessment.totalScore; }
   else { collaborativeReview.disputed=true; collaborativeReview.scoreSpread=spread; assessment.markingConsiderations=[...(Array.isArray(assessment.markingConsiderations)?assessment.markingConsiderations:[]),"Collaborative AI reviewers disagreed by more than 15 points. The primary multimodal mark has been retained provisionally for teacher review."]; assessment.integrityFlags=[...(Array.isArray(assessment.integrityFlags)?assessment.integrityFlags:[]),"Collaborative AI marking disagreement: teacher review required."]; }
  } else { collaborativeReview.consensus=false; collaborativeReview.note="Fewer than two configured providers returned a valid independent review; the primary multimodal score remains provisional."; }
 } catch(error) { collaborativeReview.error=error instanceof Error?error.message:"Collaborative review unavailable"; collaborativeReview.note="Primary multimodal assessment retained provisionally; collaborative reviewers could not complete."; console.warn("[practical-collaborative-marking] secondary review unavailable",error); }
 assessment.collaborativeReview=collaborativeReview;
 const markedAt=new Date();
 await db.collection("practical_sessions").updateOne({_id:session._id},{$set:{
  aiAssessment:assessment,aiAssessedAt:markedAt,aiAssessedBy:assessorUid,aiProvider,aiModel,collaborativeReview,
  status:"marked",finalScore:assessment.totalScore,
  teacherFeedback:usedTextOnlyFallback?"Automatically assessed using the submitted work files and written submission only. The screen recording was not reviewed because Gemini was unavailable.":"Automatically assessed from the Gemini multimodal recording review and the available collaborative AI evidence audit. Teacher review is required when reviewers disagree.",
  markedBy:"gemini-auto",markedAt,gradingError:null,updatedAt:markedAt
 }});
 return assessment;
}

async function deleteSessionRecordings(db:any,session:any) {
 const recordings=(session.uploads||[]).filter((item:any)=>item.kind==="recording"&&item.fileId);
 if(!recordings.length)return;
 const bucket=await recordingsBucket();
 let deleted=0;
 for(const item of recordings){
  try{
   const fileId=item.fileId instanceof ObjectId?item.fileId:new ObjectId(String(item.fileId));
   await bucket.delete(fileId);
   await db.collection("practical_sessions").updateOne({_id:session._id},{$pull:{uploads:{fileId}}});
   deleted++;
  }catch(error){console.warn("[practical-video-retention] file deletion deferred for retry",error);}
 }
 if(deleted===recordings.length)await db.collection("practical_sessions").updateOne({_id:session._id},{$set:{videoDeletedAt:new Date(),updatedAt:new Date()}});
}

function queuePracticalGrade(db: any, session: any, assessorUid: string) {
 const submittedEvidence=(session.uploads||[]).some((item:any)=>item.kind==="evidence"||item.kind==="recording");
 if(!submittedEvidence){
  void db.collection("practical_sessions").updateOne({_id:session._id,status:{$in:["grading","grading-failed"]}},{$set:{status:"grading-failed",gradingError:"No screen recording or completed work file was attached. Record your practical work and submit again.",updatedAt:new Date()}}).catch((error:any)=>console.error("[practical-auto-grade] could not mark missing evidence",error));
  return;
 }
 void (async()=>{
  let completed=false;
  try {
   let lastError:unknown=null;
   for(let attempt=0;attempt<3;attempt++){
    try { await gradePracticalSession(db,session,assessorUid); completed=true; return; }
    catch(error){ lastError=error; console.error("[practical-auto-grade] attempt",attempt+1,error); if(attempt<2) await new Promise(resolve=>setTimeout(resolve,2000*(attempt+1))); }
   }
   const gradingError=lastError instanceof Error?lastError.message:"Gemini automatic assessment failed";
   await db.collection("practical_sessions").updateOne({_id:session._id},{$set:{status:"grading-failed",gradingError,updatedAt:new Date()}});
  } catch(updateError) {
   console.error("[practical-auto-grade] failed to persist grading result",updateError);
  } finally {
   if(completed){
    try { await deleteSessionRecordings(db,session); }
    catch(cleanupError) { console.error("[practical-video-retention] cleanup failed",cleanupError); }
   }
  }
 })();
}

function canAccessPracticalCourse(user:any, task:any) {
 if(isPrimaryAdmin(user)) return true;
 const assigned=Array.isArray(user?.staffAssignments?.courseIds)?user.staffAssignments.courseIds.map(String):[];
 return Boolean(task?.syllabusId && assigned.includes(String(task.syllabusId)));
}

async function canAccessPracticalTradeAssignment(db:any,user:any,tradeNameOrId:string,level:string) {
 if(isPrimaryAdmin(user)) return true;
 const value=String(tradeNameOrId||"").trim();
 const trade=await db.collection("academic_trades").findOne({$or:[{id:value},{$expr:{$eq:[{$toLower:{$ifNull:["$name",""]}},value.toLowerCase()]}}]},{projection:{_id:0,id:1,name:1}});
 const assignedTradeId=String(trade?.id||value);
 const assignedTradeName=String(trade?.name||value);
 const assignments=Array.isArray(user?.staffAssignments?.assignments)?user.staffAssignments.assignments:[];
 if(assignments.length) return assignments.some((item:any)=>{
  const assignedValue=String(item.tradeId||item.classId||"").trim();
  const assignmentTrade=assignedValue.toLowerCase()===assignedTradeName.toLowerCase()
   ? assignedTradeId
   : assignedValue;
  return [assignedTradeId,assignedTradeName].some(alias=>alias.toLowerCase()===assignmentTrade.toLowerCase()) &&
   String(item.level||"").trim().toLowerCase()===String(level||"").trim().toLowerCase();
 });
 const classes=Array.isArray(user?.staffAssignments?.classes)?user.staffAssignments.classes.map(String):[];
 const tradeIds=Array.isArray(user?.staffAssignments?.tradeIds)?user.staffAssignments.tradeIds.map(String):[];
 const levels=Array.isArray(user?.staffAssignments?.levels)?user.staffAssignments.levels.map(String):[];
 return (classes.includes(assignedTradeId)||tradeIds.includes(assignedTradeId)||classes.includes(assignedTradeName)||tradeIds.includes(assignedTradeName))&&levels.includes(String(level||""));
}
async function teacherTaskFilter(db: any, user: any) {
 if (isPrimaryAdmin(user)) return {};
 const assignments = user?.staffAssignments || {};
 const classes = Array.isArray(assignments.classes) ? assignments.classes.map(String).filter(Boolean) : [];
 const tradeIds = Array.isArray(assignments.tradeIds) ? assignments.tradeIds.map(String).filter(Boolean) : [];
 const tradeDocs = tradeIds.length
  ? await db.collection("academic_trades").find({ id: { $in: tradeIds } }, { projection: { _id: 0, id: 1, name: 1 } }).toArray()
  : [];
 const tradeValues = [...new Set([...classes, ...tradeIds, ...tradeDocs.map((item: any) => String(item.name || "")).filter(Boolean)])];
 const levels = Array.isArray(assignments.levels) ? assignments.levels.map(String).filter(Boolean) : [];
 const courseIds = Array.isArray(assignments.courseIds) ? assignments.courseIds.map(String).filter(Boolean) : [];
 if (!tradeValues.length || !levels.length || !courseIds.length) return { _id: { $exists: false } };
 return {
  trade: { $in: tradeValues },
  level: { $in: levels },
  $or: [{ syllabusId: { $in: courseIds } }, { courseId: { $in: courseIds } }, { courseCode: { $in: courseIds } }, { createdBy: user.uid, syllabusId: { $exists: false } }]
 };
}

function fail(error: unknown) {
 const message=error instanceof Error?error.message:"Unexpected error";
 const errorName=error instanceof Error?error.name:"UnknownError";
 console.error("[practical-api] request failed", { name:errorName, message });
 const databaseFailure=/Mongo|TLS|SSL|ECONN|ETIMEDOUT|server selection|topology|connection/i.test(message);
 const status=message==="AUTH_REQUIRED"?401:message==="TEACHER_REQUIRED"?403:databaseFailure||message.includes("not configured")||message.includes("must contain")?503:400;
 const safeMessage=databaseFailure?"The practical database could not be reached. Check the Render MONGODB_URI, Atlas database user/password, and Atlas Network Access allow-list. Technical detail: "+message:message;
 return NextResponse.json({error:safeMessage},{status});
}
export async function GET(request:Request){
 try{
  const view=new URL(request.url).searchParams.get("view");
  const db=await practicalDb();
  ensureEvidenceCleanupTimer();
  try { await purgeExpiredPracticalEvidence(db); } catch (cleanupError) { console.warn("[practical-evidence-retention] cleanup deferred", cleanupError); }
  // Remove legacy screen recordings and screenshots from GridFS and session metadata.
  // This cleanup is bounded and rate-limited; new submissions accept work files only.
  try { await purgeScreenCaptureEvidence(db); } catch (cleanupError) { console.warn("[practical-screen-capture-cleanup] cleanup deferred", cleanupError); }
  // The published assessment catalogue is course material. Keep it readable
  // if the short-lived student practical cookie has expired; all session
  // creation, uploads, results and teacher views remain authenticated.
  if(!view){
   try{await requirePracticalUser(request);}
   catch(error){
    if(error instanceof Error&&error.message==="AUTH_REQUIRED"){
     const publicTasks=await db.collection("practical_tasks").find({status:{ $regex:/^\s*published\s*$/i }}).sort({createdAt:-1}).limit(100).toArray();
     const safeTasks=publicTasks.map((task:any)=>{const {markingInstructions,aiMarkingGuide,teacherDemo,...visible}=task;return visible;});
     return NextResponse.json({tasks:safeTasks},{headers:{"Cache-Control":"no-store, max-age=0"}});
    }
    throw error;
   }
  }
  const user=await requirePracticalUser(request);
  if(new URL(request.url).searchParams.get("view")==="student-results"){
   // An explicitly approved student profile takes precedence over the legacy
   // hard-coded admin-email check. Some school accounts may share that email;
   // returning an empty result list here hides both attempts and marks.
   const studentProfile=await db.collection("users").findOne({uid:user.uid,role:"student",status:"approved"},{projection:{_id:0,email:1}});
   if(!studentProfile && isTeacher(user,request)) return NextResponse.json({sessions:[]});
   const emails=[user.email,studentProfile?.email].map((value:any)=>String(value||"").trim().toLowerCase()).filter(Boolean);
   const studentIdentity:any[]=[{studentUid:user.uid}];
   // Match legacy sessions by normalized email as well as the verified UID.
   if(emails.length) studentIdentity.push({$expr:{$in:[{$toLower:{$trim:{input:{$ifNull:["$studentEmail",""]}}}},[...new Set(emails)]]}});
   const sessions=await db.collection("practical_sessions").find({$or:studentIdentity}).sort({startedAt:-1}).limit(100).toArray();
   const taskIdStrings=[...new Set(sessions.map((session:any)=>String(session.taskId||"")).filter(Boolean))];
   // Legacy session records may store taskId as a string while current task
   // documents use ObjectId. Resolve both representations before mapping tabs.
   const taskIdLookup:any[]=[...taskIdStrings];
   for(const id of taskIdStrings){if(ObjectId.isValid(id))taskIdLookup.push(new ObjectId(id));}
   const tasks=taskIdLookup.length?await db.collection("practical_tasks").find({_id:{$in:taskIdLookup}},{projection:{_id:1,destination:1}}).toArray():[];
   const destinationByTask=new Map(tasks.map((task:any)=>[String(task._id),task.destination==="assessment"?"assessment":"examquiz"]));
   return NextResponse.json({sessions:sessions.map((session:any)=>({
    _id:String(session._id),taskId:String(session.taskId||""),taskTitle:session.taskTitle,trade:session.trade,status:session.status,startedAt:session.startedAt,submittedAt:session.submittedAt||null,markedAt:session.markedAt||null,
    destination:destinationByTask.get(String(session.taskId))||"examquiz",
    aiAssessment:session.aiAssessment||null,
    // Older approved records may have status=marked but no stored finalScore.
    finalScore:session.status==="marked"&&typeof session.finalScore!=="number"&&typeof session.aiAssessment?.totalScore==="number"?session.aiAssessment.totalScore:session.finalScore,
    teacherFeedback:session.teacherFeedback||"",
    gradingError:/Upload at least one completed work file|marks the submitted work, not a screen recording/i.test(String(session.gradingError||""))?"This earlier attempt used the old work-file-only workflow. Record your screen again to restart automatic Gemini marking.":session.gradingError||null,
    uploads:(session.uploads||[]).filter((item:any)=>item.kind==="evidence").map((item:any)=>({filename:item.filename,fileId:String(item.fileId),kind:item.kind}))
   }))},{headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  if(new URL(request.url).searchParams.get("view")==="teacher-tasks"){
   if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
   const filter=await teacherTaskFilter(db,user);
   const tasks=await db.collection("practical_tasks").find(filter).sort({createdAt:-1}).limit(200).toArray();
   return NextResponse.json({tasks},{headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  if(new URL(request.url).searchParams.get("view")==="sessions"){
   if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
   const taskFilter=await teacherTaskFilter(db,user);
   const assignedTasks=await db.collection("practical_tasks").find(taskFilter,{projection:{_id:1}}).toArray();
   const filter: any={taskId:{$in:assignedTasks.map((task:any)=>task._id)}};
   const now=new Date();
   // Automatically recover failed Gemini submissions when a teacher opens or refreshes the workspace.
   // Claim each failed session atomically and wait two minutes between retry cycles.
   const retryCutoff=new Date(now.getTime()-2*60*1000);
   const failedSessions=await db.collection("practical_sessions").find({...filter,status:"grading-failed",uploads:{$elemMatch:{kind:{$in:["evidence","recording"]}}},updatedAt:{$lte:retryCutoff}}).limit(10).toArray();
   for(const failed of failedSessions){
    const claimed=await db.collection("practical_sessions").updateOne({_id:failed._id,status:"grading-failed",updatedAt:{$lte:retryCutoff}},{$set:{status:"grading",gradingStartedAt:now,gradingError:null,updatedAt:now}});
    if(claimed.modifiedCount) queuePracticalGrade(db,{...failed,status:"grading",gradingStartedAt:now},failed.studentUid||"system-auto-retry");
   }
   const expiredSessions=await db.collection("practical_sessions").find({...filter,status:"recording",deadlineAt:{$lte:now}}).limit(20).toArray();
   for(const expired of expiredSessions){
    const deadline=expired.deadlineAt?new Date(expired.deadlineAt):now;
    const claimed=await db.collection("practical_sessions").updateOne({_id:expired._id,status:"recording"},{$set:{status:"grading",submittedAt:deadline,autoSubmitted:true,submissionNote:"Teacher-set time limit expired. Session finalized using the work files submitted by the student.",gradingStartedAt:now,updatedAt:now},$push:{events:{type:"time-limit-expired",at:now,detail:"Server detected the exam deadline and finalized the session."}} as never});
    if(claimed.modifiedCount) queuePracticalGrade(db,{...expired,status:"grading",submittedAt:deadline,submissionNote:"Teacher-set time limit expired. Session finalized using the work files submitted by the student."},expired.studentUid||"system-time-limit");
   }
   const sessions=await db.collection("practical_sessions").find(filter).sort({startedAt:-1}).limit(100).toArray();
   return NextResponse.json({sessions});
  }
  // Student task feeds are scoped using supported current and legacy profile fields.
  // Older approved profiles may store trade as trade/class/classId rather than tradeId.
  if (!isTeacher(user,request)) {
   const student=await db.collection("users").findOne({uid:user.uid,role:"student",status:"approved"});
   if(!student) return NextResponse.json({tasks:[]},{headers:{"Cache-Control":"no-store, max-age=0"}});
   const rawTradeValues=[student.tradeId,student.trade,student.tradeName,student.classId,student.class,student.className]
    .map((value:any)=>String(value||"").trim()).filter(Boolean);
   const normalizeTrade=(value:any)=>String(value||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"");
   const normalizeLevel=(value:any)=>String(value||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"").replace(/^level/,"").replace(/^l(?=\d)/,"");
   const rawTradeKeys=new Set(rawTradeValues.map(normalizeTrade).filter(Boolean));
   // Resolve profile IDs and display names against the academic trade catalogue,
   // without depending on case-sensitive or legacy field spelling.
   const tradeDocs=await db.collection("academic_trades").find({},{projection:{_id:0,id:1,name:1}}).limit(1000).toArray();
   const matchedTradeDocs=tradeDocs.filter((item:any)=>rawTradeKeys.has(normalizeTrade(item.id))||rawTradeKeys.has(normalizeTrade(item.name)));
   const tradeKeys=new Set([...rawTradeKeys,...matchedTradeDocs.flatMap((item:any)=>[normalizeTrade(item.id),normalizeTrade(item.name)])].filter(Boolean));
   const level=String(student.level||student.studyLevel||student.classLevel||"").trim();
   const levelKey=normalizeLevel(level);
   if(!tradeKeys.size||!levelKey) return NextResponse.json({tasks:[]},{headers:{"Cache-Control":"no-store, max-age=0"}});
   // Fetch published tasks first, then compare normalized trade/level values so
   // legacy profile IDs, case differences and "Level 3"/"3" formats all match.
   const publishedTasks=await db.collection("practical_tasks").find({
    status:{ $regex:/^\s*published\s*$/i }
   }).sort({createdAt:-1}).limit(1000).toArray();
   const tasks=publishedTasks.filter((task:any)=>tradeKeys.has(normalizeTrade(task.trade))&&normalizeLevel(task.level)===levelKey);
   const studentTasks=tasks.map((task:any)=>{const {markingInstructions,aiMarkingGuide,teacherDemo,...visible}=task;return visible;});
   console.info("[practical-student-feed]",{uid:user.uid,tradeValues:rawTradeValues,level,taskCount:studentTasks.length});
   return NextResponse.json({tasks:studentTasks},{headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  const tasks=await db.collection("practical_tasks").find({status:{ $regex:/^\s*published\s*$/i }}).sort({createdAt:-1}).limit(100).toArray();
  const studentTasks=tasks.map((task:any)=>{const {markingInstructions,aiMarkingGuide,teacherDemo,...visible}=task;return visible;});
  return NextResponse.json({tasks:studentTasks},{headers:{"Cache-Control":"no-store, max-age=0"}});
 }catch(error){return fail(error);}
}
export async function POST(request:Request){
 try{
  const multipart=(request.headers.get("content-type")||"").includes("multipart/form-data");
  if(!multipart){
   const body=await request.json();
   if(body.action==="student-unlock"){
    const uid=String(body.uid||""),passwordHash=String(body.passwordHash||"");
    if(!uid||!passwordHash)throw new Error("Your student session needs to be refreshed. Sign out and sign in again.");
    const profile=await (await practicalDb()).collection("users").findOne({uid,role:"student"});
    if(!profile||profile.status!=="approved"||String(profile.passwordHash||"")!==passwordHash)throw new Error("Student session could not be verified. Please sign in again.");
    const response=NextResponse.json({unlocked:true});
    response.headers.set("Set-Cookie",studentCookie(uid,String(profile.email||"")));
    return response;
   }
   const user=await requirePracticalUser(request);
   if(body.action==="teacher-unlock"){
    // requirePracticalUser has already verified the Firebase token or signed
    // teacher session and enriched valid teacher records from MongoDB.
    // Avoid a stricter UID + status:"active" lookup that rejects approved
    // teachers and accounts whose legacy UID mapping differs.
    if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
    const response=NextResponse.json({unlocked:true});
    response.headers.set("Set-Cookie",teacherCookie(String(user.uid),String(user.email||"")));
    return response;
   }
   const db=await practicalDb();
   if(body.action==="generate-task-draft"){
    if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
    const topic=String(body.topic||"").trim().slice(0,1000);
    const trade=String(body.trade||"").trim();
    const level=String(body.level||"").trim();
    const courseId=String(body.courseId||"").trim();
    if(!topic||!trade||!level||!courseId)throw new Error("Enter a topic and select your assigned trade, level and course.");
    if(!await canAccessPracticalTradeAssignment(db,user,trade,level))throw new Error("This trade and level are not assigned to your teacher account.");
    const courseDoc=await db.collection("syllabi").findOne({$or:[{id:courseId},...(ObjectId.isValid(courseId)?[{_id:new ObjectId(courseId)}]:[])]});
    if(!courseDoc||courseDoc.status!=="published"||String(courseDoc.level||"")!==level)throw new Error("The selected course is not published or does not match this level.");
    const assignedCourses=(user as any).staffAssignments?.courseIds||[];
    if(!isPrimaryAdmin(user)&&!assignedCourses.includes(courseId))throw new Error("This course is not assigned to your teacher account.");
    const prompt=`Create a complete, practical, age-appropriate Rwanda TVET assessment draft from the teacher's topic. It must match the actual trade and course, not assume ICT/software. Return ONLY valid JSON with keys: title, software, instructions, markingInstructions, rules (array of short strings), requiredDeliverables (array of strings), rubric (array of {criterion,points}). Rubric points must be positive integers totaling exactly 100. Include clear student steps, expected standard, observable evidence and safety/hygiene requirements where relevant. Do not invent school-specific facts. Make screen-only evidence limitations explicit for physical tasks and say teacher must verify physical workmanship in person. Rules should be reasonable and editable. Keep the task achievable for the selected TVET level.
TOPIC: ${topic}
TRADE: ${trade}
LEVEL: ${level}
COURSE: ${String(courseDoc.title||"")}
COURSE CODE: ${String(courseDoc.courseCode||"")}
Return JSON only.`;
    const aiStartedAt=Date.now();
    console.info("[practical-ai-draft] collaborative AI generation started");
    let generatedText="";
    try {
     const team=await generateCollaborativePracticalAI(prompt+"\\n\\nIMPORTANT: Preserve the requested JSON schema exactly. Return valid JSON only, without markdown fences or commentary.");
     generatedText=team.answer;
     console.info("[practical-ai-draft] collaborative AI generation completed", {durationMs:Date.now()-aiStartedAt,providers:team.providers});
    } catch(error) {
     console.error("[practical-ai-draft] collaborative AI generation failed", {durationMs:Date.now()-aiStartedAt,error:error instanceof Error?error.message:String(error)});
     throw error;
    }
    const raw=generatedText.replace(/^```json\\s*/i,"").replace(/\\s*```$/,"");
    let draft:any;try{draft=JSON.parse(raw);}catch{throw new Error("AI returned an invalid draft. Please try again.");}
    const rawRubric=Array.isArray(draft.rubric)?draft.rubric.slice(0,15):[];
    const rubricItems=rawRubric.map((item:any)=>({
     criterion:String(typeof item==="string"?item:item?.criterion||item?.name||item?.description||"").trim().slice(0,300),
     rawPoints:Number(typeof item==="object"?(item.points??item.marks??item.maxScore??item.score):0)
    })).filter((item:any)=>item.criterion);
    // Normalize AI-provided weights instead of rejecting an otherwise useful
    // assessment just because the model returned 95, 105, decimal, or alternate
    // mark-field values. Largest-remainder allocation guarantees an exact 100.
    if(rubricItems.length){
     const positiveTotal=rubricItems.reduce((sum:number,item:any)=>sum+(Number.isFinite(item.rawPoints)&&item.rawPoints>0?item.rawPoints:0),0);
     const weights=rubricItems.map((item:any)=>positiveTotal>0&&Number.isFinite(item.rawPoints)&&item.rawPoints>0?item.rawPoints:positiveTotal>0?0:1);
     const weightTotal=weights.reduce((sum:number,value:number)=>sum+value,0);
     const allocations=weights.map((value:number,index:number)=>({index,base:Math.floor(value/weightTotal*100),fraction:value/weightTotal*100-Math.floor(value/weightTotal*100)}));
     let remaining=100-allocations.reduce((sum:number,item:any)=>sum+item.base,0);
     allocations.sort((a:any,b:any)=>b.fraction-a.fraction);
     for(let i=0;i<remaining;i++)allocations[i%allocations.length].base++;
     allocations.sort((a:any,b:any)=>a.index-b.index);
     const rubric=rubricItems.map((item:any,index:number)=>({criterion:item.criterion,points:allocations[index].base})).filter((item:any)=>item.points>0);
     const title=String(draft.title||topic).trim();
     const instructions=String(draft.instructions||"").trim();
     const markingInstructions=String(draft.markingInstructions||draft.instructions||"").trim();
     if(!instructions||!markingInstructions)throw new Error("AI could not produce complete student and marking instructions. Please retry or enter the instructions manually.");
     return NextResponse.json({draft:{title:title.slice(0,180),software:String(draft.software||"Any").slice(0,180),instructions:instructions.slice(0,12000),markingInstructions:markingInstructions.slice(0,16000),rules:Array.isArray(draft.rules)?draft.rules.map((v:any)=>String(v).slice(0,500)).slice(0,20):[],requiredDeliverables:Array.isArray(draft.requiredDeliverables)?draft.requiredDeliverables.map((v:any)=>String(v).slice(0,300)).slice(0,20):[],rubric}});
    }
    throw new Error("AI did not return any usable marking criteria. Please retry with a clearer practical topic.");
   }
   if(body.action==="create-task"){
    if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
    const title=String(body.title||"").trim(),instructions=String(body.instructions||"").trim(),markingInstructions=String(body.markingInstructions||"").trim(),trade=String(body.trade||"").trim(),rubric=Array.isArray(body.rubric)?body.rubric:[];
    if(!title||!trade||!instructions||!markingInstructions||!rubric.length)throw new Error("Title, trade, student instructions, AI marking instructions and rubric are required");
    if(!await canAccessPracticalTradeAssignment(db,user,trade,String(body.level||"Level 4")))throw new Error("This class or level is not assigned to your teacher account.");
    const durationMinutes=Math.max(1,Math.min(480,Math.round(Number(body.durationMinutes)||60)));
    const courseId=String(body.courseId||"").trim();
    if(!courseId)throw new Error("Select an assigned course for this practical assessment.");
    const courseDoc=await db.collection("syllabi").findOne({$or:[{id:courseId},...(ObjectId.isValid(courseId)?[{_id:new ObjectId(courseId)}]:[])]});
    if(!courseDoc||courseDoc.status!=="published")throw new Error("The selected course is not published.");
    const courseData=courseDoc;
    if(String(courseData.level||"")!==String(body.level||"Level 4"))throw new Error("The selected course does not match this study level.");
    const assignedCourses=(user as any).staffAssignments?.courseIds||[];
    if(!isPrimaryAdmin(user)&&!assignedCourses.includes(courseId))throw new Error("This course is not assigned to your teacher account.");
    const task={title:title.slice(0,180),trade:trade.slice(0,180),level:String(body.level||"Level 4"),syllabusId:courseId,courseCode:String(courseData.courseCode||""),courseTitle:String(courseData.title||""),software:String(body.software||"Any").slice(0,180),destination:body.destination==="assessment"?"assessment":"examquiz",instructions:instructions.slice(0,12000),markingInstructions:markingInstructions.slice(0,16000),durationMinutes,dueAt:body.dueAt?new Date(body.dueAt):null,
     rubric:rubric.slice(0,20).map((r:{criterion?:string;points?:number})=>({criterion:String(r.criterion||"").slice(0,300),points:Math.max(0,Math.min(100,Number(r.points)||0))})).filter((r:{criterion:string;points:number})=>r.criterion&&r.points>0),
     requiredDeliverables:Array.isArray(body.requiredDeliverables)?body.requiredDeliverables.map((v:unknown)=>String(v).slice(0,300)).filter(Boolean).slice(0,20):[],
     rules:Array.isArray(body.rules)?body.rules.map((v:unknown)=>String(v).slice(0,500)).filter(Boolean).slice(0,30):[],
     aiPolicy:String(body.aiPolicy||"No AI assistance permitted during this assessment.").slice(0,1000),
     status:"draft",generatedByAI:body.generatedByAI===true,generatedFromTopic:String(body.generatedFromTopic||"").slice(0,1000),creationSource:body.generatedByAI===true?"teacher-ai":"teacher",createdBy:user.uid,createdAt:new Date(),updatedAt:new Date()};
    if(!task.rubric.length)throw new Error("Rubric needs at least one valid criterion");
    const result=await db.collection("practical_tasks").insertOne(task);
    return NextResponse.json({task:{...task,_id:result.insertedId}},{status:201});
   }
   if(body.action==="update-task"){
    if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
    const taskId=String(body.taskId||"");
    if(!ObjectId.isValid(taskId))throw new Error("Invalid practical examination");
    const title=String(body.title||"").trim(),instructions=String(body.instructions||"").trim(),markingInstructions=String(body.markingInstructions||"").trim(),trade=String(body.trade||"").trim();
    const rubric=Array.isArray(body.rubric)?body.rubric:[];
    if(!title||!instructions||!markingInstructions||!trade||!rubric.length)throw new Error("Title, student instructions, AI marking instructions, trade and at least one rubric criterion are required.");
    const normalizedRubric=rubric.slice(0,20).map((r:{criterion?:string;points?:number})=>({criterion:String(r.criterion||"").trim().slice(0,300),points:Math.max(0,Math.min(100,Number(r.points)||0))})).filter((r:{criterion:string;points:number})=>r.criterion&&r.points>0);
    if(!normalizedRubric.length)throw new Error("Add at least one valid marking criterion.");
    const db=await practicalDb(),id=new ObjectId(taskId);
    const existing=await db.collection("practical_tasks").findOne({_id:id});
    if(!existing)throw new Error("Practical examination not found.");
    const courseId=String(body.courseId||existing.syllabusId||"").trim();
    if(!courseId)throw new Error("Select an assigned course for this practical assessment.");
    const courseDoc=await db.collection("syllabi").findOne({$or:[{id:courseId},...(ObjectId.isValid(courseId)?[{_id:new ObjectId(courseId)}]:[])]});
    if(!courseDoc||courseDoc.status!=="published")throw new Error("The selected course is not published.");
    const courseData=courseDoc;
    if(String(courseData.level||"")!==String(body.level||existing.level||"Level 4"))throw new Error("The selected course does not match this study level.");
    const assignedCourses=(user as any).staffAssignments?.courseIds||[];
    if(!isPrimaryAdmin(user)&&!assignedCourses.includes(courseId))throw new Error("This course is not assigned to your teacher account.");
    if(!await canAccessPracticalTradeAssignment(db,user,String(existing.trade||""),String(existing.level||""))||!await canAccessPracticalTradeAssignment(db,user,trade,String(body.level||"Level 4"))||!canAccessPracticalCourse(user,existing))throw new Error("This practical assessment is outside your assigned courses, classes or levels.");
    const nextRules=Array.isArray(body.rules)?body.rules.map((v:unknown)=>String(v).trim()).filter(Boolean).slice(0,30):[];
    const nextDeliverables=Array.isArray(body.requiredDeliverables)?body.requiredDeliverables.map((v:unknown)=>String(v).trim()).filter(Boolean).slice(0,20):[];
    const nextDestination=body.destination==="assessment"?"assessment":"examquiz";
    const changed=existing.title!==title||existing.trade!==trade||existing.level!==String(body.level||"Level 4")||existing.software!==String(body.software||"Any")||String(existing.destination||"examquiz")!==nextDestination||existing.instructions!==instructions||existing.markingInstructions!==markingInstructions||JSON.stringify(existing.rubric||[])!==JSON.stringify(normalizedRubric)||JSON.stringify(existing.rules||[])!==JSON.stringify(nextRules)||JSON.stringify(existing.requiredDeliverables||[])!==JSON.stringify(nextDeliverables);
    await db.collection("practical_tasks").updateOne({_id:id},{$set:{
      title:title.slice(0,180),trade:trade.slice(0,180),level:String(body.level||"Level 4").slice(0,40),
      software:String(body.software||"Any").slice(0,180),destination:nextDestination,instructions:instructions.slice(0,12000),markingInstructions:markingInstructions.slice(0,16000),
      rules:nextRules.map((v:string)=>v.slice(0,500)),
      requiredDeliverables:nextDeliverables.map((v:string)=>v.slice(0,300)),
      rubric:normalizedRubric,updatedAt:new Date(),
      ...(changed?{status:"draft",aiMarkingGuide:null,aiMarkingGuideStatus:"needs-reanalysis",aiMarkingGuideApprovedBy:null,aiMarkingGuideApprovedAt:null}:{})
    }});
    return NextResponse.json({updated:true,requiresNewGuide:changed});
   }
   if(body.action==="delete-task"){
    if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
    const taskId=String(body.taskId||"");
    if(!ObjectId.isValid(taskId))throw new Error("Invalid practical examination");
    const db=await practicalDb(),id=new ObjectId(taskId);
    const task=await db.collection("practical_tasks").findOne({_id:id});
    if(!task)throw new Error("Practical examination not found.");
    if(!await canAccessPracticalTradeAssignment(db,user,String(task.trade||""),String(task.level||""))||!canAccessPracticalCourse(user,task))throw new Error("This practical assessment is outside your assigned courses, classes or levels.");
    const attempts=await db.collection("practical_sessions").countDocuments({taskId:id});
    if(attempts>0)throw new Error("This examination already has student attempts. It cannot be permanently deleted; keep it for the student assessment record.");
    if(task.teacherDemo?.fileId){
      try{const bucket=await recordingsBucket();await bucket.delete(task.teacherDemo.fileId);}catch{/* retain safe deletion of task even if old demo file is already absent */}
    }
    await db.collection("practical_tasks").deleteOne({_id:id});
    return NextResponse.json({deleted:true});
   }
   if(body.action==="publish-task"){
    if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
    if(!ObjectId.isValid(String(body.taskId)))throw new Error("Invalid task");
    const task=await db.collection("practical_tasks").findOne({_id:new ObjectId(body.taskId)});
    if(!task)throw new Error("Task not found");
    if(!await canAccessPracticalTradeAssignment(db,user,String(task.trade||""),String(task.level||"")))throw new Error("This practical assessment is outside your assigned classes or levels.");
    if(!String(task.title||"").trim()||!String(task.instructions||"").trim()||!String(task.markingInstructions||"").trim()||!String(task.trade||"").trim()||!Array.isArray(task.rubric)||!task.rubric.length)throw new Error("Complete the task title, trade, student instructions, AI marking instructions and marking rubric before publishing.");
    // Publishing is an explicit teacher action. Gemini's draft guide is optional:
    // a teacher may publish using the authored rubric when AI analysis is unavailable.
    const guideApproved=Boolean(task.aiMarkingGuide)&&task.aiMarkingGuideStatus==="awaiting-teacher-approval";
    await db.collection("practical_tasks").updateOne({_id:task._id},{$set:{
      status:"published",
      aiMarkingGuideStatus:guideApproved?"approved":"teacher-approved-manual",
      aiMarkingGuideApprovedBy:user.uid,
      aiMarkingGuideApprovedAt:new Date(),
      updatedAt:new Date()
    }});
    return NextResponse.json({published:true,markingMode:guideApproved?"gemini-approved":"teacher-rubric"});
   }
   if(body.action==="start-session"){
    // A verified approved student profile is authoritative even if the same
    // email is also recognized by the legacy primary-admin email check.
    const studentProfile=await db.collection("users").findOne({uid:user.uid,role:"student",status:"approved"},{projection:{uid:1,email:1,role:1,status:1}});
    if(!studentProfile && isTeacher(user,request))throw new Error("Only approved student accounts can start practical examinations. Teachers must use the Practical Examination Workspace.");
    if(!studentProfile)throw new Error("Only an approved student account can start a practical examination. Sign in with your approved student account.");
    if(body.rulesAcknowledged!==true)throw new Error("Read and accept the examination rules before starting.");
    const taskId=String(body.taskId||"");if(!ObjectId.isValid(taskId))throw new Error("Invalid task");
    const task=await db.collection("practical_tasks").findOne({_id:new ObjectId(taskId),status:"published"});if(!task)throw new Error("Task not available");
    const verifiedEmail=String(studentProfile.email||user.email||"").trim().toLowerCase();
    const attemptIdentity:any[]=[{studentUid:user.uid}];
    if(verifiedEmail) attemptIdentity.push({$expr:{$eq:[{$toLower:{$trim:{input:{$ifNull:["$studentEmail",""]}}}},verifiedEmail]}});
    const previousAttempt=await db.collection("practical_sessions").findOne({taskId:task._id,$or:attemptIdentity});
    if(previousAttempt){
     if(previousAttempt.status==="marked")throw new Error("You have already completed this practical and your mark has been approved. View it in My practical results.");
     // A browser may lose its screen-share track or close unexpectedly after
     // creating a session. Let the same student resume that still-open attempt
     // instead of trapping them behind a duplicate-attempt error.
     const previousDeadline=previousAttempt.deadlineAt?new Date(previousAttempt.deadlineAt):new Date(new Date(previousAttempt.startedAt||Date.now()).getTime()+Math.max(1,Math.min(480,Number(previousAttempt.durationMinutes||task.durationMinutes)||60))*60000);
     if(previousAttempt.status==="recording"&&previousDeadline.getTime()>Date.now()){
      const resumedTask={_id:task._id,title:task.title,trade:task.trade,level:task.level,software:task.software,instructions:task.instructions,durationMinutes:task.durationMinutes,rubric:task.rubric,rules:task.rules,requiredDeliverables:task.requiredDeliverables,aiPolicy:task.aiPolicy};
      await db.collection("practical_sessions").updateOne({_id:previousAttempt._id},{$set:{deadlineAt:previousDeadline,updatedAt:new Date()},$push:{events:{$each:[{type:"session-resumed",at:new Date(),detail:"Student resumed an existing practical session after reconnecting screen sharing."}],$slice:-1000}} as never});
      return NextResponse.json({sessionId:String(previousAttempt._id),task:resumedTask,startedAt:previousAttempt.startedAt,deadlineAt:previousDeadline,durationMinutes:previousAttempt.durationMinutes||task.durationMinutes,resumed:true});
     }
     throw new Error(previousAttempt.status==="grading"||previousAttempt.status==="submitted"?"Your practical submission is already being processed. Check My practical results.":"You have already started or submitted this practical. Contact your teacher if you need the attempt reopened.");
    }
    if(task.dueAt && new Date(task.dueAt).getTime()<Date.now())throw new Error("This practical task deadline has passed.");
    const startedAt=new Date(),durationMinutes=Math.max(1,Math.min(480,Number(task.durationMinutes)||60)),deadlineAt=new Date(startedAt.getTime()+durationMinutes*60000);
    const result=await db.collection("practical_sessions").insertOne({taskId:task._id,taskTitle:task.title,studentUid:user.uid,studentEmail:verifiedEmail,trade:task.trade,status:"recording",monitorSource:body.monitorSource==="desktop"?"desktop":"browser",monitorPlatform:["win32","darwin","linux"].includes(String(body.monitorPlatform))?String(body.monitorPlatform):null,startedAt,deadlineAt,durationMinutes,rulesAcknowledgedAt:new Date(),rulesSnapshot:task.rules||[],events:[],uploads:[],createdAt:new Date()});
    const studentTask={_id:task._id,title:task.title,trade:task.trade,level:task.level,software:task.software,instructions:task.instructions,durationMinutes:task.durationMinutes,rubric:task.rubric,rules:task.rules,requiredDeliverables:task.requiredDeliverables,aiPolicy:task.aiPolicy};
    return NextResponse.json({sessionId:String(result.insertedId),task:studentTask,startedAt,deadlineAt,durationMinutes});
   }
   if(body.action==="event"){
    if(!ObjectId.isValid(String(body.sessionId)))throw new Error("Invalid session");
    const session=await db.collection("practical_sessions").findOne({_id:new ObjectId(body.sessionId)});
    if(!session||session.studentUid!==user.uid)throw new Error("Session not found");
    const item={type:String(body.event?.type||"activity").slice(0,60),at:new Date(),detail:String(body.event?.detail||"").slice(0,240)};
    await db.collection("practical_sessions").updateOne({_id:session._id},{$push:{events:{$each:[item],$slice:-1000}} as never});
    return NextResponse.json({saved:true});
   }
   if(body.action==="submit"){
    if(!ObjectId.isValid(String(body.sessionId)))throw new Error("Invalid session");
    const session=await db.collection("practical_sessions").findOne({_id:new ObjectId(body.sessionId)});
    if(!session||session.studentUid!==user.uid)throw new Error("Session not found");
    if(session.status==="marked") return NextResponse.json({submitted:true,gradingStatus:"complete",assessment:session.aiAssessment||null,finalScore:session.finalScore});
    if(session.status==="grading") return NextResponse.json({submitted:true,gradingStatus:"in-progress",message:"Gemini is assessing the submitted evidence. Refresh the teacher workspace shortly."});
    const now=new Date(),deadline=session.deadlineAt?new Date(session.deadlineAt):null,expired=Boolean(deadline&&now.getTime()>deadline.getTime());
    if(session.status!=="recording"&&session.status!=="submitted"&&session.status!=="grading-failed") throw new Error("This practical session is no longer accepting submissions.");
    const submissionNote=String(body.note||"").slice(0,3000);
    if(!(session.uploads||[]).some((item:any)=>item.kind==="recording")) throw new Error("Your screen recording is missing. Keep screen sharing active, then press Stop recording & submit.");
    await db.collection("practical_sessions").updateOne({_id:session._id},{$set:{status:"grading",gradingStartedAt:now,gradingError:null,submittedAt:now,submissionNote,autoSubmitted:expired,updatedAt:now}});
    const readySession={...session,status:"grading",submittedAt:now,submissionNote};
    queuePracticalGrade(db,readySession,user.uid);
    return NextResponse.json({submitted:true,autoSubmitted:expired,gradingStatus:"in-progress",message:"Your work has been submitted. Gemini is automatically marking it; your result will publish to both portals when marking finishes."},{status:202});
   }
   if(body.action==="bulk-approve-marks"){
    if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
    const taskFilter=await teacherTaskFilter(db,user);
    const assignedTasks=await db.collection("practical_tasks").find(taskFilter,{projection:{_id:1}}).toArray();
    const eligible=await db.collection("practical_sessions").find({
     taskId:{$in:assignedTasks.map((task:any)=>task._id)},
     status:{$nin:["recording","grading","marked"]},
     "aiAssessment.totalScore":{$type:"number"}
    }).sort({startedAt:1}).limit(500).toArray();
    let approved=0,skipped=0;
    for(const session of eligible){
     const score=Math.max(0,Math.min(100,Number(session.aiAssessment.totalScore)));
     const result=await db.collection("practical_sessions").updateOne(
      {_id:session._id,status:{$ne:"marked"},"aiAssessment.totalScore":{$type:"number"}},
      {$set:{finalScore:score,teacherFeedback:"Reviewed and approved by teacher through bulk approval.",markedBy:user.uid,markedAt:new Date(),status:"marked",updatedAt:new Date()}}
     );
     if(result.modifiedCount)approved++;else skipped++;
    }
    return NextResponse.json({approved,skipped,total:eligible.length,message:approved? "All eligible provisional marks have been saved and approved. Approved records cannot be approved again.":"There are no unapproved AI marks ready for approval."});
   }
   if(body.action==="grade"){
    if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
    if(!ObjectId.isValid(String(body.sessionId)))throw new Error("Invalid session");
    const session=await db.collection("practical_sessions").findOne({_id:new ObjectId(body.sessionId)});
    if(!session)throw new Error("Session not found");
    if(session.status==="marked")throw new Error("This mark is already approved. Approved submissions are locked and cannot be reassessed.");
    if(session.status==="grading"&&session.gradingStartedAt&&Date.now()-new Date(session.gradingStartedAt).getTime()<5*60*1000) return NextResponse.json({gradingStatus:"in-progress"});
    await db.collection("practical_sessions").updateOne({_id:session._id},{$set:{status:"grading",gradingStartedAt:new Date(),gradingError:null}});
    queuePracticalGrade(db,{...session,status:"grading"},user.uid);
    return NextResponse.json({gradingStatus:"in-progress",message:"Gemini assessment started. The teacher workspace will refresh automatically."},{status:202});
   }
   if(body.action==="approve-mark"){
    if(!isTeacher(user,request))throw new Error("TEACHER_REQUIRED");
    if(!ObjectId.isValid(String(body.sessionId)))throw new Error("Invalid session");
    const score=Number(body.score);if(!Number.isFinite(score)||score<0||score>100)throw new Error("Score must be between 0 and 100");
    const result=await db.collection("practical_sessions").updateOne(
     {_id:new ObjectId(body.sessionId),status:{$ne:"marked"}},
     {$set:{finalScore:score,teacherFeedback:String(body.feedback||"").slice(0,3000),markedBy:user.uid,markedAt:new Date(),status:"marked",updatedAt:new Date()}}
    );
    if(!result.matchedCount){
     const existing=await db.collection("practical_sessions").findOne({_id:new ObjectId(body.sessionId)},{projection:{_id:1,status:1}});
     if(!existing)throw new Error("Session not found");
     throw new Error("This mark is already approved and cannot be changed or approved again.");
    }
    return NextResponse.json({marked:true,alreadyApproved:false});
   }
   throw new Error("Unknown action");
  }
  const user=await requirePracticalUser(request),db=await practicalDb(),form=await request.formData(),action=String(form.get("action")||""),sessionId=String(form.get("sessionId")||"");
  if(!ObjectId.isValid(sessionId))throw new Error("Invalid session");
  const session=await db.collection("practical_sessions").findOne({_id:new ObjectId(sessionId)});
  if(!session||(session.studentUid!==user.uid&&!isTeacher(user,request)))throw new Error("Session not found");
  const file=form.get("file");if(!(file instanceof File))throw new Error("File is required");
  const isRecording=action==="recording-chunk",isSnapshot=action==="screen-snapshot",isEvidence=action==="evidence-file";
  if(isSnapshot) throw new Error("Screen snapshots are not collected. Submit the screen recording instead.");
  if(!isRecording&&!isEvidence)throw new Error("Invalid practical evidence action.");
  const filename=String(file.name||"screen-evidence").slice(0,180);
  if(isEvidence&&(String(file.type||"").toLowerCase().startsWith("video/")||[".mp4",".mov",".webm",".mkv",".avi",".mpeg",".mpg"].some(ext=>filename.toLowerCase().endsWith(ext))))throw new Error("Upload work files here; screen recordings use the recording submission control.");
  if(isRecording&&!String(file.type||"").toLowerCase().startsWith("video/")&&!filename.toLowerCase().endsWith(".webm"))throw new Error("Screen recording must be a WebM video.");
  const maxMb=isRecording?80:20;
  if(file.size>maxMb*1024*1024)throw new Error(`Upload must be ${maxMb} MB or smaller`);
  const kind=isRecording?"recording":"evidence";
  const safeFilename=filename;
  const bucket=await recordingsBucket();
  const upload=bucket.openUploadStream(safeFilename,{metadata:{sessionId,studentUid:user.uid,kind,contentType:file.type||"application/octet-stream"}});
  const bytes=Buffer.from(await file.arrayBuffer());
  await new Promise<void>((resolve,reject)=>{upload.once("error",reject);upload.once("finish",resolve);upload.end(bytes);});
  const item={fileId:upload.id,filename,size:file.size,contentType:file.type,kind,uploadedAt:new Date()};
  await db.collection("practical_sessions").updateOne({_id:session._id},{$push:{uploads:item} as never,$set:{updatedAt:new Date()}});
  return NextResponse.json({uploaded:true,fileId:String(upload.id)});
  }catch(error){return fail(error);}
}
