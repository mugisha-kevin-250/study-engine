"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

type TradeOption={id:string;name:string};
type Question={question:string;type:string;options:string[];answer:string;explanation:string;marks:number};
type Draft={_id?:string;title:string;topic:string;className:string;classLabel?:string;level:string;questions:Question[];practicalTasks?:{title:string;instructions:string;expectedEvidence:string;rubric:string;marks:number}[];status:string;submissionDeadline?:string;rules?:string[]};
type Message={role:"teacher"|"ai";text:string;draft?:Draft;artifact?:{filename:string;content:string;mimeType?:string}};
type Chat={chatId:string;title:string;messages?:{role:string;parts?:{text:string}[]}[];updatedAt?:string;className?:string;level?:string};
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
async function readApiJson(response:Response){const raw=await response.text();try{return raw?JSON.parse(raw):{};}catch{throw new Error(`The server returned an unexpected response (HTTP ${response.status}). Please refresh and try again. ${raw.slice(0,160).replace(/\\s+/g," ")}`);}}
export default function TeacherQuestionsPage(){
 const [name,setName]=useState("Teacher"),[classes,setClasses]=useState<string[]>([]),[levels,setLevels]=useState<string[]>([]),[options,setOptions]=useState<TradeOption[]>([]);
 const [className,setClassName]=useState(""),[level,setLevel]=useState(""),[deadline,setDeadline]=useState(""),[rules,setRules]=useState("Submit your own work.\nFollow the instructions carefully.\nSubmit before the deadline.");
 const [chatId,setChatId]=useState(newId()),[messages,setMessages]=useState<Message[]>([]),[chats,setChats]=useState<Chat[]>([]),[assessments,setAssessments]=useState<Draft[]>([]);
 const [input,setInput]=useState(""),[busy,setBusy]=useState(false),[thinking,setThinking]=useState(false),[error,setError]=useState(""),[draft,setDraft]=useState<Draft|null>(null),[draftIds,setDraftIds]=useState<string[]>([]),[sidebarOpen,setSidebarOpen]=useState(false),[files,setFiles]=useState<File[]>([]);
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
  
   const teacherMessage:Message={role:"teacher",text:prompt+(files.length?"\n\nAttached: "+files.map(f=>f.name).join(", "):"")};const history=[...messages,teacherMessage];setMessages(history);setInput("");setBusy(true);setThinking(true);setError("");
  try{
   const wantsAssessment=/\b(create|generate|prepare|build|make|draft)\b/i.test(prompt)&&/\b(assessment|assesment|assement|assesment|exam|quiz|test|questions|question paper)\b/i.test(prompt);
   if(wantsAssessment){
    const countMatch=prompt.match(/\b(\d{1,2})\s*(?:questions|items)\b/i);const count=Math.max(1,Math.min(40,Number(countMatch?.[1]||10)));
    let topic=prompt.replace(/\b(please\s*)?(create|generate|prepare|build|make|draft)\b/ig,"").replace(/\b(\d{1,2})\s*(questions|items)\b/ig,"").replace(/\b(an?|the)\s*(assessment|assesment|assement|exam|quiz|test|question paper)\b/ig,"").replace(/\b(for my|for)\s+(class|students)\b/ig,"").replace(/[,.!?]+$/,"").trim();
    if(!topic||topic.length<3)topic=prompt;
    const practicalOnly=/\bpractical\b/i.test(prompt)&&!/\b(with|including|plus)\s+(written|multiple.choice|theory)\b/i.test(prompt);
    const publishRequested=/\b(publish|post|release|make it visible)\b/i.test(prompt);
    const r=await fetch("/api/teacher-questions",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"generate",className,level,topic,count,title:topic,targetClasses:[className],questionTypes:["multiple_choice","open_ended"],includePractical:/\bpractical\b/i.test(prompt),practicalOnly})});
    const d=await readApiJson(r);if(!r.ok)throw new Error(d.error||"Assessment generation failed");
    const generatedDraft=d.draft;
    const generatedIds=(d.drafts||[generatedDraft]).map((x:Draft)=>String(x._id)).filter(Boolean);
    if(!generatedDraft?._id||!generatedIds.length)throw new Error("The AI did not save the assessment draft. Please try again.");
    setDraft(generatedDraft);setDraftIds(generatedIds);
    let published=false;
    if(publishRequested){
     const pr=await fetch("/api/teacher-questions",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publish",ids:generatedIds,className,level,submissionDeadline:deadline&&new Date(deadline).getTime()>Date.now()?new Date(deadline).toISOString():null,rules})});
     const pd=await readApiJson(pr);if(!pr.ok)throw new Error(pd.error||"The draft was generated, but publishing failed. Open the draft and publish it after checking the class and level.");
     published=true;
    }
    const readyDraft={...generatedDraft,status:published?"published":"draft"};
    setDraft(readyDraft);setDraftIds(generatedIds);
    const reply:Message={role:"ai",text:published?(practicalOnly?"I've created and published the practical assessment for ":"I've created and published the assessment for ")+displayClass(className)+" · "+level+". It is now available to the selected class.":(practicalOnly?"I've prepared a practical-only assessment for ":"I've prepared your assessment for ")+displayClass(className)+" · "+level+". Review the task instructions and marking criteria below. You can ask me to revise it, or tell me to publish it when you're ready."};
    const next=[...history,reply];setMessages(next);await persistChat(next);
    if(published)setAssessments(old=>[{...readyDraft},...old.filter(x=>x._id!==readyDraft._id)].slice(0,30));
   }else{
    const attachments=await Promise.all(files.map(async file=>{
     const ext=file.name.toLowerCase().split(".").pop()||"";
     if(["txt","md","csv","json","html","xml","js","jsx","ts","tsx","py","sql","css","yml","yaml"].includes(ext)) return {name:file.name,text:(await file.text()).slice(0,50000)};
     const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||"").split(",")[1]||"");reader.onerror=()=>reject(new Error("Could not read "+file.name));reader.readAsDataURL(file);});
     return {name:file.name,base64:data};
    }));
    const createFile=/\b(create|make|prepare|generate|write|edit|revise|update|convert)\b/i.test(prompt)&&/\b(file|document|template|report|letter|lesson plan|worksheet)\b/i.test(prompt);
    const r=await fetch("/api/teacher-questions",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"chat",chatId,className,level,message:prompt,title:prompt.slice(0,80),history:messages.map(m=>({role:m.role==="ai"?"model":"user",text:m.text})),attachments,createFile,fileName:prompt.slice(0,50)})});
    const d=await readApiJson(r);if(!r.ok)throw new Error(d.error||"AI chat failed");
    const next=[...history,{role:"ai" as const,text:d.reply||"I'm here to help. What would you like to work on?",artifact:d.artifact||undefined}];setMessages(next);setFiles([]);
   }
  }catch(e){setError(e instanceof Error?e.message:"Something went wrong.");setMessages(old=>[...old,{role:"ai",text:"I couldn't complete that request. Please try again or rephrase it."}]);}
  finally{setThinking(false);setBusy(false);}
 }
 async function publish(){
  if(!draft?._id)return;if(deadline&&new Date(deadline).getTime()<=Date.now()){setError("The submission deadline must be in the future.");return;}
  setBusy(true);setError("");
  try{
   const r=await fetch("/api/teacher-questions",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publish",ids:draftIds.length?draftIds:[draft._id],className,level,submissionDeadline:deadline?new Date(deadline).toISOString():null,rules})});
   const d=await readApiJson(r);if(!r.ok)throw new Error(d.error||"Publish failed");
   setDraft({...draft,status:"published",submissionDeadline:new Date(deadline).toISOString(),rules:rules.split("\n").filter(Boolean)});
   const next=[...messages,{role:"ai" as const,text:"Your assessment has been published successfully to "+displayClass(className)+" · "+level+". The submission deadline and rules have been applied. What would you like to do next?"}];setMessages(next);await persistChat(next);setAssessments(old=>[{...draft,status:"published"},...old.filter(x=>x._id!==draft._id)].slice(0,30));
  }catch(e){setError(e instanceof Error?e.message:"Publish failed.");}finally{setBusy(false);}
 }
 return <main className="min-h-[100dvh] bg-[#141416] px-3 py-3 text-slate-800 sm:px-6 sm:py-5"><div className="mx-auto flex h-[calc(100dvh-1.5rem)] min-h-[620px] max-w-[1500px] overflow-hidden rounded-[28px] border border-slate-200 bg-[#1C1C1F] shadow-2xl sm:h-[calc(100dvh-2.5rem)]">
  <aside className={(sidebarOpen?"flex":"hidden")+" w-[280px] shrink-0 flex-col border-r border-slate-200 bg-white p-3 text-slate-800 md:flex"}>
   <button type="button" onClick={()=>window.dispatchEvent(new CustomEvent("study_engine_teacher_navigate",{detail:{cycle:"results"}}))} className="mb-3 rounded-xl border border-blue-700 bg-blue-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:border-blue-800 hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2">Academic Results & Reports</button>
   <button onClick={startNewChat} className="mb-6 flex items-center gap-3 rounded-xl border border-[#3A3A3F] bg-slate-50 px-4 py-3 text-left text-sm font-semibold text-slate-900 transition hover:bg-[#29292D]">＋ New chat</button>
   <div className="mb-3 px-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#85858D]">Recent chats</div>
   <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">{chats.map(c=><button key={c.chatId} onClick={()=>openChat(c)} className={"w-full truncate rounded-lg px-3 py-2.5 text-left text-[13px] leading-5 text-[#D1D1D6] transition hover:bg-[#2A2A2E] "+(c.chatId===chatId?"bg-[#303036] text-white":"")}>{c.title||"Teacher chat"}</button>)}{!chats.length&&<p className="px-3 py-2 text-xs text-slate-500">Your conversations will appear here.</p>}</div>
   <div className="mt-4 border-t border-[#303036] pt-4"><div className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Recent assessments</div><div className="max-h-48 space-y-1 overflow-y-auto">{assessments.map((a,i)=><button key={a._id||i} onClick={()=>{setDraft(a);setClassName(a.className);setLevel(a.level);}} className="w-full truncate rounded-lg px-3 py-2 text-left text-xs text-slate-800 hover:bg-slate-50/10">{a.title}</button>)}{!assessments.length&&<p className="px-3 py-2 text-xs text-slate-500">No assessments yet.</p>}</div></div>
   <div className="mt-3 rounded-xl border border-[#303036] bg-slate-50 p-3"><div className="text-sm font-semibold">{name}</div><div className="text-xs text-slate-500">Teacher account</div></div>
  </aside>
  <section className="flex min-w-0 flex-1 flex-col bg-[#212124]">
   <header className="flex min-h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-[#1C1C1F] px-5 py-3 sm:px-7"><div className="flex items-center gap-3"><button className="rounded-md px-2 py-1 hover:bg-[#303036] md:hidden" onClick={()=>setSidebarOpen(v=>!v)}>☰</button><span className="text-sm text-slate-500">Teacher workspace</span><span className="text-sm font-semibold">Teacher AI</span><button type="button" onClick={()=>window.dispatchEvent(new CustomEvent("study_engine_teacher_navigate",{detail:{cycle:"results"}}))} className="rounded-full border border-blue-500 bg-blue-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-sm transition-colors hover:border-blue-400 hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#1C1C1F]">Academic results</button></div><div className="flex items-center gap-2 text-xs text-slate-500"><span className="h-2 w-2 rounded-full bg-emerald-500"></span> Gemini assistant</div></header>
   <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#212124] px-3 sm:px-6">
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-1 py-6 sm:px-4 sm:py-8">
     {messages.length===1&&messages[0].role==="ai"&&<div className="my-auto rounded-[26px] border border-[#EAEAE6] bg-[#1C1C1F] px-6 py-12 text-center text-slate-800 shadow-sm sm:px-12"><div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#141416] text-2xl text-slate-800">✦</div><h1 className="mb-3 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Hi {name.split(" ")[0]}, what's on your mind today?</h1><p className="mx-auto max-w-xl text-sm leading-6 text-slate-500">Chat naturally with your teaching assistant, or ask it to create an assessment for one of your assigned classes.</p><div className="mt-6 flex flex-wrap justify-center gap-2"><button onClick={()=>setInput("Create a 10-question assessment about ")} className="rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50">Create an assessment</button><button onClick={()=>setInput("Help me plan a lesson about ")} className="rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50">Plan a lesson</button><button onClick={()=>setInput("Explain ")} className="rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">Explain a topic</button></div></div>}
     <div className="space-y-7 bg-transparent px-1 py-2 sm:px-2 sm:py-4">{(messages.length===1&&messages[0].role==="ai"?[]:messages).map((m,i)=><article key={i} className={m.role==="teacher"?"ml-auto max-w-[85%] rounded-2xl border border-slate-200 bg-[#1C1C1F] px-5 py-3 text-sm leading-6 text-slate-800 shadow-sm":"mr-auto flex max-w-[90%] gap-3 text-sm leading-7 text-slate-800"}>{m.role==="ai"&&<span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#41414a] bg-blue-50 text-white">✦</span>}<div className="min-w-0"><div className="whitespace-pre-wrap">{m.text}</div>{m.artifact&&<button onClick={()=>{const blob=new Blob([m.artifact!.content],{type:m.artifact!.mimeType||"text/markdown;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=m.artifact!.filename;a.click();URL.revokeObjectURL(url);}} className="mt-3 rounded-lg border border-[#555] bg-slate-100 px-3 py-2 text-xs font-semibold text-white">↓ Download {m.artifact.filename}</button>}</div></article>)}</div>
     {thinking&&<article aria-live="polite" aria-label="Teacher AI is thinking" className="mr-auto flex max-w-[90%] items-start gap-3 text-sm text-slate-800"><span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#41414a] bg-blue-50 text-white">✦</span><div className="rounded-2xl border border-slate-200 bg-slate-100 px-4 py-3"><div className="mb-2 text-xs font-medium text-[#B8B8C2]">Thinking</div><div className="flex items-center gap-1.5"><span className="h-2 w-2 animate-bounce rounded-full bg-[#EAEAE6]" style={{animationDelay:"0ms"}}/><span className="h-2 w-2 animate-bounce rounded-full bg-[#EAEAE6]" style={{animationDelay:"150ms"}}/><span className="h-2 w-2 animate-bounce rounded-full bg-[#EAEAE6]" style={{animationDelay:"300ms"}}/></div></div></article>}
     {draft&&<section className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-[#1C1C1F] p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Assessment draft · {displayClass(draft.className)} · {draft.level}</div><h2 className="mt-1 text-xl font-semibold">{draft.title}</h2></div><span className={"rounded-full px-3 py-1 text-xs "+(draft.status==="published"?"bg-emerald-100 text-emerald-800":"bg-amber-100 text-amber-800")}>{draft.status}</span></div>
      <div className="space-y-3">{draft.questions.map((q,i)=><article key={i} className="rounded-xl border border-slate-200 p-4"><div className="flex justify-between gap-3"><b>{i+1}. {q.question}</b><span className="shrink-0 text-xs text-slate-500">{q.marks} marks</span></div>{q.options?.map((o,k)=><p key={k} className="mt-1 text-sm text-slate-600">{String.fromCharCode(65+k)}. {o}</p>)}<details className="mt-3 text-sm"><summary className="cursor-pointer font-medium text-slate-800">Show answer and explanation</summary><p className="mt-2"><b>Answer:</b> {q.answer}</p><p className="text-slate-600">{q.explanation}</p></details></article>)}</div>
      {(draft.practicalTasks||[]).map((task,i)=><article key={i} className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-slate-800"><b>Practical task: {task.title}</b><p className="mt-2 whitespace-pre-wrap text-sm">{task.instructions}</p><p className="mt-2 text-sm">Evidence: {task.expectedEvidence}</p><p className="mt-2 whitespace-pre-wrap text-sm">Marking rubric: {task.rubric}</p></article>)}
      {draft.status!=="published"&&<div className="space-y-3 border-t border-slate-200 pt-4"><h3 className="font-semibold">Publish assessment</h3><div className="grid gap-3 md:grid-cols-2"><label className="text-sm">Assigned class<select value={className} onChange={e=>setClassName(e.target.value)} className="mt-1 w-full rounded-lg border border-[#44444c] bg-slate-50 p-3 text-zinc-100">{classes.map(id=><option key={id} value={id}>{displayClass(id)}</option>)}</select></label><label className="text-sm">Level<select value={level} onChange={e=>setLevel(e.target.value)} className="mt-1 w-full rounded-lg border border-[#44444c] bg-slate-50 p-3 text-zinc-100">{levels.map(x=><option key={x}>{x}</option>)}</select></label><label className="text-sm md:col-span-2">Submission deadline<input type="datetime-local" value={deadline} onChange={e=>setDeadline(e.target.value)} className="mt-1 w-full rounded-lg border border-[#44444c] bg-slate-50 p-3 text-zinc-100"/></label><label className="text-sm md:col-span-2">Assessment rules (one per line)<textarea rows={4} value={rules} onChange={e=>setRules(e.target.value)} className="mt-1 w-full rounded-lg border border-[#44444c] bg-slate-50 p-3 text-zinc-100"/></label></div><button disabled={busy} onClick={publish} className="rounded-full border border-slate-200 bg-[#1C1C1F] px-5 py-3 font-semibold text-slate-800 disabled:opacity-50">{busy?"Publishing…":"Publish assessment"}</button></div>}
     </section>}
     {error&&<p role="alert" className="mt-4 rounded-xl border border-red-900 bg-red-950/40 p-3 text-sm text-red-800">{error}</p>}
    </div>
    <div className="sticky bottom-0 border-t border-[#303036] bg-[#212124] px-3 py-4 sm:px-6 sm:py-5"><div className="mx-auto max-w-3xl"><div className="rounded-[28px] border border-[#4A4A52] bg-[#303036] px-3 py-2.5 shadow-[0_8px_30px_rgba(0,0,0,0.28)] transition-colors focus-within:border-[#777780]"><form onSubmit={e=>{e.preventDefault();send();}} className="flex items-end gap-2"><button type="button" aria-label="Attach files" title="Attach files" onClick={()=>document.getElementById("teacher-ai-files")?.click()} className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-2xl leading-none text-[#D1D1D6] transition hover:bg-[#45454D] hover:text-white">＋</button><textarea rows={1} value={input} onChange={e=>setInput(e.target.value)} onInput={e=>{const el=e.currentTarget;el.style.height="auto";el.style.height=Math.min(el.scrollHeight,192)+"px";}} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}}} placeholder="Message Teacher AI" style={{background:"transparent",color:"#F4F4F5",border:"0",boxShadow:"none",WebkitAppearance:"none"}} className="min-h-11 max-h-48 min-w-0 flex-1 resize-none overflow-y-auto rounded-xl px-2 py-2.5 text-[16px] leading-6 outline-none ring-0 placeholder:text-[#A1A1AA] focus:outline-none focus:ring-0"/><button type="submit" aria-label="Send message" title="Send message" disabled={busy||(!input.trim()&&!files.length)} className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-xl font-semibold text-[#171719] transition hover:bg-[#E4E4E7] disabled:cursor-not-allowed disabled:bg-[#55555D] disabled:text-[#A1A1AA]">{busy?"…":"↑"}</button></form><input id="teacher-ai-files" type="file" multiple accept=".pdf,.xlsx,.xlsm,.txt,.md,.csv,.json,.html,.xml,.js,.jsx,.ts,.tsx,.py,.sql,.css,.yml,.yaml" className="hidden" onChange={e=>setFiles(Array.from(e.target.files||[]).slice(0,5))}/>{files.length>0&&<div className="flex flex-wrap gap-2 px-3 pb-2">{files.map((file,i)=><span key={i} className="rounded-lg bg-[#414149] px-2 py-1 text-xs text-[#E4E4E7]">{file.name}<button type="button" className="ml-2 text-red-300" onClick={()=>setFiles(old=>old.filter((_,j)=>j!==i))}>×</button></span>)}</div>}</div><p className="mt-2 text-center text-[11px] text-[#8B8B95]">Press Enter to send · Shift + Enter for a new line</p></div></div>
   </div>
  </section>
 </div></main>;
}
