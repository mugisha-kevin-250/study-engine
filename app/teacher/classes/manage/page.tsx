"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import AppLoader from "@/components/common/AppLoader";
import TeacherSuspendedStudents from "@/components/teacher/TeacherSuspendedStudents";
type Teacher = { fullName?: string; name?: string; email?: string; classes?: string[]; tradeIds?: string[]; levels?: string[]; courseOptions?: { tradeId?: string; level?: string }[] };
export default function ManageClassPage() {
 const [teacher,setTeacher]=useState<Teacher|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{let active=true;fetch("/api/staff",{credentials:"include",cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok||!d.teacher)throw new Error(d.error||"Unable to load teacher profile.");if(active)setTeacher(d.teacher);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Unable to load teacher profile.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
 return <main className="min-h-screen bg-[#f5f8ff] px-4 py-6 text-slate-900 sm:px-6"><div className="mx-auto max-w-6xl space-y-6"><Link href="/teacher/" className="inline-flex items-center gap-2 rounded-xl border border-blue-700 bg-blue-700 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200"><ArrowLeft size={17}/>Back to dashboard</Link><section className="rounded-3xl border border-blue-100 bg-white p-6 shadow-sm"><div className="mb-6 flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-amber-100 text-amber-800"><ShieldCheck size={24}/></span><div><p className="text-xs font-black uppercase tracking-widest text-blue-700">Class management</p><h1 className="text-2xl font-black">Class suspensions</h1><p className="mt-1 text-sm text-slate-500">Review suspended learners and restore access in your assigned classes.</p></div></div>{loading?<AppLoader label="Loading class management..." className="py-14"/>:error?<p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-semibold text-rose-700">{error}</p>:<TeacherSuspendedStudents teacher={teacher || {}} />}</section></div></main>;
}
