"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

type TradeOption={id:string;name:string};
type Question={question:string;type:string;options:string[];answer:string;explanation:string;marks:number};
type Draft={_id?:string;title:string;topic:string;className:string;classLabel?:string;level:string;questions:Question[];practicalTasks?:{title:string;instructions:string;expectedEvidence:string;rubric:string;marks:number}[];status:string;submissionDeadline?:string;rules?:string[]};
type Message={role:"teacher"|"ai";text:string;draft?:Draft;artifact?:{filename:string;content:string;mimeType?:string}};
type Chat={chatId:string;title:string;messages?:{role:string;parts?:{text:string}[]}[];updatedAt?:string;className?:string;level?:string};
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
export default function TeacherQuestionsPage(){
 const [name,setName]=useState("Teacher"),[classes,setClasses]=useState<string[]>([]),[levels,setLevels]=useState<string[]>([]),[options,setOptions]=useState<TradeOption[]>([]);
 const [className,setClassName]=useState(""),[level,setLevel]=useState(""),[deadline,setDeadline]=useState(""),[rules,setRules]=useState("Submit your own work.\nFollow the instructions carefully.\nSubmit before the deadline.");
 const [chatId,setChatId]=useState(newId()),[messages,setMessages]=useState<Message[]>([]),[chats,setChats]=useState<Chat[]>([]),[assessments,setAssessments]=useState<Draft[]>([]);
 const [input,setInput]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[draft,setDraft]=useState<Draft|null>(null),[draftIds,setDraftIds]=useState<string[]>([]),[sidebarOpen,setSidebarOpen]=useState(true),[files,setFiles]=useState<File[]>([]);
 const displayClass=(id:string)=>options.find(o=>o.id===id)?.name||id;
 const welcome=useMemo(()=> "Hi "+name.split(" ")[0]+", what's on your mind today? I can help you plan lessons, explain topics, prepare assessments and review your questions. Just tell me what you need.",[name]);
 async function load(){
  const staff=await fetch("/api/staff",{credentials:"include",cache:"no-store"});const sd=await staff.json();if(!staff.ok)throw new Error(sd.error||"Unable to load teacher profile");
  const teacher=sd.teacher||{};setName(teacher.fullName||teacher.name||teacher.email?.split("@")[0]||"Teacher");
  const opts:TradeOption[]=teacher.classOptions||sd.classOptions||[];const assigned:string[]=teacher.classes||teacher.tradeIds||sd.classes||[];const lev:string[]=teacher.levels||sd.levels||[];
  setOptions(opts);setClasses(assigned);setLevels(lev);setClassName(v=>v||assigned[0]||"");setLevel(v=>v||lev[0]||"");
  const [q,ch]=await Promise.all([fetch("/api/teacher-questions",{credentials:"include",cache:"no-store"}),fetch("/api/teacher-questions?view=chats",{credentials:"include",cache:"no-store"})]);
  const qd=await q.json();if(q.ok){setAssessments((qd.questions||[]).filter((x:any)=>x.status==="published").slice(0,30));}
  const cd=await ch.json();if(ch.ok){setChats(cd.chats||[]);}
 }
 useEffect(()=>{load().catch(e=>setError(e.message));},[]);
 function startNewChat(){setChatId(newId());setMessages([{role:"ai",text:welcome}]);setDraft(null);setDraftIds([]);setError("");setFiles([]);}
 useEffect(()=>{if(!messages.length&&name!=="Teacher")setMessages([{role:"ai",text:welcome}]);},[name,welcome,messages.length]);
 function openChat(chat:Chat){setChatId(chat.chatId);setDraft(null);setDraftIds([]);setMessages((chat.messages||[]).map(m=>({role:m.role==="model"?"ai":"teacher",text:m.parts?.[0]?.text||""})));setClassName(chat.className||classes[0]||"");setLevel(chat.level||levels[0]||"");}
 async function persistChat(next:Message[]){
  if(!next.length||!className||!level)return;
  await fetch("/api/teacher-questions",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"save-chat",chatId,className,level,title:next.find(m=>m.role==="teacher")?.text||"New chat",messages:next.map(m=>({role:m.role,text:m.text}))})});
  const saved:Chat={chatId,title:next.find(m=>m.role==="teacher")?.text?.slice(0,70)||"New chat",updatedAt:new Date().toISOString(),className,level,messages:next.map(m=>({role:m.role==="ai"?"model":"user",parts:[{text:m.text}]}))};
  setChats(old=>[saved,...old.filter(c=>c.chatId!==chatId)].slice(0,40));
 }
 async function send(){
  const prompt=input.trim()||(files.length?"Please read and review the attached file(s).":"");if(!prompt||busy)return;
  
   const teacherMessage:Message={role:"teacher",text:prompt+(files.length?"\n\nAttached: "+files.map(f=>f.name).join(", "):"")};const history=[...messages,teacherMessage];setMessages(history);setInput("");setBusy(true);setError("");
  try{
   const wantsAssessment=/\b(create|generate|prepare|build|make|draft)\b/i.test(prompt)&&/\b(assessment|exam|quiz|test|questions|question paper)\b/i.test(prompt);
   if(wantsAssessment){
    const countMatch=prompt.match(/\b(\d{1,2})\s*(?:questions|items)\b/i);const count=Math.max(1,Math.min(40,Number(countMatch?.[1]||10)));
    let topic=prompt.replace(/\b(please\s*)?(create|generate|prepare|build|make|draft)\b/ig,"").replace(/\b(\d{1,2})\s*(questions|items)\b/ig,"").replace(/\b(an?|the)\s*(assessment|exam|quiz|test|question paper)\b/ig,"").replace(/\b(for my|for)\s+(class|students)\b/ig,"").replace(/[,.!?]+$/,"").trim();
    if(!topic||topic.length<3)topic=prompt;
    const r=await fetch("/api/teacher-questions",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"generate",className,level,topic,count,title:topic,targetClasses:[className],questionTypes:["multiple_choice","open_ended"],includePractical:/\bpractical\b/i.test(prompt)})});
    const d=await r.json();if(!r.ok)throw new Error(d.error||"Assessment generation failed");
    setDraft(d.draft);setDraftIds((d.drafts||[d.draft]).map((x:Draft)=>String(x._id)).filter(Boolean));
    const reply:Message={role:"ai",text:"I've prepared your assessment for "+displayClass(className)+" · "+level+". Please review every question, answer and explanation below. When you're satisfied, set the deadline and rules, then use Publish assessment. You can ask me to revise the draft before publishing."};
    const next=[...history,reply];setMessages(next);await persistChat(next);
   }else{
    const attachments=await Promise.all(files.map(async file=>{
     const ext=file.name.toLowerCase().split(".").pop()||"";
     if(["txt","md","csv","json","html","xml","js","jsx","ts","tsx","py","sql","css","yml","yaml"].includes(ext)) return {name:file.name,text:(await file.text()).slice(0,50000)};
     const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||"").split(",")[1]||"");reader.onerror=()=>reject(new Error("Could not read "+file.name));reader.readAsDataURL(file);});
     return {name:file.name,base64:data};
    }));
    const createFile=/\b(create|make|prepare|generate|write|edit|revise|update|convert)\b/i.test(prompt)&&/\b(file|document|template|report|letter|lesson plan|worksheet)\b/i.test(prompt);
    const r=await fetch("/api/teacher-questions",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"chat",chatId,className,level,message:prompt,title:prompt.slice(0,80),history:messages.map(m=>({role:m.role==="ai"?"model":"user",text:m.text})),attachments,createFile,fileName:prompt.slice(0,50)})});
    const d=await r.json();if(!r.ok)throw new Error(d.error||"AI chat failed");
    const next=[...history,{role:"ai" as const,text:d.reply||"I'm here to help. What would you like to work on?",artifact:d.artifact||undefined}];setMessages(next);setFiles([]);await persistChat(next);
   }
  }catch(e){setError(e instanceof Error?e.message:"Something went wrong.");setMessages(old=>[...old,{role:"ai",text:"I couldn't complete that request. Please try again or rephrase it."}]);}
  finally{setBusy(false);}
 }
 async function publish(){
  if(!draft?._id)return;if(!deadline){setError("Set a submission deadline before publishing.");return;}
  if(new Date(deadline).getTime()<=Date.now()){setError("The submission deadline must be in the future.");return;}
  setBusy(true);setError("");
  try{
   const r=await fetch("/api/teacher-questions",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publish",ids:draftIds.length?draftIds:[draft._id],className,level,submissionDeadline:new Date(deadline).toISOString(),rules})});
   const d=await r.json();if(!r.ok)throw new Error(d.error||"Publish failed");
   setDraft({...draft,status:"published",submissionDeadline:new Date(deadline).toISOString(),rules:rules.split("\n").filter(Boolean)});
   const next=[...messages,{role:"ai" as const,text:"Your assessment has been published successfully to "+displayClass(className)+" · "+level+". The submission deadline and rules have been applied. What would you like to do next?"}];setMessages(next);await persistChat(next);setAssessments(old=>[{...draft,status:"published"},...old.filter(x=>x._id!==draft._id)].slice(0,30));
  }catch(e){setError(e instanceof Error?e.message:"Publish failed.");}finally{setBusy(false);}
 }
 return <main className="flex h-[100dvh] min-h-[620px] overflow-hidden bg-[#141416] text-[#EAEAE6]">
  <aside className={(sidebarOpen?"flex":"hidden")+" w-72 shrink-0 flex-col border-r border-[#2E2E34] bg-[#1C1C1F] p-3 text-white md:flex"}>
   <button onClick={startNewChat} className="mb-4 flex items-center gap-2 rounded-lg border border-white/20 px-3 py-3 text-left text-sm hover:bg-white/10">＋ New chat</button>
   <div className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">Recent chats</div>
   <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">{chats.map(c=><button key={c.chatId} onClick={()=>openChat(c)} className={"w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10 "+(c.chatId===chatId?"bg-white/10":"")}>{c.title||"Teacher chat"}</button>)}{!chats.length&&<p className="px-3 py-2 text-xs text-zinc-400">Your conversations will appear here.</p>}</div>
   <div className="mt-4 border-t border-white/10 pt-3"><div className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">Recent assessments</div><div className="max-h-48 space-y-1 overflow-y-auto">{assessments.map((a,i)=><button key={a._id||i} onClick={()=>{setDraft(a);setClassName(a.className);setLevel(a.level);}} className="w-full truncate rounded-lg px-3 py-2 text-left text-xs text-[#EAEAE6] hover:bg-white/10">{a.title}</button>)}{!assessments.length&&<p className="px-3 py-2 text-xs text-zinc-400">No assessments yet.</p>}</div></div>
   <div className="mt-3 rounded-lg bg-white/10 p-3"><div className="text-sm font-semibold">{name}</div><div className="text-xs text-zinc-400">Teacher account</div></div>
  </aside>
  <section className="flex min-w-0 flex-1 flex-col">
   <header className="flex h-14 shrink-0 items-center justify-between border-b border-[#303037] bg-[#19191d] px-4"><div className="flex items-center gap-3"><button className="rounded-md px-2 py-1 hover:bg-[#303036] md:hidden" onClick={()=>setSidebarOpen(v=>!v)}>☰</button><Link href="/teacher" className="text-sm text-zinc-400 hover:text-white">← Dashboard</Link><span className="text-sm font-semibold">Teacher AI</span></div><div className="flex items-center gap-2 text-xs text-zinc-400"><span className="h-2 w-2 rounded-full bg-emerald-500"></span> Gemini assistant</div></header>
   <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#111114]">
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-8 sm:px-6">
     {messages.length===1&&messages[0].role==="ai"&&<div className="my-auto py-10 text-center"><div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#3b3b43] bg-[#1C1C1F] text-2xl text-white shadow-lg shadow-black/20">✦</div><h1 className="mb-3 text-2xl font-semibold tracking-tight text-zinc-100 sm:text-3xl">Hi {name.split(" ")[0]}, what's on your mind today?</h1><p className="mx-auto max-w-xl text-sm leading-6 text-zinc-400">Chat naturally with your teaching assistant, or ask it to create an assessment for one of your assigned classes.</p><div className="mt-6 flex flex-wrap justify-center gap-2"><button onClick={()=>setInput("Create a 10-question assessment about ")} className="rounded-full border border-[#41414a] bg-[#1C1C1F] px-4 py-2 text-sm text-zinc-200 transition hover:border-[#777783] hover:bg-[#2b2b32]">Create an assessment</button><button onClick={()=>setInput("Help me plan a lesson about ")} className="rounded-full border border-gray-300 bg-white px-4 py-2 text-sm hover:bg-[#303036]">Plan a lesson</button><button onClick={()=>setInput("Explain ")} className="rounded-full border border-gray-300 bg-white px-4 py-2 text-sm hover:bg-[#303036]">Explain a topic</button></div></div>}
     <div className="space-y-6">{messages.map((m,i)=><article key={i} className={m.role==="teacher"?"ml-auto max-w-[85%] rounded-3xl border border-[#41414a] bg-[#242429] px-5 py-3 text-sm leading-6 text-zinc-100 shadow-sm":"mr-auto flex max-w-[90%] gap-3 text-sm leading-7 text-zinc-200"}>{m.role==="ai"&&<span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#41414a] bg-[#25252b] text-white">✦</span>}<div className="min-w-0"><div className="whitespace-pre-wrap">{m.text}</div>{m.artifact&&<button onClick={()=>{const blob=new Blob([m.artifact!.content],{type:m.artifact!.mimeType||"text/markdown;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=m.artifact!.filename;a.click();URL.revokeObjectURL(url);}} className="mt-3 rounded-lg border border-[#555] bg-[#29292e] px-3 py-2 text-xs font-semibold text-white">↓ Download {m.artifact.filename}</button>}</div></article>)}</div>
     {draft&&<section className="mt-6 space-y-4 rounded-2xl border border-[#34343a] bg-[#1C1C1F] p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Assessment draft · {displayClass(draft.className)} · {draft.level}</div><h2 className="mt-1 text-xl font-semibold">{draft.title}</h2></div><span className={"rounded-full px-3 py-1 text-xs "+(draft.status==="published"?"bg-emerald-100 text-emerald-800":"bg-amber-100 text-amber-800")}>{draft.status}</span></div>
      <div className="space-y-3">{draft.questions.map((q,i)=><article key={i} className="rounded-xl border border-[#3a3a42] p-4"><div className="flex justify-between gap-3"><b>{i+1}. {q.question}</b><span className="shrink-0 text-xs text-zinc-400">{q.marks} marks</span></div>{q.options?.map((o,k)=><p key={k} className="mt-1 text-sm text-zinc-300">{String.fromCharCode(65+k)}. {o}</p>)}<details className="mt-3 text-sm"><summary className="cursor-pointer font-medium text-emerald-700">Show answer and explanation</summary><p className="mt-2"><b>Answer:</b> {q.answer}</p><p className="text-zinc-300">{q.explanation}</p></details></article>)}</div>
      {(draft.practicalTasks||[]).map((task,i)=><article key={i} className="rounded-xl border border-violet-200 bg-violet-50 p-4"><b>Practical task: {task.title}</b><p className="mt-2 whitespace-pre-wrap text-sm">{task.instructions}</p><p className="mt-2 text-sm">Evidence: {task.expectedEvidence}</p><p className="mt-2 whitespace-pre-wrap text-sm">Marking rubric: {task.rubric}</p></article>)}
      {draft.status!=="published"&&<div className="space-y-3 border-t border-[#3a3a42] pt-4"><h3 className="font-semibold">Publish assessment</h3><div className="grid gap-3 md:grid-cols-2"><label className="text-sm">Assigned class<select value={className} onChange={e=>setClassName(e.target.value)} className="mt-1 w-full rounded-lg border border-[#44444c] bg-[#242429] p-3 text-zinc-100">{classes.map(id=><option key={id} value={id}>{displayClass(id)}</option>)}</select></label><label className="text-sm">Level<select value={level} onChange={e=>setLevel(e.target.value)} className="mt-1 w-full rounded-lg border border-[#44444c] bg-[#242429] p-3 text-zinc-100">{levels.map(x=><option key={x}>{x}</option>)}</select></label><label className="text-sm md:col-span-2">Submission deadline<input type="datetime-local" value={deadline} onChange={e=>setDeadline(e.target.value)} className="mt-1 w-full rounded-lg border border-[#44444c] bg-[#242429] p-3 text-zinc-100"/></label><label className="text-sm md:col-span-2">Assessment rules (one per line)<textarea rows={4} value={rules} onChange={e=>setRules(e.target.value)} className="mt-1 w-full rounded-lg border border-[#44444c] bg-[#242429] p-3 text-zinc-100"/></label></div><button disabled={busy} onClick={publish} className="rounded-xl bg-[#202123] px-5 py-3 font-semibold text-white disabled:opacity-50">{busy?"Publishing…":"Publish assessment"}</button></div>}
     </section>}
     {error&&<p role="alert" className="mt-4 rounded-xl border border-red-900 bg-red-950/40 p-3 text-sm text-red-200">{error}</p>}
    </div>
    <div className="sticky bottom-0 border-t border-[#333339] bg-[#141416] p-4"><div className="mx-auto max-w-4xl"><div className="mb-2 flex flex-wrap gap-2"><select value={className} onChange={e=>setClassName(e.target.value)} className="rounded-lg border border-[#44444c] bg-[#242429] px-3 py-2 text-zinc-100 text-xs">{classes.map(id=><option key={id} value={id}>{displayClass(id)}</option>)}</select><select value={level} onChange={e=>setLevel(e.target.value)} className="rounded-lg border border-[#44444c] bg-[#242429] px-3 py-2 text-zinc-100 text-xs">{levels.map(x=><option key={x}>{x}</option>)}</select></div><div className="rounded-2xl border border-[#2E2E34] bg-[#1c1c1f] p-2 shadow-[0_12px_40px_rgba(0,0,0,0.28)]"><form onSubmit={e=>{e.preventDefault();send();}} className="flex items-end gap-2"><textarea rows={1} value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}}} placeholder="Message your teaching assistant…" className="max-h-40 min-h-10 flex-1 resize-y bg-transparent px-3 py-2 text-sm text-white outline-none placeholder:text-zinc-500"/><button type="button" onClick={()=>document.getElementById("teacher-ai-files")?.click()} className="rounded-xl border border-[#4b4b52] px-3 py-2 text-sm text-zinc-200">＋ File</button><button type="submit" disabled={busy||(!input.trim()&&!files.length)} className="rounded-xl bg-[#e5e5e5] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40">{busy?"…":"Send"}</button></form><input id="teacher-ai-files" type="file" multiple accept=".pdf,.xlsx,.xlsm,.txt,.md,.csv,.json,.html,.xml,.js,.jsx,.ts,.tsx,.py,.sql,.css,.yml,.yaml" className="hidden" onChange={e=>setFiles(Array.from(e.target.files||[]).slice(0,5))}/>{files.length>0&&<div className="mt-2 flex flex-wrap gap-2">{files.map((file,i)=><span key={i} className="rounded-lg bg-[#303036] px-2 py-1 text-xs text-zinc-200">{file.name}<button type="button" className="ml-2 text-red-300" onClick={()=>setFiles(old=>old.filter((_,j)=>j!==i))}>×</button></span>)}</div>}</div><p className="mt-2 text-center text-[11px] text-zinc-400">AI-generated assessments must be reviewed by the teacher before publishing.</p></div></div>
   </div>
  </section>
 </main>;
}
