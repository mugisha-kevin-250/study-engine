"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, BookOpen, ChevronDown, Download, GraduationCap, Mail, RefreshCw, Search, Users } from "lucide-react";

type Assignment = { id:string; tradeId:string; level:string; responsibilities?:string[] };
type StudentMark = { id:string; title:string; courseCode?:string; courseTitle?:string; type:string; score:number; maxScore:number; percentage:number; date?:string };
type Student = { uid:string; fullName:string; email:string; tradeId:string; tradeName:string; level:string; status?:string; suspensionReason?:string; unfocusedCount?:number; totalEarned:number; totalPossible:number; percentage:number|null; rank?:number|null; classSize?:number; items:StudentMark[]; courseResults?:Array<{courseCode:string;courseTitle:string;earned:number;possible:number;percentage:number|null;items:StudentMark[]}> };
type TeacherData = { fullName?:string; name?:string; email?:string; assignments?:Assignment[]; classOptions?:Array<{id:string;name:string}> };
type ClassGroup = { tradeId:string; tradeName:string; level:string; students:Student[] };

export default function TeacherClassesPage() {
  const [teacher,setTeacher]=useState<TeacherData|null>(null);
  const [students,setStudents]=useState<Student[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [search,setSearch]=useState("");
  const [expanded,setExpanded]=useState<string|null>(null);
  const [refreshedAt,setRefreshedAt]=useState("");
  const [statusBusyUid,setStatusBusyUid]=useState<string|null>(null);
  const [statusMessage,setStatusMessage]=useState("");

  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const [staffResponse,resultsResponse]=await Promise.all([
        fetch("/api/staff",{credentials:"include",cache:"no-store"}),
        fetch("/api/academic-results",{credentials:"include",cache:"no-store"})
      ]);
      const [staffData,resultsData]=await Promise.all([staffResponse.json(),resultsResponse.json()]);
      if(!staffResponse.ok)throw new Error(staffData.error||"Your teacher profile could not be loaded. Please sign in again.");
      if(!resultsResponse.ok)throw new Error(resultsData.error||"Class marks could not be loaded.");
      if(!staffData.teacher)throw new Error("No teacher profile was found for this account.");
      setTeacher(staffData.teacher);
      setStudents(Array.isArray(resultsData.students)?resultsData.students:[]);
      setRefreshedAt(new Date().toLocaleString());
    }catch(e){setError(e instanceof Error?e.message:"Unable to load your classes.");}
    finally{setLoading(false);}
  },[]);

  useEffect(()=>{void load();},[load]);

  const groups=useMemo<ClassGroup[]>(()=>{
    if(!teacher)return [];
    const assignments=Array.isArray(teacher.assignments)?teacher.assignments:[];
    const classNames=new Map((teacher.classOptions||[]).map(c=>[String(c.id),c.name]));
    const keys=new Map<string,{tradeId:string;level:string}>();
    assignments.forEach(a=>{if(a.tradeId&&a.level)keys.set(a.tradeId+"|"+a.level,{tradeId:a.tradeId,level:a.level});});
    return [...keys.values()].map(({tradeId,level})=>({
      tradeId,level,tradeName:classNames.get(tradeId)||tradeId,
      students:students.filter(s=>String(s.tradeId)===tradeId&&String(s.level)===level)
        .filter(s=>!search.trim()||(s.fullName+" "+s.email).toLowerCase().includes(search.toLowerCase()))
        .sort((a,b)=>(a.fullName||"").localeCompare(b.fullName||""))
    })).sort((a,b)=>(a.tradeName+" "+a.level).localeCompare(b.tradeName+" "+b.level));
  },[teacher,students,search]);

  const changeStudentSuspension=async(student:Student)=>{
    const currentlySuspended=student.status==="rejected"&&Boolean(student.suspensionReason);
    let reason=student.suspensionReason||"";
    if(!currentlySuspended){const entered=window.prompt("Reason for suspending this student:","Suspended by class teacher.");if(entered===null)return;reason=entered.trim();if(!reason){setStatusMessage("Enter a reason before suspending the student.");return;}}
    else if(!window.confirm("Restore this student's access to the assigned class?"))return;
    setStatusBusyUid(student.uid);setStatusMessage("");
    try{
      const response=await fetch("/api/students",{method:"PATCH",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({uid:student.uid,status:currentlySuspended?"approved":"rejected",suspensionReason:currentlySuspended?"":reason})});
      const data=await response.json();if(!response.ok)throw new Error(data.error||"Unable to update student access.");
      setStudents(current=>current.map(item=>item.uid===student.uid?{...item,status:currentlySuspended?"approved":"rejected",suspensionReason:currentlySuspended?"":reason,unfocusedCount:currentlySuspended?0:item.unfocusedCount}:item));
      setStatusMessage(currentlySuspended?student.fullName+" has been restored.":student.fullName+" has been suspended.");
    }catch(error){setStatusMessage(error instanceof Error?error.message:"Unable to update student access.");}
    finally{setStatusBusyUid(null);}
  };

  const totalStudents=new Set(groups.flatMap(g=>g.students.map(s=>s.uid))).size;
  const average=useMemo(()=>{
    const marked=groups.flatMap(g=>g.students).filter(s=>s.percentage!==null);
    return marked.length?marked.reduce((n,s)=>n+Number(s.percentage||0),0)/marked.length:null;
  },[groups]);

  const downloadClassResults=()=>{
    const headers=["Student Name","Email","Trade / Class","Level","Average Mark (%)","Total Earned","Total Possible","Recorded Marks","Assessment Details"];
    const escapeCsv=(value:unknown)=>'"'+String(value??"").replace(/"/g,'""')+'"';
    const exportRows=groups.flatMap(group=>group.students.map(student=>[
      student.fullName||"",student.email||"",group.tradeName,group.level,
      student.percentage===null?"":Number(student.percentage).toFixed(1),
      Number(student.totalEarned||0).toFixed(1),Number(student.totalPossible||0).toFixed(1),
      student.items?.length||0,
      (student.items||[]).map(item=>item.title+": "+item.score+"/"+item.maxScore+" ("+Number(item.percentage||0).toFixed(1)+"%)").join("; ")
    ]));
    const csv="\\uFEFF"+[headers,...exportRows].map(row=>row.map(escapeCsv).join(",")).join("\\r\\n");
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8;"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;
    link.download="study-engine-class-results-"+new Date().toISOString().slice(0,10)+".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="mb-3 text-sm font-bold text-blue-700">Class performance · Teacher workspace</div>
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Explore your classes</h1>
          <p className="mt-1 text-sm text-slate-600">Students, assessment marks and academic progress in the classes assigned to you.</p>
          {teacher&&<p className="mt-2 text-xs font-semibold text-slate-500">{teacher.fullName||teacher.name||"Teacher"} · {teacher.email||""}</p>}
        </div>
        <button onClick={()=>void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold shadow-sm hover:bg-slate-100 disabled:opacity-60"><RefreshCw size={16} className={loading?"animate-spin":""}/> Refresh</button>
      </header>

      {error&&<div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800">{error}</div>}

      <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center gap-2 text-sm font-semibold text-slate-500"><BookOpen size={17}/> Assigned classes</div><p className="mt-2 text-3xl font-black">{groups.length}</p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center gap-2 text-sm font-semibold text-slate-500"><Users size={17}/> Students in your classes</div><p className="mt-2 text-3xl font-black">{totalStudents}</p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center gap-2 text-sm font-semibold text-slate-500"><GraduationCap size={17}/> Average recorded marks</div><p className="mt-2 text-3xl font-black">{average===null?"—":average.toFixed(1)+"%"}</p></div>
      </section>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search students by name or email…" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"/></div>
        <div className="flex flex-wrap items-center gap-2">
          {refreshedAt&&<span className="text-xs text-slate-500">Updated {refreshedAt}</span>}
          <button type="button" onClick={downloadClassResults} disabled={loading||totalStudents===0} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"><Download size={16}/>Download class results (CSV)</button>
        </div>
      </div>

      {loading?<div className="flex min-h-48 items-center justify-center gap-3 text-sm font-semibold text-slate-600"><RefreshCw className="animate-spin text-blue-700"/>Loading your assigned classes and student records…</div>
      :groups.length===0?<div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center"><BookOpen className="mx-auto mb-3 text-slate-400" size={32}/><h2 className="font-bold">No classes assigned</h2><p className="mt-1 text-sm text-slate-500">Ask the administrator to assign classes and levels to your teacher account.</p></div>
      :<div className="space-y-5">{groups.map(group=><section key={group.tradeId+"|"+group.level} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-blue-50/70 px-5 py-4"><div><h2 className="text-lg font-extrabold">{group.tradeName}</h2><p className="text-sm text-slate-600">{group.level}</p></div><span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-blue-800">{group.students.length} students</span></div>
        {group.students.length===0?<p className="p-5 text-sm text-slate-500">No students are currently registered in this class and level.</p>
        :<div className="divide-y divide-slate-100">{group.students.map(student=><div key={student.uid} className="p-4 sm:px-5">
          <button onClick={()=>setExpanded(v=>v===student.uid?null:student.uid)} className="flex w-full flex-wrap items-center justify-between gap-3 text-left">
            <div className="min-w-0"><p className="truncate font-bold">{student.fullName||"Student"}</p><p className="mt-1 flex items-center gap-1.5 truncate text-xs text-slate-500"><Mail size={13}/>{student.email||"No email recorded"}</p><p className="mt-1 text-xs text-slate-500">{student.items?.length||0} recorded marks · {student.courseResults?.length||0} courses</p></div>
            <div className="flex items-center gap-4"><div className="text-right"><p className="text-lg font-black">{student.percentage===null?"—":student.percentage.toFixed(1)+"%"}</p><p className="text-[11px] text-slate-500">{student.totalEarned.toFixed(1)} / {student.totalPossible.toFixed(1)} points</p></div><ChevronDown size={18} className={"text-slate-500 transition-transform "+(expanded===student.uid?"rotate-180":"")}/></div>
          </button>
          {expanded===student.uid&&<div className="mt-4 rounded-xl bg-slate-50 p-4"><div className="mb-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-3"><p><b>Student ID:</b> {student.uid}</p><p><b>Class:</b> {student.tradeName} · {student.level}</p><p><b>Class rank:</b> {student.rank?student.rank+" / "+(student.classSize||group.students.length):"Not ranked yet"}</p></div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3"><div><p className="text-xs font-bold text-slate-700">Account access: <span className={student.status==="rejected"&&student.suspensionReason?"text-rose-700":"text-emerald-700"}>{student.status==="rejected"&&student.suspensionReason?"Suspended":student.status||"Active"}</span></p>{student.suspensionReason&&<p className="mt-1 text-xs text-slate-500">Reason: {student.suspensionReason}</p>}</div><button disabled={statusBusyUid===student.uid} onClick={()=>void changeStudentSuspension(student)} className={"rounded-lg px-3 py-2 text-xs font-bold text-white disabled:opacity-50 "+(student.status==="rejected"&&student.suspensionReason?"bg-emerald-700 hover:bg-emerald-800":"bg-rose-700 hover:bg-rose-800")}>{statusBusyUid===student.uid?"Saving…":student.status==="rejected"&&student.suspensionReason?"Restore student access":"Suspend student"}</button></div>
            {statusMessage&&<p role="status" className="mb-3 text-xs font-semibold text-blue-800">{statusMessage}</p>}
            {!student.items?.length?<p className="text-sm text-slate-500">No graded assessments have been recorded for this student yet.</p>
            :<div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500"><th className="py-2 pr-3">Assessment</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Course</th><th className="py-2 pr-3 text-right">Mark</th><th className="py-2 text-right">Percent</th></tr></thead><tbody>{student.items.map(item=><tr key={item.id} className="border-b border-slate-200/70 last:border-0"><td className="py-2 pr-3 font-semibold">{item.title}</td><td className="py-2 pr-3 text-slate-600">{item.type}</td><td className="py-2 pr-3 text-slate-600">{item.courseTitle||item.courseCode||"—"}</td><td className="py-2 pr-3 text-right tabular-nums">{item.score} / {item.maxScore}</td><td className="py-2 text-right font-bold tabular-nums">{item.percentage.toFixed(1)}%</td></tr>)}</tbody></table></div>}
          </div>}
        </div>)}</div>}
      </section>)}</div>}
    </div>
  </div>;
}
