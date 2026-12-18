import { NextResponse } from "next/server";
import { Readable } from "node:stream";
import { practicalDb,recordingsBucket,ObjectId } from "@/lib/server/practical-db";
import { isTeacher,requirePracticalUser,canAccessTeacherAssignment } from "@/lib/server/practical-auth";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request){
 try{const user=await requirePracticalUser(request),url=new URL(request.url),sessionId=url.searchParams.get("sessionId")||"",fileId=url.searchParams.get("fileId")||"";
 if(!ObjectId.isValid(sessionId)||!ObjectId.isValid(fileId))return NextResponse.json({error:"Invalid evidence reference"},{status:400});
 const db=await practicalDb(),session=await db.collection("practical_sessions").findOne({_id:new ObjectId(sessionId)});
 if(!session)return NextResponse.json({error:"Not found"},{status:404});
 if(session.studentUid!==user.uid){
  if(!isTeacher(user,request))return NextResponse.json({error:"Not found"},{status:404});
  const task=await db.collection("practical_tasks").findOne({_id:session.taskId});
  if(!task||!canAccessTeacherAssignment(user,String(task.trade||""),String(task.level||"")))return NextResponse.json({error:"Not found"},{status:404});
 }
 const bucket=await recordingsBucket(),files=await bucket.find({_id:new ObjectId(fileId),"metadata.sessionId":sessionId,"metadata.kind":"evidence"}).toArray();
 if(!files.length)return NextResponse.json({error:"Evidence not found"},{status:404});
 const file=files[0],stream=bucket.openDownloadStream(file._id);
 const safeFilename=String(file.filename||"evidence").replace(/"/g,"_").replaceAll(String.fromCharCode(10),"_").replaceAll(String.fromCharCode(13),"_");
 return new Response(Readable.toWeb(stream) as ReadableStream,{headers:{"Content-Type":String(file.metadata?.contentType||"application/octet-stream"),"Content-Disposition":`attachment; filename="${safeFilename}"`,"Cache-Control":"private, no-store"}});
 }catch(e){const message=e instanceof Error?e.message:"Evidence unavailable";return NextResponse.json({error:message},{status:message==="AUTH_REQUIRED"?401:500});}
}
