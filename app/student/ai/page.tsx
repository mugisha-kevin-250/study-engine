"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles, Send, ShieldCheck, ArrowLeft } from "lucide-react";

type Message = { role: "student" | "ai"; text: string; providers?: string[]; collaborative?: boolean };
export default function StudentAIPage({ embedded = false }: { embedded?: boolean }) {
  const [enabled,setEnabled]=useState<boolean|null>(null);
  const [classLabel,setClassLabel]=useState("");
  const [level,setLevel]=useState("");
  const [messages,setMessages]=useState<Message[]>([]);
  const [input,setInput]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function refresh(){try{const r=await fetch("/api/student-ai",{credentials:"include",cache:"no-store"});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not check AI access.");setEnabled(Boolean(d.enabled));setClassLabel(d.className||"");setLevel(d.level||"");}catch(e){setError(e instanceof Error?e.message:"Unable to load Student AI.");}}
  useEffect(()=>{void refresh();const id=window.setInterval(()=>void refresh(),15000);return()=>window.clearInterval(id);},[]);
  async function send(){const message=input.trim();if(!message||busy)return;setMessages(old=>[...old,{role:"student",text:message}]);setInput("");setBusy(true);setError("");try{const r=await fetch("/api/student-ai",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"chat",message})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Student AI could not answer.");setMessages(old=>[...old,{role:"ai",text:d.answer||"I could not prepare an answer.",providers:d.providers||[],collaborative:Boolean(d.collaborative)}]);}catch(e){setError(e instanceof Error?e.message:"AI request failed.");}finally{setBusy(false);}}
  return <main className={embedded ? "w-full px-1 py-2 text-white" : "min-h-screen bg-[#0c1018] px-4 py-6 text-white sm:px-8"}><div className={"mx-auto flex w-full max-w-4xl flex-col gap-5 " + (embedded ? "min-h-[65vh]" : "min-h-[85vh]")}>
    {!embedded && <Link href="/" className="inline-flex items-center gap-2 text-sm text-cyan-300"><ArrowLeft size={16}/> Student portal</Link>}
    <header className="rounded-3xl border border-cyan-400/20 bg-gradient-to-br from-slate-900 to-[#142a3b] p-6"><div className="flex items-center gap-3"><div className="rounded-2xl bg-cyan-400/15 p-3 text-cyan-300"><Sparkles size={26}/></div><div><h1 className="text-2xl font-black">Student Engine AI</h1><p className="text-sm text-slate-300">Collaborative learning and research assistant</p></div></div><p className="mt-4 text-sm text-slate-300">{classLabel} · {level}</p></header>
    {enabled===null?<p className="rounded-2xl bg-white/5 p-5 text-slate-300">Checking class access…</p>:!enabled?<section className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-6"><ShieldCheck className="mb-3 text-amber-300"/><h2 className="text-lg font-bold">Student AI is turned off</h2><p className="mt-2 text-sm text-slate-300">Your class teacher controls when Student Engine AI is available. Please check again later.</p></section>:<>
    <section className="flex-1 space-y-4 rounded-3xl border border-white/10 bg-white/[0.03] p-4 sm:p-6">{messages.length===0&&<div className="py-12 text-center"><Sparkles className="mx-auto mb-3 text-cyan-300" size={32}/><h2 className="text-xl font-bold">What would you like to research?</h2><p className="mt-2 text-sm text-slate-400">Ask questions, explore a topic or request step-by-step explanations.</p></div>}{messages.map((m,i)=><article key={i} className={"max-w-[95%] whitespace-pre-wrap rounded-2xl p-4 "+(m.role==="student"?"ml-auto bg-cyan-500/15":"mr-auto border border-white/10 bg-slate-900")}><p className="mb-2 text-xs font-bold uppercase tracking-wider text-cyan-300">{m.role==="student"?"You":"Student Engine AI"}</p><p className="text-sm leading-7">{m.text}</p>{m.role==="ai"&&<p className="mt-3 text-[11px] text-slate-400">{m.collaborative?"Collaborative review by: ":"AI provider: "}{(m.providers||[]).join(" · ")}</p>}</article>)}{busy&&<p className="text-sm text-cyan-200">The AI team is researching and comparing responses…</p>}</section>
    <form onSubmit={e=>{e.preventDefault();void send();}} className="flex gap-2 rounded-2xl border border-white/10 bg-slate-900 p-2"><textarea value={input} onChange={e=>setInput(e.target.value)} rows={2} maxLength={5000} placeholder="Ask Student Engine AI…" className="min-w-0 flex-1 resize-none bg-transparent p-3 text-sm outline-none" /><button disabled={busy||!input.trim()} className="self-end rounded-xl bg-cyan-400 p-3 font-bold text-slate-950 disabled:opacity-40"><Send size={18}/></button></form></>}
    {error&&<p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
    <p className="text-xs text-slate-500">Use AI to support your learning. Always verify important information and submit your own original work.</p>
  </div></main>;
}
