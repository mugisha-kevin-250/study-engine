"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Assignment, AssignmentSubmission } from "@/types/assignment";
import { StudentGroup } from "@/types/group";
import { UserProfile, Trade } from "@/types/auth";
import { Syllabus } from "@/types/syllabus";
import {
  getAllAssignments,
  getLocalAssignments,
  mergeAssignmentsLists,
  getStudentSubmissions,
  saveAssignmentSubmission,
  getStudentGroups,
  getAllTrades,
  getLocalTrades,
  subscribeToAssignments,
  subscribeToStudentSubmissions,
  subscribeToGroups,
  recordAssignmentStudentReceipt,
  deleteAssignmentSubmission
} from "@/lib/db";
import { isAllowedSubmissionFile, ACCEPT_FILE_ATTRIBUTE } from "@/lib/aiGrading";
import { 
  FileText, 
  Upload, 
  CheckCircle2, 
  Clock, 
  Calendar, 
  Award, 
  X, 
  AlertCircle, 
  FileCheck, 
  Send, 
  Sparkles, 
  ChevronRight, 
  PlusCircle, 
  BookOpen,
  Users,
  RefreshCw,
  Lock,
  BarChart3,
  Zap,
  Trash2
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Parse YYYY-MM-DD due dates as 23:59:59.999 local time on that date so assignments remain open through the entire due date
export function getAssignmentDeadlineDate(dueDateStr?: string): Date | null {
  if (!dueDateStr) return null;
  const trimmed = dueDateStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59, 999);
  }
  const parsed = new Date(trimmed);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export function isAssignmentPastDue(dueDateStr?: string): boolean {
  const deadline = getAssignmentDeadlineDate(dueDateStr);
  if (!deadline) return false;
  return Date.now() > deadline.getTime();
}

export function formatAssignmentDueDate(dueDateStr?: string): string {
  const deadline = getAssignmentDeadlineDate(dueDateStr);
  if (!deadline) return "";
  return deadline.toLocaleDateString();
}

interface StudentAssignmentsViewProps {
  currentUser: UserProfile;
  syllabi?: Syllabus[];
}

