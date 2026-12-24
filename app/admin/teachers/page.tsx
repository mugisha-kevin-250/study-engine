"use client";
import { useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import Link from "next/link";

type Teacher = { uid:string; email:string; fullName:string; classes:string[]; classNames?:string[]; levels:string[]; courseIds?:string[]; status:string };
type Option = { id:string; name:string };
type CourseOption = { id:string; courseCode:string; title:string; tradeId:string; level:string };
type TeacherApplication = { uid:string; fullName:string; email:string; tradeId:string; level:string; createdAt:string };
type SortMode = "trade" | "level" | "name" | "status" | "email";
async function headers() {
  if (!auth) throw new Error("Firebase authentication is unavailable. Refresh the page and sign in again.");
  await auth.authStateReady();
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("Your administrator session is not connected to Firebase. Sign out of the Admin Portal, sign in again, then reopen Teacher Management.");
  const token = await currentUser.getIdToken(true);
  return { Authorization: "Bearer " + token, "Content-Type": "application/json" };
}
export default function TeacherManagementPage(){
 const [teachers,setTeachers]=useState<Teacher[]>([]);
 const [pendingApplications,setPendingApplications]=useState<TeacherApplication[]>([]);
 const [classOptions,setClassOptions]=useState<Option[]>([]);
 const [levelOptions,setLevelOptions]=useState<string[]>([]); const [courseOptions,setCourseOptions]=useState<CourseOption[]>([]);
 const [fullName,setFullName]=useState(""); const [email,setEmail]=useState("");
 const [classes,setClasses]=useState<string[]>([]); const [levels,setLevels]=useState<string[]>([]); const [courseIds,setCourseIds]=useState<string[]>([]);
 const [message,setMessage]=useState(""); const [busy,setBusy]=useState(false); const [loading,setLoading]=useState(true);
 const [sortMode,setSortMode]=useState<SortMode>("trade");
 async function load(){
   setLoading(true);
   try {
     const h=await headers();
     const r=await fetch("/api/staff",{headers:h,credentials:"same-origin",cache:"no-store"});
     const d=await r.json();
     if(!r.ok) throw new Error(d.error||`Unable to load teachers (HTTP ${r.status}).`);
     setTeachers(d.teachers||[]);
     setPendingApplications(d.pendingApplications||[]);
     setClassOptions(d.classOptions||[]);
     setLevelOptions(d.levelOptions||[]);
     setCourseOptions(d.courseOptions||[]);
     setMessage("");
   } finally { setLoading(false); }
 }
 useEffect(()=>{load().catch(e=>setMessage(e instanceof Error?e.message:"Unable to load teacher records."));},[]);
 const sortedTeachers=useMemo(()=>[...teachers].sort((a,b)=>{
   const trades=(t:Teacher)=>(t.classNames||t.classes||[]).join(", ").toLocaleLowerCase();
   const study=(t:Teacher)=>(t.levels||[]).join(", ").toLocaleLowerCase();
   const values:Record<SortMode,(t:Teacher)=>string>={
     trade:trades,level:study,name:t=>t.fullName.toLocaleLowerCase(),
     status:t=>(t.status||"").toLocaleLowerCase(),email:t=>t.email.toLocaleLowerCase()
   };
   return values[sortMode](a).localeCompare(values[sortMode](b),undefined,{numeric:true,sensitivity:"base"});
 }),[teachers,sortMode]);
 async function add(){setBusy(true);setMessage("");try{const h=await headers();const r=await fetch("/api/staff",{method:"POST",headers:h,body:JSON.stringify({fullName,email,classes,levels,courseIds})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Unable to save teacher");setMessage("Teacher assigned successfully. They can sign in using their existing SkillTrack email and password.");setFullName("");setEmail("");setClasses([]);setLevels([]);setCourseIds([]);await load();}catch(e){setMessage(e instanceof Error?e.message:"Unable to save teacher");}finally{setBusy(false);}}
 async function decideApplication(app:TeacherApplication,decision:"approve"|"reject"){setBusy(true);setMessage("");try{const h=await headers();const r=await fetch("/api/students",{method:"PATCH",headers:h,body:JSON.stringify({action:"teacher-application",uid:app.uid,decision})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Unable to update application");setMessage(decision==="approve"?"Teacher approved and assigned to the selected trade and level.":"Teacher application rejected.");await load();}catch(e){setMessage(e instanceof Error?e.message:"Unable to update application");}finally{setBusy(false);}}
 async function toggle(t:Teacher){const h=await headers();const r=await fetch("/api/staff",{method:"PATCH",headers:h,body:JSON.stringify({email:t.email,status:t.status==="active"?"suspended":"active"})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Update failed");await load();}
 return <main className="st-teacher-management min-h-screen px-4 py-6 sm:px-6 lg:px-10"><div className="st-teacher-management-inner mx-auto max-w-6xl space-y-7">
  <Link href="/admin" className="st-teacher-back">← Admin dashboard</Link>
  <header className="st-teacher-page-heading"><span>STUDY ENGINE · ADMINISTRATION</span><h1>Teacher management</h1><p>Assign existing SkillTrack accounts to school classes, levels and published courses. Teachers sign in with their existing email and password; no Firebase teacher account or temporary password is created.</p></header>
  <section className="st-teacher-panel">
   <div className="st-teacher-section-heading"><div><span>STAFF DIRECTORY</span><h2>Assign a teacher</h2></div><p>Connect an existing account to the school catalogue.</p></div>
   <div className="grid gap-5 md:grid-cols-2">
    <label className="st-teacher-field">Teacher full name<input required value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Enter teacher's full name"/></label>
    <label className="st-teacher-field">Existing SkillTrack account email<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="teacher@school.rw"/></label>
    <label className="st-teacher-field">Assigned classes / trades<select multiple size={Math.min(7,Math.max(3,classOptions.length))} value={classes} onChange={e=>setClasses(Array.from(e.target.selectedOptions,o=>o.value))}>{classOptions.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select><small>Select one or more catalogue entries. Use Ctrl-click to select multiple entries on desktop.</small></label>
    <label className="st-teacher-field">Assigned study levels<select multiple size={Math.min(7,Math.max(3,levelOptions.length))} value={levels} onChange={e=>setLevels(Array.from(e.target.selectedOptions,o=>o.value))}>{levelOptions.map(level=><option key={level} value={level}>{level}</option>)}</select><small>Only levels already present in the school catalogue and records are offered.</small></label>
    <label className="st-teacher-field md:col-span-2">Assigned courses<select multiple size={Math.min(8,Math.max(3,courseOptions.length))} value={courseIds} onChange={e=>setCourseIds(Array.from(e.target.selectedOptions,o=>o.value))}>{courseOptions.filter(course=>!classes.length||classes.includes(course.tradeId)).filter(course=>!levels.length||levels.includes(course.level)).map(course=><option key={course.id} value={course.id}>{course.title} · {course.courseCode} · {course.level}</option>)}</select><small>Select the published courses this teacher is responsible for. Courses are filtered by the selected trade and level. A teacher can be assigned several courses.</small></label>
   </div>
   <div className="mt-5 flex flex-wrap items-center gap-3"><button disabled={busy||!fullName.trim()||!email.trim()||!classes.length||!levels.length||!courseIds.length} onClick={add} className="st-teacher-primary">{busy?"Saving…":"Add / update teacher"}</button>{message&&<p role="status" className="st-teacher-message">{message}</p>}</div>
  </section>
  <section className="st-teacher-panel">
   <div className="st-teacher-section-heading"><div><span>REVIEW QUEUE</span><h2>Pending teacher registrations</h2></div><span className="st-teacher-count">{pendingApplications.length} awaiting approval</span></div>
   {loading?<p className="st-teacher-empty">Loading teacher registrations…</p>:pendingApplications.length? <div className="space-y-3">{pendingApplications.map(app=><article key={app.uid} className="st-teacher-list-item"><div><b>{app.fullName}</b><p>{app.email} · {classOptions.find(o=>o.id===app.tradeId)?.name||app.tradeId} · {app.level}</p><small>Registered {app.createdAt?new Date(app.createdAt).toLocaleDateString():"recently"}</small></div><div className="flex gap-2"><button disabled={busy} onClick={()=>decideApplication(app,"reject")} className="st-teacher-danger">Reject</button><button disabled={busy} onClick={()=>decideApplication(app,"approve")} className="st-teacher-primary">Approve</button></div></article>)}</div>:<p className="st-teacher-empty">No teacher registrations are waiting for approval.</p>}
  </section>
  <section className="st-teacher-panel">
   <div className="st-teacher-section-heading st-teacher-directory-heading"><div><span>MANAGE STAFF</span><h2>Teachers</h2><p>{teachers.length} {teachers.length===1?"teacher":"teachers"} in the directory</p></div><label className="st-teacher-sort">Sort teachers<select value={sortMode} onChange={e=>setSortMode(e.target.value as SortMode)}><option value="trade">By trade</option><option value="level">By study level</option><option value="name">By name</option><option value="status">By status</option><option value="email">By email</option></select></label></div>
   {loading?<p className="st-teacher-empty">Loading teacher directory…</p>:sortedTeachers.length?<div className="space-y-3">{sortedTeachers.map(t=><article key={t.uid} className="st-teacher-list-item"><div><b>{t.fullName}</b><p>{t.email}</p><div className="st-teacher-tags">{(t.classNames||t.classes).map((name,i)=><span key={name+i}>{name}</span>)}{t.levels.map((level,i)=><span key={level+i}>{level}</span>)}{(t.courseIds||[]).map((id,i)=><span key={id+i}>{courseOptions.find(c=>c.id===id)?.title||id}</span>)}</div></div><div className="flex items-center gap-3"><span className={t.status==="active"?"st-teacher-status-active":"st-teacher-status-paused"}>{t.status==="active"?"Active":"Suspended"}</span><button onClick={()=>toggle(t).catch(e=>setMessage(e.message))} className="st-teacher-secondary">{t.status==="active"?"Suspend":"Reactivate"}</button></div></article>)}</div>:<p className="st-teacher-empty">No teachers added yet.</p>}
  </section>
  <footer className="st-teacher-footer">SkillTrack Rwanda <span>·</span> Study Engine</footer>
 </div></main>;
}
