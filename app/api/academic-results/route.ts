import { NextResponse } from "next/server";
import { practicalDb, ObjectId } from "@/lib/server/practical-db";
import { findTeacherForRequest, isPrimaryAdmin, isTeacher, requirePracticalUser } from "@/lib/server/practical-auth";
import { getLegacyFirebaseAdminDb } from "@/lib/server/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const asText=(v:any)=>String(v??"").trim();
const numeric=(v:any)=>{if(v===null||v===undefined||v==="")return null;const n=Number(v);return Number.isFinite(n)?n:null;};

export async function GET(request:Request){
 try{
  const user=await requirePracticalUser(request);
  const teacher=isTeacher(user,request), admin=isPrimaryAdmin(user);
  const mongo=await practicalDb();
  const requestedStudentUid=new URL(request.url).searchParams.get("studentUid");
  if(!teacher && requestedStudentUid && requestedStudentUid!==user.uid) return NextResponse.json({error:"You can only view your own academic results."},{status:403});
  const studentUid=teacher?requestedStudentUid:user.uid;
  // Resolve teacher assignments using the same signed-session and legacy
  // identity logic as /api/staff. Exact UID matching here previously hid
  // marks when a valid teacher record used an older UID or email identity.
  const staff:any=teacher&&!admin?await findTeacherForRequest(mongo,user,request):null;
  const assignmentSource=staff||user.staffAssignments||{};
  const allowedTrades=[...new Set([...(assignmentSource.classes||[]),...(assignmentSource.tradeIds||[]),...(Array.isArray(assignmentSource.assignments)?assignmentSource.assignments.flatMap((a:any)=>[a.tradeId,a.classId]):[])].map(asText).filter(Boolean))];
  const allowedLevels=[...new Set([...(assignmentSource.levels||[]),...(Array.isArray(assignmentSource.assignments)?assignmentSource.assignments.map((a:any)=>a.level):[])].map(asText).filter(Boolean))];
  const allowedCourses=[...new Set((assignmentSource.courseIds||[]).map(asText).filter(Boolean))];
  const allowedAssignments=Array.isArray(assignmentSource.assignments)?assignmentSource.assignments:[];
  const assignedPair=(trade:string,level:string)=>allowedAssignments.length
    ? allowedAssignments.some((a:any)=>canonicalTrade(a.tradeId||a.classId)===canonicalTrade(trade)&&asText(a.level)===level)
    : allowedTrades.some((value:string)=>canonicalTrade(value)===canonicalTrade(trade))&&allowedLevels.includes(level);
  if(teacher&&!admin&&(!allowedTrades.length||!allowedLevels.length)) return NextResponse.json({students:[],courses:[],message:"No classes or levels have been assigned to this teacher yet."});
  // Academic records are read exclusively from MongoDB Atlas. Firebase is not
  // used as a data store for this report.
  const [users,examDocs,submissionDocs,syllabusDocs,tradeDocs]=await Promise.all([
   mongo.collection("users").find({role:"student",status:{$ne:"deleted"}}).limit(2500).toArray(),
   mongo.collection("exam_attempts").find({}).limit(20000).toArray(),
   mongo.collection("submissions").find({}).limit(20000).toArray(),
   mongo.collection("syllabi").find({}).limit(10000).toArray(),
   mongo.collection("academic_trades").find({},{projection:{_id:0,id:1,name:1}}).limit(2000).toArray()
  ]);
  // Historical student exam attempts were written to Firestore. Read those
  // records server-side so class teachers can see marks already shown to students.
  try {
   const legacyDb=getLegacyFirebaseAdminDb();
   if(legacyDb){
    const legacySnapshot=await legacyDb.collection("exam_attempts").get();
    const merged=new Map<string,any>();
    for(const doc of examDocs) merged.set(asText(doc.id||doc._id),doc);
    for(const doc of legacySnapshot.docs){
     const data=doc.data();
     const id=asText(data.id||doc.id);
     if(id) merged.set(id,{...data,id});
    }
    examDocs.splice(0,examDocs.length,...merged.values());
   }
  } catch(error) {
   console.warn("[academic-results] Legacy Firestore marks could not be read:",error instanceof Error?error.message:error);
  }
  const tradeIdByAlias=new Map<string,string>();
  const tradeNameById=new Map<string,string>();
  for(const trade of tradeDocs){
   const id=asText(trade.id),name=asText(trade.name);
   if(id){tradeIdByAlias.set(id.toLowerCase(),id);tradeNameById.set(id,name||id);}
   if(name&&id)tradeIdByAlias.set(name.toLowerCase(),id);
  }
  const canonicalTrade=(value:any)=>{const key=asText(value);return tradeIdByAlias.get(key.toLowerCase())||key;};
  const studentTradeValues=(u:any)=>[u.tradeId,u.tradeName,u.trade,u.classId,u.className,u.class,u.programme,u.program].map(asText).filter(Boolean);
  const studentLevel=(u:any)=>asText(u.level||u.academicLevel||u.classLevel);
  const matchesAssignedClass=(u:any)=>{
   const values=studentTradeValues(u).map(canonicalTrade);
   const level=studentLevel(u);
   if(allowedAssignments.length)return allowedAssignments.some((a:any)=>values.includes(canonicalTrade(a.tradeId||a.classId))&&level===asText(a.level));
   return allowedTrades.some(t=>values.includes(canonicalTrade(t)))&&allowedLevels.includes(level);
  };
  const syllabi=syllabusDocs.map((d:any)=>({...d,id:asText(d.id||d._id)}));
  const syllabusByCode=new Map(syllabi.map((s:any)=>[asText(s.courseCode).toLowerCase(),s]));
  const courses=syllabi.filter((s:any)=>s.status==="published").map((s:any)=>({id:asText(s.id),courseCode:asText(s.courseCode),title:asText(s.title),tradeId:asText(s.tradeId),level:asText(s.level),teacherIds:Array.isArray(s.teacherIds)?s.teacherIds:[]}));
  const exams=examDocs.map((d:any)=>({...d,id:asText(d.id||d._id)}));
  const submissions=submissionDocs.map((d:any)=>({...d,id:asText(d.id||d._id)}));
  const practicalTasks=await mongo.collection("practical_tasks").find({},{projection:{_id:1,title:1,trade:1,level:1,courseCode:1,courseTitle:1,syllabusId:1,createdBy:1}}).toArray();
  const taskIds=practicalTasks.map(t=>t._id);
  const taskIdLookup:any[]=[...taskIds,...taskIds.map((id:any)=>String(id))];
  const sessions=taskIdLookup.length?await mongo.collection("practical_sessions").find({taskId:{$in:taskIdLookup},status:"marked"}).sort({markedAt:-1}).limit(10000).toArray():[];
  const taskById=new Map(practicalTasks.map(t=>[String(t._id),t]));
  const studentUsers=users;
  const teacherCanCourse=(code:string,trade:string,level:string)=>{
   if(!teacher||admin)return true;
   const syllabus=syllabusByCode.get(code.toLowerCase());
   const assignedCourse=allowedCourses.includes(asText(syllabus?.id))||allowedCourses.includes(code);
   const assignedTrade=asText(syllabus?.tradeId)||trade;
   if(allowedAssignments.length){
    const matching=allowedAssignments.filter((a:any)=>
     (canonicalTrade(a.tradeId||a.classId)===canonicalTrade(assignedTrade)||canonicalTrade(a.tradeId||a.classId)===canonicalTrade(trade))&&asText(a.level)===level
    );
    return matching.some((a:any)=>{
     const courseIds=Array.isArray(a.courseIds)?a.courseIds.map(asText):[];
     return courseIds.length===0||courseIds.includes(asText(syllabus?.id))||courseIds.includes(code);
    });
   }
   const tradeAllowed=allowedTrades.some(value=>canonicalTrade(value)===canonicalTrade(trade)||canonicalTrade(value)===canonicalTrade(assignedTrade));
   return allowedLevels.includes(level)&&tradeAllowed&&(allowedCourses.length===0||assignedCourse);
  };
  const records=studentUsers.filter((u:any)=>{
   if(!teacher||admin)return true;
   return matchesAssignedClass(u);
  }).map((u:any)=>{
   const uid=asText(u.uid), items:any[]=[];
   const resolvedTrade=canonicalTrade(studentTradeValues(u)[0]||"");
   const resolvedLevel=studentLevel(u);
   for(const a of exams){
    if(asText(a.studentUid)!==uid||a.status==="in_progress"||numeric(a.score)===null)continue;
    const code=asText(a.courseCode),trade=canonicalTrade(a.studentTradeId||resolvedTrade),level=asText(a.studentLevel||resolvedLevel);
    if(!teacherCanCourse(code,trade,level))continue;
    const max=Math.max(0,numeric(a.maxScore)??100),score=Math.max(0,numeric(a.score)??0);
    items.push({id:"exam:"+a.id,title:asText(a.examTitle)||"Assessment",courseCode:code,courseTitle:asText(a.courseTitle)||asText(syllabusByCode.get(code.toLowerCase())?.title)||code,type:"Normal assessment",score,maxScore:max,percentage:max?score/max*100:0,date:asText(a.gradedAt||a.submittedAt)});
   }
   for(const s of submissions){
    if(asText(s.studentUid||s.submittedByUid)!==uid||s.status!=="graded"||numeric(s.score)===null)continue;
    const code=asText(s.courseCode),trade=canonicalTrade(s.tradeId||resolvedTrade),level=asText(s.level||resolvedLevel);
    if(!teacherCanCourse(code,trade,level))continue;
    const max=Math.max(0,numeric(s.maxScore)??100),score=Math.max(0,numeric(s.score)??0);
    items.push({id:"assignment:"+s.id,title:asText(s.submissionTitle)||"Assignment",courseCode:code,courseTitle:asText(s.courseTitle)||asText(syllabusByCode.get(code.toLowerCase())?.title)||code,type:"Assignment",score,maxScore:max,percentage:max?score/max*100:0,date:asText(s.gradedAt||s.submittedAt)});
   }
   for(const s of sessions){
    if(asText(s.studentUid)!==uid)continue;
    const task=taskById.get(String(s.taskId));if(!task)continue;
    const trade=canonicalTrade(task.trade),level=asText(task.level),code=asText(task.courseCode||task.syllabusId||"PRACTICAL");
    if(!teacherCanCourse(code,trade,level)&&!(teacher&&!admin&&asText(task.createdBy)===asText(user.uid)))continue;
    const score=Math.max(0,numeric(s.finalScore)??numeric(s.aiAssessment?.totalScore)??0),max=100;
    items.push({id:"practical:"+String(s._id),title:asText(task.title||s.taskTitle)||"Practical assessment",courseCode:code,courseTitle:asText(task.courseTitle)||asText(syllabusByCode.get(code.toLowerCase())?.title)||code,type:"Practical assessment",score,maxScore:max,percentage:score,date:asText(s.markedAt||s.submittedAt)});
   }
   const totalEarned=items.reduce((n,x)=>n+x.score,0),totalPossible=items.reduce((n,x)=>n+x.maxScore,0);
   const percentage=totalPossible?totalEarned/totalPossible*100:null;
   const courseMap=new Map<string,any>();
   for(const item of items){const key=item.courseCode||"GENERAL";const c=courseMap.get(key)||{courseCode:key,courseTitle:item.courseTitle,earned:0,possible:0,items:[]};c.earned+=item.score;c.possible+=item.maxScore;c.items.push(item);courseMap.set(key,c);}
   const courseResults=[...courseMap.values()].map(c=>({...c,percentage:c.possible?c.earned/c.possible*100:null}));
   const tradeId=resolvedTrade;
   return {uid,fullName:asText(u.fullName||u.username||u.name),email:asText(u.email),tradeId,tradeName:asText(u.tradeName||tradeNameById.get(tradeId)||studentTradeValues(u)[0]||tradeId),level:resolvedLevel,status:asText(u.status),suspensionReason:asText(u.suspensionReason),unfocusedCount:Number(u.unfocusedCount||0),items,totalEarned,totalPossible,percentage,courseResults};
  });
  const cohorts=new Map<string,any[]>();
  records.forEach(r=>{const key=r.tradeId+"|"+r.level;const list=cohorts.get(key)||[];list.push(r);cohorts.set(key,list);});
  for(const list of cohorts.values()){
   list.sort((a,b)=>(b.percentage??-1)-(a.percentage??-1));
   let rank=0,last:number|null=null;
   list.forEach((r,i)=>{if(r.percentage===null){r.rank=null;return;}if(last===null||r.percentage!==last)rank=i+1;r.rank=rank;last=r.percentage;r.classSize=list.length;});
  }
  const visibleRecords=studentUid&&!teacher?records.filter(record=>record.uid===studentUid):records;
  return NextResponse.json({students:visibleRecords,courses:courses.filter(c=>!teacher||admin||allowedCourses.length===0||allowedCourses.includes(c.id)||allowedCourses.includes(c.courseCode)),generatedAt:new Date().toISOString()},{headers:{"Cache-Control":"no-store"}});
 }catch(error){
  const message=error instanceof Error?error.message:"Unable to generate academic results";
  const status=message==="AUTH_REQUIRED"?401:message==="TEACHER_REQUIRED"?403:500;
  console.error("[academic-results]",message);
  return NextResponse.json({error:message},{status});
 }
}
