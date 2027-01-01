"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { getAdminSession } from "@/lib/auth";
import { getAllSyllabi, getAllTrades } from "@/lib/db";
import type { UserProfile, Trade } from "@/types/auth";
import type { Syllabus } from "@/types/syllabus";

const LoadingPanel = () => <div className="flex min-h-[260px] items-center justify-center gap-3 rounded-3xl border border-blue-100 bg-white p-8 text-sm font-semibold text-slate-600"><span className="h-6 w-6 animate-spin rounded-full border-2 border-blue-700 border-t-transparent"/>Opening your workspace…</div>;
const SyllabusBuilder = dynamic(() => import("@/components/admin/SyllabusBuilder"), { ssr: false, loading: LoadingPanel });
const AssignmentManager = dynamic(() => import("@/components/admin/AssignmentManager"), { ssr: false, loading: LoadingPanel });
const ExamManager = dynamic(() => import("@/components/admin/ExamManager"), { ssr: false, loading: LoadingPanel });
const StudentProgressManager = dynamic(() => import("@/components/admin/StudentProgressManager"), { ssr: false, loading: LoadingPanel });
const GroupManager = dynamic(() => import("@/components/admin/GroupManager"), { ssr: false, loading: LoadingPanel });
const CalendarManager = dynamic(() => import("@/components/admin/CalendarManager"), { ssr: false, loading: LoadingPanel });
const SuggestionsInbox = dynamic(() => import("@/components/admin/SuggestionsInbox"), { ssr: false, loading: LoadingPanel });
const InternshipManager = dynamic(() => import("@/components/admin/InternshipManager"), { ssr: false, loading: LoadingPanel });
const TeacherClassesPage = dynamic(() => import("@/components/teacher/TeacherClasses"), { ssr: false, loading: LoadingPanel });
const TeacherQuestionsPage = dynamic(() => import("@/components/teacher/TeacherQuestions"), { ssr: false, loading: LoadingPanel });
const TeacherStudentAIPage = dynamic(() => import("@/components/teacher/TeacherStudentAI"), { ssr: false, loading: LoadingPanel });
const TeacherResultsPage = dynamic(() => import("@/components/teacher/TeacherResults"), { ssr: false, loading: LoadingPanel });
const PracticalWorkspacePage = dynamic(() => import("@/components/teacher/PracticalWorkspace"), { ssr: false, loading: LoadingPanel });

export type TeacherCycleId = "syllabus" | "assignments" | "exams" | "classes" | "progress" | "groups" | "practical" | "ai" | "student-ai" | "calendar" | "internships" | "feedback" | "results";

export default function TeacherWorkspace({ cycle }: { cycle: TeacherCycleId }) {
  const [adminUser, setAdminUser] = useState<UserProfile | null>(null);
  const [syllabi, setSyllabi] = useState<Syllabus[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);

  useEffect(() => {
    let active = true;
    setAdminUser(getAdminSession());
    Promise.all([getAllSyllabi(), getAllTrades()]).then(([nextSyllabi, nextTrades]) => {
      if (!active) return;
      setSyllabi(nextSyllabi);
      setTrades(nextTrades);
    }).catch((error) => console.warn("[teacher-workspace] Could not preload teaching data:", error));
    return () => { active = false; };
  }, []);

  switch (cycle) {
    case "syllabus": return <SyllabusBuilder onSaved={() => window.dispatchEvent(new CustomEvent("study_engine_teacher_navigate", { detail: { cycle: null } }))} />;
    case "assignments": return <AssignmentManager syllabi={syllabi} trades={trades} adminEmail={adminUser?.email} />;
    case "exams": return <ExamManager adminUser={adminUser} syllabi={syllabi} trades={trades} />;
    case "classes": return <TeacherClassesPage />;
    case "progress": return <StudentProgressManager />;
    case "groups": return <GroupManager syllabi={syllabi} trades={trades} adminEmail={adminUser?.email} adminUser={adminUser} />;
    case "practical": return <PracticalWorkspacePage />;
    case "ai": return <TeacherQuestionsPage />;
    case "student-ai": return <TeacherStudentAIPage />;
    case "results": return <TeacherResultsPage />;
    case "calendar": return <CalendarManager adminUser={adminUser} syllabi={syllabi} />;
    case "internships": return <InternshipManager adminUser={adminUser} trades={trades} />;
    case "feedback": return <SuggestionsInbox adminUser={adminUser} />;
    default: return <LoadingPanel />;
  }
}
