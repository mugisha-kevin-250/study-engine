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
 return <main className="min-h-screen bg-[#f5f8ff] px-4 py-6 text-slate-900 sm:px-6"><div className="mx-auto max-w-6xl space-y-5"><Link href="/teacher/" style={{backgroundColor:"#123b73",color:"#ffffff",borderColor:"#123b73"}} className="!inline-flex items-center gap-2 rounded-xl border-2 !border-[#123b73] !bg-[#123b73] px-4 py-2.5 text-sm font-extrabold !text-white shadow-md transition-colors hover:!border-[#08264d] hover:!bg-[#08264d] hover:!text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 focus-visible:ring-offset-2"><ArrowLeft size={17} aria-hidden="true"/><span>Back to dashboard</span></Link>{loading?<AppLoader label="Loading your class..." fullScreen/>:error?<p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-semibold text-rose-700">{error}</p>:<TeacherClassRoster teacher={teacher || {}} />}</div></main>;
}
