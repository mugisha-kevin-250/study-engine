"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import AppLoader from "@/components/common/AppLoader";
import TeacherClassRoster from "@/components/teacher/TeacherClassRoster";
type Teacher = { classes?: string[]; tradeIds?: string[]; levels?: string[]; courseOptions?: { tradeId?: string; level?: string }[] };
export default function ExploreClassPage(){
 const [teacher,setTeacher]=useState<Teacher|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{let active=true;fetch("/api/staff",{credentials:"include",cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok||!d.teacher)throw new Error(d.error||"Unable to load teacher profile.");if(active)setTeacher(d.teacher);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Unable to load teacher profile.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
 return <main className="min-h-screen bg-[#f5f8ff] px-4 py-6 text-slate-900 sm:px-6"><div className="mx-auto max-w-6xl space-y-5"><Link href="/teacher/" className="inline-flex items-center gap-2 rounded-xl border border-blue-700 bg-blue-700 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200"><ArrowLeft size={17}/>Back to dashboard</Link>{loading?<AppLoader label="Loading your class..." fullScreen/>:error?<p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-semibold text-rose-700">{error}</p>:<TeacherClassRoster teacher={teacher || {}} />}</div></main>;
}
