"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { UserProfile } from "@/types/auth";
import { Syllabus } from "@/types/syllabus";
import { ExamAttempt } from "@/types/exam";
import { AssignmentSubmission } from "@/types/assignment";
import { 
  getStudentGroupEvaluations, 
  getStudentExamAttempts, 
  getStudentSubmissions,
  getSubtopicProgressAsync,
  subscribeToStudentSubmissions
} from "@/lib/db";
import { 
  Award, 
  FileQuestion, 
  Layers, 
  CheckCircle2, 
  TrendingUp, 
  Sparkles, 
  BookOpen, 
  GraduationCap,
  ChevronRight,
  FileText,
  Printer,
  X
} from "lucide-react";

interface StudentAcademicStandingProps {
  currentUser: UserProfile;
  syllabi: Syllabus[];
  onTabChange?: (tab: "courses" | "assignments" | "groups" | "exams") => void;
}

export default function StudentAcademicStanding({
  currentUser,
  syllabi,
  onTabChange
}: StudentAcademicStandingProps) {
  // Helper to read initial values synchronously from local cache so the dashboard renders instantly
  const [presentationAvg, setPresentationAvg] = useState<number | null>(() => {
    if (typeof window === "undefined" || !currentUser?.uid) return null;
    try {
      const raw = localStorage.getItem("syllabus_group_evaluations_v1");
      if (raw) {
        const evals = JSON.parse(raw);
        const myScores = evals
          .map((e: any) => e.members?.[currentUser.uid]?.finalScore)
          .filter((s: any): s is number => typeof s === "number");
        if (myScores.length > 0) {
          const sum = myScores.reduce((a: number, b: number) => a + b, 0);
          return Math.round((sum / myScores.length) * 10) / 10;
        }
      }
    } catch (e) {}
    return null;
  });

  const [examAvg, setExamAvg] = useState<number | null>(() => {
    if (typeof window === "undefined" || !currentUser?.uid) return null;
    try {
      const raw = localStorage.getItem("syllabus_exam_attempts_v1");
      if (raw) {
        const attempts = JSON.parse(raw);
        const userAttempts = attempts.filter((a: any) => a.studentUid === currentUser.uid && (a.status === "graded" || a.status === "submitted"));
        if (userAttempts.length > 0) {
          const sum = userAttempts.reduce((acc: number, b: any) => acc + (b.percentage || 0), 0);
          return Math.round((sum / userAttempts.length) * 10) / 10;
        }
      }
    } catch (e) {}
    return null;
  });

  const [completedSubtopicsCount, setCompletedSubtopicsCount] = useState<number>(() => {
    if (typeof window === "undefined" || !currentUser?.uid) return 0;
    try {
      const raw = localStorage.getItem(`syllabus_progress_${currentUser.uid}`);
      if (raw) {
        const map = JSON.parse(raw);
        return Object.values(map).filter(Boolean).length;
      }
    } catch (e) {}
    return 0;
  });

  const [totalSubtopicsCount, setTotalSubtopicsCount] = useState<number>(() => {
    const relevant = syllabi.filter(s => !s.level || s.level === currentUser.level);
    let total = 0;
    relevant.forEach(s => {
      s.learningOutcomes?.forEach(lo => {
        lo.indicativeContents?.forEach(ic => {
          ic.topics?.forEach(top => {
            total += top.subtopics?.length || 0;
          });
        });
      });
    });
    return total;
  });

  const [submissionCount, setSubmissionCount] = useState<number>(() => {
    if (typeof window === "undefined" || !currentUser?.uid) return 0;
    try {
      const raw = localStorage.getItem("syllabus_platform_submissions_v1") || localStorage.getItem("syllabus_submissions_v1");
      if (raw) {
        const subs = JSON.parse(raw);
        return subs.filter((s: any) => s.studentUid === currentUser.uid || s.submittedByUid === currentUser.uid).length;
      }
    } catch (e) {}
    return 0;
  });

  const [assignmentAvg, setAssignmentAvg] = useState<number | null>(() => {
    if (typeof window === "undefined" || !currentUser?.uid) return null;
    try {
      const raw = localStorage.getItem("syllabus_platform_submissions_v1") || localStorage.getItem("syllabus_submissions_v1");
      if (raw) {
        const subs: AssignmentSubmission[] = JSON.parse(raw);
        const myGraded = subs.filter(
          (s) => s.studentUid === currentUser.uid && s.status === "graded" && typeof s.score === "number"
        );
        if (myGraded.length > 0) {
          const sumPct = myGraded.reduce((acc, s) => {
            const max = s.maxScore || 100;
            return acc + (max > 0 ? (s.score! / max) * 100 : 0);
          }, 0);
          return Math.round((sumPct / myGraded.length) * 10) / 10;
        }
      }
    } catch (e) {}
    return null;
  });

  const [gradedAssignmentCount, setGradedAssignmentCount] = useState<number>(0);
  const [myExamAttempts, setMyExamAttempts] = useState<ExamAttempt[]>([]);
  const [mySubmissions, setMySubmissions] = useState<AssignmentSubmission[]>([]);

  const [showReportCard, setShowReportCard] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const applyStudentSubs = (subsList: AssignmentSubmission[]) => {
      if (!isMounted) return;
      setMySubmissions(subsList);
      setSubmissionCount(subsList.length);
      const graded = subsList.filter((s) => s.status === "graded" && typeof s.score === "number");
      setGradedAssignmentCount(graded.length);
      if (graded.length > 0) {
        const sumPct = graded.reduce((acc, s) => {
          const max = s.maxScore || 100;
          return acc + (max > 0 ? (s.score! / max) * 100 : 0);
        }, 0);
        setAssignmentAvg(Math.round((sumPct / graded.length) * 10) / 10);
      } else {
        setAssignmentAvg(null);
      }
    };

    const unsubSubs = subscribeToStudentSubmissions(currentUser?.uid || "", (mine) => {
      if (isMounted) {
        applyStudentSubs(mine);
      }
    });

    async function loadStats() {
      if (!currentUser?.uid) return;
      try {
        // Compute total subtopics for level
        const relevantSyllabi = syllabi.filter(
          (s) => !s.level || s.level === currentUser.level
        );
        let totalSub = 0;
        relevantSyllabi.forEach((s) => {
          s.learningOutcomes?.forEach((lo) => {
            lo.indicativeContents?.forEach((ic) => {
              ic.topics?.forEach((top) => {
                totalSub += top.subtopics?.length || 0;
              });
            });
          });
        });
        if (isMounted) setTotalSubtopicsCount(totalSub);

        // Fetch live stats in parallel without blocking one another
        const [evalsRes, attemptsRes, progRes, subsRes] = await Promise.allSettled([
          getStudentGroupEvaluations(currentUser.uid),
          getStudentExamAttempts(currentUser.uid),
          getSubtopicProgressAsync(currentUser.uid),
          getStudentSubmissions(currentUser.uid)
        ]);

        if (!isMounted) return;

        // 1. Evaluations
        if (evalsRes.status === "fulfilled" && evalsRes.value.length > 0) {
          const myScores = evalsRes.value
            .map((e) => e.members?.[currentUser.uid]?.finalScore)
            .filter((s): s is number => typeof s === "number");
          if (myScores.length > 0) {
            const sum = myScores.reduce((a, b) => a + b, 0);
            setPresentationAvg(Math.round((sum / myScores.length) * 10) / 10);
          }
        }

        // 2. Exam attempts
        if (attemptsRes.status === "fulfilled" && attemptsRes.value.length > 0) {
          const completedAttempts = attemptsRes.value.filter((a: ExamAttempt) => a.status === "graded" || a.status === "submitted");
          setMyExamAttempts(completedAttempts);
          if (completedAttempts.length > 0) {
            const sum = completedAttempts.reduce((acc: number, b: ExamAttempt) => acc + (b.percentage || 0), 0);
            setExamAvg(Math.round((sum / completedAttempts.length) * 10) / 10);
          }
        }

        // 3. Subtopics progress
        if (progRes.status === "fulfilled") {
          const completed = Object.values(progRes.value).filter(Boolean).length;
          setCompletedSubtopicsCount(completed);
        }

        // 4. Submissions
        if (subsRes.status === "fulfilled") {
          applyStudentSubs(subsRes.value);
        }
      } catch (err) {
        console.error("Error loading academic standing:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadStats();

    return () => {
      isMounted = false;
      unsubSubs();
    };
  }, [currentUser?.uid, syllabi]);

  // Subject-by-Subject Marks Breakdown (combining Exams & Assignments by courseCode)
  const subjectMarksBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        courseCode: string;
        courseTitle: string;
        examScores: number[];
        assignmentScores: { title: string; score: number; maxScore: number; pct: number }[];
      }
    >();

    const ensureCourse = (codeRaw?: string, titleRaw?: string) => {
      const code = (codeRaw || "General").trim() || "General";
      if (!map.has(code)) {
        const syl = syllabi.find((s) => s.courseCode === code);
        map.set(code, {
          courseCode: code,
          courseTitle: syl?.title || titleRaw || code,
          examScores: [],
          assignmentScores: []
        });
      }
      return map.get(code)!;
    };

    myExamAttempts.forEach((att) => {
      const entry = ensureCourse(att.courseCode, att.examTitle);
      if (typeof att.percentage === "number") {
        entry.examScores.push(att.percentage);
      }
    });

    mySubmissions.forEach((sub) => {
      if (sub.status === "graded" && typeof sub.score === "number") {
        const entry = ensureCourse(sub.courseCode, sub.courseTitle);
        const max = sub.maxScore || 100;
        const pct = max > 0 ? Math.round((sub.score / max) * 100) : 0;
        entry.assignmentScores.push({
          title: sub.submissionTitle || "Assignment",
          score: sub.score,
          maxScore: max,
          pct
        });
      }
    });

    return Array.from(map.values());
  }, [myExamAttempts, mySubmissions, syllabi]);

  // Weighted Academic Grade
  const progressPercent = totalSubtopicsCount > 0 
    ? Math.min(100, Math.round((completedSubtopicsCount / totalSubtopicsCount) * 100)) 
    : 0;

  // Compute composite score
  const validWeights: { score: number; weight: number }[] = [];
  if (examAvg !== null) validWeights.push({ score: examAvg, weight: 0.35 });
  if (assignmentAvg !== null) validWeights.push({ score: assignmentAvg, weight: 0.25 });
  if (presentationAvg !== null) validWeights.push({ score: presentationAvg, weight: 0.25 });
  if (progressPercent > 0) validWeights.push({ score: progressPercent, weight: 0.15 });

  let cumulativeGrade: number | null = null;
  if (validWeights.length > 0) {
    const totalWeight = validWeights.reduce((acc, v) => acc + v.weight, 0);
    const weightedSum = validWeights.reduce((acc, v) => acc + (v.score * v.weight), 0);
    cumulativeGrade = Math.round((weightedSum / totalWeight) * 10) / 10;
  }

  // Academic standing label
  const getStandingBadge = (score: number | null) => {
    if (score === null) return { label: "Orientation Phase", color: "bg-slate-500/20 text-slate-300 border-slate-500/30" };
    if (score >= 85) return { label: "First Class / High Distinction", color: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40" };
    if (score >= 75) return { label: "Distinction Standing", color: "bg-teal-500/20 text-teal-300 border-teal-500/40" };
    if (score >= 60) return { label: "Good Academic Standing", color: "bg-[#EAEAE6]/20 text-[#EAEAE6] border-[#EAEAE6]/40" };
    if (score >= 50) return { label: "Satisfactory Pass", color: "bg-amber-500/20 text-amber-300 border-amber-500/40" };
    return { label: "Academic Support Required", color: "bg-rose-500/20 text-rose-300 border-rose-500/40" };
  };

  const standing = getStandingBadge(cumulativeGrade);

  return (
    <>
      <div className="rounded-3xl border border-[#EAEAE6]/30 bg-[#1C1C1F]/75 backdrop-blur-xl p-5 sm:p-6 shadow-2xl relative overflow-hidden mb-6">
        {/* Background ambient glow */}
        <div className="absolute -top-24 -right-24 h-56 w-56 rounded-full bg-[#EAEAE6]/10 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 h-56 w-56 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#2E2E34]/60 pb-4 mb-5">
          <div className="flex items-center space-x-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500/20 to-teal-500/20 border border-[#EAEAE6]/30 text-[#EAEAE6]">
              <GraduationCap className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-base font-extrabold text-white">
                  Academic Standing &amp; Performance
                </h3>
                <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${standing.color}`}>
                  {standing.label}
                </span>
              </div>
              <p className="text-xs text-[#A1A1AA]">
                {currentUser.fullName} • {currentUser.level} Class Cohort
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            {cumulativeGrade !== null && (
              <div className="flex items-center space-x-2 bg-[#141416]/50 backdrop-blur-md border border-[#EAEAE6]/30 rounded-2xl px-4 py-2">
                <span className="text-[11px] text-[#A1A1AA] font-semibold">Cumulative Grade:</span>
                <span className="text-xl font-black font-mono text-[#EAEAE6]">
                  {cumulativeGrade}%
                </span>
              </div>
            )}

            <Link href="/student/results" className="inline-flex items-center rounded-xl border border-blue-400/40 bg-blue-500/10 px-3.5 py-2 text-xs font-bold text-blue-200 hover:bg-blue-500/20">Full results</Link>
            <button
              onClick={() => setShowReportCard(true)}
              className="inline-flex items-center space-x-1.5 rounded-xl border border-[#EAEAE6]/40 bg-[#EAEAE6]/10 px-3.5 py-2 text-xs font-mono font-bold text-[#EAEAE6] hover:bg-[#EAEAE6]/20 transition-all shadow-sm"
              title="View & Print Official Academic Transcript"
            >
              <FileText className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Report Card</span>
            </button>
          </div>
        </div>

        {/* 4 Performance Metric Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          {/* Metric 1: Course Progress */}
          <div 
            onClick={() => onTabChange?.("courses")}
            className="rounded-2xl border border-[#2E2E34]/70 bg-[#141416]/50 backdrop-blur-md p-3.5 hover:border-[#EAEAE6]/40 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between text-[#A1A1AA] mb-1.5">
              <span className="text-[11px] font-bold">Curriculum Topics</span>
              <BookOpen className="h-4 w-4 text-[#EAEAE6] group-hover:scale-110 transition-transform" />
            </div>
            <div className="text-xl sm:text-2xl font-black font-mono text-white mb-1">
              {progressPercent}%
            </div>
            <div className="w-full bg-[#1C1C1F] h-1.5 rounded-full overflow-hidden mb-1.5">
              <div 
                className="bg-[#EAEAE6] h-full rounded-full transition-all duration-500" 
                style={{ width: `${progressPercent}%` }} 
              />
            </div>
            <span className="text-[10px] text-[#71717A] block truncate">
              {completedSubtopicsCount} of {totalSubtopicsCount} topics read
            </span>
          </div>

          {/* Metric 2: Exam Average */}
          <div 
            onClick={() => onTabChange?.("exams")}
            className="rounded-2xl border border-[#2E2E34]/70 bg-[#141416]/50 backdrop-blur-md p-3.5 hover:border-purple-500/40 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between text-[#A1A1AA] mb-1.5">
              <span className="text-[11px] font-bold">Exam Average</span>
              <FileQuestion className="h-4 w-4 text-purple-400 group-hover:scale-110 transition-transform" />
            </div>
            <div className="text-xl sm:text-2xl font-black font-mono text-purple-300 mb-1">
              {examAvg !== null ? `${examAvg}%` : "—"}
            </div>
            <div className="w-full bg-[#1C1C1F] h-1.5 rounded-full overflow-hidden mb-1.5">
              <div 
                className="bg-purple-500 h-full rounded-full transition-all duration-500" 
                style={{ width: `${examAvg || 0}%` }} 
              />
            </div>
            <span className="text-[10px] text-[#71717A] block truncate">
              {examAvg !== null ? "Quizzes & official assessments" : "No exam attempts yet"}
            </span>
          </div>

          {/* Metric 3: Group Presentation Defense */}
          <div 
            onClick={() => onTabChange?.("groups")}
            className="rounded-2xl border border-[#2E2E34]/70 bg-[#141416]/50 backdrop-blur-md p-3.5 hover:border-emerald-500/40 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between text-[#A1A1AA] mb-1.5">
              <span className="text-[11px] font-bold">Live Defense</span>
              <Award className="h-4 w-4 text-emerald-400 group-hover:scale-110 transition-transform" />
            </div>
            <div className="text-xl sm:text-2xl font-black font-mono text-emerald-300 mb-1">
              {presentationAvg !== null ? `${presentationAvg}%` : "—"}
            </div>
            <div className="w-full bg-[#1C1C1F] h-1.5 rounded-full overflow-hidden mb-1.5">
              <div 
                className="bg-emerald-500 h-full rounded-full transition-all duration-500" 
                style={{ width: `${presentationAvg || 0}%` }} 
              />
            </div>
            <span className="text-[10px] text-[#71717A] block truncate">
              {presentationAvg !== null ? "PowerPoint & slide defense" : "Pending class presentation"}
            </span>
          </div>

          {/* Metric 4: Assignment Marks & Submissions */}
          <div 
            onClick={() => onTabChange?.("assignments")}
            className="rounded-2xl border border-[#2E2E34]/70 bg-[#141416]/50 backdrop-blur-md p-3.5 hover:border-amber-500/40 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between text-[#A1A1AA] mb-1.5">
              <span className="text-[11px] font-bold">Assignment Marks</span>
              <Layers className="h-4 w-4 text-amber-400 group-hover:scale-110 transition-transform" />
            </div>
            <div className="text-xl sm:text-2xl font-black font-mono text-amber-300 mb-1">
              {assignmentAvg !== null ? `${assignmentAvg}%` : submissionCount > 0 ? `${submissionCount} Sub.` : "—"}
            </div>
            <div className="w-full bg-[#1C1C1F] h-1.5 rounded-full overflow-hidden mb-1.5">
              <div 
                className="bg-amber-500 h-full rounded-full transition-all duration-500" 
                style={{ width: `${assignmentAvg !== null ? assignmentAvg : Math.min(100, submissionCount * 25)}%` }} 
              />
            </div>
            <span className="text-[10px] text-[#71717A] block truncate">
              {gradedAssignmentCount > 0
                ? `${gradedAssignmentCount} graded • ${submissionCount} submitted`
                : `${submissionCount} submitted deliverables`}
            </span>
          </div>
        </div>
      </div>

      {/* Official Academic Report Card Modal */}
      {showReportCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6 backdrop-blur-md animate-in fade-in">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-hidden rounded-3xl border border-[#2E2E34] bg-[#141416] shadow-2xl flex flex-col">
            <div className="flex items-center justify-between border-b border-[#2E2E34] px-6 py-4 bg-[#1C1C1F]/70 shrink-0">
              <div className="flex items-center space-x-2.5">
                <GraduationCap className="h-5 w-5 text-[#EAEAE6]" />
                <h3 className="text-sm font-extrabold text-white">
                  Official Academic Transcript &amp; Performance Summary
                </h3>
              </div>
              <button
                onClick={() => setShowReportCard(false)}
                className="rounded-xl p-1.5 text-[#A1A1AA] hover:text-white hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6">
              {/* Report Header */}
              <div className="border-b border-[#2E2E34] pb-5 text-center space-y-2">
                <div className="inline-flex items-center space-x-1.5 rounded-full bg-[#EAEAE6]/10 border border-[#EAEAE6]/30 px-3 py-1 text-[11px] font-mono font-bold text-[#EAEAE6]">
                  <Sparkles className="h-3 w-3" />
                  <span>Syllabus Engine Academic Record</span>
                </div>
                <h2 className="text-2xl font-black text-white">{currentUser.fullName}</h2>
                <p className="text-xs text-[#A1A1AA] font-mono">
                  Username: <span className="text-white">@{currentUser.username}</span> &bull; Level: <span className="text-[#EAEAE6] font-bold">{currentUser.level}</span>
                </p>
                <div className="pt-2">
                  <span className={`text-xs font-mono font-bold px-3 py-1 rounded-full border ${standing.color}`}>
                    Standing: {standing.label}
                  </span>
                </div>
              </div>

              {/* Composite Grade Highlight */}
              <div className="rounded-2xl border border-[#EAEAE6]/40 bg-[#EAEAE6]/10 p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs font-mono uppercase text-[#EAEAE6] font-bold">Cumulative Weighted Score</div>
                  <div className="text-[11px] text-[#A1A1AA] mt-0.5">Based on Exams (35%), Assignments (25%), Oral Defense (25%), Syllabus (15%)</div>
                </div>
                <div className="text-3xl font-black font-mono text-[#EAEAE6]">
                  {cumulativeGrade !== null ? `${cumulativeGrade}%` : "N/A"}
                </div>
              </div>

              {/* Assessment Breakdown Table */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold font-mono text-[#EAEAE6] uppercase tracking-wider">Evaluation Pillar Breakdown</h4>
                <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] overflow-hidden divide-y divide-[#2E2E34]">
                  <div className="p-3.5 flex items-center justify-between text-xs">
                    <div className="flex items-center space-x-2">
                      <BookOpen className="h-4 w-4 text-[#EAEAE6]" />
                      <span className="text-white font-medium">Curriculum Topics Completed</span>
                    </div>
                    <span className="font-mono font-bold text-[#EAEAE6]">{progressPercent}% ({completedSubtopicsCount}/{totalSubtopicsCount})</span>
                  </div>

                  <div className="p-3.5 flex items-center justify-between text-xs">
                    <div className="flex items-center space-x-2">
                      <FileQuestion className="h-4 w-4 text-purple-400" />
                      <span className="text-white font-medium">Examinations &amp; Quizzes Average</span>
                    </div>
                    <span className="font-mono font-bold text-purple-300">{examAvg !== null ? `${examAvg}%` : "Not Attempted"}</span>
                  </div>

                  <div className="p-3.5 flex items-center justify-between text-xs">
                    <div className="flex items-center space-x-2">
                      <Layers className="h-4 w-4 text-amber-400" />
                      <span className="text-white font-medium">Coursework Assignments Average</span>
                    </div>
                    <span className="font-mono font-bold text-amber-300">
                      {assignmentAvg !== null
                        ? `${assignmentAvg}% (${gradedAssignmentCount} graded / ${submissionCount} submitted)`
                        : `${submissionCount} deliverables submitted`}
                    </span>
                  </div>

                  <div className="p-3.5 flex items-center justify-between text-xs">
                    <div className="flex items-center space-x-2">
                      <Award className="h-4 w-4 text-emerald-400" />
                      <span className="text-white font-medium">Group Presentation &amp; Defense Score</span>
                    </div>
                    <span className="font-mono font-bold text-emerald-300">{presentationAvg !== null ? `${presentationAvg}%` : "Pending Defense"}</span>
                  </div>
                </div>
              </div>

              {/* Subject-by-Subject Marks Breakdown (Exams & Assignments) */}
              {subjectMarksBreakdown.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold font-mono text-[#EAEAE6] uppercase tracking-wider">
                    Subject-by-Subject Marks (Exams &amp; Assignments)
                  </h4>
                  <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] overflow-hidden divide-y divide-[#2E2E34]">
                    {subjectMarksBreakdown.map((subj) => {
                      const examCourseAvg =
                        subj.examScores.length > 0
                          ? Math.round(subj.examScores.reduce((a, b) => a + b, 0) / subj.examScores.length)
                          : null;
                      const asgCourseAvg =
                        subj.assignmentScores.length > 0
                          ? Math.round(subj.assignmentScores.reduce((a, b) => a + b.pct, 0) / subj.assignmentScores.length)
                          : null;

                      return (
                        <div key={subj.courseCode} className="p-3.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="rounded bg-[#EAEAE6]/15 border border-[#EAEAE6]/30 px-2 py-0.5 text-[10px] font-mono font-bold text-[#EAEAE6] mr-2">
                                {subj.courseCode}
                              </span>
                              <span className="text-xs font-bold text-white">{subj.courseTitle}</span>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] font-mono">
                              <span className="text-purple-300">
                                Exams: <strong>{examCourseAvg !== null ? `${examCourseAvg}%` : "—"}</strong>
                              </span>
                              <span className="text-amber-300">
                                Assignments: <strong>{asgCourseAvg !== null ? `${asgCourseAvg}%` : "—"}</strong>
                              </span>
                            </div>
                          </div>
                          {subj.assignmentScores.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {subj.assignmentScores.map((asg, i) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center space-x-1 rounded-md bg-[#141416] border border-[#2E2E34] px-2 py-0.5 text-[10px] font-mono text-[#EAEAE6]"
                                >
                                  <span className="truncate max-w-[140px]">{asg.title}:</span>
                                  <strong className="text-emerald-400">
                                    {asg.score}/{asg.maxScore} ({asg.pct}%)
                                  </strong>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Footer Note */}
              <p className="text-[10px] text-center text-[#71717A] font-mono">
                Record generated on {new Date().toLocaleDateString(undefined, { dateStyle: 'full' })} &bull; Official Digital Verification Token: {currentUser.uid.slice(0, 10).toUpperCase()}
              </p>
            </div>

            <div className="flex justify-between border-t border-[#2E2E34] px-6 py-4 bg-[#1C1C1F]/70 shrink-0">
              <button
                onClick={() => window.print()}
                className="inline-flex items-center space-x-1.5 rounded-xl border border-[#2E2E34] bg-slate-800 px-4 py-2 text-xs font-mono font-bold text-white hover:bg-slate-700 transition-all"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print Transcript</span>
              </button>

              <button
                onClick={() => setShowReportCard(false)}
                className="rounded-xl bg-emerald-500 px-6 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-md"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