export default function StudentAssignmentsView({ currentUser, syllabi = [] }: StudentAssignmentsViewProps) {
  const [rawAssignments, setRawAssignments] = useState<Assignment[]>(() => getLocalAssignments());
  const [trades, setTrades] = useState<Trade[]>(() => getLocalTrades());
  const [submissions, setSubmissions] = useState<Record<string, AssignmentSubmission>>({});
  const [independentSubmissions, setIndependentSubmissions] = useState<AssignmentSubmission[]>([]);
  const [myGroups, setMyGroups] = useState<StudentGroup[]>([]);
  const [loading, setLoading] = useState<boolean>(() => getLocalAssignments().length === 0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>("all");

  // Modal for teacher-assigned assignment
  const [activeAssignment, setActiveAssignment] = useState<Assignment | null>(null);

  // Modal for student self-initiated course assignment submission
  const [isSelfSubmitModalOpen, setIsSelfSubmitModalOpen] = useState(false);
  const [selectedCourseCode, setSelectedCourseCode] = useState("");
  const [assignmentIdCode, setAssignmentIdCode] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [customMarkdown, setCustomMarkdown] = useState("");
  const [customFile, setCustomFile] = useState<{
    name: string;
    base64Url?: string;
    size: number;
    type: string;
  } | null>(null);
  const [submittingSelf, setSubmittingSelf] = useState(false);
  const [selfSubmitSuccess, setSelfSubmitSuccess] = useState(false);

  // Modal for viewing an independent submission details
  const [viewingSubmission, setViewingSubmission] = useState<AssignmentSubmission | null>(null);
  const [deletingSubId, setDeletingSubId] = useState<string | null>(null);

  // Form State for teacher-assigned modal
  const [textAnswer, setTextAnswer] = useState("");
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    base64Url?: string;
    size: number;
    type: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);

  // Group for the currently active assignment if it is a group project
  const activeMatchedGroup = activeAssignment?.submissionType === "group"
    ? (activeAssignment.targetGroupId && activeAssignment.targetGroupId !== "all_groups"
        ? (myGroups.find(g => g.id === activeAssignment.targetGroupId) || null)
        : (myGroups.length > 0 ? myGroups[0] : null))
    : null;

  // Helper functions for matching target cohorts, trade IDs/names, and normalized levels
  const isTradeMatch = (targetTradeId?: string, studentTradeId?: string, courseCode?: string) => {
    if (!targetTradeId || targetTradeId === "all") return true;
    if (!studentTradeId || studentTradeId === "all") return true;
    if (targetTradeId === studentTradeId) return true;
    if (targetTradeId.toLowerCase().trim() === studentTradeId.toLowerCase().trim()) return true;

    // Resolve via loaded trades (by ID or Name)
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

    // Match software engineering & software development legacy aliases
    const isSoftware1 = targetTradeId === "trade-sw-eng" || targetTradeId === "trade-1785861602651";
    const isSoftware2 = studentTradeId === "trade-sw-eng" || studentTradeId === "trade-1785861602651";
    if (isSoftware1 && isSoftware2) return true;

    // Fallback: if assignment's courseCode matches a syllabus belonging to the student's trade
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

  // Available courses filtered by student level/trade
  const studentCourses = syllabi.filter(s => {
    const matchesLevel = isLevelMatch(s.level, currentUser.level);
    const matchesTrade = isTradeMatch(s.tradeId, currentUser.tradeId, s.courseCode);
    return matchesLevel && matchesTrade;
  });

  // Strictly filter assignments matching student's level, trade, and group
  // A student of Level 3 sees ONLY Level 3 assignments.
  // A student of Level 4 sees ONLY Level 4 assignments.
  // A student of Level 5 sees ONLY Level 5 assignments.
  // Cross-level viewing is completely prohibited.
  const myLevelAssignments = useMemo(() => {
    return rawAssignments.filter(a => {
      if (a.status && a.status !== "published") return false;

      // Force-Assigned by instructor always belongs in student's tasks
      if (currentUser?.uid && a.forceAssignedStudentUids?.includes(currentUser.uid)) {
        return true;
      }

      // 1. Trade match (supports ID, Name, and Syllabus courseCode resolution)
      const matchesTrade = isTradeMatch(a.tradeId, currentUser.tradeId, a.courseCode);
      if (!matchesTrade) return false;

      // 2. Strict Level match: student ONLY sees assignments assigned strictly to their level (or 'all' levels)
      const matchesLevel = isLevelMatch(a.level, currentUser.level);
      if (!matchesLevel) return false;

      // 3. Targeted group assignment where student is a group member
      if (a.submissionType === "group" && a.targetGroupId && a.targetGroupId !== "all_groups") {
        const isMemberOfGroup = myGroups.some(g => g.id === a.targetGroupId);
        if (!isMemberOfGroup) return false;
      }

      return true;
    });
  }, [rawAssignments, currentUser?.level, currentUser?.tradeId, currentUser?.uid, myGroups, trades, syllabi]);

  // Subject filter within the student's level assignments
  const assignments = useMemo(() => {
    if (selectedSubjectFilter === "all") return myLevelAssignments;
    return myLevelAssignments.filter(a => (a.courseCode || "General") === selectedSubjectFilter);
  }, [myLevelAssignments, selectedSubjectFilter]);

  // Compute distinct subjects across assignments & student submissions, plus per-subject marks summary
  const subjectMarksSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        courseCode: string;
        courseTitle: string;
        gradedItems: {
          id: string;
          title: string;
          score: number;
          maxScore: number;
          pct: number;
          feedback?: string;
          submittedAt?: string;
          isIndependent?: boolean;
          assignment?: Assignment;
          submission: AssignmentSubmission;
        }[];
        pendingCount: number;
        earnedPoints: number;
        possiblePoints: number;
      }
    >();

    const ensureSubject = (codeRaw?: string, titleRaw?: string) => {
      const code = (codeRaw || "General").trim() || "General";
      if (!map.has(code)) {
        const matchedSyl = syllabi.find(s => s.courseCode === code);
        map.set(code, {
          courseCode: code,
          courseTitle: matchedSyl?.title || titleRaw || code,
          gradedItems: [],
          pendingCount: 0,
          earnedPoints: 0,
          possiblePoints: 0
        });
      }
      return map.get(code)!;
    };

    // Include official assignments and their submissions
    Object.values(submissions).forEach(sub => {
      const matchedAsg = rawAssignments.find(a => a.id === sub.assignmentId);
      const entry = ensureSubject(sub.courseCode || matchedAsg?.courseCode, sub.courseTitle || matchedAsg?.courseTitle);
      if (sub.status === "graded" && typeof sub.score === "number") {
        const max = sub.maxScore || matchedAsg?.totalPoints || 100;
        const pct = max > 0 ? Math.round((sub.score / max) * 100) : 0;
        entry.gradedItems.push({
          id: sub.id,
          title: sub.submissionTitle || matchedAsg?.title || "Assignment",
          score: sub.score,
          maxScore: max,
          pct,
          feedback: sub.feedback,
          submittedAt: sub.submittedAt,
          isIndependent: false,
          assignment: matchedAsg,
          submission: sub
        });
        entry.earnedPoints += sub.score;
        entry.possiblePoints += max;
      } else {
        entry.pendingCount += 1;
      }
    });

    // Include independent course submissions
    independentSubmissions.forEach(sub => {
      const entry = ensureSubject(sub.courseCode, sub.courseTitle);
      if (sub.status === "graded" && typeof sub.score === "number") {
        const max = sub.maxScore || 100;
        const pct = max > 0 ? Math.round((sub.score / max) * 100) : 0;
        entry.gradedItems.push({
          id: sub.id,
          title: sub.submissionTitle || "Course Work",
          score: sub.score,
          maxScore: max,
          pct,
          feedback: sub.feedback,
          submittedAt: sub.submittedAt,
          isIndependent: true,
          submission: sub
        });
        entry.earnedPoints += sub.score;
        entry.possiblePoints += max;
      } else {
        entry.pendingCount += 1;
      }
    });

    return Array.from(map.values()).filter(
      item => item.gradedItems.length > 0 || item.pendingCount > 0
    );
  }, [submissions, independentSubmissions, rawAssignments, syllabi]);

  // Subject options for the filter dropdown
  const availableSubjectCodes = useMemo(() => {
    const codes = new Set<string>();
    myLevelAssignments.forEach(a => codes.add((a.courseCode || "General").trim() || "General"));
    Object.values(submissions).forEach(s => {
      if (s.courseCode) codes.add(s.courseCode.trim());
    });
    return Array.from(codes);
  }, [myLevelAssignments, submissions]);

  useEffect(() => {
    let isMounted = true;

    const unsubAsg = subscribeToAssignments((allAsg) => {
      if (isMounted) {
        setRawAssignments(prev => mergeAssignmentsLists(prev, allAsg));
        setLoading(false);
      }
    });

    const unsubSubs = subscribeToStudentSubmissions(currentUser?.uid || "", (mySubs) => {
      if (isMounted) {
        const subMap: Record<string, AssignmentSubmission> = {};
        const indep: AssignmentSubmission[] = [];
        mySubs.forEach(s => {
          if (s.isIndependentSubmission || s.assignmentId.startsWith("indep_") || s.assignmentId === "independent") {
            indep.push(s);
          } else {
            subMap[s.assignmentId] = s;
          }
        });
        setSubmissions(subMap);
        setIndependentSubmissions(indep);
      }
    });

    const unsubGroups = subscribeToGroups((allGroups) => {
      if (isMounted) {
        const studentGroups = allGroups.filter(
          g => g.members && g.members.some(m => m.uid === currentUser.uid)
        );
        setMyGroups(studentGroups);
      }
    });

    loadData(true);

    return () => {
      isMounted = false;
      unsubAsg();
      unsubSubs();
      unsubGroups();
    };
  }, [currentUser?.uid, currentUser?.level, currentUser?.tradeId]);

  const loadData = async (isInitial: boolean = false) => {
    if (isInitial && rawAssignments.length === 0) {
      setLoading(true);
    } else if (!isInitial) {
      setIsSyncing(true);
    }
    try {
      const [allAsg, studentSubs, groupsData, tradesList] = await Promise.all([
        getAllAssignments(),
        getStudentSubmissions(currentUser.uid),
        getStudentGroups(currentUser.uid),
        getAllTrades()
      ]);

      setRawAssignments(prev => mergeAssignmentsLists(prev, allAsg));
      if (tradesList && tradesList.length > 0) {
        setTrades(tradesList);
      }
      if (groupsData.length > 0) {
        setMyGroups(groupsData);
      }

      const subMap: Record<string, AssignmentSubmission> = {};
      const indep: AssignmentSubmission[] = [];

      studentSubs.forEach(s => {
        if (s.isIndependentSubmission || s.assignmentId.startsWith("indep_") || s.assignmentId === "independent") {
          indep.push(s);
        } else {
          subMap[s.assignmentId] = s;
        }
      });

      setSubmissions(subMap);
      setIndependentSubmissions(indep);
      return groupsData;
    } catch (err) {
      console.error("Error loading student assignments:", err);
      return [];
    } finally {
      setLoading(false);
      setIsSyncing(false);
    }
  };

  // Automatic background "received" receipt writes disabled to minimize Firestore writes.
  // "opened" receipt is still recorded when a student clicks Start/Edit/View.

  const handleOpenAssignment = (asg: Assignment) => {
    setActiveAssignment(asg);
    if (currentUser?.uid) {
      recordAssignmentStudentReceipt(asg.id, currentUser, "opened").catch(err => {
        console.warn("Could not record assignment opened:", err);
      });
    }
    const existing = submissions[asg.id];
    if (existing) {
      setTextAnswer(existing.contentMarkdown || "");
      setSelectedFile(existing.fileData || null);
    } else {
      setTextAnswer("");
      setSelectedFile(null);
    }
    setSubmitSuccess(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, isSelf: boolean = false) => {
    if (typeof window !== "undefined") {
      setTimeout(() => {
        (window as any).__SYLLABUS_FILE_PICKER_ACTIVE = false;
        (window as any).__SYLLABUS_FILE_PICKER_TIMESTAMP = 0;
      }, 1000);
    }
    const file = e.target.files?.[0];
    if (!file) return;

    const formatCheck = isAllowedSubmissionFile(file.name);
    if (!formatCheck.allowed) {
      alert(formatCheck.reason);
      e.target.value = "";
      return;
    }

    if (file.size > 1024 * 1024) {
      alert("File size exceeds the 1MB limit. Please remove screenshots/images or attach a smaller text-based file (Max 1MB).");
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const fileData = {
        name: file.name,
        base64Url: reader.result as string,
        size: file.size,
        type: file.type || "application/octet-stream"
      };
      if (isSelf) {
        setCustomFile(fileData);
      } else {
        setSelectedFile(fileData);
      }
    };
    reader.readAsDataURL(file);
  };

  // Submit or update an official teacher-assigned task
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;

    const existingSub = submissions[activeAssignment.id];
    const extension = currentUser?.uid ? activeAssignment.studentExtensions?.[currentUser.uid] : undefined;
    const effectiveDueDate = extension?.extendedDueDate || activeAssignment.dueDate;

    // 1. Block editing if already graded by instructor
    if (existingSub?.status === "graded") {
      alert("This assignment has already been graded by your instructor and is locked.");
      return;
    }

    // 2. Block submission or editing if the effective due date (including any approved extension) has passed
    if (isAssignmentPastDue(effectiveDueDate)) {
      alert(`Submission Closed: The due date (${formatAssignmentDueDate(effectiveDueDate)}) has passed. Contact your instructor if you need a deadline extension.`);
      return;
    }

    if (!textAnswer.trim() && !selectedFile) {
      alert("Please provide a text answer or attach a file.");
      return;
    }

    const isGroupProject = activeAssignment.submissionType === "group";
    const matchedGroup = isGroupProject 
      ? (activeAssignment.targetGroupId && activeAssignment.targetGroupId !== "all_groups"
          ? (myGroups.find(g => g.id === activeAssignment.targetGroupId) || null)
          : (myGroups.length > 0 ? myGroups[0] : null))
      : null;

    if (isGroupProject && !matchedGroup) {
      alert(`This is a Group Project. You must join or create your class group first before submitting work!`);
      return;
    }

    setSubmitting(true);
    try {
      const submissionId = `${activeAssignment.id}_${currentUser.uid}`;
      const submission: AssignmentSubmission = {
        id: submissionId,
        assignmentId: activeAssignment.id,
        courseCode: activeAssignment.courseCode || "",
        courseTitle: activeAssignment.courseTitle || "",
        submissionTitle: activeAssignment.title,
        isIndependentSubmission: false,
        studentUid: currentUser.uid,
        studentName: currentUser.fullName,
        studentUsername: currentUser.username,
        tradeId: currentUser.tradeId,
        level: currentUser.level,
        contentMarkdown: textAnswer.trim(),
        fileData: selectedFile || undefined,
        status: "submitted",
        maxScore: activeAssignment.totalPoints,
        submissionType: isGroupProject ? "group" : "individual",
        groupId: matchedGroup ? matchedGroup.id : undefined,
        groupName: matchedGroup ? matchedGroup.name : undefined,
        groupMembers: matchedGroup ? matchedGroup.members.map(m => ({ uid: m.uid, fullName: m.fullName, username: m.username })) : undefined,
        submittedByUid: currentUser.uid,
        submittedByName: currentUser.fullName,
        submittedAt: new Date().toISOString()
      };

      await saveAssignmentSubmission(submission);

      // If group project, also save copy for teammates so it shows on their dashboard
      if (matchedGroup && matchedGroup.members) {
        for (const m of matchedGroup.members) {
          if (m.uid === currentUser.uid) continue;
          const memberSub: AssignmentSubmission = {
            ...submission,
            id: `${activeAssignment.id}_${m.uid}`,
            studentUid: m.uid,
            studentName: m.fullName,
            studentUsername: m.username
          };
          await saveAssignmentSubmission(memberSub);
        }
      }

      setSubmissions(prev => ({ ...prev, [activeAssignment.id]: submission }));
      setSubmitSuccess(true);
      setTimeout(() => {
        setActiveAssignment(null);
        setSubmitSuccess(false);
      }, 1800);
    } catch (err) {
      console.error("Error submitting assignment:", err);
      alert("Failed to submit assignment. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const matchedAssignmentByCode = useMemo(() => {
    const code = assignmentIdCode.trim().toUpperCase();
    if (!code) return null;
    return (
      rawAssignments.find(
        (a) =>
          (a.assignmentCode && a.assignmentCode.toUpperCase() === code) ||
          a.id.toUpperCase() === code
      ) || null
    );
  }, [assignmentIdCode, rawAssignments]);

  // Submit an independent course project / assignment directly by course
  const handleSelfSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignmentIdCode.trim()) {
      alert("Please enter the Assignment ID from your teacher before submitting.");
      return;
    }
    const resolvedCourseCode = selectedCourseCode || matchedAssignmentByCode?.courseCode || "";
    if (!resolvedCourseCode) {
      alert("Please select the course or subject for this assignment.");
      return;
    }
    const resolvedTitle = customTitle.trim() || matchedAssignmentByCode?.title || "";
    if (!resolvedTitle) {
      alert("Please provide an assignment title or topic.");
      return;
    }
    if (!customMarkdown.trim() && !customFile) {
      alert("Please provide text/code notes or attach a file.");
      return;
    }

    setSubmittingSelf(true);
    try {
      const matchedCourse = syllabi.find(s => s.courseCode === resolvedCourseCode);
      const submissionId = `indep_${currentUser.uid}_${Date.now()}`;
      const normalizedCode = assignmentIdCode.trim().toUpperCase();

      const newSubmission: AssignmentSubmission = {
        id: submissionId,
        assignmentId: matchedAssignmentByCode ? matchedAssignmentByCode.id : `indep_${resolvedCourseCode}`,
        courseCode: resolvedCourseCode,
        courseTitle: matchedCourse ? matchedCourse.title : (matchedAssignmentByCode?.courseTitle || resolvedCourseCode),
        submissionTitle: resolvedTitle,
        isIndependentSubmission: true,
        linkedAssignmentId: matchedAssignmentByCode?.id,
        linkedAssignmentCode: matchedAssignmentByCode?.assignmentCode?.trim().toUpperCase() || (normalizedCode || undefined),
        studentUid: currentUser.uid,
        studentName: currentUser.fullName,
        studentUsername: currentUser.username,
        tradeId: currentUser.tradeId,
        level: currentUser.level,
        contentMarkdown: customMarkdown.trim(),
        fileData: customFile || undefined,
        status: "submitted",
        maxScore: matchedAssignmentByCode?.totalPoints || 100,
        submittedAt: new Date().toISOString()
      };

      await saveAssignmentSubmission(newSubmission);
      setIndependentSubmissions(prev => [newSubmission, ...prev]);
      setSelfSubmitSuccess(true);
      setTimeout(() => {
        setIsSelfSubmitModalOpen(false);
        setSelfSubmitSuccess(false);
        setAssignmentIdCode("");
        setCustomTitle("");
        setCustomMarkdown("");
        setCustomFile(null);
      }, 1800);
    } catch (err) {
      console.error("Self submit error:", err);
      alert("Failed to submit assignment. Please try again.");
    } finally {
      setSubmittingSelf(false);
    }
  };

  // Delete an independent / self-submitted course assignment
  const handleDeleteSelfSubmission = async (sub: AssignmentSubmission) => {
    const title = sub.submissionTitle || sub.courseCode || "this submission";
    if (!confirm(`Are you sure you want to delete your submission for "${title}"? This cannot be undone.`)) {
      return;
    }

    setDeletingSubId(sub.id);
    try {
      await deleteAssignmentSubmission(sub.id);
      setIndependentSubmissions(prev => prev.filter(s => s.id !== sub.id));
      if (viewingSubmission?.id === sub.id) {
        setViewingSubmission(null);
      }
      alert(`Deleted "${title}" successfully.`);
    } catch (err: any) {
      console.error("Error deleting self-submission:", err);
      alert("Failed to delete submission: " + (err.message || "Unknown error"));
    } finally {
      setDeletingSubId(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F]/60 p-8 text-center text-xs font-mono text-[#A1A1AA]">
        <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-[#EAEAE6] border-t-transparent mb-2" />
        Loading your class assignments...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header and Direct Submit Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#2E2E34] pb-4">
        <div>
          <h2 className="text-base font-extrabold text-white flex items-center space-x-2">
            <Award className="h-5 w-5 text-[#EAEAE6]" />
            <span>Class Assignments &amp; Course Projects</span>
          </h2>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Complete tasks assigned by your instructor, or submit independent homework &amp; project files under your course.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => loadData(false)}
            disabled={isSyncing}
            className="inline-flex items-center space-x-1.5 rounded-xl border border-[#2E2E34] bg-[#1C1C1F] px-3 py-2 text-xs font-semibold text-[#EAEAE6] hover:text-white hover:border-[#EAEAE6] transition-all disabled:opacity-50"
            title="Sync latest assignments & grades from instructor"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#EAEAE6] ${isSyncing ? "animate-spin" : ""}`} />
            <span>{isSyncing ? "Syncing..." : "Sync Latest"}</span>
          </button>

          <button
            onClick={() => {
              if (studentCourses.length > 0 && !selectedCourseCode) {
                setSelectedCourseCode(studentCourses[0].courseCode);
              }
              setIsSelfSubmitModalOpen(true);
            }}
            className="inline-flex items-center space-x-2 rounded-xl bg-gradient-to-r from-[#EAEAE6] to-[#3B82F6] px-4 py-2 text-xs font-bold text-[#141416] shadow-lg hover:brightness-110 transition-all shrink-0"
          >
            <Upload className="h-4 w-4" />
            <span>Submit Course Assignment</span>
          </button>
        </div>
      </div>

      {/* SECTION 0: MY ASSIGNMENT MARKS & GRADES BY SUBJECT */}
      {subjectMarksSummary.length > 0 && (
        <div className="rounded-2xl border border-emerald-500/30 bg-[#1C1C1F]/85 p-5 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#2E2E34]/70 pb-3">
            <div>
              <h3 className="text-xs font-extrabold font-mono text-emerald-400 uppercase tracking-wider flex items-center space-x-2">
                <BarChart3 className="h-4 w-4 text-emerald-400" />
                <span>My Assignment Marks &amp; Grades by Subject ({subjectMarksSummary.length})</span>
              </h3>
              <p className="text-[11px] text-[#A1A1AA] mt-0.5">
                View your graded assignment marks and total scores grouped by subject / course module.
              </p>
            </div>
            <div className="flex items-center space-x-2">
              {(() => {
                const totalEarned = subjectMarksSummary.reduce((acc, s) => acc + s.earnedPoints, 0);
                const totalPoss = subjectMarksSummary.reduce((acc, s) => acc + s.possiblePoints, 0);
                if (totalPoss <= 0) return null;
                const overallPct = Math.round((totalEarned / totalPoss) * 100);
                return (
                  <span className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-3 py-1.5 text-xs font-mono font-bold text-emerald-300">
                    <Award className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Overall Assignment Marks: {totalEarned} / {totalPoss} Pts ({overallPct}%)</span>
                  </span>
                );
              })()}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {subjectMarksSummary.map((subj) => {
              const avgPct = subj.possiblePoints > 0 ? Math.round((subj.earnedPoints / subj.possiblePoints) * 100) : null;
              return (
                <div
                  key={subj.courseCode}
                  className="rounded-xl border border-[#2E2E34] bg-[#141416]/70 p-4 flex flex-col justify-between space-y-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div>
                        <span className="inline-block rounded-md bg-[#EAEAE6]/15 border border-[#EAEAE6]/30 px-2 py-0.5 text-[10px] font-mono font-bold text-[#EAEAE6]">
                          {subj.courseCode}
                        </span>
                        <h4 className="text-xs font-bold text-white mt-1 line-clamp-1">
                          {subj.courseTitle}
                        </h4>
                      </div>
                      {avgPct !== null ? (
                        <div className="text-right shrink-0">
                          <span className={`inline-block rounded-lg px-2.5 py-1 text-xs font-mono font-black border ${
                            avgPct >= 70
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                              : avgPct >= 50
                              ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                              : "bg-rose-500/15 text-rose-300 border-rose-500/40"
                          }`}>
                            {avgPct}%
                          </span>
                          <span className="block text-[10px] font-mono text-[#A1A1AA] mt-0.5">
                            {subj.earnedPoints} / {subj.possiblePoints} Pts
                          </span>
                        </div>
                      ) : (
                        <span className="rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-mono text-amber-300">
                          Awaiting Grade
                        </span>
                      )}
                    </div>

                    {/* Individual assignment marks in this subject */}
                    <div className="space-y-1.5 pt-2 border-t border-[#2E2E34]/60">
                      {subj.gradedItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (item.isIndependent) {
                              setViewingSubmission(item.submission);
                            } else if (item.assignment) {
                              handleOpenAssignment(item.assignment);
                            } else {
                              setViewingSubmission(item.submission);
                            }
                          }}
                          className="w-full flex items-center justify-between rounded-lg bg-[#1C1C1F]/80 hover:bg-[#1C1C1F] border border-[#2E2E34]/60 hover:border-[#EAEAE6]/50 px-2.5 py-1.5 text-left transition-all"
                        >
                          <span className="text-[11px] font-medium text-[#EAEAE6] truncate pr-2">
                            {item.title}
                          </span>
                          <span className="text-[11px] font-mono font-bold text-emerald-400 shrink-0">
                            {item.score}/{item.maxScore} ({item.pct}%)
                          </span>
                        </button>
                      ))}
                      {subj.pendingCount > 0 && (
                        <div className="text-[10px] font-mono text-amber-300/90 flex items-center space-x-1 pt-0.5">
                          <Clock className="h-3 w-3" />
                          <span>{subj.pendingCount} submitted assignment(s) awaiting teacher grading</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 1: SELF-SUBMITTED COURSE ASSIGNMENTS */}
      {independentSubmissions.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold font-mono text-[#EAEAE6] uppercase tracking-wider flex items-center space-x-1.5">
              <BookOpen className="h-3.5 w-3.5" />
              <span>Your Self-Submitted Course Work ({independentSubmissions.length})</span>
            </h3>
            <span className="text-[11px] font-mono text-[#A1A1AA]">Visible to course teachers</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {independentSubmissions.map((sub) => {
              const isGraded = sub.status === "graded";
              return (
                <div
                  key={sub.id}
                  onClick={() => setViewingSubmission(sub)}
                  className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F]/80 p-4 hover:border-[#EAEAE6]/50 cursor-pointer transition-all shadow-md group space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-[#EAEAE6]/10 border border-[#EAEAE6]/30 px-2 py-0.5 text-[10px] font-mono font-bold text-[#EAEAE6]">
                      {sub.courseCode}
                    </span>
                    <div className="flex items-center space-x-1.5">
                      {isGraded ? (
                        <span className="inline-flex items-center space-x-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>{sub.score} / {sub.maxScore} Pts</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center space-x-1 rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-mono text-amber-300">
                          <Clock className="h-3 w-3" />
                          <span>Pending Teacher Review</span>
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={deletingSubId === sub.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSelfSubmission(sub);
                        }}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition-all"
                        title="Delete this self-submitted assignment"
                      >
                        <Trash2 className={`h-3.5 w-3.5 ${deletingSubId === sub.id ? "animate-spin text-rose-400" : ""}`} />
                      </button>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-white group-hover:text-[#EAEAE6] transition-colors line-clamp-1">
                      {sub.submissionTitle || "Course Assignment"}
                    </h4>
                    <span className="text-[10px] font-mono text-[#71717A] block mt-0.5">
                      Submitted on {new Date(sub.submittedAt).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#2E2E34]/60 text-[11px] font-mono text-[#A1A1AA]">
                    <span className="flex items-center space-x-1 text-[#EAEAE6]">
                      {sub.fileData ? <Upload className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
                      <span className="truncate max-w-[150px]">{sub.fileData ? sub.fileData.name : "Markdown Notes"}</span>
                    </span>
                    <span className="text-[#EAEAE6] group-hover:underline">View Details &rarr;</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 2: OFFICIAL TEACHER ASSIGNMENTS */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-bold font-mono text-[#A1A1AA] uppercase tracking-wider">
              Assigned by Instructor ({assignments.length})
            </h3>
            <div className="flex items-center space-x-2">
              <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold bg-[#EAEAE6]/15 text-[#EAEAE6] border border-[#EAEAE6]/30">
                {currentUser.level || "Class Tasks"} ({myLevelAssignments.length})
              </span>
            </div>

            {availableSubjectCodes.length > 1 && (
              <select
                value={selectedSubjectFilter}
                onChange={(e) => setSelectedSubjectFilter(e.target.value)}
                className="rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-1.5 text-[11px] font-mono text-white focus:border-[#EAEAE6] focus:outline-none"
              >
                <option value="all">All {currentUser.level || "Class"} Subjects ({myLevelAssignments.length})</option>
                {availableSubjectCodes.map((code) => {
                  const syl = syllabi.find(s => s.courseCode === code);
                  return (
                    <option key={code} value={code}>
                      {code}{syl ? ` - ${syl.title.slice(0, 24)}` : ""}
                    </option>
                  );
                })}
              </select>
            )}
          </div>
          <span className="text-xs font-mono text-[#EAEAE6]">
            {Object.keys(submissions).length} / {assignments.length} Completed
          </span>
        </div>

        {assignments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#2E2E34] bg-[#1C1C1F]/40 p-8 text-center">
            <FileText className="mx-auto h-10 w-10 text-[#71717A] mb-2" />
            <h3 className="text-sm font-bold text-white mb-1">
              No Assignments Posted for {currentUser.level || "Your Class"} Yet
            </h3>
            <p className="text-xs text-[#A1A1AA] max-w-sm mx-auto mb-4">
              When your instructor publishes an assignment for {currentUser.level || "your level"}, it will appear here automatically.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                onClick={() => {
                  if (studentCourses.length > 0 && !selectedCourseCode) {
                    setSelectedCourseCode(studentCourses[0].courseCode);
                  }
                  setIsSelfSubmitModalOpen(true);
                }}
                className="inline-flex items-center space-x-2 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-[#141416] hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-md"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Submit Course Assignment</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {assignments.map((asg) => {
              const sub = submissions[asg.id];
              const isGraded = sub?.status === "graded";
              const isSubmitted = !!sub;
              const extension = currentUser?.uid ? asg.studentExtensions?.[currentUser.uid] : undefined;
              const effectiveDueDate = extension?.extendedDueDate || asg.dueDate;
              const isOverdue = isAssignmentPastDue(effectiveDueDate);
              const canEditSubmission = isSubmitted && !isGraded && !isOverdue;

              return (
                <div
                  key={asg.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#2E2E34] bg-[#1C1C1F]/90 p-5 hover:border-[#EAEAE6]/50 transition-all shadow-xl group"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-[#EAEAE6]/10 border border-[#EAEAE6]/30 px-2 py-0.5 text-[10px] font-mono font-bold text-[#EAEAE6]">
                          {asg.courseCode || "General"}
                        </span>
                        {asg.level && (
                          <span className="rounded-md bg-slate-800 border border-slate-700 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                            {asg.level}
                          </span>
                        )}
                        {asg.submissionType === "group" && (
                          <span className="inline-flex items-center space-x-1 rounded-md bg-purple-500/15 border border-purple-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-purple-400">
                            <Users className="h-3 w-3" />
                            <span>
                              {asg.targetGroupId && asg.targetGroupId !== "all_groups"
                                ? `Team Task (${myGroups.find(g => g.id === asg.targetGroupId)?.name || "Assigned Team"})`
                                : "Group Project"}
                            </span>
                          </span>
                        )}
                        {currentUser?.uid && asg.forceAssignedStudentUids?.includes(currentUser.uid) && (
                          <span className="inline-flex items-center space-x-1 rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-300">
                            <Zap className="h-3 w-3 text-amber-400" />
                            <span>Directly Assigned</span>
                          </span>
                        )}
                      </div>
                      <span className="rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono text-emerald-400">
                        {asg.totalPoints} Pts
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-white group-hover:text-[#EAEAE6] transition-colors line-clamp-2 mb-1.5">
                      {asg.title}
                    </h3>

                    <p className="text-xs text-[#A1A1AA] line-clamp-2 mb-3 leading-relaxed">
                      {asg.description || asg.instructionsMarkdown}
                    </p>

                    {(effectiveDueDate) && (
                      <div className={`flex flex-wrap items-center gap-1.5 text-[11px] font-mono mb-3 ${isOverdue ? "text-rose-400 font-bold" : extension ? "text-[#EAEAE6] font-semibold" : "text-[#A1A1AA]"}`}>
                        <Calendar className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {extension ? "Extended Due: " : "Due: "}
                          {formatAssignmentDueDate(effectiveDueDate)}
                          {isOverdue ? " (Closed)" : ""}
                        </span>
                        {extension && (
                          <span className="rounded bg-[#EAEAE6]/15 border border-[#EAEAE6]/30 px-1.5 py-0.5 text-[9px] font-bold text-[#EAEAE6]">
                            Approved Extension
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#2E2E34]/60 flex items-center justify-between gap-2">
                    <div>
                      {isGraded ? (
                        <span className="inline-flex items-center space-x-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-mono font-bold text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>
                            Graded: {sub.score} / {sub.maxScore} ({Math.round(((sub.score || 0) / (sub.maxScore || asg.totalPoints || 100)) * 100)}%)
                          </span>
                        </span>
                      ) : canEditSubmission ? (
                        <span className="inline-flex items-center space-x-1 rounded-md bg-[#EAEAE6]/15 border border-[#EAEAE6]/30 px-2 py-0.5 text-[11px] font-mono font-bold text-[#EAEAE6]">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Submitted • Editable</span>
                        </span>
                      ) : isSubmitted ? (
                        <span className="inline-flex items-center space-x-1 rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[11px] font-mono font-bold text-amber-400">
                          <Lock className="h-3 w-3" />
                          <span>Submitted • Locked</span>
                        </span>
                      ) : isOverdue ? (
                        <span className="inline-flex items-center space-x-1 rounded-md bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[11px] font-mono font-bold text-rose-400">
                          <Lock className="h-3 w-3" />
                          <span>Deadline Passed</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center space-x-1 text-[11px] font-mono text-[#A1A1AA]">
                          <Clock className="h-3 w-3" />
                          <span>Not Submitted</span>
                        </span>
                      )}
                    </div>

                    <button
                      onClick={() => handleOpenAssignment(asg)}
                      className={`inline-flex items-center space-x-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-all shadow-md ${
                        isGraded
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500 hover:text-[#141416]"
                          : canEditSubmission
                          ? "bg-[#141416] text-[#EAEAE6] border border-[#EAEAE6]/40 hover:bg-emerald-500 hover:text-[#141416]"
                          : isSubmitted
                          ? "bg-slate-800 text-amber-300 border border-amber-500/30 hover:bg-slate-700"
                          : isOverdue
                          ? "bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700"
                          : "bg-[#EAEAE6] text-[#141416] hover:bg-white hover:text-[#141416]"
                      }`}
                    >
                      <span>
                        {isGraded
                          ? "View Marks"
                          : canEditSubmission
                          ? "Edit Submission"
                          : isSubmitted
                          ? "View Submission"
                          : isOverdue
                          ? "Closed"
                          : "Start"}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODAL 1: STUDENT SELF-SUBMIT UNDER COURSE */}
      {isSelfSubmitModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-[#2E2E34] pb-3">
              <div>
                <h3 className="text-base font-extrabold text-white flex items-center space-x-2">
                  <Upload className="h-5 w-5 text-[#EAEAE6]" />
                  <span>Submit Assignment for Course</span>
                </h3>
                <p className="text-xs text-[#A1A1AA] mt-0.5">
                  Select a course and submit your project file, homework, or solution directly under your name ({currentUser.fullName}).
                </p>
              </div>
              <button
                onClick={() => setIsSelfSubmitModalOpen(false)}
                className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-white hover:bg-[#2E2E34]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSelfSubmit} className="space-y-4">
              {/* Required Assignment ID from Instructor */}
              <div className="rounded-xl border border-[#EAEAE6]/30 bg-[#EAEAE6]/5 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-[#EAEAE6]">
                    Assignment ID from Teacher *
                  </label>
                  <span className="text-[10px] font-mono text-[#A1A1AA]">Required &bull; e.g. ASG-K9M4</span>
                </div>
                <input
                  type="text"
                  required
                  value={assignmentIdCode}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase();
                    setAssignmentIdCode(val);
                    const found = rawAssignments.find(
                      (a) =>
                        (a.assignmentCode && a.assignmentCode.toUpperCase() === val.trim()) ||
                        a.id.toUpperCase() === val.trim()
                    );
                    if (found) {
                      if (found.courseCode && !selectedCourseCode) {
                        setSelectedCourseCode(found.courseCode);
                      }
                      if (found.title && !customTitle.trim()) {
                        setCustomTitle(found.title);
                      }
                    }
                  }}
                  placeholder="Enter Assignment ID shared by your teacher (if assignment wasn't visible)"
                  className="w-full rounded-xl border border-[#2E2E34]/70 bg-[#141416]/80 px-3.5 py-2 text-xs font-mono text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none uppercase"
                />
                {assignmentIdCode.trim() && (
                  matchedAssignmentByCode ? (
                    <p className="text-[11px] font-semibold text-emerald-400 flex items-center space-x-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Linked to: {matchedAssignmentByCode.title} ({matchedAssignmentByCode.courseCode || "General"} • {matchedAssignmentByCode.totalPoints} Pts)
                      </span>
                    </p>
                  ) : (
                    <p className="text-[11px] text-amber-300">
                      Code &quot;{assignmentIdCode.trim()}&quot; will be attached so your teacher can match and grade your work directly.
                    </p>
                  )
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                    Select Course / Subject <span className="text-rose-400">*</span>
                  </label>
                  <select
                    required
                    value={selectedCourseCode}
                    onChange={(e) => setSelectedCourseCode(e.target.value)}
                    className="w-full rounded-xl border border-[#2E2E34]/70 bg-[#141416]/60 backdrop-blur-md px-3 py-2.5 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                  >
                    <option value="">-- Choose Course --</option>
                    {studentCourses.map((c) => (
                      <option key={c.id} value={c.courseCode}>
                        {c.courseCode} - {c.title.slice(0, 35)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                    Assignment Topic / Title <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="e.g. Lab 2: Binary Search Tree Solution"
                    className="w-full rounded-xl border border-[#2E2E34]/70 bg-[#141416]/60 backdrop-blur-md px-3.5 py-2.5 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  Explanation, Code, or Solution Notes (Markdown supported)
                </label>
                <textarea
                  rows={5}
                  value={customMarkdown}
                  onChange={(e) => setCustomMarkdown(e.target.value)}
                  placeholder="Provide answers, code snippets, or notes about your submission..."
                  className="w-full rounded-xl border border-[#2E2E34]/70 bg-[#141416]/60 backdrop-blur-md p-3 text-xs font-mono text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  Attach Readable Document or Code File (PDF, DOCX, MD, TXT, JSON, CSV, Source Code — Max 1MB, No screenshots inside PDFs)
                </label>
                <div className="flex items-center space-x-3">
                  <label 
                    onClick={() => {
                      if (typeof window !== "undefined") {
                        (window as any).__SYLLABUS_FILE_PICKER_ACTIVE = true;
                        (window as any).__SYLLABUS_FILE_PICKER_TIMESTAMP = Date.now();
                      }
                    }}
                    className="inline-flex items-center space-x-2 rounded-xl border border-[#2E2E34] bg-[#141416] px-4 py-2 text-xs font-semibold text-[#EAEAE6] hover:text-white hover:border-[#EAEAE6] cursor-pointer transition-all"
                  >
                    <Upload className="h-4 w-4 text-[#EAEAE6]" />
                    <span>{customFile ? "Change File" : "Choose File"}</span>
                    <input
                      type="file"
                      accept={ACCEPT_FILE_ATTRIBUTE}
                      onClick={() => {
                        if (typeof window !== "undefined") {
                          (window as any).__SYLLABUS_FILE_PICKER_ACTIVE = true;
                          (window as any).__SYLLABUS_FILE_PICKER_TIMESTAMP = Date.now();
                        }
                      }}
                      onChange={(e) => handleFileChange(e, true)}
                      className="hidden"
                    />
                  </label>

                  {customFile && (
                    <div className="flex items-center space-x-2 rounded-xl bg-[#141416] border border-[#2E2E34] px-3 py-1.5 text-xs text-white">
                      <FileCheck className="h-4 w-4 text-emerald-400" />
                      <span className="font-mono text-[11px] truncate max-w-[200px]">{customFile.name}</span>
                      <button
                        type="button"
                        onClick={() => setCustomFile(null)}
                        className="text-[#A1A1AA] hover:text-rose-400"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {selfSubmitSuccess && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold flex items-center space-x-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Assignment submitted to course instructor successfully!</span>
                </div>
              )}

              <div className="flex items-center justify-end space-x-3 pt-3 border-t border-[#2E2E34]">
                <button
                  type="button"
                  onClick={() => setIsSelfSubmitModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#A1A1AA] hover:text-white bg-[#141416] border border-[#2E2E34]"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={submittingSelf}
                  className="inline-flex items-center space-x-1.5 px-5 py-2 rounded-xl text-xs font-bold text-[#141416] bg-emerald-500 hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-lg disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{submittingSelf ? "Submitting..." : "Submit to Teacher"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: VIEW INDEPENDENT SUBMISSION DETAILS */}
      {viewingSubmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-[#2E2E34] pb-3">
              <div>
                <div className="flex items-center space-x-2 text-xs font-mono text-[#EAEAE6] mb-1">
                  <span>Course: {viewingSubmission.courseCode}</span>
                  <span>•</span>
                  <span>{new Date(viewingSubmission.submittedAt).toLocaleString()}</span>
                </div>
                <h3 className="text-base font-extrabold text-white">{viewingSubmission.submissionTitle || "Course Work"}</h3>
              </div>
              <button
                onClick={() => setViewingSubmission(null)}
                className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-white hover:bg-[#2E2E34]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Teacher Feedback if already graded */}
            {viewingSubmission.status === "graded" && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-400 flex items-center space-x-1.5">
                    <Award className="h-4 w-4" />
                    <span>Teacher Grade &amp; Review</span>
                  </span>
                  <span className="text-xs font-mono font-extrabold text-emerald-400 bg-emerald-500/20 px-2 py-0.5 rounded-md border border-emerald-500/40">
                    {viewingSubmission.score} / {viewingSubmission.maxScore} Points
                  </span>
                </div>
                {viewingSubmission.feedback && (
                  <p className="text-xs text-[#EAEAE6] italic">
                    "{viewingSubmission.feedback}"
                  </p>
                )}
              </div>
            )}

            {/* Content notes */}
            {viewingSubmission.contentMarkdown && (
              <div className="rounded-xl border border-[#2E2E34]/60 bg-[#141416]/50 backdrop-blur-md p-4 space-y-2">
                <span className="text-[10px] font-mono text-[#EAEAE6] uppercase tracking-wider block">Your Notes / Solution:</span>
                <div className="prose prose-invert prose-xs max-w-none text-[#EAEAE6]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {viewingSubmission.contentMarkdown}
                  </ReactMarkdown>
                </div>
              </div>
            )}

            {/* Attached file */}
            {viewingSubmission.fileData && (
              <div className="flex items-center justify-between rounded-xl border border-[#2E2E34]/60 bg-[#141416]/50 backdrop-blur-md p-3.5">
                <div className="flex items-center space-x-2.5">
                  <FileCheck className="h-5 w-5 text-[#EAEAE6]" />
                  <div>
                    <span className="block text-xs font-bold text-white">{viewingSubmission.fileData.name}</span>
                    <span className="block text-[10px] font-mono text-[#A1A1AA]">{(viewingSubmission.fileData.size / 1024).toFixed(1)} KB</span>
                  </div>
                </div>
                {viewingSubmission.fileData.base64Url && (
                  <a
                    href={viewingSubmission.fileData.base64Url}
                    download={viewingSubmission.fileData.name}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center space-x-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-[#141416] hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-md"
                  >
                    <Upload className="h-3 w-3" />
                    <span>Download</span>
                  </a>
                )}
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-[#2E2E34]">
              <button
                type="button"
                disabled={deletingSubId === viewingSubmission.id}
                onClick={() => handleDeleteSelfSubmission(viewingSubmission)}
                className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:text-white bg-rose-500/10 hover:bg-rose-500 border border-rose-500/30 transition-all disabled:opacity-50"
              >
                <Trash2 className={`h-3.5 w-3.5 ${deletingSubId === viewingSubmission.id ? "animate-spin" : ""}`} />
                <span>{deletingSubId === viewingSubmission.id ? "Deleting..." : "Delete Submission"}</span>
              </button>

              <button
                onClick={() => setViewingSubmission(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#141416]/60 backdrop-blur-sm border border-[#2E2E34]/70 hover:bg-[#141416]/90"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: OFFICIAL ASSIGNMENT SUBMISSION / MARKS MODAL */}
      {activeAssignment && (() => {
        const existingSubmission = submissions[activeAssignment.id];
        const extension = currentUser?.uid ? activeAssignment.studentExtensions?.[currentUser.uid] : undefined;
        const effectiveDueDate = extension?.extendedDueDate || activeAssignment.dueDate;
        const isPastDue = isAssignmentPastDue(effectiveDueDate);
        const isLockedSubmission = Boolean(
          existingSubmission && (existingSubmission.status === "graded" || isPastDue)
        );

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-in fade-in">
            <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-6 shadow-2xl space-y-6">
              <div className="flex items-start justify-between border-b border-[#2E2E34] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#EAEAE6] mb-1">
                    <span>{activeAssignment.courseCode || "General"}</span>
                    <span>•</span>
                    <span>{activeAssignment.totalPoints} Total Points</span>
                    {effectiveDueDate && (
                      <>
                        <span>•</span>
                        <span className={isPastDue ? "text-rose-400 font-bold" : extension ? "text-[#EAEAE6] font-bold" : "text-[#A1A1AA]"}>
                          {extension ? "Extended Due: " : "Due: "}
                          {formatAssignmentDueDate(effectiveDueDate)}
                          {isPastDue ? " (Closed)" : ""}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-lg font-extrabold text-white">{activeAssignment.title}</h3>
                </div>
                <button
                  onClick={() => setActiveAssignment(null)}
                  className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-white hover:bg-[#2E2E34]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Assignment Instructions in Markdown */}
              <div className="rounded-xl border border-[#2E2E34] bg-[#141416] p-4 space-y-2">
                <span className="text-[10px] font-mono text-[#EAEAE6] uppercase tracking-wider block">Instructions:</span>
                <div className="prose prose-invert prose-xs max-w-none leading-relaxed text-[#EAEAE6]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {activeAssignment.instructionsMarkdown || activeAssignment.description}
                  </ReactMarkdown>
                </div>
              </div>

              {/* Assignment Attachments (if any) */}
              {activeAssignment.attachments && activeAssignment.attachments.length > 0 && (
                <div className="rounded-xl border border-[#2E2E34] bg-[#141416] p-4 space-y-2">
                  <span className="text-[10px] font-mono text-[#EAEAE6] uppercase tracking-wider block">
                    Attached Reference Files:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {activeAssignment.attachments.map((att, idx) => (
                      <a
                        key={`${att.name}-${idx}`}
                        href={att.url || "#"}
                        download={att.name}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center space-x-1.5 rounded-lg border border-[#2E2E34] bg-[#1C1C1F] px-3 py-1.5 text-xs font-semibold text-[#EAEAE6] hover:border-[#EAEAE6]"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>{att.name}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* CASE 1: LOCKED SUBMISSION (ALREADY GRADED OR DEADLINE HAS PASSED) */}
              {isLockedSubmission && existingSubmission ? (
                <div className="space-y-4">
                  {existingSubmission.status === "graded" ? (
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-emerald-400 flex items-center space-x-1.5">
                          <Award className="h-4 w-4" />
                          <span>Teacher Evaluation &amp; Official Grade</span>
                        </span>
                        <div className="flex items-center space-x-2">
                          <span className="text-xs font-mono font-extrabold text-emerald-300 bg-emerald-500/20 px-2.5 py-1 rounded-md border border-emerald-500/40">
                            {existingSubmission.score} / {existingSubmission.maxScore || activeAssignment.totalPoints} Points (
                            {Math.round(((existingSubmission.score || 0) / (existingSubmission.maxScore || activeAssignment.totalPoints || 100)) * 100)}%)
                          </span>
                        </div>
                      </div>
                      {existingSubmission.feedback && (
                        <p className="text-xs text-[#EAEAE6] italic leading-relaxed">
                          &ldquo;{existingSubmission.feedback}&rdquo;
                        </p>
                      )}
                      <div className="pt-2 border-t border-emerald-500/20 flex items-center space-x-1.5 text-[11px] font-mono text-emerald-300/90">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        <span>Final grade recorded. Graded submissions are locked and cannot be modified.</span>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-amber-300 flex items-center space-x-1.5">
                          <Lock className="h-4 w-4 text-amber-400" />
                          <span>Submission Locked — Awaiting Instructor Grading</span>
                        </span>
                        <span className="text-[11px] font-mono text-amber-300/90">
                          Submitted {new Date(existingSubmission.submittedAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs text-amber-200/90 leading-relaxed">
                        Your assignment has been submitted and is locked for evaluation. You cannot modify or re-submit your work while awaiting your instructor&apos;s grade.
                      </p>
                    </div>
                  )}

                  {/* Read-only view of what the student submitted */}
                  {existingSubmission.contentMarkdown && (
                    <div className="rounded-xl border border-[#2E2E34] bg-[#141416] p-4 space-y-2">
                      <span className="text-[10px] font-mono text-[#EAEAE6] uppercase tracking-wider block">
                        Your Submitted Solution / Notes (Read-Only):
                      </span>
                      <div className="prose prose-invert prose-xs max-w-none text-[#EAEAE6] leading-relaxed">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {existingSubmission.contentMarkdown}
                        </ReactMarkdown>
                      </div>
                    </div>
                  )}

                  {existingSubmission.fileData && (
                    <div className="flex items-center justify-between rounded-xl border border-[#2E2E34] bg-[#141416] p-3.5">
                      <div className="flex items-center space-x-2.5">
                        <FileCheck className="h-5 w-5 text-emerald-400" />
                        <div>
                          <span className="block text-xs font-bold text-white">{existingSubmission.fileData.name}</span>
                          <span className="block text-[10px] font-mono text-[#A1A1AA]">
                            Submitted File • {(existingSubmission.fileData.size / 1024).toFixed(1)} KB (Locked)
                          </span>
                        </div>
                      </div>
                      {existingSubmission.fileData.base64Url && (
                        <a
                          href={existingSubmission.fileData.base64Url}
                          download={existingSubmission.fileData.name}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center space-x-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-[#141416] hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-md"
                        >
                          <Upload className="h-3 w-3" />
                          <span>Download Copy</span>
                        </a>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-end pt-3 border-t border-[#2E2E34]">
                    <button
                      type="button"
                      onClick={() => setActiveAssignment(null)}
                      className="px-5 py-2 rounded-xl text-xs font-bold text-[#141416] bg-emerald-500 hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-md"
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : isPastDue ? (
                /* CASE 2: DEADLINE HAS PASSED AND STUDENT DID NOT SUBMIT */
                <div className="space-y-4">
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-2">
                    <div className="flex items-center space-x-2 text-rose-300 text-xs font-bold">
                      <Lock className="h-4 w-4 shrink-0 text-rose-400" />
                      <span>Submission Closed — Due Date Has Passed</span>
                    </div>
                    <p className="text-xs text-rose-200/90 leading-relaxed">
                      The deadline for this assignment (<strong>{formatAssignmentDueDate(effectiveDueDate)}</strong>) has expired. New submissions and edits are locked unless your instructor approves a deadline extension for your account.
                    </p>
                  </div>

                  <div className="flex items-center justify-end pt-3 border-t border-[#2E2E34]">
                    <button
                      type="button"
                      onClick={() => setActiveAssignment(null)}
                      className="px-5 py-2 rounded-xl text-xs font-semibold text-white bg-[#141416] border border-[#2E2E34] hover:bg-slate-800"
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : (
                /* CASE 3: OPEN FOR INITIAL SUBMISSION (1 ATTEMPT ONLY) */
                <>
                  {/* Group Project Team Information / Warning */}
                  {activeAssignment.submissionType === "group" && (
                    activeMatchedGroup ? (
                      <div className="rounded-xl border border-purple-500/40 bg-purple-500/10 p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-purple-300 flex items-center space-x-1.5">
                            <Users className="h-4 w-4 text-purple-400" />
                            <span>Group Project Submission: {activeMatchedGroup.name}</span>
                          </span>
                          <span className="text-[10px] font-mono text-purple-300 bg-purple-500/20 px-2 py-0.5 rounded border border-purple-500/30">
                            Code: {activeMatchedGroup.joinCode}
                          </span>
                        </div>
                        <p className="text-xs text-[#EAEAE6] leading-relaxed">
                          Submitting on behalf of all teammates:{" "}
                          <span className="text-white font-semibold">
                            {activeMatchedGroup.members.map(m => m.fullName).join(", ")}
                          </span>
                          . Your instructor&apos;s evaluation and grade will automatically synchronize across all team members.
                        </p>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
                        <div className="flex items-center space-x-2 text-amber-300 text-xs font-bold">
                          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
                          <span>Group Project: Team Required</span>
                        </div>
                        <p className="text-xs text-amber-200/90 leading-relaxed">
                          This task is assigned as a Group Project. You must join or create a study group for your class before submitting work. Please switch to the <strong>My Study Groups</strong> tab to form or join your team.
                        </p>
                      </div>
                    )
                  )}

                  {extension ? (
                    <div className="rounded-xl border border-[#EAEAE6]/40 bg-[#EAEAE6]/10 px-3.5 py-2.5 text-[11px] text-[#EAEAE6] flex items-start space-x-2">
                      <Clock className="h-4 w-4 text-[#EAEAE6] shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-white">
                          Instructor-Approved Deadline Extension Active (until {formatAssignmentDueDate(effectiveDueDate)})
                        </span>
                        {extension.reason && (
                          <span className="block text-[#EAEAE6]/80 mt-0.5">Reason: {extension.reason}</span>
                        )}
                        <span className="block text-[#EAEAE6]/80 mt-0.5">
                          You can upload a file or update your submission until the extended deadline ends.
                        </span>
                      </div>
                    </div>
                  ) : existingSubmission ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-[11px] text-emerald-200 flex items-center space-x-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>
                        <strong>Submitted (Editable Until Deadline):</strong> You can still edit your answer or replace your uploaded file{effectiveDueDate ? ` until ${formatAssignmentDueDate(effectiveDueDate)}` : ""}. Once the deadline passes or your work is graded, editing will be locked.
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#EAEAE6]/30 bg-[#EAEAE6]/5 px-3.5 py-2.5 text-[11px] text-[#EAEAE6]/90 flex items-center space-x-2">
                      <Clock className="h-3.5 w-3.5 text-[#EAEAE6] shrink-0" />
                      <span>
                        <strong>Editable Until Deadline:</strong> You can update your submission or replace your uploaded file anytime before the deadline{effectiveDueDate ? ` (${formatAssignmentDueDate(effectiveDueDate)})` : ""}.
                      </span>
                    </div>
                  )}

                  {/* Submission Form */}
                  <form onSubmit={handleSubmit} className="space-y-4">
                    {activeAssignment.allowTextSubmission && (
                      <div>
                        <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                          Your Solution / Markdown Notes / Code Answer
                        </label>
                        <textarea
                          rows={6}
                          value={textAnswer}
                          onChange={(e) => setTextAnswer(e.target.value)}
                          placeholder="Type your explanation, answers, and code here... (Markdown supported)"
                          className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-xs font-mono text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none leading-relaxed"
                        />
                      </div>
                    )}

                    {activeAssignment.allowFileUpload && (
                      <div>
                        <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                          File Attachment (PDF, DOCX, MD, TXT, JSON, CSV, Source Code, or Image — No .zip)
                        </label>
                        <div className="flex items-center space-x-3">
                          <label 
                            onClick={() => {
                              if (typeof window !== "undefined") {
                                (window as any).__SYLLABUS_FILE_PICKER_ACTIVE = true;
                                (window as any).__SYLLABUS_FILE_PICKER_TIMESTAMP = Date.now();
                              }
                            }}
                            className="inline-flex items-center space-x-2 rounded-xl border border-[#2E2E34] bg-[#141416] px-4 py-2 text-xs font-semibold text-[#EAEAE6] hover:text-white hover:border-[#EAEAE6] cursor-pointer transition-all"
                          >
                            <Upload className="h-4 w-4 text-[#EAEAE6]" />
                            <span>{selectedFile ? "Change Selected File" : "Choose File (Max 1MB — No screenshots in PDF)"}</span>
                            <input
                              type="file"
                              accept={ACCEPT_FILE_ATTRIBUTE}
                              onClick={() => {
                                if (typeof window !== "undefined") {
                                  (window as any).__SYLLABUS_FILE_PICKER_ACTIVE = true;
                                  (window as any).__SYLLABUS_FILE_PICKER_TIMESTAMP = Date.now();
                                }
                              }}
                              onChange={(e) => handleFileChange(e, false)}
                              className="hidden"
                            />
                          </label>

                          {selectedFile && (
                            <div className="flex items-center space-x-2 rounded-xl bg-[#1C1C1F] border border-[#2E2E34] px-3 py-1.5 text-xs text-white">
                              <FileCheck className="h-4 w-4 text-emerald-400" />
                              <span className="font-mono text-[11px] truncate max-w-[200px]">{selectedFile.name}</span>
                              <button
                                type="button"
                                onClick={() => setSelectedFile(null)}
                                className="text-[#A1A1AA] hover:text-rose-400"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {submitSuccess && (
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold flex items-center space-x-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>Assignment submitted and locked for grading! Your instructor can now review your work.</span>
                      </div>
                    )}

                    <div className="flex items-center justify-end space-x-3 pt-3 border-t border-[#2E2E34]">
                      <button
                        type="button"
                        onClick={() => setActiveAssignment(null)}
                        className="px-4 py-2 rounded-xl text-xs font-semibold text-[#A1A1AA] hover:text-white bg-[#141416] border border-[#2E2E34]"
                      >
                        Close
                      </button>

                      <button
                        type="submit"
                        disabled={submitting || (activeAssignment.submissionType === "group" && !activeMatchedGroup)}
                        className="inline-flex items-center space-x-1.5 px-5 py-2 rounded-xl text-xs font-bold text-[#141416] bg-emerald-500 hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>
                          {submitting 
                            ? (existingSubmission ? "Updating..." : "Submitting...") 
                            : (activeAssignment.submissionType === "group" && !activeMatchedGroup)
                            ? "Team Required to Submit"
                            : existingSubmission
                            ? "Update Submission"
                            : "Submit Answer"}
                        </span>
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
