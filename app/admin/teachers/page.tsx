"use client";
import { useEffect, useState } from "react";
import { getAuth } from "firebase/auth";
import Link from "next/link";

type Teacher = { uid:string; email:string; fullName:string; classes:string[]; levels:string[]; status:string };
async function headers() {
  const auth=getAuth(); await auth.authStateReady();
  const token=await auth.currentUser?.getIdToken();
  if(!token) throw new Error("Sign in as the administrator first.");
  return { Authorization:"Bearer "+token, "Content-Type":"application/json" };
}
export default function TeacherManagementPage(){
 const [teachers,setTeachers]=useState<Teacher[]>([]);
 const [fullName,setFullName]=useState(""); const [email,setEmail]=useState(""); const [uid,setUid]=useState("");
 const [classes,setClasses]=useState(""); const [levels,setLevels]=useState("Level 3, Level 4, Level 5");
 const [message,setMessage]=useState(""); const [busy,setBusy]=useState(false);
 async function load(){const h=await headers();const r=await fetch("/api/staff",{headers:h,cache:"no-store"});const d=await r.json();if(!r.ok)throw new Error(d.error||"Unable to load teachers");setTeachers(d.teachers||[]);}
 useEffect(()=>{load().catch(e=>setMessage(e.message));},[]);
 async function add(){setBusy(true);setMessage("");try{const h=await headers();const r=await fetch("/api/staff",{method:"POST",headers:h,body:JSON.stringify({fullName,email,uid,classes:classes.split(",").map(x=>x.trim()).filter(Boolean),levels:levels.split(",").map(x=>x.trim()).filter(Boolean)})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Unable to save teacher");setMessage("Teacher assigned successfully. Ensure this email already has a Firebase sign-in account.");setFullName("");setEmail("");setUid("");setClasses("");await load();}catch(e){setMessage(e instanceof Error?e.message:"Unable to save teacher");}finally{setBusy(false);}}
 async function toggle(t:Teacher){const h=await headers();const r=await fetch("/api/staff",{method:"PATCH",headers:h,body:JSON.stringify({email:t.email,status:t.status==="active"?"suspended":"active"})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Update failed");await load();}
 return <main className="min-h-screen bg-[#0c1018] text-white p-5 md:p-10"><div className="mx-auto max-w-5xl space-y-6"><Link href="/admin" className="text-sm text-cyan-300">← Admin dashboard</Link><header><h1 className="text-3xl font-bold">Teacher management</h1><p className="mt-2 text-slate-400">Create staff access and restrict each teacher to assigned classes and levels.</p></header><section className="grid gap-3 rounded-2xl border border-white/10 bg-white/5 p-5 md:grid-cols-2"><label className="text-sm">Teacher full name<input className="mt-1 w-full rounded-lg bg-black/30 p-3" value={fullName} onChange={e=>setFullName(e.target.value)}/></label><label className="text-sm">Firebase account email<input className="mt-1 w-full rounded-lg bg-black/30 p-3" value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="text-sm">Firebase UID<input className="mt-1 w-full rounded-lg bg-black/30 p-3" value={uid} onChange={e=>setUid(e.target.value)}/></label><label className="text-sm">Assigned classes / trades (comma separated)<input className="mt-1 w-full rounded-lg bg-black/30 p-3" value={classes} onChange={e=>setClasses(e.target.value)} placeholder="Software Development, Accounting"/></label><label className="text-sm md:col-span-2">Assigned levels (comma separated)<input className="mt-1 w-full rounded-lg bg-black/30 p-3" value={levels} onChange={e=>setLevels(e.target.value)}/></label><button disabled={busy} onClick={add} className="rounded-xl bg-cyan-400 px-5 py-3 font-bold text-slate-950 disabled:opacity-50">{busy?"Saving…":"Add / update teacher"}</button>{message&&<p className="self-center text-sm text-amber-200">{message}</p>}</section><section className="space-y-3"><h2 className="text-xl font-semibold">Teachers</h2>{teachers.map(t=><article key={t.uid} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-4"><div><b>{t.fullName}</b><p className="text-sm text-slate-400">{t.email} · {t.classes.join(", ")} · {t.levels.join(", ")}</p></div><button onClick={()=>toggle(t).catch(e=>setMessage(e.message))} className="rounded-lg border border-white/20 px-3 py-2 text-sm">{t.status==="active"?"Suspend":"Reactivate"}</button></article>)}{!teachers.length&&<p className="text-slate-400">No teachers added yet.</p>}</section></div></main>;
}
