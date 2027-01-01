"use client";

import React, { useEffect, useState } from "react";
import { Syllabus } from "@/types/syllabus";
import { UserProfile, StudentLevel } from "@/types/auth";
import { getAllSyllabi, getSyllabusById, getAllTrades, getSubtopicProgress, getSubtopicProgressAsync, subscribeToUserProfile, getLocalSyllabi, getLocalTrades } from "@/lib/db";
import { getStoredSession, saveStoredSession, updateUserEmail, logoutStudent, getAdminSession } from "@/lib/auth";
import SiteFooter from "@/components/common/SiteFooter";
import LiveDateTimeCalendarPill from "@/components/common/LiveDateTimeCalendarPill";
import { 
  BookOpen, 
  Sparkles, 
  Search, 
  ArrowRight, 
  Building2, 
  User, 
  Terminal,
  Plus,
  LogIn,
  UserPlus,
  LogOut,
  GraduationCap,
  Layers,
  Filter,
  Mail,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Eye,
  Lock,
  Award,
  Users,
  FileQuestion,
  MessageSquare,
  Briefcase,
  Code2,
  Trophy,
  ChevronDown,
  ShieldCheck,
  Settings,
  Sun,
  Moon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NotificationAlert from "@/components/common/NotificationAlert";
import NotificationBell from "@/components/common/NotificationBell";
import PresenceTracker from "@/components/common/PresenceTracker";
import DisciplinaryLockdown from "@/components/common/DisciplinaryLockdown";
import StudentAssignmentsView from "@/components/student/StudentAssignmentsView";
import StudentGroupsView from "@/components/student/StudentGroupsView";
import StudentExamsView from "@/components/student/StudentExamsView";
import StudentPracticalTasks from "@/components/student/StudentPracticalTasks";
import StudentAcademicStanding from "@/components/student/StudentAcademicStanding";
import AcademicResults from "@/components/AcademicResults";
import StudentFeedbackView from "@/components/student/StudentFeedbackView";
import StudentInternshipView from "@/components/student/StudentInternshipView";
import SuggestionBoxModal from "@/components/common/SuggestionBoxModal";
import StudentAIPage from "@/components/student/StudentAI";

export default function CatalogPage() {
  const router = useRouter();
  // Keep the first client render identical to the server render. Browser storage
  // is read after hydration to avoid React error #418 on returning students.
  const [syllabi, setSyllabi] = useState<Syllabus[]>([]);
  const [tradesMap, setTradesMap] = useState<Record<string, string>>({});
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [studentPortalTab, setStudentPortalTab] = useState<"courses" | "assignments" | "groups" | "exams" | "feedback" | "internship" | "results" | "ai">("courses");
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isStudentMenuOpen, setIsStudentMenuOpen] = useState(false);
  const [studentDarkTheme, setStudentDarkTheme] = useState(false);
  useEffect(() => { try { setStudentDarkTheme(localStorage.getItem("study-engine-student-theme") === "dark"); } catch {} }, []);
  const toggleStudentTheme = () => { const next = !studentDarkTheme; setStudentDarkTheme(next); try { localStorage.setItem("study-engine-student-theme", next ? "dark" : "light"); } catch {} };
  const [navigatingSyllabusId, setNavigatingSyllabusId] = useState<string | null>(null);

  // Auth requirement modal for unauthenticated viewers
  const [authPromptSyl, setAuthPromptSyl] = useState<Syllabus | null>(null);

  // Email prompt state
  const [newEmail, setNewEmail] = useState("");
  const [updatingEmail, setUpdatingEmail] = useState(false);
  const [emailSuccessMsg, setEmailSuccessMsg] = useState<string | null>(null);
  const [emailErrMsg, setEmailErrMsg] = useState<string | null>(null);

  // Level Filter state for logged in students ("all" or specific level)
  const [activeLevelFilter, setActiveLevelFilter] = useState<string>("all");
  const [studentProgressMap, setStudentProgressMap] = useState<Record<string, boolean>>({});
  const [adminUser, setAdminUser] = useState<UserProfile | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get("tab");
      if (tab === "courses" || tab === "assignments" || tab === "groups" || tab === "exams" || tab === "feedback" || tab === "internship" || tab === "results" || tab === "ai") {
        setStudentPortalTab(tab);
      }
    }
  }, []);

  useEffect(() => {
    async function loadData() {
      // Hydrate browser-only caches after mount; never read localStorage in
      // useState initializers because those also run during server rendering.
      const cachedSyllabi = getLocalSyllabi();
      const cachedTrades = getLocalTrades();
      setSyllabi(cachedSyllabi);
      const cachedTradeMap: Record<string, string> = {};
      cachedTrades.forEach((trade) => { cachedTradeMap[trade.id] = trade.name; });
      setTradesMap(cachedTradeMap);

      const user = getStoredSession();
      setCurrentUser(user);

      const admin = getAdminSession();
      if (admin && admin.role === "teacher") {
        setAdminUser(admin);
      }

      if (user && user.role === "student" && user.level) {
        setActiveLevelFilter(user.level);
      }

      // Load independent datasets together instead of waiting for each request in sequence.
      const progressTask = user && user.role === "student"
        ? getSubtopicProgressAsync(user.uid)
        : Promise.resolve({});
      const [progress, data, trades] = await Promise.all([
        progressTask,
        getAllSyllabi(),
        getAllTrades(),
      ]);
      if (user && user.role === "student") setStudentProgressMap(progress);
      setSyllabi(data);

      const tMap: Record<string, string> = {};
      trades.forEach((t) => (tMap[t.id] = t.name));
      setTradesMap(tMap);

      setLoading(false);
    }
    loadData();

    const handleStudentSessionExpired = () => {
      saveStoredSession(null);
      setCurrentUser(null);
    };
    window.addEventListener("study_engine_session_expired", handleStudentSessionExpired);

    const handlePresenceUpdate = () => {
      const u = getStoredSession();
      if (!u) return;
      setCurrentUser(prev => {
        if (!prev) return u;
        if (
          prev.uid === u.uid &&
          prev.role === u.role &&
          prev.status === u.status &&
          prev.level === u.level &&
          prev.tradeId === u.tradeId &&
          prev.unfocusedCount === u.unfocusedCount &&
          prev.fullName === u.fullName &&
          prev.email === u.email
        ) {
          return prev;
        }
        return u;
      });
    };
    window.addEventListener("syllabus_presence_updated", handlePresenceUpdate);
    window.addEventListener("focus", handlePresenceUpdate);

    // Keep the visible catalogue synchronized while the page remains open.
    const liveCatalogRefresh = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const [freshSyllabi, freshTrades] = await Promise.all([getAllSyllabi(), getAllTrades()]);
        setSyllabi(freshSyllabi);
        const nextTradeMap: Record<string, string> = {};
        freshTrades.forEach((trade) => { nextTradeMap[trade.id] = trade.name; });
        setTradesMap(nextTradeMap);
      } catch (error) {
        console.warn("[live-catalog] refresh failed:", error);
      }
    }, 15000);

    let unsubProfile: (() => void) | null = null;
    const session = getStoredSession();
    if (session?.uid) {
      unsubProfile = subscribeToUserProfile(session.uid, (freshUser) => {
        if (freshUser) {
          setCurrentUser(prev => {
            if (!prev) return freshUser;
            if (
              prev.uid === freshUser.uid &&
              prev.role === freshUser.role &&
              prev.status === freshUser.status &&
              prev.level === freshUser.level &&
              prev.tradeId === freshUser.tradeId &&
              prev.unfocusedCount === freshUser.unfocusedCount &&
              prev.fullName === freshUser.fullName &&
              prev.email === freshUser.email &&
              prev.suspensionReason === freshUser.suspensionReason
            ) {
              return prev;
            }
            return freshUser;
          });
        }
      });
    }

    return () => {
      window.removeEventListener("study_engine_session_expired", handleStudentSessionExpired);
      window.removeEventListener("syllabus_presence_updated", handlePresenceUpdate);
      window.removeEventListener("focus", handlePresenceUpdate);
      window.clearInterval(liveCatalogRefresh);
      if (unsubProfile) unsubProfile();
    };
  }, []);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    // logoutStudent clears local auth immediately; remote presence/audit work
    // continues in the background and cannot block the user's exit.
    await logoutStudent(currentUser, false);
    setCurrentUser(null);
    setIsLoggingOut(false);
  };

  const handleSaveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !newEmail) return;

    setUpdatingEmail(true);
    setEmailErrMsg(null);
    setEmailSuccessMsg(null);

    const res = await updateUserEmail(currentUser.uid, newEmail);
    if (res.success) {
      setEmailSuccessMsg("Email successfully saved to your profile!");
      setCurrentUser({ ...currentUser, email: newEmail.trim() });
    } else {
      setEmailErrMsg(res.message || "Failed to update email.");
    }
    setUpdatingEmail(false);
  };

  // Permitted levels based on student level hierarchy
  const resolveSyllabusLevel = (s: Syllabus): StudentLevel => {
    if (s.level) return s.level as StudentLevel;
    const str = `${s.courseCode} ${s.title} ${s.description}`.toLowerCase();
    if (/level\s*5|cert(ificate)?\s*5|cert(ificate)?\s*v|\b\w*5\d{2}\w*\b/i.test(str)) return "Level 5";
    if (/level\s*3|cert(ificate)?\s*3|cert(ificate)?\s*iii|\b\w*3\d{2}\w*\b/i.test(str)) return "Level 3";
    return "Level 4";
  };

  const getPermittedLevels = (): StudentLevel[] => {
    if (!currentUser || currentUser.role !== "student") return ["Level 3", "Level 4", "Level 5"];
    if (currentUser.level === "Level 3") return ["Level 3"];
    if (currentUser.level === "Level 4") return ["Level 4", "Level 3"];
    if (currentUser.level === "Level 5") return ["Level 5", "Level 4", "Level 3"];
    return ["Level 3", "Level 4", "Level 5"];
  };

  // Syllabi filtering logic: ONLY show published syllabi to catalog viewers (Drafts hidden)
  let filtered = syllabi.filter((s) => {
    // 1. MUST BE PUBLISHED (or legacy without status) -> DRAFT IS STUCTLY HIDDEN FROM CATALOG
    const isPublished = !s.status || s.status === "published";
    if (!isPublished) return false;

    // 2. Search filter matching
    const matchesSearch = 
      s.title.toLowerCase().includes(search.toLowerCase()) ||
      s.courseCode.toLowerCase().includes(search.toLowerCase()) ||
      s.description.toLowerCase().includes(search.toLowerCase());

    return matchesSearch;
  });

  if (currentUser && currentUser.role === "student") {
    const permittedLevels = getPermittedLevels();
    filtered = filtered.filter((s) => {
      const sLevel = resolveSyllabusLevel(s);

      // Must be within student's permitted level hierarchy
      const isLevelPermitted = permittedLevels.includes(sLevel);
      
      // Match active level filter button selection ("all" or specific level tab)
      const matchesActiveFilter = activeLevelFilter === "all" || sLevel === activeLevelFilter;

      return isLevelPermitted && matchesActiveFilter;
    });
  }

  // Compute level-specific progress stats for logged-in student
  let levelTotalSubtopics = 0;
  let levelCompletedSubtopics = 0;

  if (currentUser && currentUser.role === "student") {
    const progressMap = Object.keys(studentProgressMap).length > 0 ? studentProgressMap : getSubtopicProgress(currentUser.uid);
    const studentLevelSyllabi = syllabi.filter((syl) => 
      (syl.status === "published" || !syl.status) &&
      resolveSyllabusLevel(syl) === currentUser.level &&
      (!currentUser.tradeId || currentUser.tradeId === "all" || syl.tradeId === currentUser.tradeId)
    );

    studentLevelSyllabi.forEach((syl) => {
      syl.learningOutcomes?.forEach((lo) => {
        lo.indicativeContents?.forEach((ic) => {
          ic.topics?.forEach((top) => {
            top.subtopics?.forEach((sub) => {
              levelTotalSubtopics++;
              if (progressMap[sub.id]) levelCompletedSubtopics++;
            });
          });
        });
      });
    });
  }

  const levelProgressPercent = levelTotalSubtopics > 0 
    ? Math.round((levelCompletedSubtopics / levelTotalSubtopics) * 100) 
    : 0;

  if (currentUser && currentUser.status === "rejected" && currentUser.role === "student") {
    return (
      <DisciplinaryLockdown
        studentName={currentUser.fullName}
        studentUsername={currentUser.username}
        reason={currentUser.suspensionReason}
        violationsCount={currentUser.unfocusedCount || 10}
      />
    );
  }

  if (currentUser && currentUser.status === "pending_approval" && currentUser.role === "student") {
    const wasReset = (currentUser.unfocusedCount || 0) === 0;
    return (
      <div className="flex min-h-screen items-center justify-center bg-transparent p-6 text-[#EAEAE6]">
        <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#1C1C1F]/85 backdrop-blur-xl p-8 text-center shadow-2xl space-y-5 animate-in fade-in zoom-in duration-200">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <AlertTriangle className="h-8 w-8" />
          </div>
          <div>
            <div className="inline-flex items-center space-x-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-xs font-mono font-bold text-amber-400 border border-amber-500/30 mb-3">
              <span>{wasReset ? "Strikes Reset • Pending Approval" : "Pending Verification"}</span>
            </div>
            <h2 className="text-xl font-extrabold text-white tracking-tight">
              {wasReset ? "Account Reset By Instructor" : "Registration Under Review"}
            </h2>
            <p className="mt-2 text-xs text-[#EAEAE6] leading-relaxed">
              {wasReset 
                ? "Your side-window focus strikes have been reset to 0/10 by your teacher. Your account is currently awaiting teacher approval before your study session resumes."
                : "Your student account registration is awaiting faculty verification. Once approved, you will have immediate access to your accredited syllabus."}
            </p>
          </div>

          <div className="flex items-center justify-center space-x-2 text-xs font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 py-2 px-4 rounded-xl mx-auto">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <span className="font-mono text-[11px]">Auto-resumes when instructor approves...</span>
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="inline-flex w-full items-center justify-center space-x-2 rounded-full bg-rose-500/15 py-3 text-xs font-bold text-rose-300 hover:bg-rose-500 hover:text-white transition-all border border-rose-500/40 disabled:opacity-70"
            >
              {isLoggingOut ? <span className="st-button-spinner" aria-hidden="true" /> : <LogOut className="h-4 w-4" />}
              <span>{isLoggingOut ? "Signing out..." : "Log Out"}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-student-page-theme={studentDarkTheme ? "dark" : "light"} style={{ minHeight: "100vh", backgroundColor: studentDarkTheme ? "#101827" : "transparent" }} className="min-h-screen text-[#EAEAE6]">
      {currentUser && (
        <>
          <NotificationAlert userId={currentUser.uid} />
          {currentUser.role === "student" && (
            <PresenceTracker 
              userId={currentUser.uid} 
              fullName={currentUser.fullName}
              email={currentUser.email}
              username={currentUser.username}
              tradeId={currentUser.tradeId}
              level={currentUser.level}
              syllabusTitle="Student Portal"
              subtopicTitle={
                studentPortalTab === "assignments"
                  ? "My Class Assignments"
                  : studentPortalTab === "groups"
                  ? "My Study Groups"
                  : studentPortalTab === "exams"
                  ? "Exams & Quizzes"
                  : studentPortalTab === "results"
                  ? "Academic Results"
                  : studentPortalTab === "ai"
                  ? "Student Engine AI"
                  : "Course Syllabi Catalog"
              }
            />
          )}
        </>
      )}
      {/* OUTER MONOCHROME BENTO SHELL (Design.jpeg) */}
      <div data-account-theme={studentDarkTheme ? "dark" : "light"} style={{ minHeight: "100vh", backgroundColor: studentDarkTheme ? "#101827" : "#141416" }} className="st-student-dashboard min-h-screen text-[#EAEAE6] px-3 sm:px-6 py-4 sm:py-6">
        <div className="mx-auto max-w-7xl space-y-5">

          {/* UPPER DARK-FRAMED BENTO CONTAINER */}
          <div style={{ backgroundColor: studentDarkTheme ? "#101827" : "#ffffff", borderColor: studentDarkTheme ? "#33445f" : "#d4d4dc" }} className="rounded-[28px] border p-3 sm:p-4 shadow-2xl space-y-3 sm:space-y-4">

            {/* TOP NOTCHED HEADER BAR */}
            <header className="st-student-header grid grid-cols-1 gap-3 px-2 py-1 sm:grid-cols-[auto_1fr] sm:items-center">
              <Link
                href="/"
                className="inline-flex items-center space-x-2.5 rounded-full bg-[#EAEAE6] text-[#141416] px-4 py-2 shadow-sm hover:bg-white transition-colors"
              >
                <BookOpen className="h-4 w-4 text-[#141416]" />
                <span className="text-xs sm:text-sm font-extrabold tracking-tight">
                  Study Engine
                </span>
              </Link>

              {currentUser ? (
                <nav className="flex items-center flex-wrap gap-1.5 sm:gap-2">
                  {[
                    { id: "courses", label: "Curriculum", icon: BookOpen },
                    { id: "assignments", label: "Assignments", icon: Award },
                    { id: "groups", label: "Study Groups", icon: Users },
                    { id: "exams", label: "Exams & Quizzes", icon: FileQuestion },
                    ...(currentUser.role === "student" && (currentUser.level === "Level 4" || currentUser.level === "Level 5")
                      ? [{ id: "internship", label: "Internship", icon: Briefcase }]
                      : []),
                    { id: "feedback", label: "Feedback", icon: MessageSquare },
                    ...(currentUser.role === "student" ? [{ id: "ai", label: "Student AI", icon: Sparkles }] : []),
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = studentPortalTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStudentPortalTab(tab.id as any)}
                        className={`inline-flex items-center space-x-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                          active
                            ? "st-nav-active bg-[#EAEAE6] text-[#141416] shadow-sm"
                            : "text-[#A1A1AA] hover:text-white hover:bg-[#27272B]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                  {currentUser.role === "student" && (
                    <div className="st-student-profile-menu relative ml-1">
                      <button
                        type="button"
                        onClick={() => setIsStudentMenuOpen((open) => !open)}
                        aria-expanded={isStudentMenuOpen}
                        aria-haspopup="menu"
                        aria-label="Open student profile menu"
                        title="Student profile"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-blue-300 bg-blue-700 text-white shadow-lg shadow-blue-950/20 transition-all duration-300 hover:-translate-y-0.5 hover:bg-blue-600 hover:shadow-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-400/40"
                      >
                        <User className="h-5 w-5" />
                      </button>
                      {isStudentMenuOpen && (
                        <div role="menu" className={`st-student-account-dropdown absolute right-0 top-[calc(100%+10px)] z-[100] w-64 overflow-hidden rounded-2xl border p-2 shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200 ${studentDarkTheme ? "border-slate-600 bg-[#111d31] text-slate-100" : "border-slate-300 bg-white text-slate-950"}`}>
                          <div className={`st-student-account-summary rounded-xl px-3.5 py-3 ${studentDarkTheme ? "bg-[#223550]" : "bg-blue-50"}`}>
                            <p className={`truncate text-sm font-extrabold ${studentDarkTheme ? "text-white" : "text-slate-950"}`}>{currentUser.fullName}</p>
                            <p className={`mt-1 text-xs font-semibold ${studentDarkTheme ? "text-blue-200" : "text-blue-800"}`}>{currentUser.level || "Student level not assigned"}</p>
                          </div>
                          <Link role="menuitem" href="/auth/login" onClick={() => setIsStudentMenuOpen(false)} className={`st-student-account-action mt-2 inline-flex w-full items-center gap-2 rounded-xl px-3.5 py-3 text-left text-sm font-semibold transition-colors ${studentDarkTheme ? "text-slate-100 hover:bg-slate-700" : "text-slate-800 hover:bg-blue-50"}`}>
                            <Settings className="h-4 w-4" /> Settings &amp; password help
                          </Link>
                          <button type="button" role="menuitem" onClick={handleLogout} disabled={isLoggingOut} className={`st-student-account-action inline-flex w-full items-center gap-2 rounded-xl px-3.5 py-3 text-left text-sm font-bold transition-colors disabled:opacity-60 ${studentDarkTheme ? "text-rose-300 hover:bg-rose-950/50" : "text-rose-700 hover:bg-rose-50"}`}>
                            {isLoggingOut ? <span className="st-button-spinner" aria-hidden="true" /> : <LogOut className="h-4 w-4" />}
                            {isLoggingOut ? "Signing out..." : "Logout"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </nav>
              ) : (
                <div className="hidden md:flex items-center space-x-2 text-[11px] font-mono text-[#A1A1AA]">
                  <span className="rounded-full border border-[#2E2E34] bg-[#141416] px-3 py-1">All Trades</span>
                </div>
              )}

              <div className="st-header-utilities flex flex-wrap items-center gap-2 sm:col-span-2">
                <LiveDateTimeCalendarPill currentUser={currentUser} />

                {currentUser && <NotificationBell userId={currentUser.uid} />}

                {currentUser ? (
                  currentUser.role === "student" ? null : (
                    <div className="flex items-center space-x-2 rounded-full bg-[#141416] border border-[#2E2E34] pl-3.5 pr-1.5 py-1">
                      <div className="hidden sm:flex flex-col text-right leading-tight">
                        <span className="text-xs font-bold text-[#EAEAE6]">{currentUser.fullName}</span>
                        <span className="text-[10px] font-mono text-[#A1A1AA]">Instructor</span>
                      </div>
                      <button type="button" onClick={handleLogout} disabled={isLoggingOut} className="inline-flex items-center space-x-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 px-3 py-1.5 text-xs font-bold hover:bg-rose-500 hover:text-white transition-all disabled:opacity-70">
                        {isLoggingOut ? <span className="st-button-spinner" aria-hidden="true" /> : <LogOut className="h-3.5 w-3.5" />}
                        <span className="hidden sm:inline">{isLoggingOut ? "Signing out..." : "Logout"}</span>
                      </button>
                    </div>
                  )
                ) : null}

                <div className="st-header-green-actions">
                <Link href="/student/questions" className="st-header-action-green">
                  <FileQuestion className="h-3.5 w-3.5 text-white" />
                  <span className="text-white">Questions</span>
                </Link>
                <Link href="/teacher/login" prefetch={false} className="st-header-action-green" aria-label="Open Teacher Login">
                  <ShieldCheck className="h-3.5 w-3.5 text-white" />
                  <span className="text-white">Teacher Portal</span>
                </Link>
                {!currentUser && (
                  <Link href="/auth/register" prefetch={false} className="st-header-action-green" aria-label="Register for Study Engine">
                    <UserPlus className="h-3.5 w-3.5 text-white" />
                    <span className="text-white">Register</span>
                  </Link>
                )}
                </div>
              </div>
            </header>

            {/* OPTIONAL EMAIL SUGGESTION BANNER */}
            {currentUser && currentUser.role === "student" && !currentUser.email && (
              <div className="rounded-2xl bg-[#141416] border border-[#2E2E34] px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center space-x-2 text-xs text-[#EAEAE6]">
                  <Mail className="h-4 w-4 shrink-0" />
                  <span>
                    <strong>Profile Suggestion:</strong> Add your email address to receive course updates and notifications.
                  </span>
                </div>

                {emailSuccessMsg ? (
                  <span className="text-xs font-mono text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="h-4 w-4" /> {emailSuccessMsg}
                  </span>
                ) : (
                  <form onSubmit={handleSaveEmail} className="flex items-center space-x-2 shrink-0">
                    {emailErrMsg && <span className="text-[11px] text-rose-400">{emailErrMsg}</span>}
                    <input
                      type="email"
                      required
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="your.email@example.com"
                      className="rounded-full border border-[#323238] bg-[#1C1C1F] px-3.5 py-1.5 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none w-48 sm:w-56"
                    />
                    <button
                      type="submit"
                      disabled={updatingEmail}
                      className="rounded-full bg-[#EAEAE6] px-3.5 py-1.5 text-xs font-bold text-[#141416] hover:bg-white transition-all disabled:opacity-50"
                    >
                      {updatingEmail ? "Saving..." : "Add Email"}
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* STUDENT HOME — redesigned command-centre dashboard */}
            <section className="st-home-dashboard space-y-5">
              <div className="st-home-command-grid grid grid-cols-1 xl:grid-cols-12 gap-5">
                <div className="st-home-command-hero xl:col-span-8 relative overflow-hidden rounded-[30px] p-6 sm:p-9 min-h-[300px] flex flex-col justify-between">
                  <div className="st-home-orbit st-home-orbit-one" aria-hidden="true" />
                  <div className="st-home-orbit st-home-orbit-two" aria-hidden="true" />
                  <div className="relative z-10 max-w-2xl">
                    <div className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-[.18em] text-white/90 backdrop-blur">
                      <span className="h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_12px_rgba(110,231,183,.9)]" />
                      Study Engine • Learning workspace
                      <span className="text-white/60">/</span>
                      <span>{currentUser?.role === "student" ? currentUser.level : "Levels 3 – 5"}</span>
                    </div>
                    <p className="mt-7 text-xs sm:text-sm font-semibold tracking-wide text-blue-100/90">
                      {currentUser?.role === "student" ? "YOUR LEARNING JOURNEY CONTINUES" : "BUILD SKILLS. SHAPE YOUR FUTURE."}
                    </p>
                    <h2 className="mt-2 text-3xl sm:text-4xl lg:text-[2.8rem] font-black tracking-tight leading-[1.08] text-white">
                      {currentUser ? <>Welcome back,<br className="hidden sm:block" /> {currentUser.fullName.split(" ")[0]}.</> : <>Learn today.<br className="hidden sm:block" /> Lead tomorrow.</>}
                    </h2>
                    <p className="mt-4 max-w-xl text-sm leading-6 text-blue-50/85">
                      Your space for trade skills, course materials, assignments, study groups and practical assessments — all in one place.
                    </p>
                  </div>
                  <div className="relative z-10 mt-8 flex flex-wrap items-center gap-3">
                    <button type="button" onClick={() => currentUser ? setStudentPortalTab("assignments") : router.push("/auth/login")} className="st-home-primary-cta inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-extrabold text-blue-800 shadow-lg shadow-blue-950/20">
                      {currentUser ? "Continue learning" : "Student sign in"} <ArrowRight className="h-4 w-4" />
                    </button>
                    {currentUser?.role === "student" && (
                      <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-bold text-white backdrop-blur">
                        <Eye className="h-4 w-4" />
                        Focus record: {currentUser.unfocusedCount || 0}/10
                      </span>
                    )}
                  </div>
                  <div className="st-home-hero-mark absolute bottom-5 right-7 hidden sm:flex h-24 w-24 items-center justify-center rounded-[28px] border border-white/20 bg-white/10 text-white/90 backdrop-blur">
                    <GraduationCap className="h-12 w-12" />
                  </div>
                </div>

                <aside className="st-home-progress-panel xl:col-span-4 rounded-[30px] p-6 sm:p-7 flex flex-col justify-between">
                  {currentUser?.role === "student" ? (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-500">Your progress</span>
                          <h3 className="mt-2 text-xl font-black leading-tight text-slate-900">{currentUser.level}</h3>
                          <p className="mt-1 text-xs font-medium text-slate-500">{tradesMap[currentUser.tradeId] || "Your trade"}</p>
                        </div>
                        <div className="st-progress-ring" style={{ "--progress": `${levelProgressPercent}%` } as React.CSSProperties}>
                          <span>{levelProgressPercent}%</span>
                        </div>
                      </div>
                      <div className="mt-7">
                        <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-600">
                          <span>Subtopics completed</span>
                          <span className="font-mono text-slate-900">{levelCompletedSubtopics}/{levelTotalSubtopics}</span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-blue-50">
                          <div className="h-full rounded-full bg-gradient-to-r from-blue-700 to-sky-400 transition-[width] duration-1000 ease-out" style={{ width: `${levelProgressPercent}%` }} />
                        </div>
                      </div>
                      <div className="mt-6 grid grid-cols-2 gap-2">
                        <div className="rounded-2xl bg-blue-50 p-3">
                          <span className="block text-[10px] font-bold uppercase tracking-wide text-blue-600">Learning level</span>
                          <span className="mt-1 block text-sm font-extrabold text-slate-900">{currentUser.level}</span>
                        </div>
                        <div className="rounded-2xl bg-slate-50 p-3">
                          <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Focus strikes</span>
                          <span className="mt-1 block text-sm font-extrabold text-slate-900">{currentUser.unfocusedCount || 0} / 10</span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-500">Learning pathways</span>
                        <h3 className="mt-2 text-xl font-black text-slate-900">Explore your potential</h3>
                        <p className="mt-2 text-sm leading-5 text-slate-500">Structured occupational learning across three levels.</p>
                      </div>
                      <div className="mt-6 space-y-2">
                        {[
                          { lvl: "Level 3", desc: "Foundational skills", width: "w-1/3" },
                          { lvl: "Level 4", desc: "Intermediate skills", width: "w-2/3" },
                          { lvl: "Level 5", desc: "Advanced skills", width: "w-full" },
                        ].map((item) => (
                          <div key={item.lvl} className="rounded-2xl border border-slate-100 bg-slate-50 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-extrabold text-slate-800">{item.lvl}</span>
                              <span className="text-[10px] text-slate-500">{item.desc}</span>
                            </div>
                            <div className="mt-2 h-1.5 rounded-full bg-blue-100"><div className={`h-full ${item.width} rounded-full bg-blue-600`} /></div>
                          </div>
                        ))}
                      </div>
                      <Link href="/auth/register" prefetch={false} className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-blue-700 px-4 py-3 text-sm font-bold text-white hover:bg-blue-800">Create your account <ArrowRight className="h-4 w-4" /></Link>
                    </>
                  )}
                </aside>
              </div>

              <div className="st-home-tools-grid grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="st-home-search-panel lg:col-span-4 rounded-[26px] p-5 sm:p-6 flex flex-col justify-between gap-5">
                  <div>
                    <div className="mb-3 flex items-center gap-2 text-slate-800">
                      <Search className="h-4 w-4 text-blue-700" />
                      <span className="text-[10px] font-extrabold uppercase tracking-[.16em]">Find your course</span>
                    </div>
                    <input type="text" placeholder="Search title or course code..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-100" />
                  </div>
                  {currentUser?.role === "student" ? (
                    <div>
                      <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">Filter by level</p>
                      <div className="flex flex-wrap gap-2">
                        <button onClick={() => setActiveLevelFilter("all")} className={`rounded-full px-3.5 py-2 text-[11px] font-bold transition-colors ${activeLevelFilter === "all" ? "bg-blue-700 text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-blue-300"}`}>All permitted</button>
                        {getPermittedLevels().map((lvl) => <button key={lvl} onClick={() => setActiveLevelFilter(lvl)} className={`rounded-full px-3.5 py-2 text-[11px] font-bold transition-colors ${activeLevelFilter === lvl ? "bg-blue-700 text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-blue-300"}`}>{lvl}</button>)}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500"><span>Sign in to access your level modules</span><Link href="/auth/login" prefetch={false} className="rounded-full bg-blue-700 px-4 py-2 font-bold text-white">Login</Link></div>
                  )}
                </div>

                <div className="min-w-0 lg:col-span-8">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-blue-700">Learning tools</p>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={toggleStudentTheme} aria-label={studentDarkTheme ? "Switch to light theme" : "Switch to dark theme"} title={studentDarkTheme ? "Switch to light theme" : "Switch to dark theme"} className="grid h-9 w-9 place-items-center rounded-full border border-blue-200 bg-white text-blue-700 shadow-sm transition hover:-translate-y-0.5 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-400/40">{studentDarkTheme ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
                      <button type="button" aria-label="Scroll learning tools left" onClick={(e) => e.currentTarget.parentElement?.parentElement?.nextElementSibling?.scrollBy({left:-260,behavior:"smooth"})} className="grid h-9 w-9 place-items-center rounded-full border border-blue-100 bg-white text-blue-700 shadow-sm hover:bg-blue-50">←</button>
                      <button type="button" aria-label="Scroll learning tools right" onClick={(e) => e.currentTarget.parentElement?.parentElement?.nextElementSibling?.scrollBy({left:260,behavior:"smooth"})} className="grid h-9 w-9 place-items-center rounded-full border border-blue-100 bg-white text-blue-700 shadow-sm hover:bg-blue-50">→</button>
                    </div>
                  </div>
                  <div className="st-teacher-tools-viewport">
                    <div className="st-teacher-tools-track">
                      {[0,1].map((copy) => (
                        <div key={copy} className="st-teacher-tools-group">
                          {[
                            {title:"Course syllabi",description:"Notes, modules and learning outcomes",action:"Explore courses",icon:BookOpen,selected:studentPortalTab==="courses",click:()=>setStudentPortalTab("courses")},
                            {title:"Student Engine AI",description:currentUser?.role==="teacher"?"Manage AI access for your assigned classes":"Research, explore topics and learn with your class-enabled collaborative AI",action:currentUser?.role==="teacher"?"Manage class AI":"Open Student AI",icon:Sparkles,selected:false,click:()=>currentUser?.role==="student"?setStudentPortalTab("ai"):currentUser?.role==="teacher"||currentUser?.role==="admin"?router.push("/teacher/student-ai"):router.push("/auth/login")},
                            {title:"Assignments",description:"Tasks, submissions and practical work",action:"View assignments",icon:Award,selected:studentPortalTab==="assignments",click:()=>currentUser?setStudentPortalTab("assignments"):router.push("/auth/login")},
                            {title:"Exams & groups",description:"Timed assessments and team projects",action:"Open workspace",icon:FileQuestion,selected:studentPortalTab==="exams"||studentPortalTab==="groups",click:()=>currentUser?setStudentPortalTab("exams"):router.push("/auth/login")},
                            {title:"Results",description:"View your marks and academic performance",action:"View results",icon:Trophy,selected:studentPortalTab==="results",click:()=>currentUser?setStudentPortalTab("results"):router.push("/auth/login")}
                          ].map((item,index) => {
                            const Icon=item.icon;
                            return <button key={item.title} type="button" onClick={item.click} className={`st-home-feature-tile st-teacher-tool-cycle group ${item.selected?"is-selected":""}`} aria-label={item.action}>
                              <div className="flex w-full items-center justify-center"><span className="st-home-tile-icon"><Icon className="h-5 w-5"/></span></div>
                              <div className="mt-4 min-w-0 w-full text-center"><h4 className="break-words text-sm font-extrabold leading-tight text-slate-900">{item.title}</h4><p className="mt-2 break-words text-xs leading-[1.35rem] text-slate-500">{item.description}</p></div>
                              <span className="mt-3 inline-flex w-full min-w-0 flex-wrap items-center justify-center gap-1 text-center text-xs font-extrabold leading-4 text-blue-900">{item.action}<ArrowRight className="h-3.5 w-3.5 shrink-0"/></span>
                            </button>;
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* STUDENT ACADEMIC STANDING SUMMARY */}
          {currentUser && currentUser.role === "student" && studentPortalTab === "courses" && (
            <StudentAcademicStanding
              currentUser={currentUser}
              syllabi={syllabi}
              onTabChange={setStudentPortalTab as any}
            />
          )}

          {/* LOWER EDITORIAL SHEET (OFF-WHITE SURFACE MATCHING Design.jpeg) */}
          <main className="rounded-[28px] bg-[#EAEAE6] text-[#141416] p-5 sm:p-8 shadow-2xl">
            {currentUser && studentPortalTab === "assignments" ? (
              <div className="rounded-2xl bg-[#141416] text-[#EAEAE6] p-4 sm:p-6 border border-[#2E2E34]">
                <StudentAssignmentsView currentUser={currentUser} syllabi={syllabi} />
                <StudentPracticalTasks destination="assessment" />
              </div>
            ) : currentUser && studentPortalTab === "groups" ? (
              <div className="rounded-2xl bg-[#141416] text-[#EAEAE6] p-4 sm:p-6 border border-[#2E2E34]">
                <StudentGroupsView
                  currentUser={currentUser}
                  syllabi={syllabi}
                  onNavigateToAssignments={() => setStudentPortalTab("assignments")}
                />
              </div>
            ) : currentUser && studentPortalTab === "exams" ? (
              <div className="rounded-2xl bg-[#141416] text-[#EAEAE6] p-4 sm:p-6 border border-[#2E2E34]">
                <StudentExamsView currentUser={currentUser} syllabi={syllabi} />
                <StudentPracticalTasks destination="examquiz" />
              </div>
            ) : currentUser && studentPortalTab === "internship" ? (
              <div className="rounded-2xl bg-[#141416] text-[#EAEAE6] p-4 sm:p-6 border border-[#2E2E34]">
                <StudentInternshipView currentUser={currentUser} />
              </div>
            ) : currentUser && studentPortalTab === "feedback" ? (
              <div className="rounded-2xl bg-[#141416] text-[#EAEAE6] p-4 sm:p-6 border border-[#2E2E34]">
                <StudentFeedbackView
                  currentUser={currentUser}
                  onOpenNewSuggestion={() => setFeedbackModalOpen(true)}
                />
              </div>
            ) : currentUser && currentUser.role === "student" && studentPortalTab === "results" ? (
              <div className="rounded-2xl border border-blue-200 bg-white p-3 text-slate-900 shadow-sm sm:p-5">
                <AcademicResults role="student" />
              </div>
            ) : currentUser && currentUser.role === "student" && studentPortalTab === "ai" ? (
              <div className="rounded-2xl bg-[#141416] p-2 text-[#EAEAE6] sm:p-4">
                <StudentAIPage />
              </div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7 pb-4 border-b border-[#D4D4CE]">
                  <div>
                    <span className="inline-block rounded-full bg-[#141416] text-[#EAEAE6] px-3 py-1 text-[10px] font-mono font-bold uppercase tracking-wider mb-2">
                      Curriculum Catalog
                    </span>
                    <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#141416]">
                      Available Course Syllabi
                    </h3>
                  </div>
                  <span className="text-xs font-mono font-bold text-[#3F3F46] bg-white border border-[#D4D4CE] rounded-full px-3.5 py-1.5 self-start sm:self-auto">
                    Showing {filtered.length} {filtered.length === 1 ? "course" : "courses"}
                  </span>
                </div>

                {loading ? (
                  <div className="py-20 text-center text-[#52525B]">
                    <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#141416] border-t-transparent mb-3" />
                    Loading Course Syllabi...
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="py-16 text-center text-[#3F3F46] bg-white rounded-2xl border border-[#D4D4CE] p-6 space-y-3">
                    <BookOpen className="mx-auto h-10 w-10 text-[#71717A]" />
                    <h4 className="text-base font-bold text-[#141416]">No course syllabi available</h4>
                    <p className="text-xs text-[#52525B] max-w-md mx-auto">
                      {currentUser?.role === "student"
                        ? "No published syllabi found matching your assigned level. Please check back soon as your instructors publish course curriculum."
                        : "No course syllabi have been published yet. Instructors can sign in to the Teacher Portal to create and publish courses."}
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {filtered.map((syl, idx) => {
                      const isNavigatingThis = navigatingSyllabusId === syl.id;
                      const isLocked = Boolean(navigatingSyllabusId);

                      return (
                        <div
                          key={syl.id}
                          onClick={() => {
                            if (isLocked) return;
                            if (!currentUser) {
                              setAuthPromptSyl(syl);
                            } else {
                              setNavigatingSyllabusId(syl.id);
                              setTimeout(() => {
                                setNavigatingSyllabusId(null);
                              }, 8000);
                              router.push(`/syllabus/view?id=${syl.id}`);
                            }
                          }}
                          onMouseEnter={() => {
                            if (currentUser) {
                              try {
                                const target = `/syllabus/view?id=${syl.id}`;
                               router.prefetch(target);
                               // Warm the full curriculum cache before the student clicks.
                               void getSyllabusById(syl.id).catch(() => {});
                              } catch (e) {}
                            }
                          }}
                          className={`glow-border group flex flex-col justify-between rounded-[22px] bg-white border p-4 transition-all ${
                            idx % 3 === 1 ? "lg:translate-y-3" : ""
                          } ${
                            isNavigatingThis
                              ? "border-[#141416] ring-2 ring-[#141416] cursor-wait"
                              : isLocked
                              ? "opacity-60 border-[#D4D4CE] cursor-not-allowed"
                              : "border-[#D4D4CE] hover:border-[#141416] hover:shadow-xl cursor-pointer"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-3">
                              <span className="rounded-full bg-[#EAEAE6] px-2.5 py-1 font-mono text-[10px] font-bold text-[#141416]">
                                {syl.courseCode}
                              </span>
                              {syl.level && (
                                <span className="rounded-full bg-[#141416] px-2.5 py-1 font-mono text-[10px] font-bold text-[#EAEAE6]">
                                  {syl.level}
                                </span>
                              )}
                            </div>

                            <div className="rounded-2xl bg-[#18181B] text-[#EAEAE6] p-5 min-h-[120px] flex flex-col justify-between mb-3.5 group-hover:bg-[#141416] transition-colors">
                              <div className="flex items-center justify-between text-[10px] font-mono text-[#A1A1AA]">
                                <span>Trade Curriculum</span>
                                <span>{syl.learningOutcomes?.length || 0} Outcomes</span>
                              </div>
                              <h4 className="text-base font-extrabold text-white leading-snug mt-3">
                                {syl.title}
                              </h4>
                            </div>

                            <p className="text-xs text-[#52525B] line-clamp-2 leading-relaxed px-1">
                              {syl.description}
                            </p>
                          </div>

                          <div className="mt-4 flex items-center justify-between border-t border-[#E4E4DE] pt-3 px-1 text-xs font-bold text-[#141416]">
                            {isNavigatingThis ? (
                              <div className="flex items-center space-x-2">
                                <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#141416] border-t-transparent" />
                                <span>Opening Course...</span>
                              </div>
                            ) : (
                              <>
                                <span>Explore Syllabus</span>
                                <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </main>
        </div>

        <SiteFooter />

        <SuggestionBoxModal
          currentUser={currentUser}
          isOpenControlled={feedbackModalOpen}
          onOpenChange={setFeedbackModalOpen}
        />

        {navigatingSyllabusId && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center space-x-3 rounded-full border border-[#323238] bg-[#141416] px-5 py-2.5 shadow-2xl">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#EAEAE6] border-t-transparent" />
            <span className="text-xs font-semibold text-[#EAEAE6]">
              Loading course curriculum... Please wait
            </span>
          </div>
        )}
      </div>

      {/* AUTHENTICATION REQUIRED MODAL FOR GUESTS */}
      {authPromptSyl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl border border-[#2E2E34] bg-[#1C1C1F] p-7 text-center shadow-2xl space-y-5 animate-in fade-in zoom-in duration-200">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#EAEAE6] text-[#141416]">
              <Lock className="h-7 w-7" />
            </div>

            <div>
              <h3 className="text-xl font-extrabold text-white tracking-tight">
                Student Authentication Required
              </h3>
              <p className="mt-2 text-xs text-[#A1A1AA] leading-relaxed">
                To view syllabus modules, learning outcomes, and topic breakdown for <strong className="text-white">{authPromptSyl.title}</strong> ({authPromptSyl.courseCode}), please log in or register your student account.
              </p>
            </div>

            <div className="grid gap-3 pt-2">
              <Link
                href="/auth/login"
                prefetch={false}
                className="inline-flex w-full items-center justify-center space-x-2 rounded-full bg-emerald-500 py-3 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all shadow-lg"
              >
                <LogIn className="h-4 w-4" />
                <span>Log In to Access Content</span>
              </Link>

              <Link
                href="/auth/register"
                prefetch={false}
                className="inline-flex w-full items-center justify-center space-x-2 rounded-full border border-emerald-500/40 bg-emerald-500/15 py-3 text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-[#141416] transition-all"
              >
                <UserPlus className="h-4 w-4" />
                <span>Register Student Account</span>
              </Link>
            </div>

            <button
              onClick={() => setAuthPromptSyl(null)}
              className="text-xs font-mono text-[#A1A1AA] hover:text-white pt-2 transition-colors"
            >
              Close Window
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
