"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { 
  Exam, 
  ExamQuestion, 
  ExamAttempt, 
  QuestionGrade,
  LiveProctoringSession
} from "@/types/exam";
import { Syllabus } from "@/types/syllabus";
import { UserProfile, Trade } from "@/types/auth";
import { 
  getExams, 
  getExamAttemptsForStudent, 
  saveExamAttempt, 
  calculateAutoGrade,
  saveLiveProctoringSession,
  subscribeToStudentLiveSession,
  deleteLiveExamSession,
  subscribeToExams,
  subscribeToStudentExamAttempts,
  getAllTrades,
  getLocalTrades
} from "@/lib/db";
import { 
  FileQuestion, 
  Clock, 
  Award, 
  ShieldAlert, 
  CheckCircle2, 
  AlertTriangle, 
  ChevronRight, 
  ChevronLeft, 
  X, 
  Check, 
  HelpCircle, 
  Flame, 
  AlertCircle, 
  RotateCcw, 
  Eye, 
  Flag, 
  Send,
  BookOpen,
  Lock,
  Sparkles,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  Download
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import CodeQuestionRenderer from "@/components/common/CodeQuestionRenderer";

interface ActiveExamSessionBackup {
  examId: string;
  studentUid: string;
  answers: Record<string, any>;
  flaggedQuestions: Record<string, boolean>;
  currentQuestionIdx: number;
  timeRemainingSeconds: number;
  startedAt: string;
  lastSavedAt: string;
  tabSwitchViolations: number;
  drawnQuestionIds?: string[];
}

const getExamSessionKey = (studentUid: string) => `active_exam_session_${studentUid}`;

const saveActiveSession = (session: ActiveExamSessionBackup) => {
  try {
    if (typeof window !== "undefined") {
      localStorage.setItem(getExamSessionKey(session.studentUid), JSON.stringify(session));
    }
  } catch (e) {
    console.warn("Failed to backup active exam session to localStorage:", e);
  }
};

const getActiveSession = (studentUid: string): ActiveExamSessionBackup | null => {
  try {
    if (typeof window !== "undefined") {
      const data = localStorage.getItem(getExamSessionKey(studentUid));
      if (data) {
        return JSON.parse(data);
      }
    }
  } catch (e) {
    console.warn("Failed to read active exam session from localStorage:", e);
  }
  return null;
};

const clearActiveSession = (studentUid: string) => {
  try {
    if (typeof window !== "undefined") {
      localStorage.removeItem(getExamSessionKey(studentUid));
    }
  } catch (e) {
    console.warn("Failed to clear active exam session from localStorage:", e);
  }
};

interface StudentExamsViewProps {
  currentUser: UserProfile;
  syllabi?: Syllabus[];
}

export default function StudentExamsView({ currentUser, syllabi = [] }: StudentExamsViewProps) {
  const [rawExams, setRawExams] = useState<Exam[]>([]);
  const [myAttempts, setMyAttempts] = useState<ExamAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // Filters
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<string>("my_level");
  const [trades, setTrades] = useState<Trade[]>(() => getLocalTrades());
  const [filterType, setFilterType] = useState<"all" | "quiz" | "exam">("all");
  const [filterCourse, setFilterCourse] = useState("all");

  // Helper functions for matching target cohorts, trade IDs/names, and normalized levels
  const isTradeMatch = (targetTradeId?: string, studentTradeId?: string, courseCode?: string) => {
    if (!targetTradeId || targetTradeId === "all") return true;
    if (!studentTradeId || studentTradeId === "all") return true;
    if (targetTradeId === studentTradeId) return true;
    if (targetTradeId.toLowerCase().trim() === studentTradeId.toLowerCase().trim()) return true;

    const targetObj = trades.find(
      t => t.id === targetTradeId || t.name.toLowerCase().trim() === targetTradeId.toLowerCase().trim()
    );
    const studentObj = trades.find(
      t => t.id === studentTradeId || t.name.toLowerCase().trim() === studentTradeId.toLowerCase().trim()
    );
    if (targetObj && studentObj) {
      if (targetObj.id === studentObj.id) return true;
      if (targetObj.name.toLowerCase().trim() === studentObj.name.toLowerCase().trim()) return true;
    }
    if (targetObj && (targetObj.id === studentTradeId || targetObj.name.toLowerCase().trim() === studentTradeId.toLowerCase().trim())) {
      return true;
    }
    if (studentObj && (studentObj.id === targetTradeId || studentObj.name.toLowerCase().trim() === targetTradeId.toLowerCase().trim())) {
      return true;
    }

    const isSoftware1 = targetTradeId === "trade-sw-eng" || targetTradeId === "trade-1785861602651" || targetTradeId.toLowerCase().includes("software");
    const isSoftware2 = studentTradeId === "trade-sw-eng" || studentTradeId === "trade-1785861602651" || studentTradeId.toLowerCase().includes("software");
    if (isSoftware1 && isSoftware2) return true;

    if (courseCode) {
      const matchedSyl = syllabi.find(
        s => s.courseCode?.toLowerCase().trim() === courseCode.toLowerCase().trim()
      );
      if (matchedSyl?.tradeId) {
        if (matchedSyl.tradeId === studentTradeId) return true;
        if (studentObj && (matchedSyl.tradeId === studentObj.id || matchedSyl.tradeId.toLowerCase().trim() === studentObj.name.toLowerCase().trim())) {
          return true;
        }
      }
    }

    return false;
  };

  const normalizeLevelToken = (lvl?: string) => {
    if (!lvl) return "";
    const lower = lvl.toLowerCase().trim();
    if (lower === "all") return "all";
    const numMatch = lower.match(/(?:level|l)?\s*(\d+)/);
    return numMatch ? `level_${numMatch[1]}` : lower;
  };

  const isLevelMatch = (targetLevel?: string, studentLevel?: string) => {
    if (!targetLevel || targetLevel === "all") return true;
    if (!studentLevel || studentLevel === "all") return true;
    return normalizeLevelToken(targetLevel) === normalizeLevelToken(studentLevel);
  };

  // Trade-matched published exams
  const tradeMatchedExams: Exam[] = useMemo(() => {
    return rawExams.filter((e: Exam) => {
      if (e.status !== "published") return false;
      return isTradeMatch(e.tradeId, currentUser.tradeId, e.courseCode);
    });
  }, [rawExams, currentUser?.tradeId, trades, syllabi]);

  // Exams strictly matching the student's level or enrolled courses
  const myLevelExams: Exam[] = useMemo(() => {
    return tradeMatchedExams.filter((e: Exam) => {
      if (isLevelMatch(e.level, currentUser.level)) return true;
      if (e.courseCode && syllabi.some(s => s.courseCode === e.courseCode && isLevelMatch(s.level, currentUser.level))) {
        return true;
      }
      return false;
    });
  }, [tradeMatchedExams, currentUser?.level, syllabi]);

  // If the student's registered level has 0 exams (e.g. registered with Level 3),
  // automatically fallback to "all" so they are never stranded on an empty screen.
  const effectiveLevelFilter =
    selectedLevelFilter === "my_level" && myLevelExams.length === 0 && tradeMatchedExams.length > 0
      ? "all"
      : selectedLevelFilter;

  const levelMatchedExams: Exam[] = useMemo(() => {
    if (effectiveLevelFilter === "all") {
      return tradeMatchedExams;
    }
    if (effectiveLevelFilter === "my_level") {
      return myLevelExams;
    }
    return tradeMatchedExams.filter((e: Exam) => isLevelMatch(e.level, effectiveLevelFilter));
  }, [tradeMatchedExams, myLevelExams, effectiveLevelFilter]);

  // Final filtered list by type & course
  const filteredExams: Exam[] = useMemo(() => {
    return levelMatchedExams.filter((ex: Exam) => {
      if (filterType !== "all" && ex.type !== filterType) return false;
      if (filterCourse !== "all" && ex.courseCode !== filterCourse) return false;
      return true;
    });
  }, [levelMatchedExams, filterType, filterCourse]);

  // Available courses across syllabi and exams
  const availableCourses: { code: string; label: string }[] = useMemo(() => {
    const map = new Map<string, string>();
    syllabi.forEach(s => {
      if (s.courseCode) map.set(s.courseCode, `${s.courseCode} - ${s.title}`);
    });
    tradeMatchedExams.forEach((e: Exam) => {
      if (e.courseCode && !map.has(e.courseCode)) {
        map.set(e.courseCode, `${e.courseCode} - ${e.courseTitle || e.title}`);
      }
    });
    return Array.from(map.entries()).map(([code, label]) => ({ code, label }));
  }, [syllabi, tradeMatchedExams]);

  // Active Exam Hall Modal State
  const [activeExam, setActiveExam] = useState<Exam | null>(null);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);
  const [studentAnswers, setStudentAnswers] = useState<Record<string, any>>({});
  const [flaggedQuestions, setFlaggedQuestions] = useState<Record<string, boolean>>({});
  const [timeRemainingSeconds, setTimeRemainingSeconds] = useState<number>(0);
  const [tabSwitchViolations, setTabSwitchViolations] = useState(0);
  const [examStarted, setExamStarted] = useState(false);
  const [submittingAttempt, setSubmittingAttempt] = useState(false);
  const [completedAttempt, setCompletedAttempt] = useState<ExamAttempt | null>(null);
  const [violationToast, setViolationToast] = useState<string | null>(null);
  const [drawnQuestionIds, setDrawnQuestionIds] = useState<string[] | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isScreenShielded, setIsScreenShielded] = useState(false);
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setLiveNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const formatCountdownClock = (ms: number): string => {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(totalSec / 86400);
    const hrs = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    if (days > 0) return `${days}d ${pad(hrs)}h ${pad(mins)}m`;
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  };

  const activeQuestions: ExamQuestion[] = useMemo(() => {
    if (!activeExam) return [];
    if (drawnQuestionIds && drawnQuestionIds.length > 0) {
      const map = new Map(activeExam.questions.map((q) => [q.id, q]));
      return drawnQuestionIds.map((id) => map.get(id)).filter(Boolean) as ExamQuestion[];
    }
    return activeExam.questions;
  }, [activeExam, drawnQuestionIds]);

  // Interrupted Session Recovery State
  const [recoveredSession, setRecoveredSession] = useState<ActiveExamSessionBackup | null>(null);
  const [recoveredExam, setRecoveredExam] = useState<Exam | null>(null);
  const examStartedAtRef = useRef<string | null>(null);
  const blurTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Live refs to guarantee stable 5-second proctoring heartbeats without interval thrashing
  const timeRemainingSecondsRef = useRef(timeRemainingSeconds);
  timeRemainingSecondsRef.current = timeRemainingSeconds;

  const studentAnswersRef = useRef(studentAnswers);
  studentAnswersRef.current = studentAnswers;

  const tabSwitchViolationsRef = useRef(tabSwitchViolations);
  tabSwitchViolationsRef.current = tabSwitchViolations;

  const drawnQuestionIdsRef = useRef(drawnQuestionIds);
  drawnQuestionIdsRef.current = drawnQuestionIds;

  const currentQuestionIdxRef = useRef(currentQuestionIdx);
  currentQuestionIdxRef.current = currentQuestionIdx;

  const extraTimeGrantedMinutesRef = useRef(0);
  const currentProctorStatusRef = useRef<"active" | "flagged" | "submitted" | "force_submitted">("active");
  const currentFlagReasonRef = useRef<string | undefined>(undefined);

  const isQuestionAnswered = (val: any): boolean => {
    if (val === undefined || val === null || val === "") return false;
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === "object") return Object.keys(val).length > 0;
    return true;
  };

  // Review Past Attempt Modal
  const [reviewAttempt, setReviewAttempt] = useState<ExamAttempt | null>(null);
  const [reviewExam, setReviewExam] = useState<Exam | null>(null);

  // Fullscreen examination hall state
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!(document.fullscreenElement || (document as any).webkitFullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    document.addEventListener("webkitfullscreenchange", handleFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
      document.removeEventListener("webkitfullscreenchange", handleFsChange);
    };
  }, []);

  const enterFullscreen = () => {
    try {
      if (typeof document !== "undefined") {
        const el = document.documentElement as any;
        if (el.requestFullscreen) {
          el.requestFullscreen().catch(() => {});
        } else if (el.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
        } else if (el.msRequestFullscreen) {
          el.msRequestFullscreen();
        }
      }
    } catch (e) {}
  };

  const exitFullscreen = () => {
    try {
      if (typeof document !== "undefined") {
        const doc = document as any;
        if (doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement) {
          if (doc.exitFullscreen) {
            doc.exitFullscreen().catch(() => {});
          } else if (doc.webkitExitFullscreen) {
            doc.webkitExitFullscreen();
          } else if (doc.msExitFullscreen) {
            doc.msExitFullscreen();
          }
        }
      }
    } catch (e) {}
  };

  const toggleFullscreen = () => {
    if (typeof document !== "undefined" && (document.fullscreenElement || (document as any).webkitFullscreenElement)) {
      exitFullscreen();
    } else {
      enterFullscreen();
    }
  };

  // Live timer for countdowns
  const [currentTime, setCurrentTime] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const getReviewUnlockStatus = (attempt?: ExamAttempt | null, exam?: Exam | null) => {
    if (!attempt || !exam) {
      return { isLocked: true, reason: "No assessment data available", remainingMs: 0, unlockTime: null, isManualLock: true };
    }

    // 1. If instructor explicitly toggled "Release Answers" for this exam, unlock for all students
    if (exam.resultsReleased) {
      return { isLocked: false, reason: "Results released by instructor.", remainingMs: 0, unlockTime: null, isManualLock: false };
    }

    // 2. If instructor set mode to manual_release or turned off showResultsImmediately
    if (exam.showResultsImmediately === false || exam.resultsReleaseMode === "manual_release") {
      return {
        isLocked: true,
        reason: "Detailed answers, resources, and question explanations are held by the instructor to protect test integrity.",
        remainingMs: 0,
        unlockTime: null,
        isManualLock: true
      };
    }

    // 3. If mode is after_due_date: lock until the common class deadline passes
    if (exam.resultsReleaseMode === "after_due_date" && exam.dueDate) {
      const dueMs = new Date(exam.dueDate).getTime();
      const remainingMs = Math.max(0, dueMs - currentTime);
      if (remainingMs > 0) {
        return {
          isLocked: true,
          reason: "Answers will unlock for all students simultaneously after the class submission deadline.",
          remainingMs,
          unlockTime: new Date(dueMs),
          isManualLock: false
        };
      }
      return { isLocked: false, reason: "Class submission deadline has passed.", remainingMs: 0, unlockTime: null, isManualLock: false };
    }

    // 4. If mode is immediate:
    if (exam.resultsReleaseMode === "immediate" || exam.showResultsImmediately === true) {
      return { isLocked: false, reason: "Practice quiz solutions available.", remainingMs: 0, unlockTime: null, isManualLock: false };
    }

    // Default fallback: protect integrity by keeping locked until teacher releases
    return {
      isLocked: true,
      reason: "Answers and resources are held until released by your instructor.",
      remainingMs: 0,
      unlockTime: null,
      isManualLock: true
    };
  };

  const formatRemainingTime = (ms: number) => {
    const totalSec = Math.ceil(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    if (m >= 60) {
      const h = Math.floor(m / 60);
      const remM = m % 60;
      return `${h}h ${remM}m ${s < 10 ? "0" : ""}${s}s`;
    }
    return `${m}m ${s < 10 ? "0" : ""}${s}s`;
  };

  const timerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    let isMounted = true;

    // 1. Real-time live Firestore subscription for exams
    const unsubExams = subscribeToExams((freshExams) => {
      if (!isMounted) return;
      setRawExams(freshExams);
      setLoading(false);
    });

    // 2. Real-time live Firestore subscription for this student's exam attempts only
    const unsubAttempts = subscribeToStudentExamAttempts(currentUser.uid, (mine) => {
      if (!isMounted) return;
      setMyAttempts(mine);
    });

    // 3. Initial load & local cache retrieval
    loadData();

    return () => {
      isMounted = false;
      unsubExams();
      unsubAttempts();
    };
  }, [currentUser?.uid]);

  const handleManualSync = async () => {
    setSyncing(true);
    await loadData();
    setTimeout(() => setSyncing(false), 500);
  };

  const submitInterruptedExpiredAttempt = async (
    saved: ActiveExamSessionBackup,
    exam: Exam,
    pastAttempts: ExamAttempt[]
  ) => {
    try {
      const pastForExam = pastAttempts.filter(a => a.examId === exam.id);
      const attemptNum = pastForExam.length + 1;
      const attemptId = `${exam.id}_${saved.studentUid}_${attemptNum}`;
      const autoRes = calculateAutoGrade(exam, saved.answers || {});
      const timeSpentSeconds = exam.timeLimitMinutes > 0 ? exam.timeLimitMinutes * 60 : 60;

      const attemptPayload: ExamAttempt = {
        id: attemptId,
        examId: exam.id,
        examTitle: exam.title,
        courseCode: exam.courseCode,
        studentUid: currentUser.uid,
        studentName: currentUser.fullName,
        studentUsername: currentUser.username,
        studentTradeId: currentUser.tradeId,
        studentLevel: currentUser.level,
        attemptNumber: attemptNum,
        answers: saved.answers || {},
        score: autoRes.score,
        maxScore: autoRes.maxScore,
        percentage: autoRes.percentage,
        passed: autoRes.passed,
        status: autoRes.hasSubjectiveQuestions ? "submitted" : "graded",
        startedAt: saved.startedAt,
        submittedAt: new Date().toISOString(),
        timeSpentSeconds,
        tabSwitchCount: saved.tabSwitchViolations || 0,
        questionGrades: autoRes.questionGrades,
        gradedAt: autoRes.hasSubjectiveQuestions ? undefined : new Date().toISOString(),
        gradedBy: autoRes.hasSubjectiveQuestions ? undefined : "Automated Engine"
      };

      await saveExamAttempt(attemptPayload);
      setMyAttempts(prev => [attemptPayload, ...prev]);
      clearActiveSession(currentUser.uid);
      alert(`⏰ Interrupted Exam: Time for "${exam.title}" elapsed while offline/power off. Your saved progress has been automatically graded and submitted.`);
    } catch (err) {
      console.error("Failed to auto-submit expired interrupted exam:", err);
    }
  };

  const loadData = async () => {
    // 1. Instant Cache Load: Display local cached exams and attempts in 0ms so slow internet never blocks student
    if (typeof window !== "undefined") {
      try {
        const cachedRawExams = localStorage.getItem("syllabus_platform_exams_v1");
        const studentAttemptsKey = `syllabus_platform_exam_attempts_v1_${currentUser.uid}`;
        const rawAttempts = localStorage.getItem(studentAttemptsKey) || localStorage.getItem("syllabus_platform_exam_attempts_v1");
        if (cachedRawExams) {
          const cachedAll: Exam[] = JSON.parse(cachedRawExams);
          setRawExams(cachedAll);
          if (rawAttempts) {
            const cachedAttempts: ExamAttempt[] = JSON.parse(rawAttempts);
            setMyAttempts(cachedAttempts.filter(a => a.studentUid === currentUser.uid));
          }
          setLoading(false);
        }
      } catch (e) {}
    }

    try {
      // 2. Fetch network data with 5s timeout safeguard
      const timeoutPromise = new Promise<{ timeout: true }>(resolve => setTimeout(() => resolve({ timeout: true }), 5000));
      const fetchPromise = Promise.all([
        getExams(),
        getExamAttemptsForStudent(currentUser.uid),
        getAllTrades()
      ]);

      const result = await Promise.race([fetchPromise, timeoutPromise]);
      if ("timeout" in result) {
        console.warn("Exams network fetch timed out; continuing with cached data");
        setLoading(false);
        return;
      }

      const [allExams, attemptsList, tradesList] = result;
      setRawExams(allExams);
      setMyAttempts(attemptsList);
      if (tradesList && tradesList.length > 0) {
        setTrades(tradesList);
      }

      // Check for an interrupted session saved in localStorage
      const savedSession = getActiveSession(currentUser.uid);
      if (savedSession) {
        const targetExam = allExams.find(e => e.id === savedSession.examId);
        if (targetExam) {
          const now = Date.now();
          const lastSavedMs = new Date(savedSession.lastSavedAt).getTime();
          const elapsedSec = Math.max(0, Math.floor((now - lastSavedMs) / 1000));
          let remainingSec = savedSession.timeRemainingSeconds;
          if (targetExam.timeLimitMinutes > 0) {
            remainingSec = Math.max(0, savedSession.timeRemainingSeconds - elapsedSec);
          }

          if (targetExam.timeLimitMinutes > 0 && remainingSec <= 0) {
            // Time expired while power was off or browser closed
            await submitInterruptedExpiredAttempt(savedSession, targetExam, attemptsList);
          } else {
            // Can be resumed
            setRecoveredSession({
              ...savedSession,
              timeRemainingSeconds: remainingSec
            });
            setRecoveredExam(targetExam);
          }
        } else {
          clearActiveSession(currentUser.uid);
        }
      }
    } catch (e) {
      console.error("Error loading student exams:", e);
    } finally {
      setLoading(false);
    }
  };

  // Continuous Auto-Save to localStorage to survive power cuts, battery loss, or accidental closes
  useEffect(() => {
    if (!examStarted || !activeExam || !currentUser?.uid) return;

    const backup: ActiveExamSessionBackup = {
      examId: activeExam.id,
      studentUid: currentUser.uid,
      answers: studentAnswers,
      flaggedQuestions,
      currentQuestionIdx,
      timeRemainingSeconds,
      startedAt: examStartedAtRef.current || new Date().toISOString(),
      lastSavedAt: new Date().toISOString(),
      tabSwitchViolations,
      drawnQuestionIds: drawnQuestionIds || undefined
    };
    saveActiveSession(backup);
  }, [
    examStarted,
    activeExam,
    studentAnswers,
    flaggedQuestions,
    currentQuestionIdx,
    timeRemainingSeconds,
    tabSwitchViolations,
    drawnQuestionIds,
    currentUser?.uid
  ]);

  // Prevent accidental window / tab close or browser navigation during active exams
  useEffect(() => {
    if (!examStarted) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "You have an active examination in progress. Exiting or reloading may affect your score.";
      return e.returnValue;
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [examStarted]);

  // Anti-Cheating: Detect Window Blur / Tab Switching with 5-second Grace Period
  useEffect(() => {
    if (!examStarted || !activeExam || !activeExam.enableAntiCheating) return;

    const recordViolation = (reason: string) => {
      setTabSwitchViolations(prev => {
        const next = prev + 1;
        tabSwitchViolationsRef.current = next;
        currentProctorStatusRef.current = "flagged";
        currentFlagReasonRef.current = `Suspicious Activity: ${reason} (Strike #${next})`;

        setViolationToast(`🚨 Proctoring Alert: ${reason}! (Strike #${next})`);
        setTimeout(() => setViolationToast(null), 5000);

        // Immediately transmit flagged suspicious strike to instructor in real-time
        if (activeExam && currentUser) {
          const livePayload: LiveProctoringSession = {
            id: `${activeExam.id}_${currentUser.uid}`,
            examId: activeExam.id,
            examTitle: activeExam.title,
            courseCode: activeExam.courseCode,
            studentUid: currentUser.uid,
            studentName: currentUser.fullName,
            studentUsername: currentUser.username,
            studentLevel: currentUser.level,
            studentTradeId: currentUser.tradeId,
            status: "flagged",
            flagReason: `Suspicious: ${reason} (Strike #${next})`,
            startedAt: examStartedAtRef.current || new Date().toISOString(),
            lastHeartbeat: new Date().toISOString(),
            timeLimitMinutes: activeExam.timeLimitMinutes,
            timeRemainingSeconds: timeRemainingSecondsRef.current,
            extraTimeGrantedMinutes: extraTimeGrantedMinutesRef.current,
            tabSwitchViolations: next,
            answeredQuestionsCount: Object.keys(studentAnswersRef.current).filter(k => isQuestionAnswered(studentAnswersRef.current[k])).length,
            totalQuestions: activeExam.questions.length,
            currentQuestionIndex: currentQuestionIdxRef.current
          };
          saveLiveProctoringSession(livePayload).catch(() => {});
        }

        // Auto-submit if maxTabSwitches limit is configured and reached
        if (activeExam?.enableAntiCheating && activeExam?.maxTabSwitches && activeExam.maxTabSwitches > 0 && next >= activeExam.maxTabSwitches) {
          setViolationToast(`🚨 Maximum tab-switch limit (${activeExam.maxTabSwitches}) reached! Auto-submitting exam...`);
          setTimeout(() => {
            finalizeSubmission(true, "tab_switch_limit");
          }, 300);
        }

        return next;
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        recordViolation("Tab switched or browser minimized");
      }
    };

    const handleBlur = () => {
      // 5-second grace period: prevents strikes from brief OS popups (antivirus alert, battery low, system prompt)
      if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = setTimeout(() => {
        recordViolation("Window focus lost for more than 5 seconds");
      }, 5000);
    };

    const handleFocus = () => {
      // Regained focus within 5 seconds -> cancel strike
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current);
        blurTimeoutRef.current = null;
      }
    };

    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [examStarted, activeExam]);

  // Countdown Timer
  useEffect(() => {
    if (!examStarted || !activeExam || activeExam.timeLimitMinutes <= 0) return;

    timerRef.current = setInterval(() => {
      setTimeRemainingSeconds(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current!);
          handleAutoSubmitTimeUp();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [examStarted, activeExam]);

  // Anti-Cheating: Block Copying, Right-Click Context Menu, Page Saving & Printing
  useEffect(() => {
    if (!examStarted) return;

    // 1. Block right click / context menu
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      setViolationToast("⚠️ Right-click context menu is disabled during exams.");
      setTimeout(() => setViolationToast(null), 3500);
      return false;
    };

    // 2. Block copy and cut outside answer input fields
    const handleCopyCut = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea") return;

      e.preventDefault();
      setViolationToast("⚠️ Copying exam questions is strictly prohibited.");
      setTimeout(() => setViolationToast(null), 3500);
      return false;
    };

    // 3. Block selection outside input fields
    const handleSelectStart = (e: Event) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag !== "input" && tag !== "textarea") {
        e.preventDefault();
        return false;
      }
    };

    // 4. Block keyboard shortcuts: Ctrl+C (outside inputs), Ctrl+S (save page), Ctrl+P (print), Ctrl+U (source), F12 (devtools)
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Block Save (Ctrl+S / Cmd+S), Print (Ctrl+P / Cmd+P), View Source (Ctrl+U / Cmd+U)
      if (isCtrlOrMeta && (key === "s" || key === "p" || key === "u")) {
        e.preventDefault();
        setViolationToast("⚠️ Saving, printing, or downloading exam pages is prohibited.");
        setTimeout(() => setViolationToast(null), 3500);
        return false;
      }

      // Block DevTools shortcuts: F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C
      if (
        e.key === "F12" ||
        (isCtrlOrMeta && e.shiftKey && (key === "i" || key === "j" || key === "c"))
      ) {
        e.preventDefault();
        setViolationToast("⚠️ Developer tools inspection is blocked during exams.");
        setTimeout(() => setViolationToast(null), 3500);
        return false;
      }

      // Block Screenshot & Snipping Shortcuts (PrintScreen, Win+Shift+S, Cmd+Shift+3/4/5)
      if (
        e.key === "PrintScreen" ||
        (e.metaKey && e.shiftKey && (key === "s" || key === "3" || key === "4" || key === "5"))
      ) {
        e.preventDefault();
        setIsScreenShielded(true);
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText("Screenshots are disabled during exams.").catch(() => {});
        }
        setViolationToast("🚫 Screenshots & screen snipping are strictly blocked during exams!");
        setTimeout(() => setViolationToast(null), 4000);
        setTimeout(() => setIsScreenShielded(false), 3000);
        return false;
      }

      // Block Copy (Ctrl+C / Cmd+C) outside answer inputs
      if (isCtrlOrMeta && key === "c") {
        const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
        if (tag !== "input" && tag !== "textarea") {
          e.preventDefault();
          setViolationToast("⚠️ Copying exam content is strictly prohibited.");
          setTimeout(() => setViolationToast(null), 3500);
          return false;
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen") {
        setIsScreenShielded(true);
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText("Screenshots are disabled during exams.").catch(() => {});
        }
        setViolationToast("🚫 PrintScreen detected! Clipboard cleared & incident logged.");
        setTimeout(() => setViolationToast(null), 4000);
        setTimeout(() => setIsScreenShielded(false), 3000);
      }
    };

    // Instant Privacy Shield on window blur / OS snipping overlay
    const handleShieldBlur = () => setIsScreenShielded(true);
    const handleShieldFocus = () => setIsScreenShielded(false);

    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("copy", handleCopyCut);
    document.addEventListener("cut", handleCopyCut);
    document.addEventListener("selectstart", handleSelectStart);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleShieldBlur);
    window.addEventListener("focus", handleShieldFocus);

    return () => {
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("copy", handleCopyCut);
      document.removeEventListener("cut", handleCopyCut);
      document.removeEventListener("selectstart", handleSelectStart);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleShieldBlur);
      window.removeEventListener("focus", handleShieldFocus);
      setIsScreenShielded(false);
    };
  }, [examStarted]);

  // Real-Time Proctoring Listener & Heartbeat Sync (Stable: does not thrash timer every second)
  useEffect(() => {
    if (!examStarted || !activeExam || !currentUser?.uid) return;

    extraTimeGrantedMinutesRef.current = 0;
    currentProctorStatusRef.current = "active";
    currentFlagReasonRef.current = undefined;

    // 1. Reactive listener: receive instructor actions (extra time, force-submit, flag)
    const unsub = subscribeToStudentLiveSession(currentUser.uid, activeExam.id, (live) => {
      if (!live) return;

      // Update flag status locally so heartbeats preserve it
      if (live.status === "flagged") {
        currentProctorStatusRef.current = "flagged";
        currentFlagReasonRef.current = live.flagReason;
      } else if (live.status === "active") {
        currentProctorStatusRef.current = "active";
        currentFlagReasonRef.current = undefined;
      }

      // Handle extra time grant from teacher
      if (live.extraTimeGrantedMinutes > extraTimeGrantedMinutesRef.current) {
        const addedMins = live.extraTimeGrantedMinutes - extraTimeGrantedMinutesRef.current;
        extraTimeGrantedMinutesRef.current = live.extraTimeGrantedMinutes;
        setTimeRemainingSeconds(prev => prev + (addedMins * 60));
        setViolationToast(`⏱️ Proctor Notice: Instructor granted you +${addedMins} minute(s) extra time!`);
        setTimeout(() => setViolationToast(null), 6000);
      }

      // Handle remote call-in / force submit
      if (live.forceSubmitRequested || live.status === "force_submitted") {
        alert("⚠️ Proctoring Notice: Your assessment has been force-submitted by the instructor.");
        finalizeSubmission(true);
      }
    });

    return () => {
      unsub();
    };
  }, [examStarted, activeExam?.id, currentUser?.uid]);

  // Resume or Discard Interrupted Session
  const handleResumeRecoveredSession = () => {
    if (!recoveredSession || !recoveredExam) return;
    setActiveExam(recoveredExam);
    setStudentAnswers(recoveredSession.answers || {});
    setFlaggedQuestions(recoveredSession.flaggedQuestions || {});
    setCurrentQuestionIdx(recoveredSession.currentQuestionIdx || 0);
    setTimeRemainingSeconds(recoveredSession.timeRemainingSeconds);
    setTabSwitchViolations(recoveredSession.tabSwitchViolations || 0);
    setDrawnQuestionIds(recoveredSession.drawnQuestionIds || null);
    setSubmitError(null);
    examStartedAtRef.current = recoveredSession.startedAt;
    setExamStarted(true);
    setRecoveredSession(null);
    setRecoveredExam(null);
    if (recoveredExam.requireFullscreen !== false) enterFullscreen();
  };

  const handleDiscardRecoveredSession = () => {
    if (confirm("Are you sure you want to discard this interrupted exam session? Your saved answers will be deleted.")) {
      if (currentUser?.uid) clearActiveSession(currentUser.uid);
      setRecoveredSession(null);
      setRecoveredExam(null);
    }
  };

  const getStudentOverride = (exam: Exam) => {
    if (!exam.studentOverrides) return undefined;
    const uname = currentUser.username?.trim();
    return (
      exam.studentOverrides[currentUser.uid] ||
      (uname ? exam.studentOverrides[uname] : undefined) ||
      (uname ? exam.studentOverrides[uname.toLowerCase()] : undefined)
    );
  };

  // Start Exam Flow
  const handleOpenExamPreScreen = (exam: Exam) => {
    const override = getStudentOverride(exam);
    const extraMins = override?.extraMinutes || 0;
    const effectiveTimeMins = exam.timeLimitMinutes > 0 ? exam.timeLimitMinutes + extraMins : 0;

    setActiveExam(exam);
    setExamStarted(false);
    setCurrentQuestionIdx(0);
    setStudentAnswers({});
    setFlaggedQuestions({});
    setTabSwitchViolations(0);
    setDrawnQuestionIds(null);
    setSubmitError(null);
    setCompletedAttempt(null);
    setTimeRemainingSeconds(effectiveTimeMins * 60);
    examStartedAtRef.current = null;
  };

  const handleStartExamConfirmed = () => {
    const startedAt = new Date().toISOString();
    examStartedAtRef.current = startedAt;
    setSubmitError(null);

    // Question Bank Random Subset Draw + Shuffling
    let chosenIds: string[] | null = null;
    if (activeExam) {
      let pool = [...activeExam.questions];
      if (activeExam.shuffleQuestions || (activeExam.questionDrawCount && activeExam.questionDrawCount > 0)) {
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
      }
      if (activeExam.questionDrawCount && activeExam.questionDrawCount > 0 && activeExam.questionDrawCount < pool.length) {
        pool = pool.slice(0, activeExam.questionDrawCount);
      }
      if (pool.length !== activeExam.questions.length || activeExam.shuffleQuestions) {
        chosenIds = pool.map((q) => q.id);
      }
    }
    setDrawnQuestionIds(chosenIds);
    setExamStarted(true);
    if (activeExam?.requireFullscreen !== false) enterFullscreen();

    if (activeExam) {
      const initialLiveSession: LiveProctoringSession = {
        id: `${activeExam.id}_${currentUser.uid}`,
        examId: activeExam.id,
        examTitle: activeExam.title,
        courseCode: activeExam.courseCode,
        studentUid: currentUser.uid,
        studentName: currentUser.fullName,
        studentUsername: currentUser.username,
        studentLevel: currentUser.level,
        studentTradeId: currentUser.tradeId,
        status: "active",
        startedAt,
        lastHeartbeat: startedAt,
        timeLimitMinutes: activeExam.timeLimitMinutes,
        timeRemainingSeconds: activeExam.timeLimitMinutes > 0 ? activeExam.timeLimitMinutes * 60 : 0,
        extraTimeGrantedMinutes: 0,
        tabSwitchViolations: 0,
        answeredQuestionsCount: 0,
        totalQuestions: activeExam.questions.length,
        currentQuestionIndex: 0
      };
      saveLiveProctoringSession(initialLiveSession);
    }
  };

  // Select Answer
  const handleAnswerChange = (questionId: string, answerValue: any) => {
    setStudentAnswers(prev => ({
      ...prev,
      [questionId]: answerValue
    }));
  };

  // Toggle Flag Question
  const handleToggleFlag = (questionId: string) => {
    setFlaggedQuestions(prev => ({
      ...prev,
      [questionId]: !prev[questionId]
    }));
  };

  // Auto-Submit When Timer Reaches 0
  const handleAutoSubmitTimeUp = () => {
    setViolationToast("⏰ Time limit reached! Your examination has been automatically submitted.");
    finalizeSubmission(true);
  };

  // Manual Submit
  const handleManualSubmit = () => {
    if (!activeExam) return;
    const answeredCount = Object.keys(studentAnswers).filter(k => isQuestionAnswered(studentAnswers[k])).length;
    const unansweredCount = activeQuestions.length - answeredCount;

    let confirmMsg = `Are you sure you want to submit your assessment?`;
    if (unansweredCount > 0) {
      confirmMsg = `You have ${unansweredCount} unanswered question(s). Are you sure you want to submit?`;
    }

    if (confirm(confirmMsg)) {
      finalizeSubmission(false);
    }
  };

  const finalizeSubmission = async (forcedTimeUp = false, autoReason?: string) => {
    if (!activeExam) return;
    setSubmittingAttempt(true);
    setSubmitError(null);

    if (timerRef.current) clearInterval(timerRef.current);

    try {
      const pastAttemptsForExam = myAttempts.filter(a => a.examId === activeExam.id);
      const attemptNum = pastAttemptsForExam.length + 1;
      const attemptId = `${activeExam.id}_${currentUser.uid}_${attemptNum}`;

      const latestAnswers = studentAnswersRef.current;
      const latestDrawnIds = drawnQuestionIdsRef.current || undefined;
      const latestRemainingSec = timeRemainingSecondsRef.current;
      const latestViolations = tabSwitchViolationsRef.current;

      // Calculate automated score against drawn subset (or full pool)
      const autoRes = calculateAutoGrade(activeExam, latestAnswers, latestDrawnIds);
      const overrideExtraMins = getStudentOverride(activeExam)?.extraMinutes || 0;
      const effectiveTimeLimit = activeExam.timeLimitMinutes > 0 ? activeExam.timeLimitMinutes + overrideExtraMins : 0;
      const timeSpentSeconds = effectiveTimeLimit > 0
        ? Math.max(1, (effectiveTimeLimit * 60) - latestRemainingSec)
        : 60;

      const attemptPayload: ExamAttempt = {
        id: attemptId,
        examId: activeExam.id,
        examTitle: activeExam.title,
        courseCode: activeExam.courseCode,
        studentUid: currentUser.uid,
        studentName: currentUser.fullName,
        studentUsername: currentUser.username,
        studentTradeId: currentUser.tradeId,
        studentLevel: currentUser.level,
        attemptNumber: attemptNum,
        answers: latestAnswers,
        score: autoRes.score,
        maxScore: autoRes.maxScore,
        percentage: autoRes.percentage,
        passed: autoRes.passed,
        status: autoRes.hasSubjectiveQuestions ? "submitted" : "graded",
        startedAt: examStartedAtRef.current || new Date(Date.now() - (timeSpentSeconds * 1000)).toISOString(),
        submittedAt: new Date().toISOString(),
        timeSpentSeconds,
        tabSwitchCount: latestViolations,
        drawnQuestionIds: latestDrawnIds,
        autoSubmittedReason: autoReason || (forcedTimeUp ? "time_expired" : undefined),
        questionGrades: autoRes.questionGrades,
        gradedAt: autoRes.hasSubjectiveQuestions ? undefined : new Date().toISOString(),
        gradedBy: autoRes.hasSubjectiveQuestions ? undefined : "Automated Engine"
      };

      await saveExamAttempt(attemptPayload);
      clearActiveSession(currentUser.uid);
      setMyAttempts(prev => [attemptPayload, ...prev]);
      setCompletedAttempt(attemptPayload);
      setExamStarted(false);
      exitFullscreen();

      // Update live session status to submitted
      try {
        const livePayload: LiveProctoringSession = {
          id: `${activeExam.id}_${currentUser.uid}`,
          examId: activeExam.id,
          examTitle: activeExam.title,
          courseCode: activeExam.courseCode,
          studentUid: currentUser.uid,
          studentName: currentUser.fullName,
          studentUsername: currentUser.username,
          studentLevel: currentUser.level,
          studentTradeId: currentUser.tradeId,
          status: "submitted",
          startedAt: examStartedAtRef.current || new Date().toISOString(),
          lastHeartbeat: new Date().toISOString(),
          timeLimitMinutes: activeExam.timeLimitMinutes,
          timeRemainingSeconds: 0,
          extraTimeGrantedMinutes: 0,
          tabSwitchViolations,
          answeredQuestionsCount: activeExam.questions.length,
          totalQuestions: activeExam.questions.length,
          currentQuestionIndex: activeExam.questions.length - 1
        };
        await saveLiveProctoringSession(livePayload);
      } catch (e) {}
    } catch (e) {
      console.error("Failed to submit exam attempt:", e);
      setSubmitError("Submission failed due to a connection issue. Your answers are safely backed up locally — please check your internet and click Retry Submit.");
    } finally {
      setSubmittingAttempt(false);
    }
  };

  const handleCloseExamHall = () => {
    clearActiveSession(currentUser.uid);
    exitFullscreen();
    setActiveExam(null);
    setExamStarted(false);
    setCompletedAttempt(null);
    examStartedAtRef.current = null;
  };

  // Open Review of Past Attempt
  const handleOpenReview = (attempt: ExamAttempt) => {
    const parentExam = rawExams.find(e => e.id === attempt.examId) || null;
    setReviewAttempt(attempt);
    setReviewExam(parentExam);
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F]/60 p-12 text-center text-xs font-mono text-[#A1A1AA]">
        <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#EAEAE6] border-t-transparent mb-3" />
        Loading your class examinations &amp; practice quizzes...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#2E2E34] pb-5">
        <div>
          <h2 className="text-base font-extrabold text-white flex items-center space-x-2">
            <FileQuestion className="h-5 w-5 text-[#EAEAE6]" />
            <span>Examinations &amp; Knowledge Checks</span>
          </h2>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Take official timed course exams, complete self-paced practice quizzes, and review your scores.
          </p>
        </div>

        {/* Sync Latest Button */}
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncing}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#141416] hover:bg-slate-800 border border-[#2E2E34] text-[#EAEAE6] hover:text-[#EAEAE6] transition-all shadow-sm active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            <span>Sync Latest</span>
          </button>
        </div>
      </div>

      {/* Filters & Cohort Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#1C1C1F]/50 p-3 rounded-2xl border border-[#2E2E34]">
        {/* Cohort Level Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-mono text-[#A1A1AA] uppercase font-bold mr-1">Class:</span>
          <div className="flex items-center rounded-xl bg-[#141416] p-0.5 border border-[#2E2E34]">
            <button
              type="button"
              onClick={() => setSelectedLevelFilter("my_level")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all ${
                effectiveLevelFilter === "my_level"
                  ? "bg-[#EAEAE6] text-[#141416]"
                  : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              My Class ({currentUser.level || "All"}) ({myLevelExams.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedLevelFilter("all")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all ${
                effectiveLevelFilter === "all"
                  ? "bg-[#EAEAE6] text-[#141416]"
                  : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              All Levels ({tradeMatchedExams.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedLevelFilter("Level 5")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all ${
                effectiveLevelFilter === "Level 5"
                  ? "bg-[#EAEAE6] text-[#141416]"
                  : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              Level 5
            </button>
            <button
              type="button"
              onClick={() => setSelectedLevelFilter("Level 4")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all ${
                effectiveLevelFilter === "Level 4"
                  ? "bg-[#EAEAE6] text-[#141416]"
                  : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              Level 4
            </button>
          </div>
        </div>

        {/* Assessment Type & Subject Filter */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-xl bg-[#141416] p-0.5 border border-[#2E2E34]">
            <button
              onClick={() => setFilterType("all")}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                filterType === "all" ? "bg-[#EAEAE6] text-[#141416] font-bold" : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              All Tests
            </button>
            <button
              onClick={() => setFilterType("quiz")}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                filterType === "quiz" ? "bg-[#EAEAE6] text-[#141416] font-bold" : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              Quizzes
            </button>
            <button
              onClick={() => setFilterType("exam")}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                filterType === "exam" ? "bg-[#EAEAE6] text-[#141416] font-bold" : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              Exams
            </button>
          </div>

          <select
            value={filterCourse}
            onChange={(e) => setFilterCourse(e.target.value)}
            className="rounded-xl bg-[#141416] border border-[#2E2E34] px-3 py-1.5 text-xs font-semibold text-[#EAEAE6] focus:border-[#EAEAE6] focus:outline-none"
          >
            <option value="all">All Courses</option>
            {availableCourses.map((c: { code: string; label: string }) => (
              <option key={c.code} value={c.code}>{c.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Interrupted Session Recovery Alert Banner */}
      {recoveredSession && recoveredExam && !activeExam && (
        <div className="rounded-3xl border-2 border-[#EAEAE6]/50 bg-gradient-to-r from-cyan-950/70 via-[#141416] to-slate-900/90 p-5 sm:p-6 shadow-2xl backdrop-blur-md animate-in slide-in-from-top-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start space-x-3.5">
              <div className="p-3 rounded-2xl bg-[#EAEAE6]/20 text-[#EAEAE6] border border-[#EAEAE6]/40 shrink-0 shadow-lg">
                <RotateCcw className="h-6 w-6 animate-spin" style={{ animationDuration: '6s' }} />
              </div>
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <span className="inline-flex items-center rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 text-[10px] font-mono font-bold uppercase">
                    Interrupted Session Detected
                  </span>
                  <span className="text-xs font-mono text-[#EAEAE6] font-bold">{recoveredExam.courseCode}</span>
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-white">
                  Unfinished Assessment: {recoveredExam.title}
                </h3>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  We automatically preserved your test session, answers, and remaining time from an unexpected interruption (power cut, battery loss, or restart).
                  {recoveredExam.timeLimitMinutes > 0 && (
                    <span className="ml-1 text-[#EAEAE6] font-mono font-semibold">
                      Time Remaining: {Math.floor(recoveredSession.timeRemainingSeconds / 60)}m {recoveredSession.timeRemainingSeconds % 60}s.
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-2.5 shrink-0 self-end sm:self-center">
              <button
                onClick={handleDiscardRecoveredSession}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[#A1A1AA] hover:text-rose-400 bg-[#141416] border border-[#2E2E34] hover:border-rose-500/40 transition-all"
              >
                Discard
              </button>
              <button
                onClick={handleResumeRecoveredSession}
                className="inline-flex items-center space-x-2 px-6 py-2.5 rounded-xl text-xs font-black text-[#141416] bg-emerald-500 hover:bg-emerald-500 transition-all shadow-xl active:scale-95"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Resume in Fullscreen</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tests Grid */}
      {filteredExams.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#2E2E34] bg-[#1C1C1F]/30 p-10 text-center">
          <FileQuestion className="mx-auto h-12 w-12 text-[#71717A] mb-3" />
          <h3 className="text-base font-bold text-white">No Assessments Posted Yet</h3>
          <p className="text-xs text-[#A1A1AA] max-w-md mx-auto mt-1">
            {effectiveLevelFilter === "my_level" 
              ? `Your instructor hasn't scheduled any formal exams or quizzes for your level (${currentUser.level || "your class"}) yet. Switch to "All Levels" above to see all published tests.`
              : `No assessments found matching the selected filter criteria.`}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredExams.map((exam: Exam) => {
            const isExam = exam.type === "exam";
            const examAttempts = myAttempts.filter(a => a.examId === exam.id);
            const latestAttempt = examAttempts[0]; // sorted newest first
            const override = getStudentOverride(exam);
            const baseMax = exam.maxAttempts > 0
              ? Math.max(exam.maxAttempts, override?.attemptsUsedAtGrant || 0)
              : 0;
            const effectiveMaxAttempts = baseMax > 0 ? baseMax + (override?.extraAttempts || 0) : 0;
            const hasAttemptsRemaining = effectiveMaxAttempts === 0 || examAttempts.length < effectiveMaxAttempts;
            const nowMs = liveNowMs;
            const opensAtMs = exam.availableFrom ? new Date(exam.availableFrom).getTime() : null;
            const effectiveDueStr = override?.extendedDueDate || exam.dueDate;
            const closesAtMs = effectiveDueStr ? new Date(effectiveDueStr).getTime() : null;
            const grantedAfterClose = Boolean(
              override?.grantedAt &&
              !override?.extendedDueDate &&
              exam.dueDate &&
              new Date(override.grantedAt).getTime() > new Date(exam.dueDate).getTime()
            );
            const isNotOpenYet = Boolean(!override && opensAtMs && nowMs < opensAtMs);
            const isWindowClosed = Boolean(!override?.ignoreDeadline && !grantedAfterClose && closesAtMs && nowMs > closesAtMs);
            const msUntilOpen = opensAtMs ? Math.max(0, opensAtMs - nowMs) : 0;
            const msUntilClose = closesAtMs ? Math.max(0, closesAtMs - nowMs) : 0;
            const isPassed = latestAttempt?.passed;

            return (
              <div
                key={exam.id}
                className="flex flex-col justify-between rounded-3xl border border-[#2E2E34] bg-[#1C1C1F] p-5 shadow-xl hover:border-[#EAEAE6]/50 transition-all group relative overflow-hidden"
              >
                {/* Accent top stripe */}
                <div className={`absolute top-0 left-0 right-0 h-1.5 ${
                  isExam 
                    ? "bg-gradient-to-r from-purple-500 via-indigo-500 to-purple-600" 
                    : "bg-gradient-to-r from-cyan-500 via-teal-400 to-emerald-500"
                }`} />

                <div>
                  {/* Badge Bar */}
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center space-x-1 rounded-md px-2 py-0.5 text-[10px] font-mono font-bold border ${
                        isExam 
                          ? "bg-purple-500/15 border-purple-500/30 text-purple-300"
                          : "bg-[#EAEAE6]/15 border-[#EAEAE6]/30 text-[#EAEAE6]"
                      }`}>
                        {isExam ? <Award className="h-3 w-3" /> : <HelpCircle className="h-3 w-3" />}
                        <span className="uppercase">{exam.type}</span>
                      </span>

                      <span className="rounded-md bg-[#141416]/60 backdrop-blur-sm border border-[#2E2E34]/60 px-2 py-0.5 text-[10px] font-mono text-[#EAEAE6]">
                        {exam.courseCode}
                      </span>
                    </div>

                    <span className="rounded-md bg-[#141416]/60 backdrop-blur-sm border border-[#2E2E34]/60 px-2 py-0.5 text-[10px] font-mono text-emerald-400">
                      {exam.totalPoints} Pts
                    </span>
                  </div>

                  <h3 className="text-base font-extrabold text-white group-hover:text-[#EAEAE6] transition-colors line-clamp-1 mb-1.5">
                    {exam.title}
                  </h3>

                  <p className="text-xs text-[#A1A1AA] line-clamp-2 leading-relaxed mb-4">
                    {exam.description || (exam.courseTitle ? `Assessment covering ${exam.courseTitle}` : "Interactive assessment")}
                  </p>

                  {/* Metadata Chips */}
                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono mb-4">
                    <div className="rounded-xl bg-[#141416]/50 backdrop-blur-md p-2 border border-[#2E2E34]/60">
                      <span className="text-[#71717A] block text-[10px]">TIME ALLOWED</span>
                      <span className="text-white font-bold flex items-center space-x-1 mt-0.5">
                        <Clock className="h-3 w-3 text-[#EAEAE6]" />
                        <span>{exam.timeLimitMinutes > 0 ? `${exam.timeLimitMinutes} Mins` : "Untimed"}</span>
                      </span>
                    </div>

                    <div className="rounded-xl bg-[#141416]/50 backdrop-blur-md p-2 border border-[#2E2E34]/60">
                      <span className="text-[#71717A] block text-[10px]">QUESTIONS</span>
                      <span className="text-white font-bold flex items-center space-x-1 mt-0.5">
                        <FileQuestion className="h-3 w-3 text-emerald-400" />
                        <span>{exam.questions.length} Items</span>
                      </span>
                    </div>
                  </div>

                  {/* Live Window Countdown Banner (when scheduled) */}
                  {isNotOpenYet ? (
                    <div className="rounded-xl p-2.5 mb-3 border border-amber-500/30 bg-amber-500/10 flex items-center justify-between text-[11px] font-mono text-amber-300">
                      <span className="inline-flex items-center space-x-1.5">
                        <Clock className="h-3.5 w-3.5 text-amber-400" />
                        <span>Opens in</span>
                      </span>
                      <span className="font-extrabold text-amber-200">{formatCountdownClock(msUntilOpen)}</span>
                    </div>
                  ) : !isWindowClosed && closesAtMs ? (
                    <div className={`rounded-xl p-2.5 mb-3 border flex items-center justify-between text-[11px] font-mono ${
                      msUntilClose < 10 * 60 * 1000
                        ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                        : msUntilClose < 30 * 60 * 1000
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    }`}>
                      <span className="inline-flex items-center space-x-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        <span>Window closes in</span>
                      </span>
                      <span className="font-extrabold">{formatCountdownClock(msUntilClose)}</span>
                    </div>
                  ) : null}

                  {/* Status Banner */}
                  {latestAttempt && (
                    <div className={`rounded-xl p-2.5 mb-4 border flex items-center justify-between text-xs font-mono ${
                      isPassed 
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                        : latestAttempt.status === "submitted"
                        ? "bg-amber-500/10 border-amber-500/30 text-amber-400"
                        : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                    }`}>
                      <div className="flex items-center space-x-1.5">
                        {isPassed ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                        <span>
                          {latestAttempt.status === "submitted" 
                            ? "Submitted (Pending Review)" 
                            : `${latestAttempt.score} / ${latestAttempt.maxScore} (${latestAttempt.percentage}%)`
                          }
                        </span>
                      </div>
                      <span className="text-[10px] font-bold uppercase">
                        {latestAttempt.status === "submitted" ? "In Review" : isPassed ? "Passed" : "Retake Available"}
                      </span>
                    </div>
                  )}
                </div>

                {/* Footer Actions */}
                <div className="pt-3 border-t border-[#2E2E34] flex items-center justify-between gap-2">
                  {latestAttempt ? (() => {
                    const unlockInfo = getReviewUnlockStatus(latestAttempt, exam);
                    if (unlockInfo.isLocked) {
                      return (
                        <span
                          className="inline-flex items-center space-x-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-mono text-amber-300"
                          title={unlockInfo.reason}
                        >
                          <Lock className="h-3 w-3 text-amber-400 shrink-0" />
                          <span>
                            {unlockInfo.isManualLock
                              ? "Answers Held by Teacher"
                              : `Unlocks in ${formatRemainingTime(unlockInfo.remainingMs)}`}
                          </span>
                        </span>
                      );
                    }
                    return (
                      <button
                        onClick={() => handleOpenReview(latestAttempt)}
                        className="inline-flex items-center space-x-1 text-xs font-mono text-[#EAEAE6] hover:underline"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Review &amp; Explanations</span>
                      </button>
                    );
                  })() : (
                    <span className="text-[11px] font-mono text-[#71717A]">
                      {exam.maxAttempts === 1 ? "1 Attempt Only" : "Multiple Attempts"}
                    </span>
                  )}

                  {isNotOpenYet ? (
                    <span className="inline-flex items-center space-x-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 px-3 py-1.5 text-xs font-mono text-amber-300">
                      <Clock className="h-3 w-3" />
                      <span>Opens in {formatCountdownClock(msUntilOpen)}</span>
                    </span>
                  ) : isWindowClosed ? (
                    <span className="inline-flex items-center space-x-1 rounded-lg bg-rose-500/15 border border-rose-500/30 px-3 py-1.5 text-xs font-mono text-rose-300">
                      <Lock className="h-3 w-3" />
                      <span>Window Closed</span>
                    </span>
                  ) : hasAttemptsRemaining ? (
                    <button
                      onClick={() => handleOpenExamPreScreen(exam)}
                      className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-md active:scale-95"
                    >
                      <span>{latestAttempt ? "Retake Test" : "Start Test"}</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <span className="inline-flex items-center space-x-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-mono text-slate-400">
                      <Lock className="h-3 w-3" />
                      <span>Max Attempts Reached</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* EXAM HALL MODAL */}
      {/* ========================================================================= */}
      {activeExam && (
        <div className={`fixed inset-0 z-50 flex items-center justify-center bg-black/95 ${
          examStarted ? "p-0 w-screen h-screen h-[100dvh]" : "p-3 sm:p-6"
        } backdrop-blur-md animate-in fade-in`}>
          <div className={`h-full w-full ${
            examStarted
              ? "h-[100dvh] max-h-screen w-screen max-w-none rounded-none border-0 select-none print:hidden"
              : "max-h-[96vh] max-w-4xl rounded-3xl border border-[#2E2E34]"
          } overflow-hidden bg-[#141416] shadow-2xl flex flex-col relative transition-all duration-300`}>
            {/* Anti-Screenshot Blackout Curtain (triggers on PrintScreen, Snipping Tool, or window blur) */}
            {examStarted && isScreenShielded && (
              <div className="fixed inset-0 z-[100] bg-[#141416] flex flex-col items-center justify-center p-6 text-center select-none">
                <div className="rounded-3xl border border-rose-500/40 bg-[#1C1C1F] p-8 max-w-md space-y-3 shadow-2xl">
                  <ShieldAlert className="mx-auto h-10 w-10 text-rose-400" />
                  <h3 className="text-base font-extrabold text-white">Screen Capture &amp; Focus Shield Active</h3>
                  <p className="text-xs text-[#A1A1AA]">
                    Exam content is hidden whenever screen capture keys are pressed or window focus is lost. Click inside the exam window to resume.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsScreenShielded(false)}
                    className="mt-2 rounded-full bg-emerald-500 px-5 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all"
                  >
                    Return to Exam
                  </button>
                </div>
              </div>
            )}

            {/* Dynamic Student Watermark Overlay (deters phone/camera photos) */}
            {examStarted && (
              <div
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 z-[45] overflow-hidden opacity-[0.04] select-none flex flex-wrap items-center justify-around gap-12 -rotate-12 scale-110"
              >
                {Array.from({ length: 12 }).map((_, i) => (
                  <span key={i} className="font-mono text-xs font-bold uppercase tracking-widest text-white whitespace-nowrap">
                    {currentUser.fullName} &bull; @{currentUser.username} &bull; {activeExam.courseCode}
                  </span>
                ))}
              </div>
            )}
            
            {/* Anti-Cheat: Suppress Printing, Downloading & Force Non-Selectable Questions */}
            {examStarted && (
              <style dangerouslySetInnerHTML={{
                __html: `
                  @media print {
                    body { display: none !important; }
                  }
                  .select-none, .select-none * {
                    -webkit-user-select: none !important;
                    -moz-user-select: none !important;
                    -ms-user-select: none !important;
                    user-select: none !important;
                  }
                  input, textarea {
                    -webkit-user-select: text !important;
                    -moz-user-select: text !important;
                    -ms-user-select: text !important;
                    user-select: text !important;
                  }
                `
              }} />
            )}

            {/* Proctoring Violation Floating Alert Toast */}
            {violationToast && (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[9999] bg-rose-600 text-white font-bold text-xs px-4 py-2.5 rounded-2xl shadow-2xl animate-bounce flex items-center space-x-2">
                <ShieldAlert className="h-4 w-4" />
                <span>{violationToast}</span>
              </div>
            )}

            {/* Strict Fullscreen Required Security Curtain (Blocks exam viewing if fullscreen lost) */}
            {examStarted && !completedAttempt && !isFullscreen && (
              <div className="fixed inset-0 z-[99999] bg-[#070B14]/95 backdrop-blur-xl flex flex-col items-center justify-center p-6 text-center animate-in fade-in">
                <div className="max-w-md w-full rounded-3xl border border-[#EAEAE6]/40 bg-[#141416] p-8 shadow-2xl space-y-5 text-center">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#EAEAE6]/10 text-[#EAEAE6] border border-[#EAEAE6]/30 shadow-lg">
                    <Maximize2 className="h-8 w-8 animate-pulse text-[#EAEAE6]" />
                  </div>
                  <div>
                    <h3 className="text-xl font-extrabold text-white tracking-tight">
                      Fullscreen Required
                    </h3>
                    <p className="text-xs text-[#A1A1AA] mt-2 leading-relaxed">
                      To preserve academic integrity and prevent distractions, this assessment requires uninterrupted full-screen display.
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#1C1C1F] border border-[#2E2E34] p-3.5 text-[11px] text-[#EAEAE6] text-left space-y-2">
                    <div className="flex items-center space-x-1.5 text-[#EAEAE6] font-semibold font-mono">
                      <Lock className="h-3.5 w-3.5" />
                      <span>Security &amp; Progress Guard Active</span>
                    </div>
                    <p className="text-slate-400 leading-normal">
                      Your answers and timer are continuously saved. If an antivirus prompt, low battery notification, or accidental keypress closed full-screen, click below to return immediately without penalty.
                    </p>
                  </div>

                  <button
                    onClick={enterFullscreen}
                    type="button"
                    className="w-full inline-flex items-center justify-center space-x-2 rounded-xl bg-emerald-500 hover:bg-emerald-500 px-6 py-3 text-xs font-black text-[#141416] transition-all shadow-xl active:scale-95"
                  >
                    <Maximize2 className="h-4 w-4" />
                    <span>Return to Fullscreen &amp; Continue</span>
                  </button>
                </div>
              </div>
            )}

            {/* PRE-EXAM BRIEFING / CONFIRMATION SCREEN */}
            {!examStarted && !completedAttempt ? (
              <div className="flex-1 overflow-y-auto p-6 sm:p-10 flex flex-col justify-between max-w-2xl mx-auto space-y-6">
                <div className="space-y-4 text-center sm:text-left">
                  <div className="inline-flex items-center space-x-2 rounded-full border border-purple-500/30 bg-purple-500/10 px-3.5 py-1 text-xs font-mono text-purple-300">
                    <Award className="h-3.5 w-3.5" />
                    <span className="uppercase">{activeExam.type}: {activeExam.courseCode}</span>
                  </div>

                  <h2 className="text-2xl font-extrabold text-white tracking-tight">
                    {activeExam.title}
                  </h2>

                  <p className="text-xs text-[#A1A1AA] leading-relaxed">
                    {activeExam.description || "Please read the following examination instructions and integrity protocols carefully before beginning."}
                  </p>

                  {/* Rules Box */}
                  <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-5 space-y-3 text-left">
                    <span className="text-xs font-mono font-bold text-white uppercase tracking-wider block border-b border-[#2E2E34] pb-2">
                      Exam Guidelines &amp; Anti-Cheating Protocol
                    </span>

                    <div className="space-y-2.5 text-xs text-[#EAEAE6]">
                      <div className="flex items-start space-x-2.5">
                        <Clock className="h-4 w-4 text-[#EAEAE6] shrink-0 mt-0.5" />
                        <div>
                          <strong>Time Limit:</strong> {activeExam.timeLimitMinutes > 0 ? `${activeExam.timeLimitMinutes} minutes` : "Untimed"}. The countdown starts immediately when you click Begin.
                        </div>
                      </div>

                      <div className="flex items-start space-x-2.5 text-[#EAEAE6]">
                        <Lock className="h-4 w-4 text-[#EAEAE6] shrink-0 mt-0.5" />
                        <div>
                          <strong>Mandatory Fullscreen &amp; Power-Loss Guard:</strong> Once started, fullscreen is locked until you submit. All your answers and remaining time are continuously backed up in real time, so your work is safe even if your computer restarts or power dies.
                        </div>
                      </div>

                      {activeExam.enableAntiCheating && (
                        <div className="flex items-start space-x-2.5 text-rose-300">
                          <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                          <div>
                            <strong>Window Lock:</strong> Do NOT switch tabs, minimize the browser, or open other windows. Tab switches are strictly logged and reported to your instructor.
                          </div>
                        </div>
                      )}

                      <div className="flex items-start space-x-2.5">
                        <Award className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                        <div>
                          <strong>Grading Standard:</strong> Total score is {activeExam.totalPoints} points. The passing score is {activeExam.passPercentage}%.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-6 border-t border-[#2E2E34]">
                  <button
                    onClick={handleCloseExamHall}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold text-[#A1A1AA] hover:text-white bg-[#141416] border border-[#2E2E34]"
                  >
                    Cancel
                  </button>

                  <button
                    onClick={handleStartExamConfirmed}
                    className="inline-flex items-center space-x-2 rounded-xl bg-emerald-500 hover:bg-emerald-500 px-6 py-2.5 text-xs font-extrabold text-[#141416] transition-all shadow-xl active:scale-95"
                  >
                    <span>I Understand &amp; Begin Assessment</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : completedAttempt ? (
              /* COMPLETED ATTEMPT RESULTS SCREEN */
              <div className="flex-1 overflow-y-auto p-6 sm:p-10 flex flex-col justify-between max-w-2xl mx-auto space-y-6">
                <div className="space-y-5 text-center">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 shadow-inner">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>

                  <div>
                    <h2 className="text-2xl font-extrabold text-white tracking-tight">
                      Assessment Submitted!
                    </h2>
                    <p className="text-xs text-[#A1A1AA] mt-1">
                      {activeExam.title} &bull; Time Spent: {Math.floor(completedAttempt.timeSpentSeconds / 60)}m {completedAttempt.timeSpentSeconds % 60}s
                    </p>
                  </div>

                  {/* Score Card */}
                  <div className="rounded-3xl border border-[#2E2E34] bg-[#1C1C1F] p-6 space-y-3">
                    <span className="text-xs font-mono text-[#A1A1AA] uppercase tracking-wider block">
                      Evaluation Result
                    </span>

                    <div className="flex items-center justify-center space-x-3">
                      <span className={`text-4xl font-extrabold font-mono ${
                        completedAttempt.passed ? "text-emerald-400" : "text-rose-400"
                      }`}>
                        {completedAttempt.score} / {completedAttempt.maxScore}
                      </span>
                      <span className={`text-2xl font-mono font-bold ${
                        completedAttempt.passed ? "text-emerald-400" : "text-rose-400"
                      }`}>
                        ({completedAttempt.percentage}%)
                      </span>
                    </div>

                    <div className="pt-2">
                      <span className={`inline-flex items-center space-x-1.5 rounded-full px-4 py-1 text-xs font-mono font-bold uppercase ${
                        completedAttempt.passed 
                          ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                          : "bg-rose-500/15 text-rose-400 border border-rose-500/30"
                      }`}>
                        {completedAttempt.passed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                        <span>{completedAttempt.passed ? "Passed Examination" : "Did Not Meet Pass Requirement"}</span>
                      </span>
                    </div>

                    {completedAttempt.status === "submitted" && (
                      <p className="text-[11px] text-amber-300 italic pt-2">
                        * Note: This exam contains open written questions currently pending final instructor scoring.
                      </p>
                    )}
                  </div>

                  {/* Review Availability Banner */}
                  {(() => {
                    const unlockInfo = getReviewUnlockStatus(completedAttempt, activeExam);
                    if (unlockInfo.isLocked) {
                      return (
                        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-left space-y-2">
                          <div className="flex items-center space-x-2 text-amber-300 font-bold text-xs font-mono">
                            <Lock className="h-4 w-4 text-amber-400 shrink-0" />
                            <span>Exam Review &amp; Answers Locked</span>
                          </div>
                          <p className="text-xs text-[#EAEAE6] leading-relaxed">
                            {unlockInfo.reason}
                          </p>
                          {!unlockInfo.isManualLock && unlockInfo.unlockTime && unlockInfo.remainingMs > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-amber-500/20 text-[11px] font-mono text-amber-300">
                              <span>Class Deadline: {unlockInfo.unlockTime.toLocaleDateString()} {unlockInfo.unlockTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                              <span className="font-bold flex items-center space-x-1.5 text-amber-400">
                                <Clock className="h-3.5 w-3.5 animate-pulse" />
                                <span>Unlocks in {formatRemainingTime(unlockInfo.remainingMs)}</span>
                              </span>
                            </div>
                          )}
                          {unlockInfo.isManualLock && (
                            <p className="text-[11px] font-mono text-amber-400/90 pt-1 border-t border-amber-500/20">
                              Your teacher will release the answers and explanations after all students finish.
                            </p>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-left space-y-2">
                        <div className="flex items-center space-x-2 text-emerald-300 font-bold text-xs font-mono">
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                          <span>Exam Review &amp; Explanations Available</span>
                        </div>
                        <p className="text-xs text-[#EAEAE6] leading-relaxed">
                          Official solutions and question explanations are released. You may now review question-by-question rationales.
                        </p>
                      </div>
                    );
                  })()}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-6 border-t border-[#2E2E34]">
                  <button
                    onClick={handleCloseExamHall}
                    className="rounded-xl bg-slate-800 border border-[#2E2E34] px-6 py-2.5 text-xs font-bold text-white hover:bg-slate-700 transition-all shadow-md"
                  >
                    Return to Exam Portal
                  </button>

                  {(() => {
                    const unlockInfo = getReviewUnlockStatus(completedAttempt, activeExam);
                    if (unlockInfo.isLocked) {
                      return (
                        <button
                          disabled
                          className="inline-flex items-center space-x-1.5 rounded-xl bg-slate-800/80 border border-slate-700 px-6 py-2.5 text-xs font-bold text-slate-500 cursor-not-allowed shadow-none"
                          title={unlockInfo.reason}
                        >
                          <Lock className="h-4 w-4" />
                          <span>Answers Held by Teacher</span>
                        </button>
                      );
                    }
                    return (
                      <button
                        onClick={() => {
                          const att = completedAttempt;
                          handleCloseExamHall();
                          handleOpenReview(att);
                        }}
                        className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500 px-6 py-2.5 text-xs font-bold text-[#141416] hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-md"
                      >
                        <Eye className="h-4 w-4" />
                        <span>View Exam Review</span>
                      </button>
                    );
                  })()}
                </div>
              </div>
            ) : (
              /* ACTIVE TEST TAKING WORKSPACE */
              <>
                {/* Header with Countdown & Controls */}
                <div className="flex items-center justify-between border-b border-[#2E2E34] px-4 sm:px-6 py-3.5 bg-[#1C1C1F]/90 shrink-0">
                  <div className="flex items-center space-x-3">
                    <span className="text-xs font-mono font-bold text-[#EAEAE6] uppercase">
                      {activeExam.courseCode}
                    </span>
                    <span className="text-xs text-white font-bold truncate max-w-[160px] sm:max-w-md">
                      {activeExam.title}
                    </span>
                    <span className="hidden md:inline-flex items-center space-x-1 rounded-md bg-purple-500/10 border border-purple-500/30 px-2 py-0.5 text-[10px] font-mono text-purple-300">
                      <span>Live Examination</span>
                    </span>
                  </div>

                  <div className="flex items-center space-x-2 sm:space-x-3">
                    {/* Live Countdown Timer */}
                    {activeExam.timeLimitMinutes > 0 && (
                      <div className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl font-mono font-extrabold text-xs border ${
                        timeRemainingSeconds < 180
                          ? "bg-rose-500/20 border-rose-500/40 text-rose-300 animate-pulse"
                          : timeRemainingSeconds < 600
                          ? "bg-amber-500/20 border-amber-500/40 text-amber-300"
                          : "bg-[#141416] border-[#2E2E34] text-[#EAEAE6]"
                      }`}>
                        <Clock className="h-3.5 w-3.5" />
                        <span>
                          {Math.floor(timeRemainingSeconds / 60).toString().padStart(2, "0")}:
                          {(timeRemainingSeconds % 60).toString().padStart(2, "0")}
                        </span>
                      </div>
                    )}

                    {/* Fullscreen Mode Locked Indicator */}
                    <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-[#141416] border border-[#2E2E34] text-[#EAEAE6] text-xs font-mono shadow-inner">
                      <Lock className="h-3.5 w-3.5 text-[#EAEAE6]" />
                      <span className="hidden sm:inline text-[11px] font-bold">Fullscreen Locked</span>
                    </div>

                    <button
                      onClick={handleManualSubmit}
                      disabled={submittingAttempt}
                      className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-500 hover:text-white transition-all shadow-md disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{submittingAttempt ? "Submitting..." : "Finish & Submit"}</span>
                    </button>
                  </div>
                </div>

                {/* Offline / Retry Submit Guard Banner */}
                {submitError && (
                  <div className="bg-rose-500/20 border-b border-rose-500/50 px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center space-x-2 text-xs text-rose-200 font-semibold">
                      <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                      <span>{submitError}</span>
                    </div>
                    <button
                      type="button"
                      disabled={submittingAttempt}
                      onClick={() => finalizeSubmission(false)}
                      className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all shrink-0"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${submittingAttempt ? "animate-spin" : ""}`} />
                      <span>{submittingAttempt ? "Retrying..." : "Retry Submit"}</span>
                    </button>
                  </div>
                )}

                {/* Question Palette Strip */}
                <div className="border-b border-[#2E2E34] bg-[#141416] px-6 py-2 flex items-center overflow-x-auto space-x-2 shrink-0">
                  {activeQuestions.map((q, idx) => {
                    const hasAnswer = isQuestionAnswered(studentAnswers[q.id]);
                    const isFlagged = flaggedQuestions[q.id];
                    const isCurrent = currentQuestionIdx === idx;

                    return (
                      <button
                        key={q.id}
                        onClick={() => setCurrentQuestionIdx(idx)}
                        className={`h-7 w-7 rounded-lg text-xs font-mono font-bold transition-all relative shrink-0 ${
                          isCurrent
                            ? "bg-[#EAEAE6] text-[#141416] ring-2 ring-cyan-300 shadow-md"
                            : isFlagged
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            : hasAnswer
                            ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                            : "bg-[#1C1C1F] text-[#A1A1AA] hover:text-white"
                        }`}
                      >
                        {idx + 1}
                        {isFlagged && (
                          <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-amber-400" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Active Question Workspace */}
                {activeQuestions[currentQuestionIdx] && (
                  <div className="flex-1 overflow-y-auto p-6 sm:p-10 space-y-6">
                    {(() => {
                      const q = activeQuestions[currentQuestionIdx];
                      const currentVal = studentAnswers[q.id];
                      const isFlagged = flaggedQuestions[q.id];

                      return (
                        <div className="space-y-6 max-w-4xl mx-auto">
                          {/* Question Prompt Header */}
                          <div className="flex items-center justify-between border-b border-[#2E2E34] pb-3">
                            <span className="text-xs font-mono font-bold text-[#EAEAE6] uppercase">
                              Question {currentQuestionIdx + 1} of {activeExam.questions.length} &bull; {q.points} {q.points === 1 ? "Point" : "Points"}
                            </span>

                            <button
                              onClick={() => handleToggleFlag(q.id)}
                              className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-lg text-xs font-mono transition-all ${
                                isFlagged
                                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                  : "text-[#A1A1AA] hover:text-white bg-[#1C1C1F]"
                              }`}
                            >
                              <Flag className="h-3 w-3" />
                              <span>{isFlagged ? "Flagged for Review" : "Flag Question"}</span>
                            </button>
                          </div>

                          {/* Prompt Markdown */}
                          <div className="text-sm font-semibold text-white leading-relaxed prose prose-invert prose-sm max-w-none">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {q.prompt}
                            </ReactMarkdown>
                          </div>

                          {/* Answer Inputs */}
                          <div className="space-y-3 pt-2">
                            {q.type === "multiple_choice" && q.options && (
                              <div className="space-y-2.5">
                                {q.options.map((opt, oIdx) => {
                                  const isSelected = String(currentVal) === String(oIdx);
                                  return (
                                    <div
                                      key={oIdx}
                                      onClick={() => handleAnswerChange(q.id, String(oIdx))}
                                      className={`flex items-center space-x-3 p-4 rounded-2xl border transition-all cursor-pointer ${
                                        isSelected
                                          ? "border-[#EAEAE6] bg-[#EAEAE6]/10 shadow-lg text-white"
                                          : "border-[#2E2E34] bg-[#1C1C1F] text-[#EAEAE6] hover:border-slate-500 hover:text-white"
                                      }`}
                                    >
                                      <div className={`h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                        isSelected ? "border-[#EAEAE6] bg-[#EAEAE6]" : "border-[#71717A]"
                                      }`}>
                                        {isSelected && <div className="h-2 w-2 rounded-full bg-slate-950" />}
                                      </div>
                                      <span className="text-xs font-medium">{opt}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {q.type === "multiple_select" && q.options && (
                              <div className="space-y-2.5">
                                {q.options.map((opt, oIdx) => {
                                  const arr: string[] = Array.isArray(currentVal) ? currentVal : [];
                                  const isSelected = arr.includes(String(oIdx));
                                  return (
                                    <div
                                      key={oIdx}
                                      onClick={() => {
                                        if (isSelected) {
                                          handleAnswerChange(q.id, arr.filter(v => v !== String(oIdx)));
                                        } else {
                                          handleAnswerChange(q.id, [...arr, String(oIdx)]);
                                        }
                                      }}
                                      className={`flex items-center space-x-3 p-4 rounded-2xl border transition-all cursor-pointer ${
                                        isSelected
                                          ? "border-[#EAEAE6] bg-[#EAEAE6]/10 shadow-lg text-white"
                                          : "border-[#2E2E34] bg-[#1C1C1F] text-[#EAEAE6] hover:border-slate-500 hover:text-white"
                                      }`}
                                    >
                                      <div className={`h-5 w-5 rounded-md border-2 flex items-center justify-center shrink-0 ${
                                        isSelected ? "border-[#EAEAE6] bg-emerald-500 text-[#141416]" : "border-[#71717A]"
                                      }`}>
                                        {isSelected && <Check className="h-3.5 w-3.5 font-bold" />}
                                      </div>
                                      <span className="text-xs font-medium">{opt}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {q.type === "true_false" && (
                              <div className="grid grid-cols-2 gap-4">
                                <button
                                  type="button"
                                  onClick={() => handleAnswerChange(q.id, true)}
                                  className={`p-5 rounded-2xl border text-center transition-all ${
                                    currentVal === true
                                      ? "border-emerald-400 bg-emerald-500/15 text-emerald-400 font-extrabold shadow-lg"
                                      : "border-[#2E2E34] bg-[#1C1C1F] text-white hover:border-slate-500"
                                  }`}
                                >
                                  <span className="text-base font-bold">True</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleAnswerChange(q.id, false)}
                                  className={`p-5 rounded-2xl border text-center transition-all ${
                                    currentVal === false
                                      ? "border-rose-400 bg-rose-500/15 text-rose-400 font-extrabold shadow-lg"
                                      : "border-[#2E2E34] bg-[#1C1C1F] text-white hover:border-slate-500"
                                  }`}
                                >
                                  <span className="text-base font-bold">False</span>
                                </button>
                              </div>
                            )}

                            {q.type === "short_answer" && (
                              <div>
                                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">Your Answer:</label>
                                <input
                                  type="text"
                                  value={currentVal || ""}
                                  onChange={(e) => handleAnswerChange(q.id, e.target.value)}
                                  placeholder="Type your answer here..."
                                  className="w-full rounded-2xl border border-[#2E2E34] bg-[#141416] p-3.5 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none font-mono"
                                />
                              </div>
                            )}

                            {q.type === "essay" && (
                              <div>
                                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                                  Your Solution / Detailed Explanation (Markdown &amp; Code Supported):
                                </label>
                                <textarea
                                  rows={8}
                                  value={currentVal || ""}
                                  onChange={(e) => handleAnswerChange(q.id, e.target.value)}
                                  placeholder="Type your full answer or code implementation here..."
                                  className="w-full rounded-2xl border border-[#2E2E34] bg-[#141416] p-4 text-xs font-mono text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none leading-relaxed"
                                />
                              </div>
                            )}

                            {["code_completion", "code_ordering", "predict_output"].includes(q.type) && (
                              <CodeQuestionRenderer
                                question={q}
                                mode="take"
                                studentAnswer={currentVal}
                                onChange={(val) => handleAnswerChange(q.id, val)}
                              />
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Footer Navigation */}
                <div className="flex items-center justify-between border-t border-[#2E2E34] px-6 py-4 bg-[#1C1C1F]/80 shrink-0">
                  <button
                    disabled={currentQuestionIdx === 0}
                    onClick={() => setCurrentQuestionIdx(prev => Math.max(0, prev - 1))}
                    className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold text-[#EAEAE6] hover:text-white bg-[#141416] border border-[#2E2E34] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>Previous</span>
                  </button>

                  <span className="text-xs font-mono text-[#A1A1AA]">
                    {Object.keys(studentAnswers).filter(k => isQuestionAnswered(studentAnswers[k])).length} of {activeQuestions.length} Answered
                  </span>

                  <button
                    disabled={currentQuestionIdx === activeQuestions.length - 1}
                    onClick={() => setCurrentQuestionIdx(prev => Math.min(activeQuestions.length - 1, prev + 1))}
                    className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold text-[#EAEAE6] hover:text-white bg-[#141416] border border-[#2E2E34] disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* REVIEW PAST ATTEMPT MODAL */}
      {/* ========================================================================= */}
      {reviewAttempt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6 backdrop-blur-md animate-in fade-in">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-hidden rounded-3xl border border-[#2E2E34] bg-[#141416] shadow-2xl flex flex-col">
            <div className="flex items-center justify-between border-b border-[#2E2E34] px-6 py-4 bg-[#1C1C1F]/70 shrink-0">
              <div>
                <h3 className="text-base font-extrabold text-white">
                  Exam Review: {reviewAttempt.examTitle}
                </h3>
                <p className="text-xs text-[#A1A1AA]">
                  Score: <strong className={reviewAttempt.passed ? "text-emerald-400" : "text-rose-400"}>{reviewAttempt.score} / {reviewAttempt.maxScore} ({reviewAttempt.percentage}%)</strong> &bull; Completed {new Date(reviewAttempt.submittedAt || reviewAttempt.startedAt).toLocaleDateString()}
                </p>
              </div>

              <button
                onClick={() => setReviewAttempt(null)}
                className="rounded-xl p-1.5 text-[#A1A1AA] hover:text-white hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {(() => {
                const unlockInfo = getReviewUnlockStatus(reviewAttempt, reviewExam);

                if (unlockInfo.isLocked) {
                  return (
                    <div className="flex flex-col items-center justify-center p-6 sm:p-10 text-center space-y-5 my-auto">
                      <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shadow-xl">
                        <Lock className="h-10 w-10 animate-bounce" />
                      </div>

                      <div className="space-y-2 max-w-md">
                        <span className="inline-flex items-center space-x-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 px-3 py-1 text-[11px] font-mono font-bold text-amber-300">
                          <Lock className="h-3 w-3" />
                          <span>Academic Integrity Protocol</span>
                        </span>
                        <h4 className="text-xl font-extrabold text-white">Review &amp; Explanations Locked</h4>
                        <p className="text-xs text-[#A1A1AA] leading-relaxed">
                          {unlockInfo.reason}
                        </p>
                      </div>

                      {/* If deadline countdown exists */}
                      {!unlockInfo.isManualLock && unlockInfo.unlockTime && unlockInfo.remainingMs > 0 && (
                        <div className="rounded-2xl border border-amber-500/30 bg-[#141416] p-5 w-full max-w-sm space-y-2.5 shadow-inner text-left">
                          <div className="flex items-center justify-between text-xs font-mono text-[#A1A1AA]">
                            <span>Unlocks For All In:</span>
                            <span className="text-amber-400 font-bold flex items-center space-x-1.5">
                              <Clock className="h-3.5 w-3.5 animate-pulse" />
                              <span>{formatRemainingTime(unlockInfo.remainingMs)}</span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[10px] font-mono text-[#71717A] pt-1 border-t border-[#1C1C1F]">
                            <span>Class Deadline: {unlockInfo.unlockTime.toLocaleDateString()} {unlockInfo.unlockTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          </div>
                        </div>
                      )}

                      {/* If teacher manual release */}
                      {unlockInfo.isManualLock && (
                        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4 w-full max-w-sm text-center text-xs font-mono text-amber-300/80">
                          To ensure fair testing across students starting at different times, full answers will be unlocked by the instructor after testing concludes.
                        </div>
                      )}

                      <div className="text-xs text-[#A1A1AA]">
                        Evaluation score: <strong className={reviewAttempt.passed ? "text-emerald-400" : "text-rose-400"}>{reviewAttempt.score} / {reviewAttempt.maxScore} ({reviewAttempt.percentage}%)</strong>
                      </div>
                    </div>
                  );
                }

                return (
                  <>
                    {/* Unlocked banner + Download PDF Report */}
                    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center space-x-2.5">
                        <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                        <div>
                          <div className="text-xs font-bold text-emerald-300 font-mono">Exam Session Concluded — Review Unlocked</div>
                          <p className="text-[11px] text-[#A1A1AA]">View your selections, official correct answers, what you did well/wrong, and explanations.</p>
                        </div>
                      </div>
                      {reviewExam && (() => {
                        const reviewQuestions =
                          reviewAttempt.drawnQuestionIds && reviewAttempt.drawnQuestionIds.length > 0
                            ? reviewExam.questions.filter((q) => reviewAttempt.drawnQuestionIds!.includes(q.id))
                            : reviewExam.questions;

                        const matchesChoice = (stored: any, opt: string, optIdx: number): boolean => {
                          if (stored === undefined || stored === null) return false;
                          const s = String(stored).trim();
                          return s === String(optIdx) || s.toLowerCase() === String(opt).trim().toLowerCase();
                        };

                        const formatOptionAnswer = (q: ExamQuestion, val: any): string => {
                          if (val === undefined || val === null || val === "") return "No answer submitted";
                          if (q.type === "true_false") return String(val) === "true" || val === true ? "True" : "False";
                          if (q.options && q.options.length > 0) {
                            if (Array.isArray(val)) {
                              if (val.length === 0) return "No answer submitted";
                              return val
                                .map((v) => {
                                  const idx = Number(v);
                                  if (!Number.isNaN(idx) && q.options![idx] !== undefined) {
                                    return `${String.fromCharCode(65 + idx)}. ${q.options![idx]}`;
                                  }
                                  return String(v);
                                })
                                .join(", ");
                            }
                            const idx = Number(val);
                            if (!Number.isNaN(idx) && q.options[idx] !== undefined && String(val).trim() === String(idx)) {
                              return `${String.fromCharCode(65 + idx)}. ${q.options[idx]}`;
                            }
                            return String(val);
                          }
                          if (typeof val === "object") return JSON.stringify(val);
                          return String(val);
                        };

                        const handleDownloadPdfReport = () => {
                          const escapeHtml = (str: string) =>
                            String(str || "")
                              .replace(/&/g, "&amp;")
                              .replace(/</g, "&lt;")
                              .replace(/>/g, "&gt;")
                              .replace(/"/g, "&quot;");

                          const correctQs = reviewQuestions.filter((q) => (reviewAttempt.questionGrades?.[q.id]?.awardedPoints ?? 0) >= (q.points || 1));
                          const wrongQs = reviewQuestions.filter((q) => (reviewAttempt.questionGrades?.[q.id]?.awardedPoints ?? 0) < (q.points || 1));

                          const rowsHtml = reviewQuestions.map((q, i) => {
                            const ans = reviewAttempt.answers?.[q.id];
                            const grade = reviewAttempt.questionGrades?.[q.id];
                            const pts = grade?.awardedPoints ?? 0;
                            const maxPts = q.points || 1;
                            const isCorrect = pts >= maxPts;
                            const yourText = formatOptionAnswer(q, ans);
                            const correctText = q.correctAnswer !== undefined ? formatOptionAnswer(q, q.correctAnswer) : (grade?.feedback || "Instructor rubric");
                            return `
                              <div class="q-card ${isCorrect ? "q-ok" : "q-bad"}">
                                <div class="q-head">
                                  <span><strong>Question ${i + 1}</strong> (${escapeHtml(q.type.replace("_", " ").toUpperCase())})</span>
                                  <span class="badge ${isCorrect ? "b-ok" : "b-bad"}">${isCorrect ? "CORRECT" : "WRONG"} &bull; ${pts} / ${maxPts} Pts</span>
                                </div>
                                <div class="q-prompt">${escapeHtml(q.prompt)}</div>
                                <div class="ans-grid">
                                  <div class="ans-box ${isCorrect ? "ans-ok" : "ans-bad"}">
                                    <div class="lbl">Your Selection / Answer</div>
                                    <div>${escapeHtml(yourText)}</div>
                                  </div>
                                  ${!isCorrect ? `
                                  <div class="ans-box ans-ok">
                                    <div class="lbl">Official Correct Answer</div>
                                    <div>${escapeHtml(correctText)}</div>
                                  </div>` : ""}
                                </div>
                                ${q.explanation ? `<div class="exp"><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>` : ""}
                                ${grade?.feedback ? `<div class="exp"><strong>Feedback:</strong> ${escapeHtml(grade.feedback)}</div>` : ""}
                              </div>
                            `;
                          }).join("");

                          const submittedDate = new Date(reviewAttempt.submittedAt || reviewAttempt.startedAt);
                          const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(reviewExam.title)} - Exam Report (${escapeHtml(reviewAttempt.studentName)})</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #141416; margin: 28px; line-height: 1.45; }
    .header { border-bottom: 2px solid #141416; padding-bottom: 14px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
    .title { font-size: 20px; font-weight: 800; margin: 0 0 4px 0; }
    .meta { font-size: 12px; color: #444; }
    .score-pill { text-align: right; padding: 10px 14px; border-radius: 10px; border: 2px solid ${reviewAttempt.passed ? "#10b981" : "#f43f5e"}; background: ${reviewAttempt.passed ? "#ecfdf5" : "#fff1f2"}; }
    .score-num { font-size: 20px; font-weight: 800; color: ${reviewAttempt.passed ? "#065f46" : "#9f1239"}; }
    .info-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 16px; background: #f4f4f1; padding: 12px 14px; border-radius: 10px; font-size: 12px; margin-bottom: 16px; }
    .summary { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 18px; }
    .sum-box { border-radius: 10px; padding: 12px; font-size: 12px; }
    .sum-ok { background: #ecfdf5; border: 1px solid #a7f3d0; }
    .sum-bad { background: #fff1f2; border: 1px solid #fecdd3; }
    .q-card { border: 1px solid #d4d4ce; border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; page-break-inside: avoid; }
    .q-ok { border-left: 4px solid #10b981; }
    .q-bad { border-left: 4px solid #f43f5e; }
    .q-head { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 6px; }
    .badge { font-weight: 700; font-size: 11px; padding: 2px 8px; border-radius: 999px; }
    .b-ok { background: #d1fae5; color: #065f46; }
    .b-bad { background: #ffe4e6; color: #9f1239; }
    .q-prompt { font-size: 13px; font-weight: 600; margin-bottom: 8px; white-space: pre-wrap; }
    .ans-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .ans-box { padding: 8px 10px; border-radius: 8px; font-size: 12px; }
    .ans-ok { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
    .ans-bad { background: #fff1f2; border: 1px solid #fecdd3; color: #9f1239; }
    .lbl { font-size: 10px; text-transform: uppercase; font-weight: 700; margin-bottom: 2px; opacity: 0.85; }
    .exp { margin-top: 8px; font-size: 11.5px; background: #f8fafc; border: 1px solid #e2e8f0; padding: 8px 10px; border-radius: 6px; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">${escapeHtml(reviewExam.title)}</h1>
      <div class="meta">Course: <strong>${escapeHtml(reviewExam.courseCode)}</strong>${reviewExam.courseTitle ? ` &mdash; ${escapeHtml(reviewExam.courseTitle)}` : ""}</div>
      ${reviewExam.description ? `<div class="meta" style="margin-top:4px;"><strong>Instructions:</strong> ${escapeHtml(reviewExam.description)}</div>` : ""}
    </div>
    <div class="score-pill">
      <div class="score-num">${reviewAttempt.score ?? 0} / ${reviewAttempt.maxScore} (${reviewAttempt.percentage ?? 0}%)</div>
      <div style="font-size:11px;font-weight:700;">${reviewAttempt.passed ? "PASSED" : "FAILED"} &bull; Attempt #${reviewAttempt.attemptNumber}</div>
    </div>
  </div>
  <div class="info-grid">
    <div><strong>Student Name:</strong> ${escapeHtml(reviewAttempt.studentName)} (@${escapeHtml(reviewAttempt.studentUsername)})</div>
    <div><strong>Level:</strong> ${escapeHtml(reviewAttempt.studentLevel)}</div>
    <div><strong>Submitted Date &amp; Time:</strong> ${escapeHtml(submittedDate.toLocaleDateString())} at ${escapeHtml(submittedDate.toLocaleTimeString())}</div>
    <div><strong>Time Spent:</strong> ${Math.floor(reviewAttempt.timeSpentSeconds / 60)}m ${reviewAttempt.timeSpentSeconds % 60}s</div>
  </div>
  ${reviewAttempt.teacherFeedback ? `<div class="exp" style="margin-bottom:14px;"><strong>Instructor Remarks:</strong> ${escapeHtml(reviewAttempt.teacherFeedback)}</div>` : ""}
  <div class="summary">
    <div class="sum-box sum-ok"><strong>What You Did Well (${correctQs.length} Questions):</strong><br/>Answered ${correctQs.length} of ${reviewQuestions.length} items accurately.</div>
    <div class="sum-box sum-bad"><strong>Needs Review / Wrong (${wrongQs.length} Questions):</strong><br/>${wrongQs.length === 0 ? "No mistakes! Great job." : `Review Question(s): ${wrongQs.map((wq) => `#${reviewQuestions.indexOf(wq) + 1}`).join(", ")}`}</div>
  </div>
  ${rowsHtml}
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`;
                          const w = window.open("", "_blank");
                          if (w) {
                            w.document.open();
                            w.document.write(html);
                            w.document.close();
                          } else {
                            alert("Please allow pop-ups in your browser to download the PDF report.");
                          }
                        };

                        return (
                          <button
                            type="button"
                            onClick={handleDownloadPdfReport}
                            className="inline-flex items-center space-x-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all shadow-md shrink-0"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download PDF Report</span>
                          </button>
                        );
                      })()}
                    </div>

                    {/* What You Did Well vs Wrong Summary */}
                    {reviewExam && (() => {
                      const reviewQuestions =
                        reviewAttempt.drawnQuestionIds && reviewAttempt.drawnQuestionIds.length > 0
                          ? reviewExam.questions.filter((q) => reviewAttempt.drawnQuestionIds!.includes(q.id))
                          : reviewExam.questions;
                      const correctCount = reviewQuestions.filter((q) => (reviewAttempt.questionGrades?.[q.id]?.awardedPoints ?? 0) >= (q.points || 1)).length;
                      const wrongList = reviewQuestions
                        .map((q, i) => ({ q, num: i + 1, pts: reviewAttempt.questionGrades?.[q.id]?.awardedPoints ?? 0 }))
                        .filter((item) => item.pts < (item.q.points || 1));

                      return (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs">
                            <span className="font-mono font-bold text-emerald-300 uppercase block mb-1">
                              What You Did Well ({correctCount}/{reviewQuestions.length})
                            </span>
                            <p className="text-[11px] text-emerald-100/80">
                              You earned full marks on {correctCount} question(s).
                            </p>
                          </div>
                          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs">
                            <span className="font-mono font-bold text-rose-300 uppercase block mb-1">
                              Wrong / Needs Review ({wrongList.length})
                            </span>
                            <p className="text-[11px] text-rose-100/80">
                              {wrongList.length === 0
                                ? "Zero mistakes — excellent work!"
                                : `Check Question(s): ${wrongList.map((w) => `#${w.num}`).join(", ")}`}
                            </p>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Teacher Feedback if graded */}
                    {reviewAttempt.teacherFeedback && (
                      <div className="rounded-2xl border border-[#EAEAE6]/30 bg-[#EAEAE6]/10 p-4 space-y-1">
                        <span className="text-xs font-bold text-[#EAEAE6] font-mono flex items-center space-x-1.5">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Teacher Remarks &amp; Feedback:</span>
                        </span>
                        <p className="text-xs text-[#EAEAE6] italic">"{reviewAttempt.teacherFeedback}"</p>
                      </div>
                    )}

                    {/* Questions breakdown */}
                    {reviewExam && (
                      reviewAttempt.drawnQuestionIds && reviewAttempt.drawnQuestionIds.length > 0
                        ? reviewExam.questions.filter((q) => reviewAttempt.drawnQuestionIds!.includes(q.id))
                        : reviewExam.questions
                    ).map((q, idx) => {
                      const ans = reviewAttempt.answers[q.id];
                      const grade = reviewAttempt.questionGrades?.[q.id];
                      const isFullPoints = (grade?.awardedPoints ?? 0) === q.points;

                      const matchesOpt = (stored: any, opt: string, optIdx: number): boolean => {
                        if (stored === undefined || stored === null) return false;
                        const s = String(stored).trim();
                        return s === String(optIdx) || s.toLowerCase() === String(opt).trim().toLowerCase();
                      };

                      return (
                        <div key={q.id} className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-4 space-y-3">
                          <div className="flex items-center justify-between border-b border-[#2E2E34]/60 pb-2">
                            <span className="text-xs font-mono font-bold text-[#EAEAE6]">
                              Question #{idx + 1} &bull; <span className="uppercase text-[10px] text-[#A1A1AA]">{q.type.replace('_', ' ')}</span>
                            </span>
                            <div className="flex items-center space-x-2">
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-bold ${
                                isFullPoints
                                  ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                                  : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                              }`}>
                                {isFullPoints ? "Correct" : "Wrong"}
                              </span>
                              <span className={`text-xs font-mono font-bold ${
                                isFullPoints ? "text-emerald-400" : "text-rose-400"
                              }`}>
                                {grade?.awardedPoints ?? 0} / {q.points} Points
                              </span>
                            </div>
                          </div>

                          <p className="text-xs text-white font-medium">{q.prompt}</p>

                          {["code_completion", "code_ordering", "predict_output"].includes(q.type) ? (
                            <CodeQuestionRenderer
                              question={q}
                              mode="review"
                              studentAnswer={ans}
                              grade={grade}
                              showCorrectAnswer={true}
                            />
                          ) : q.options && (q.type === "multiple_choice" || q.type === "true_false" || q.type === "multiple_select") ? (
                            <div className="space-y-1.5 pt-1">
                              <span className="text-[10px] font-mono text-[#A1A1AA] uppercase block">Choices &amp; Answers:</span>
                              {q.options.map((opt, optIdx) => {
                                const isUserSelected = Array.isArray(ans)
                                  ? ans.some((v) => matchesOpt(v, opt, optIdx))
                                  : matchesOpt(ans, opt, optIdx);
                                const isOfficialCorrect = Array.isArray(q.correctAnswer)
                                  ? q.correctAnswer.some((v) => matchesOpt(v, opt, optIdx))
                                  : matchesOpt(q.correctAnswer, opt, optIdx);

                                return (
                                  <div
                                    key={optIdx}
                                    className={`flex items-center justify-between p-2.5 rounded-xl text-xs border transition-colors ${
                                      isOfficialCorrect
                                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                                        : isUserSelected && !isOfficialCorrect
                                        ? "bg-rose-500/15 border-rose-500/40 text-rose-200"
                                        : "bg-[#141416] border-[#2E2E34]/60 text-[#EAEAE6]"
                                    }`}
                                  >
                                    <div className="flex items-center space-x-2">
                                      <span className="font-mono text-[10px] text-[#71717A]">
                                        {String.fromCharCode(65 + optIdx)}.
                                      </span>
                                      <span>{opt}</span>
                                    </div>

                                    <div className="flex items-center space-x-1.5 shrink-0 text-[10px] font-mono">
                                      {isOfficialCorrect && (
                                        <span className="inline-flex items-center space-x-1 rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-400 font-bold">
                                          <Check className="h-3 w-3" />
                                          <span>Correct Answer</span>
                                        </span>
                                      )}
                                      {isUserSelected && (
                                        <span className={`inline-flex items-center space-x-1 rounded px-2 py-0.5 font-bold ${
                                          isOfficialCorrect ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                                        }`}>
                                          <span>Your Selection</span>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="rounded-xl bg-[#141416] p-3 text-xs border border-[#2E2E34]">
                                <span className="text-[10px] font-mono text-[#A1A1AA] uppercase block mb-1">Your Submitted Answer:</span>
                                <div className="font-mono text-white whitespace-pre-wrap">
                                  {ans !== undefined && ans !== null
                                    ? (Array.isArray(ans) ? ans.join(", ") : String(ans))
                                    : <span className="text-slate-500 italic">No answer submitted</span>
                                  }
                                </div>
                              </div>

                              {q.correctAnswer && (
                                <div className="rounded-xl bg-emerald-500/10 p-3 text-xs border border-emerald-500/30">
                                  <span className="text-[10px] font-mono text-emerald-400 uppercase block mb-1">Expected Correct Answer:</span>
                                  <div className="font-mono text-emerald-300 whitespace-pre-wrap">
                                    {String(q.correctAnswer)}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Question Explanation */}
                          {q.explanation && (
                            <div className="rounded-xl bg-[#EAEAE6]/10 border border-[#EAEAE6]/25 p-3.5 text-xs text-[#EAEAE6] space-y-1">
                              <strong className="flex items-center space-x-1.5 text-[10px] font-mono uppercase text-[#EAEAE6]">
                                <Sparkles className="h-3.5 w-3.5 text-[#EAEAE6]" />
                                <span>Explanation &amp; Solution Rationale:</span>
                              </strong>
                              <p className="leading-relaxed text-[#E2E8F0]">{q.explanation}</p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </>
                );
              })()}
            </div>

            <div className="flex justify-end border-t border-[#2E2E34] px-6 py-4 bg-[#1C1C1F]/70 shrink-0">
              <button
                onClick={() => setReviewAttempt(null)}
                className="rounded-xl bg-[#2E2E34] px-6 py-2 text-xs font-bold text-white hover:bg-slate-600 transition-all"
              >
                Close Review
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
