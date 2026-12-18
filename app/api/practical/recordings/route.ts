import { NextResponse } from "next/server";
import { Readable } from "node:stream";
import { practicalDb,recordingsBucket,ObjectId } from "@/lib/server/practical-db";
import { isTeacher,requirePracticalUser,canAccessTeacherAssignment } from "@/lib/server/practical-auth";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request){
 try{const user=await requirePracticalUser(request),sessionId=new URL(request.url).searchParams.get("sessionId")||"";
 if(!ObjectId.isValid(sessionId))return NextResponse.json({error:"Invalid session"},{status:400});
 const db=await practicalDb(),session=await db.collection("practical_sessions").findOne({_id:new ObjectId(sessionId)});
 if(!session)return NextResponse.json({error:"Not found"},{status:404});
 if(session.studentUid!==user.uid){
  if(!isTeacher(user,request))return NextResponse.json({error:"Not found"},{status:404});
  const task=await db.collection("practical_tasks").findOne({_id:session.taskId});
  if(!task||!canAccessTeacherAssignment(user,String(task.trade||""),String(task.level||"")))return NextResponse.json({error:"Not found"},{status:404});
 }
 const bucket=await recordingsBucket(),cursor=bucket.find({"metadata.sessionId":sessionId,"metadata.kind":"recording"}).sort({uploadDate:1});
 async function* chunks(){for await(const f of cursor)for await(const part of bucket.openDownloadStream(f._id))yield part as Buffer;}
 return new Response(Readable.toWeb(Readable.from(chunks())) as ReadableStream,{headers:{"Content-Type":"video/webm","Cache-Control":"private, no-store","Content-Disposition":`inline; filename="practical-${sessionId}.webm"`}});
 }catch(e){const message=e instanceof Error?e.message:"Recording unavailable";return NextResponse.json({error:message},{status:message==="AUTH_REQUIRED"?401:500});}
}
