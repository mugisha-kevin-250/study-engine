"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { Assignment, AssignmentSubmission } from "@/types/assignment";
import { StudentGroup } from "@/types/group";
import { Syllabus } from "@/types/syllabus";
import { Trade, StudentLevel, UserProfile } from "@/types/auth";
import { 
  getAllAssignments, 
  saveAssignment, 
  deleteAssignment, 
  getSubmissionsForAssignment, 
  getAllSubmissions,
  saveAssignmentSubmission,
  getAllGroups,
  gradeGroupSubmission,
  subscribeToAssignments,
  subscribeToSubmissions,
  subscribeToGroups,
  getLocalAssignments,
  getAllUserProfiles,
  subscribeToAllUserProfiles,
  forceAssignAssignmentToStudents,
  grantAssignmentStudentExtension,
  revokeAssignmentStudentExtension,
  deleteAssignmentSubmission,
  mergeAssignmentsLists,
  generateAssignmentCode
} from "@/lib/db";
import { parseAssignmentWithGemini } from "@/lib/gemini";
import { gradeSubmissionWithGemini, AiGradingResult } from "@/lib/aiGrading";
import { SubmissionFileViewerModal } from "./SubmissionFileViewerModal";
import { 
  FileText, 
  Plus, 
  Upload, 
  Sparkles, 
  Trash2, 
  Edit3, 
  CheckCircle2, 
  Clock, 
  Calendar, 
  Users, 
  Award, 
  Eye, 
  X, 
  Check, 
  AlertCircle,
  FileCheck,
  Search,
  ExternalLink,
  BookOpen,
  Filter,
  Crown,
  RefreshCw,
  Download,
  Zap,
  PlayCircle,
  CheckCheck,
  Send,
  UserCheck,
  RotateCcw,
  Archive,
  ArchiveRestore,
  Link2,
  Copy
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Parse YYYY-MM-DD due dates as 23:59:59.999 local time on that date so assignments remain open through the entire due date
const getAssignmentDeadlineDate = (dueDateStr?: string): Date | null => {
  if (!dueDateStr) return null;
  const trimmed = dueDateStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59, 999);
  }
  const parsed = new Date(trimmed);
  return isNaN(parsed.getTime()) ? null : parsed;
};

const isAssignmentPastDue = (dueDateStr?: string): boolean => {
  const deadline = getAssignmentDeadlineDate(dueDateStr);
  if (!deadline) return false;
  return Date.now() > deadline.getTime();
};

const formatAssignmentDueDate = (dueDateStr?: string): string => {
  const deadline = getAssignmentDeadlineDate(dueDateStr);
  if (!deadline) return "";
  return deadline.toLocaleDateString();
};

// Helper functions for matching target cohorts and groups
const isLevelMatch = (groupLevel?: string, targetLevel?: string) => {
  if (!targetLevel || targetLevel === "all") return true;
  if (!groupLevel || groupLevel === "all") return true;
  return groupLevel.toLowerCase().trim() === targetLevel.toLowerCase().trim();
};

const isTradeMatch = (groupTrade?: string, targetTrade?: string, tradesList: Trade[] = []) => {
  if (!targetTrade || targetTrade === "all") return true;
  if (!groupTrade || groupTrade === "all") return true;
  if (groupTrade === targetTrade) return true;
  if (groupTrade.toLowerCase() === targetTrade.toLowerCase()) return true;
  
  const targetTradeObj = tradesList.find(t => t.id === targetTrade || t.name === targetTrade);
  const groupTradeObj = tradesList.find(t => t.id === groupTrade || t.name === groupTrade);

  if (targetTradeObj && groupTradeObj) {
    return targetTradeObj.id === groupTradeObj.id;
  }
  if (targetTradeObj) {
    if (groupTrade === targetTradeObj.id || groupTrade === targetTradeObj.name) return true;
    if (groupTrade.toLowerCase() === targetTradeObj.name.toLowerCase()) return true;
    if (groupTrade.toLowerCase() === targetTradeObj.id.toLowerCase()) return true;
  }
  if (groupTradeObj) {
    if (groupTradeObj.id === targetTrade || groupTradeObj.name === targetTrade) return true;
    if (groupTradeObj.name.toLowerCase() === targetTrade.toLowerCase()) return true;
    if (groupTradeObj.id.toLowerCase() === targetTrade.toLowerCase()) return true;
  }
  return false;
};

const isCourseMatch = (groupCourse?: string, targetCourse?: string) => {
  if (!targetCourse) return true;
  if (!groupCourse || groupCourse === "all") return true;
  return groupCourse.toLowerCase().trim() === targetCourse.toLowerCase().trim();
};

const getGroupLeaderName = (g: StudentGroup): string => {
  if (g.leaderName && g.leaderName.trim() && g.leaderName !== "Instructor Assigned") {
    return g.leaderName.trim();
  }
  const leaderMember = g.members?.find(m => m.isLeader);
  if (leaderMember && leaderMember.fullName) {
    return leaderMember.fullName;
  }
  if (g.members && g.members.length > 0 && g.members[0].fullName) {
    return g.members[0].fullName;
  }
  return g.leaderName || "Unassigned";
};

// Computes a student's exact receipt, open, and submission status for an assignment
const getStudentAssignmentStatus = (
  asg: Assignment,
  student: UserProfile,
  allSubs: AssignmentSubmission[],
  groups: StudentGroup[]
) => {
  const studentSub = allSubs.find(s => {
    const matchesAsg =
      s.assignmentId === asg.id ||
      s.linkedAssignmentId === asg.id ||
      (asg.assignmentCode && s.linkedAssignmentCode?.toUpperCase() === asg.assignmentCode.toUpperCase());
    if (!matchesAsg) return false;
    if (s.studentUid === student.uid) return true;
    if (s.submissionType === "group" && s.groupId) {
      const grp = groups.find(g => g.id === s.groupId);
      return grp?.members?.some(m => m.uid === student.uid);
    }
    return false;
  });

  const receipt = asg.studentReceipts?.[student.uid];
  const isForceAssigned = !!asg.forceAssignedStudentUids?.includes(student.uid);

  const isSubmitted = !!studentSub;
  const isGraded = studentSub?.status === "graded";
  const score = studentSub?.score;
  const maxScore = studentSub?.maxScore || asg.totalPoints || 100;
  const submittedAt = studentSub?.submittedAt;

  // Clicked "Start" / Opened
  const hasOpened = !!receipt?.openedAt || isSubmitted;
  const openedAt = receipt?.openedAt || submittedAt;
  const openCount = receipt?.openCount || (hasOpened ? 1 : 0);

  // Got It / Received
  const hasReceived = !!receipt?.receivedAt || hasOpened || isForceAssigned;
  const receivedAt = receipt?.receivedAt || openedAt;

  let statusCode: "missing" | "received" | "opened" | "submitted" | "graded" = "missing";
  if (isGraded) statusCode = "graded";
  else if (isSubmitted) statusCode = "submitted";
  else if (hasOpened) statusCode = "opened";
  else if (hasReceived) statusCode = "received";

  return {
    student,
    statusCode,
    hasReceived,
    receivedAt,
    isForceAssigned,
    hasOpened,
    openedAt,
    openCount,
    isSubmitted,
    isGraded,
    score,
    maxScore,
    submittedAt,
    studentSub
  };
};

const getTargetStudentsForAssignment = (
  asg: Assignment,
  students: UserProfile[],
  groups: StudentGroup[],
  tradesList: Trade[]
) => {
  return students.filter(student => {
    // 1. If force-assigned, always targeted
    if (asg.forceAssignedStudentUids?.includes(student.uid)) return true;

    // 2. If assignment is targeted to a specific group
    if (asg.submissionType === "group" && asg.targetGroupId && asg.targetGroupId !== "all_groups") {
      const grp = groups.find(g => g.id === asg.targetGroupId);
      return grp?.members?.some(m => m.uid === student.uid);
    }

    // 3. Level match
    if (!isLevelMatch(student.level, asg.level)) return false;

    // 4. Trade match
    if (!isTradeMatch(student.tradeId, asg.tradeId, tradesList)) return false;

    return true;
  });
};

interface AssignmentManagerProps {
  syllabi: Syllabus[];
  trades: Trade[];
  adminEmail?: string;
}

export default function AssignmentManager({ syllabi, trades, adminEmail }: AssignmentManagerProps) {
  const [assignments, setAssignments] = useState<Assignment[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("syllabus_platform_assignments_v1");
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });
  const [allSubmissionsList, setAllSubmissionsList] = useState<AssignmentSubmission[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("syllabus_platform_submissions_v1");
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });
  const [courseGroups, setCourseGroups] = useState<StudentGroup[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("syllabus_platform_groups_v1");
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });
  const [allStudents, setAllStudents] = useState<UserProfile[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("syllabus_platform_users_v1");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((u: any) => u.role !== "teacher" && u.status === "approved")
        : [];
    } catch { return []; }
  });
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return !localStorage.getItem("syllabus_platform_assignments_v1");
    } catch { return true; }
  });
  const [activeTab, setActiveTab] = useState<"list" | "archived" | "create" | "submissions" | "course_submissions">("list");
  
  // Specific assignment view, submissions & delivery tracking state
  const [viewingAssignment, setViewingAssignment] = useState<Assignment | null>(null);
  const [selectedAssignment, setSelectedAssignment] = useState<Assignment | null>(null);
  const [submissions, setSubmissions] = useState<AssignmentSubmission[]>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [publishBanner, setPublishBanner] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const pendingOptimisticRef = useRef<Map<string, { assignment: Assignment; expiresAt: number }>>(new Map());
  const [submissionSubTab, setSubmissionSubTab] = useState<"submissions" | "tracker">("submissions");
  const [trackerFilter, setTrackerFilter] = useState<"all" | "missing" | "opened" | "got_it" | "submitted">("all");
  const [trackerCohort, setTrackerCohort] = useState<"target" | "all">("target");
  const [trackerSearch, setTrackerSearch] = useState<string>("");
  const [forceAssigningUid, setForceAssigningUid] = useState<string | null>(null);
  const [forceAssigningAll, setForceAssigningAll] = useState<boolean>(false);
  const [extensionTarget, setExtensionTarget] = useState<{ assignment: Assignment; student: UserProfile } | null>(null);
  const [extensionDate, setExtensionDate] = useState<string>("");
  const [extensionReason, setExtensionReason] = useState<string>("");
  const [savingExtension, setSavingExtension] = useState<boolean>(false);

  // Filter & Grouping for Course Submissions tab
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [submissionViewMode, setSubmissionViewMode] = useState<"grouped" | "table">("grouped");
  const [submissionSourceFilter, setSubmissionSourceFilter] = useState<"all" | "self" | "assigned">("all");
  const [submissionArchiveFilter, setSubmissionArchiveFilter] = useState<"active" | "archived">("active");
  const [groupLinkTarget, setGroupLinkTarget] = useState<Record<string, string>>({});
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [viewingSubmissionWork, setViewingSubmissionWork] = useState<AssignmentSubmission | null>(null);

  // Grading modal state
  const [gradingSubmission, setGradingSubmission] = useState<AssignmentSubmission | null>(null);
  const [gradeScore, setGradeScore] = useState<number>(0);
  const [gradeFeedback, setGradeFeedback] = useState<string>("");
  const [savingGrade, setSavingGrade] = useState(false);
  const [isAiGrading, setIsAiGrading] = useState(false);
  const [aiGradingResult, setAiGradingResult] = useState<AiGradingResult | null>(null);
  const [previewSubmission, setPreviewSubmission] = useState<AssignmentSubmission | null>(null);

  // Batch AI Auto-Grading states
  const [isBatchAiModalOpen, setIsBatchAiModalOpen] = useState(false);
  const [batchAiList, setBatchAiList] = useState<Array<{
    submission: AssignmentSubmission;
    result?: AiGradingResult;
    selected: boolean;
    isGrading: boolean;
  }>>([]);
  const [batchAiInProgress, setBatchAiInProgress] = useState(false);

  // Form states for creating / editing assignment
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formCourseCode, setFormCourseCode] = useState("");
  const [formTradeId, setFormTradeId] = useState<string>("all");
  const [formLevel, setFormLevel] = useState<StudentLevel | "all">("all");
  const [formDescription, setFormDescription] = useState("");
  const [formInstructions, setFormInstructions] = useState("");
  const [formTotalPoints, setFormTotalPoints] = useState<number>(100);
  const [formDueDate, setFormDueDate] = useState<string>("");
  const [formAllowFile, setFormAllowFile] = useState(true);
  const [formAllowText, setFormAllowText] = useState(true);
  const [formSubmissionType, setFormSubmissionType] = useState<"individual" | "group">("individual");
  const [formTargetGroupId, setFormTargetGroupId] = useState<string>("all_groups");

  // Document ingestion / AI parse state
  const [pastedRawText, setPastedRawText] = useState("");
  const [isParsingDoc, setIsParsingDoc] = useState(false);
  const [parseStatus, setParseStatus] = useState<string | null>(null);

  const activeAssignments = useMemo(
    () => assignments.filter(a => a.status !== "archived"),
    [assignments]
  );

  const archivedAssignments = useMemo(
    () => assignments.filter(a => a.status === "archived"),
    [assignments]
  );

  // Compute eligible student groups filtered by target level and trade.
  // In this system, student groups represent the entire class cohort for that level, serving all courses taught within that level.
  const targetableGroups = useMemo(() => {
    return courseGroups.filter(g => {
      const matchLvl = isLevelMatch(g.level, formLevel);
      const matchTrd = isTradeMatch(g.tradeId, formTradeId, trades);
      return matchLvl && matchTrd;
    });
  }, [courseGroups, formLevel, formTradeId, trades]);

  // If a previously selected group is no longer valid for the updated level/trade, reset to all_groups
  useEffect(() => {
    if (formTargetGroupId !== "all_groups" && targetableGroups.length > 0) {
      const exists = targetableGroups.some(g => g.id === formTargetGroupId);
      if (!exists) {
        setFormTargetGroupId("all_groups");
      }
    }
  }, [targetableGroups, formTargetGroupId]);

  const applyAssignmentsWithPending = (incoming: Assignment[]): Assignment[] => {
    const now = Date.now();
    const pendingList: Assignment[] = [];
    pendingOptimisticRef.current.forEach((entry, id) => {
      if (now < entry.expiresAt) {
        pendingList.push(entry.assignment);
      } else {
        pendingOptimisticRef.current.delete(id);
      }
    });
    return pendingList.length > 0 ? mergeAssignmentsLists(incoming, pendingList) : incoming;
  };

  useEffect(() => {
    let isMounted = true;

    // Real-time listener for assignments
    const unsubAssignments = subscribeToAssignments((data) => {
      if (isMounted) {
        setAssignments(applyAssignmentsWithPending(data));
        setLoading(false);
      }
    });

    // Real-time listener for submissions
    const unsubSubmissions = subscribeToSubmissions((subs) => {
      if (isMounted) {
        setAllSubmissionsList(subs);
      }
    });

    // Real-time listener for groups
    const unsubGroups = subscribeToGroups((groups) => {
      if (isMounted) {
        setCourseGroups(groups);
      }
    });

    // Real-time listener for student profiles
    const unsubUsers = subscribeToAllUserProfiles((users) => {
      if (isMounted) {
        const studentsOnly = users.filter(u => u.role !== "teacher" && u.status === "approved");
        setAllStudents(studentsOnly);
      }
    });

    return () => {
      isMounted = false;
      unsubAssignments();
      unsubSubmissions();
      unsubGroups();
      unsubUsers();
    };
  }, []);

  const loadAllData = async (silent: boolean = false) => {
    if (!silent) {
      setLoading(true);
    }
    try {
      const [asgData, allSubs, allG, allU] = await Promise.all([
        getAllAssignments().catch(() => []),
        getAllSubmissions().catch(() => []),
        getAllGroups().catch(() => []),
        getAllUserProfiles().catch(() => [])
      ]);
      if (asgData) setAssignments(applyAssignmentsWithPending(asgData));
      if (allSubs) setAllSubmissionsList(allSubs);
      if (allG) setCourseGroups(allG);
      if (allU) setAllStudents(allU.filter(u => u.role !== "teacher" && u.status === "approved"));
    } catch (err) {
      console.error("Error loading assignments, submissions & groups:", err);
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  const handleSelectSyllabus = (sylId: string) => {
    const found = syllabi.find(s => s.id === sylId);
    if (found) {
      setFormCourseCode(found.courseCode || "");
      if (found.tradeId) setFormTradeId(found.tradeId);
      if (found.level) setFormLevel(found.level);
    }
  };

  // PDF & Text File Reader
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsParsingDoc(true);
    setParseStatus(`Reading ${file.name}...`);

    try {
      if (file.type === "application/pdf" || file.name.endsWith(".pdf")) {
        const arrayBuffer = await file.arrayBuffer();
        const pdfjsLib = await import("pdfjs-dist");
        pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        let extractedText = "";

        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items
            .map((item: any) => item.str || "")
            .join(" ");
          extractedText += pageText + "\n\n";
        }

        setPastedRawText(extractedText);
        setParseStatus("Structuring with Study Engine AI...");
        await processRawTextWithGemini(extractedText);
      } else {
        const text = await file.text();
        setPastedRawText(text);
        setParseStatus("Structuring with Study Engine AI...");
        await processRawTextWithGemini(text);
      }
    } catch (err: any) {
      console.error("File parsing error:", err);
      alert("Failed to parse file: " + (err.message || "Unknown error"));
    } finally {
      setIsParsingDoc(false);
      setParseStatus(null);
    }
  };

  const processRawTextWithGemini = async (rawText: string) => {
    try {
      const parsed = await parseAssignmentWithGemini(rawText);
      if (parsed.title) setFormTitle(parsed.title);
      if (parsed.courseCode) setFormCourseCode(parsed.courseCode);
      if (parsed.description) setFormDescription(parsed.description);
      if (parsed.instructionsMarkdown) setFormInstructions(parsed.instructionsMarkdown);
      if (parsed.totalPoints) setFormTotalPoints(parsed.totalPoints);
      if (parsed.dueDate) setFormDueDate(parsed.dueDate);
    } catch (err) {
      console.warn("AI parse failed, using raw text directly:", err);
      setFormInstructions(rawText);
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSaving) return;

    setFormError(null);

    if (!formTitle.trim()) {
      const msg = "Please provide an Assignment Title before publishing.";
      setFormError(msg);
      alert(msg);
      return;
    }

    const parsedPoints = Number(formTotalPoints);
    if (!Number.isFinite(parsedPoints) || parsedPoints < 1 || parsedPoints > 1000) {
      const msg = "Total Points / Marks must be a number between 1 and 1000.";
      setFormError(msg);
      alert(msg);
      return;
    }

    setIsSaving(true);
    try {
      const existingAssignment = editingId ? assignments.find(a => a.id === editingId) : undefined;
      const resolvedCode = existingAssignment?.assignmentCode || generateAssignmentCode();
      const newAssignment: Assignment = {
        id: editingId || `asg_${Date.now()}`,
        assignmentCode: resolvedCode,
        title: formTitle.trim(),
        courseCode: (formCourseCode || "").trim(),
        courseTitle: (syllabi || []).find(s => s.courseCode === formCourseCode)?.title || "",
        tradeId: formTradeId || "all",
        level: formLevel || "all",
        description: formDescription.trim(),
        instructionsMarkdown: formInstructions.trim() || formDescription.trim(),
        totalPoints: parsedPoints,
        dueDate: formDueDate ? formDueDate.trim() : undefined,
        allowFileUpload: formAllowFile,
        allowTextSubmission: formAllowText,
        submissionType: formSubmissionType,
        targetGroupId: formSubmissionType === "group" ? formTargetGroupId : undefined,
        status: existingAssignment?.status === "archived" ? "archived" : "published",
        createdAt: existingAssignment?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: adminEmail || "Josef Marie",
        forceAssignedStudentUids: existingAssignment?.forceAssignedStudentUids,
        studentReceipts: existingAssignment?.studentReceipts,
        studentExtensions: existingAssignment?.studentExtensions,
        attachments: existingAssignment?.attachments
      };

      pendingOptimisticRef.current.set(newAssignment.id, {
        assignment: newAssignment,
        expiresAt: Date.now() + 60000
      });

      // 1. Optimistic React update: Immediately add to list and switch tabs
      setAssignments(prev => mergeAssignmentsLists(prev, [newAssignment]));
      setLoading(false);
      resetForm();
      setActiveTab(newAssignment.status === "archived" ? "archived" : "list");

      // 2. Persist to LocalStorage & Firestore
      await saveAssignment(newAssignment);

      setPublishBanner({
        type: "success",
        message: `Assignment "${newAssignment.title}" published! Share Assignment ID: ${resolvedCode}`
      });

      // 3. Silent background sync
      loadAllData(true).catch(err => console.warn("Background loadAllData error:", err));
    } catch (err: any) {
      console.error("Failed to save assignment:", err);
      const errMsg = err?.message || "Please check your internet connection and try again.";
      setFormError(errMsg);
      setPublishBanner({
        type: "error",
        message: `Saved locally, but cloud sync encountered an error: ${errMsg}`
      });
      alert("Cloud sync error while publishing assignment: " + errMsg);
    } finally {
      setIsSaving(false);
    }
  };

  const resetForm = () => {
    setFormError(null);
    setEditingId(null);
    setFormTitle("");
    setFormCourseCode("");
    setFormTradeId("all");
    setFormLevel("all");
    setFormDescription("");
    setFormInstructions("");
    setFormTotalPoints(100);
    setFormDueDate("");
    setFormAllowFile(true);
    setFormAllowText(true);
    setFormSubmissionType("individual");
    setFormTargetGroupId("all_groups");
    setPastedRawText("");
  };

  const handleEdit = (asg: Assignment) => {
    setEditingId(asg.id);
    setFormTitle(asg.title);
    setFormCourseCode(asg.courseCode || "");
    setFormTradeId(asg.tradeId || "all");
    setFormLevel(asg.level || "all");
    setFormDescription(asg.description || "");
    setFormInstructions(asg.instructionsMarkdown || "");
    setFormTotalPoints(asg.totalPoints || 100);
    setFormDueDate(asg.dueDate ? asg.dueDate.split("T")[0] : "");
    setFormAllowFile(asg.allowFileUpload ?? true);
    setFormAllowText(asg.allowTextSubmission ?? true);
    setFormSubmissionType(asg.submissionType || "individual");
    setFormTargetGroupId(asg.targetGroupId || "all_groups");
    setActiveTab("create");
  };

  const handleToggleArchive = async (asg: Assignment) => {
    const nextStatus = asg.status === "archived" ? "published" : "archived";
    const updated: Assignment = {
      ...asg,
      status: nextStatus,
      updatedAt: new Date().toISOString()
    };

    pendingOptimisticRef.current.set(updated.id, {
      assignment: updated,
      expiresAt: Date.now() + 60000
    });

    setAssignments(prev => mergeAssignmentsLists(prev, [updated]));
    if (selectedAssignment?.id === updated.id) {
      setSelectedAssignment(updated);
    }
    if (viewingAssignment?.id === updated.id) {
      setViewingAssignment(updated);
    }

    setPublishBanner({
      type: "success",
      message:
        nextStatus === "archived"
          ? `Archived "${asg.title}" — hidden from your active tasks list.`
          : `Restored "${asg.title}" back to active Instructor Tasks.`
    });

    try {
      await saveAssignment(updated);
      loadAllData(true).catch(err => console.warn("Background archive sync error:", err));
    } catch (err: any) {
      console.error("Failed to update archive status:", err);
      alert("Failed to update archive status: " + (err?.message || "Unknown error"));
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (confirm(`Permanently delete assignment "${title}"?`)) {
      await deleteAssignment(id);
      await loadAllData();
      if (selectedAssignment?.id === id) {
        setSelectedAssignment(null);
        setActiveTab("list");
      }
    }
  };

  const resolveLinkedAssignment = (sub: AssignmentSubmission): Assignment | undefined => {
    if (sub.linkedAssignmentId) {
      const byLinked = assignments.find(a => a.id === sub.linkedAssignmentId);
      if (byLinked) return byLinked;
    }
    if (sub.linkedAssignmentCode) {
      const code = sub.linkedAssignmentCode.trim().toUpperCase();
      const byCode = assignments.find(
        a => (a.assignmentCode && a.assignmentCode.toUpperCase() === code) || a.id.toUpperCase() === code
      );
      if (byCode) return byCode;
    }
    return assignments.find(a => a.id === sub.assignmentId);
  };

  const doesSubmissionBelongToAssignment = (s: AssignmentSubmission, asg: Assignment): boolean => {
    if (s.assignmentId === asg.id || s.linkedAssignmentId === asg.id) return true;
    const asgCode = asg.assignmentCode?.trim().toUpperCase();
    if (asgCode && (s.linkedAssignmentCode?.trim().toUpperCase() === asgCode || s.assignmentId?.trim().toUpperCase() === asgCode)) {
      return true;
    }
    return false;
  };

  const handleGenerateAssignmentCode = async (asg: Assignment) => {
    const code = asg.assignmentCode || generateAssignmentCode();
    const updated: Assignment = { ...asg, assignmentCode: code, updatedAt: new Date().toISOString() };
    pendingOptimisticRef.current.set(updated.id, { assignment: updated, expiresAt: Date.now() + 60000 });
    setAssignments(prev => mergeAssignmentsLists(prev, [updated]));
    if (selectedAssignment?.id === updated.id) setSelectedAssignment(updated);
    if (viewingAssignment?.id === updated.id) setViewingAssignment(updated);
    try {
      await saveAssignment(updated);
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        navigator.clipboard.writeText(code).catch(() => {});
      }
      setCopiedCodeId(asg.id);
      setTimeout(() => setCopiedCodeId(prev => (prev === asg.id ? null : prev)), 2000);
      setPublishBanner({
        type: "success",
        message: `Generated Assignment ID "${code}" for "${asg.title}" and copied to clipboard.`
      });
    } catch (err: any) {
      alert("Failed to generate Assignment ID: " + (err?.message || "Unknown error"));
    }
  };

  const handleCopyAssignmentCode = (id: string, code: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCodeId(id);
    setTimeout(() => setCopiedCodeId(prev => (prev === id ? null : prev)), 2000);
  };

  const handleLinkSubmissionToAssignment = async (sub: AssignmentSubmission, targetAsgId: string) => {
    const targetAsg = targetAsgId ? assignments.find(a => a.id === targetAsgId) : undefined;
    const updated: AssignmentSubmission = {
      ...sub,
      linkedAssignmentId: targetAsg ? targetAsg.id : undefined,
      linkedAssignmentCode: targetAsg?.assignmentCode || undefined,
      maxScore: targetAsg ? targetAsg.totalPoints : (sub.maxScore || 100)
    };
    setAllSubmissionsList(prev => prev.map(s => (s.id === updated.id ? updated : s)));
    setSubmissions(prev => prev.map(s => (s.id === updated.id ? updated : s)));
    if (gradingSubmission?.id === updated.id) {
      setGradingSubmission(updated);
      setGradeScore(prevScore => (updated.status === "graded" ? prevScore : Math.min(prevScore, updated.maxScore)));
    }
    try {
      await saveAssignmentSubmission(updated);
    } catch (err) {
      console.error("Failed to link submission:", err);
      alert("Failed to save assignment link.");
    }
  };

  const handleLinkGroupToAssignment = async (groupSubs: AssignmentSubmission[], targetAsgId: string) => {
    if (!targetAsgId) {
      alert("Please select an assignment to link to this group.");
      return;
    }
    const targetAsg = assignments.find(a => a.id === targetAsgId);
    if (!targetAsg) return;

    const updatedSubs: AssignmentSubmission[] = groupSubs.map(sub => ({
      ...sub,
      linkedAssignmentId: targetAsg.id,
      linkedAssignmentCode: targetAsg.assignmentCode || undefined,
      maxScore: targetAsg.totalPoints
    }));
    const updatedMap = new Map(updatedSubs.map(s => [s.id, s]));
    setAllSubmissionsList(prev => prev.map(s => updatedMap.get(s.id) || s));
    setSubmissions(prev => prev.map(s => updatedMap.get(s.id) || s));

    await Promise.allSettled(updatedSubs.map(s => saveAssignmentSubmission(s)));
    setPublishBanner({
      type: "success",
      message: `Linked ${updatedSubs.length} submission(s) to "${targetAsg.title}" (${targetAsg.assignmentCode || targetAsg.courseCode || "Task"}). You can now grade them against its rubric.`
    });
  };

  const handleToggleArchiveSubmission = async (sub: AssignmentSubmission) => {
    const nextArchived = !sub.archived;
    const updated: AssignmentSubmission = {
      ...sub,
      archived: nextArchived,
      archivedAt: nextArchived ? new Date().toISOString() : undefined
    };
    setAllSubmissionsList(prev => prev.map(s => (s.id === updated.id ? updated : s)));
    setSubmissions(prev => prev.map(s => (s.id === updated.id ? updated : s)));
    try {
      await saveAssignmentSubmission(updated);
    } catch (err) {
      console.error("Failed to toggle submission archive:", err);
    }
  };

  const handleArchiveGradedInGroup = async (groupSubs: AssignmentSubmission[], archive: boolean) => {
    const targets = archive
      ? groupSubs.filter(s => s.status === "graded" && !s.archived)
      : groupSubs.filter(s => s.archived);

    if (targets.length === 0) {
      alert(archive ? "No graded submissions in this group to archive yet." : "No archived submissions to restore.");
      return;
    }

    const now = new Date().toISOString();
    const updatedSubs: AssignmentSubmission[] = targets.map(s => ({
      ...s,
      archived: archive,
      archivedAt: archive ? now : undefined
    }));
    const updatedMap = new Map(updatedSubs.map(s => [s.id, s]));
    setAllSubmissionsList(prev => prev.map(s => updatedMap.get(s.id) || s));
    setSubmissions(prev => prev.map(s => updatedMap.get(s.id) || s));

    await Promise.allSettled(updatedSubs.map(s => saveAssignmentSubmission(s)));
    setPublishBanner({
      type: "success",
      message: archive
        ? `Archived ${updatedSubs.length} corrected submission(s) — moved out of your active grading queue.`
        : `Restored ${updatedSubs.length} submission(s) back to active review.`
    });
  };

  const handleViewSubmissions = async (asg: Assignment, initialSubTab: "submissions" | "tracker" = "submissions") => {
    setSelectedAssignment(asg);
    setSubmissionSubTab(initialSubTab);
    setActiveTab("submissions");
    // Immediately populate from real-time allSubmissionsList if available
    const cached = allSubmissionsList.filter(s => doesSubmissionBelongToAssignment(s, asg));
    if (cached.length > 0) {
      setSubmissions(cached);
      setLoadingSubmissions(false);
    } else {
      setLoadingSubmissions(true);
    }
    try {
      const data = await getSubmissionsForAssignment(asg.id, asg.assignmentCode);
      const mergedMap = new Map<string, AssignmentSubmission>();
      cached.forEach(s => mergedMap.set(s.id, s));
      data.forEach(s => mergedMap.set(s.id, s));
      const merged = Array.from(mergedMap.values());
      if (merged.length > 0 || cached.length === 0) {
        setSubmissions(merged);
      }
    } catch (err) {
      console.error("Error loading submissions:", err);
    } finally {
      setLoadingSubmissions(false);
    }
  };

  // Keep selectedAssignment's submissions list in sync with real-time allSubmissionsList
  useEffect(() => {
    if (selectedAssignment) {
      const matching = allSubmissionsList.filter(s => doesSubmissionBelongToAssignment(s, selectedAssignment));
      if (matching.length > 0) {
        setSubmissions(matching);
      }
    }
  }, [allSubmissionsList, selectedAssignment]);

  // Keep selectedAssignment in sync with real-time assignments
  useEffect(() => {
    if (selectedAssignment) {
      const fresh = assignments.find(a => a.id === selectedAssignment.id);
      if (fresh && JSON.stringify(fresh) !== JSON.stringify(selectedAssignment)) {
        setSelectedAssignment(fresh);
      }
    }
  }, [assignments, selectedAssignment]);

  const handleForceAssignSingle = async (asg: Assignment, student: UserProfile) => {
    setForceAssigningUid(student.uid);
    try {
      const updated = await forceAssignAssignmentToStudents(asg, [student], adminEmail || "Josef Marie");
      setAssignments(prev => prev.map(a => a.id === updated.id ? updated : a));
      if (selectedAssignment?.id === updated.id) {
        setSelectedAssignment(updated);
      }
      alert(`Assignment "${asg.title}" successfully force-assigned to ${student.fullName}! It will appear on their dashboard immediately with an instant notification.`);
    } catch (err: any) {
      console.error("Force assign error:", err);
      alert("Failed to force assign: " + (err.message || "Unknown error"));
    } finally {
      setForceAssigningUid(null);
    }
  };

  const handleForceAssignBulk = async (asg: Assignment, missingStudents: UserProfile[]) => {
    if (missingStudents.length === 0) {
      alert("All students in this class cohort have already received the assignment!");
      return;
    }
    if (!confirm(`Force-assign "${asg.title}" to all ${missingStudents.length} students who haven't received it yet? This guarantees it will appear on their dashboard immediately and sends them an instant notification.`)) {
      return;
    }

    setForceAssigningAll(true);
    try {
      const updated = await forceAssignAssignmentToStudents(asg, missingStudents, adminEmail || "Josef Marie");
      setAssignments(prev => prev.map(a => a.id === updated.id ? updated : a));
      if (selectedAssignment?.id === updated.id) {
        setSelectedAssignment(updated);
      }
      alert(`Successfully force-assigned "${asg.title}" to ${missingStudents.length} students!`);
    } catch (err: any) {
      console.error("Bulk force assign error:", err);
      alert("Failed to bulk force assign: " + (err.message || "Unknown error"));
    } finally {
      setForceAssigningAll(false);
    }
  };

  const handleOpenExtensionModal = (asg: Assignment, student: UserProfile) => {
    const existingExt = asg.studentExtensions?.[student.uid];
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split("T")[0];
    setExtensionTarget({ assignment: asg, student });
    setExtensionDate(existingExt?.extendedDueDate || tomorrow);
    setExtensionReason(existingExt?.reason || "");
  };

  const handleSaveExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extensionTarget || !extensionDate) return;
    setSavingExtension(true);
    try {
      const updated = await grantAssignmentStudentExtension(
        extensionTarget.assignment,
        extensionTarget.student,
        extensionDate,
        extensionReason,
        adminEmail || "Josef Marie"
      );
      setAssignments(prev => mergeAssignmentsLists(prev, [updated]));
      if (selectedAssignment?.id === updated.id) {
        setSelectedAssignment(updated);
      }
      setExtensionTarget(null);
    } catch (err) {
      console.error("Error granting deadline extension:", err);
      alert("Failed to approve deadline extension.");
    } finally {
      setSavingExtension(false);
    }
  };

  const handleRevokeExtension = async (asg: Assignment, student: UserProfile) => {
    if (!confirm(`Revoke the deadline extension for ${student.fullName}?`)) return;
    try {
      const updated = await revokeAssignmentStudentExtension(asg, student.uid);
      setAssignments(prev => mergeAssignmentsLists(prev, [updated]));
      if (selectedAssignment?.id === updated.id) {
        setSelectedAssignment(updated);
      }
    } catch (err) {
      console.error("Error revoking deadline extension:", err);
      alert("Failed to revoke extension.");
    }
  };

  const handleDeleteSubmission = async (sub: AssignmentSubmission) => {
    const studentTitle = sub.studentName || "student";
    const workTitle = sub.submissionTitle || sub.courseCode || "submission";
    if (!confirm(`Permanently delete ${studentTitle}'s submission for "${workTitle}"? This cannot be undone.`)) {
      return;
    }
    try {
      await deleteAssignmentSubmission(sub.id);
      setAllSubmissionsList(prev => prev.filter(s => s.id !== sub.id));
      setSubmissions(prev => prev.filter(s => s.id !== sub.id));
      alert("Submission deleted successfully.");
    } catch (err: any) {
      console.error("Delete submission error:", err);
      alert("Failed to delete submission: " + (err.message || "Unknown error"));
    }
  };

  const openGradingModal = (sub: AssignmentSubmission) => {
    setGradingSubmission(sub);
    setGradeScore(sub.score ?? (sub.maxScore || 100));
    setGradeFeedback(sub.feedback || "");
    setAiGradingResult(null);
  };

  const handleTriggerAiGrade = async (sub: AssignmentSubmission) => {
    setIsAiGrading(true);
    try {
      const parentAssignment = resolveLinkedAssignment(sub) || {
        id: sub.assignmentId,
        title: sub.submissionTitle || "Course Assignment",
        courseCode: sub.courseCode,
        courseTitle: sub.courseTitle,
        description: "Evaluate submission against core competency outcomes.",
        instructionsMarkdown: "Review submission for technical accuracy, code quality, and completeness.",
        totalPoints: sub.maxScore || 100,
        tradeId: sub.tradeId,
        level: sub.level,
        allowFileUpload: true,
        allowTextSubmission: true,
        status: "published",
        createdAt: sub.submittedAt,
        updatedAt: sub.submittedAt
      } as Assignment;

      const result = await gradeSubmissionWithGemini({
        assignment: parentAssignment,
        submission: sub
      });

      setAiGradingResult(result);
      setGradeScore(result.suggestedScore);
      setGradeFeedback(result.feedbackDraft);
    } catch (err) {
      console.error("AI Auto-correction error:", err);
      alert("Failed to auto-grade with AI. Please check connectivity.");
    } finally {
      setIsAiGrading(false);
    }
  };

  const handleStartBatchAi = (pendingSubs: AssignmentSubmission[]) => {
    setBatchAiList(
      pendingSubs.map(s => ({
        submission: s,
        selected: true,
        isGrading: false
      }))
    );
    setIsBatchAiModalOpen(true);
  };

  const handleRunBatchAi = async () => {
    setBatchAiInProgress(true);
    try {
      const updatedList = [...batchAiList];
      for (let i = 0; i < updatedList.length; i++) {
        const item = updatedList[i];
        if (!item.selected || item.result) continue;

        item.isGrading = true;
        setBatchAiList([...updatedList]);

        const parentAssignment = resolveLinkedAssignment(item.submission) || {
          id: item.submission.assignmentId,
          title: item.submission.submissionTitle || "Course Assignment",
          courseCode: item.submission.courseCode,
          courseTitle: item.submission.courseTitle,
          description: "Evaluate student submission against rubric.",
          instructionsMarkdown: "Evaluate student work for technical competence and deliverables.",
          totalPoints: item.submission.maxScore || 100,
          tradeId: item.submission.tradeId,
          level: item.submission.level,
          allowFileUpload: true,
          allowTextSubmission: true,
          status: "published",
          createdAt: item.submission.submittedAt,
          updatedAt: item.submission.submittedAt
        } as Assignment;

        try {
          const res = await gradeSubmissionWithGemini({
            assignment: parentAssignment,
            submission: item.submission
          });
          item.result = res;
        } catch (e) {
          console.warn("Batch item error:", e);
        } finally {
          item.isGrading = false;
          setBatchAiList([...updatedList]);
        }
      }
    } finally {
      setBatchAiInProgress(false);
    }
  };

  const handleApplyBatchGrades = async () => {
    const toApply = batchAiList.filter(item => item.selected && item.result);
    if (toApply.length === 0) {
      alert("No graded submissions selected to apply.");
      return;
    }

    setSavingGrade(true);
    try {
      // 1. Immediately update local state for 0ms visual feedback
      setAllSubmissionsList(prev => {
        const resultMap = new Map(toApply.map(item => [item.submission.id, item.result]));
        return prev.map(s => {
          const res = resultMap.get(s.id);
          if (res) {
            return {
              ...s,
              score: res.suggestedScore,
              feedback: res.feedbackDraft,
              status: "graded",
              gradedAt: new Date().toISOString(),
              gradedBy: adminEmail || "Josef Marie (AI Evaluated)"
            };
          }
          return s;
        });
      });

      // 2. Persist each submission to Firestore
      for (const item of toApply) {
        if (!item.result) continue;
        const sub = item.submission;
        const isGroup = sub.submissionType === "group" || !!sub.groupId;

        if (isGroup) {
          await gradeGroupSubmission(
            sub,
            item.result.suggestedScore,
            item.result.feedbackDraft,
            adminEmail || "Josef Marie (AI Evaluated)"
          );
        } else {
          const updated: AssignmentSubmission = {
            ...sub,
            score: item.result.suggestedScore,
            feedback: item.result.feedbackDraft,
            status: "graded",
            gradedAt: new Date().toISOString(),
            gradedBy: adminEmail || "Josef Marie (AI Evaluated)"
          };
          await saveAssignmentSubmission(updated);
        }
      }

      await loadAllData();
      // Ensure the filter switches to 'all' so newly graded items remain visible
      setStatusFilter("all");
      setIsBatchAiModalOpen(false);
      alert(`Successfully saved and released grades for ${toApply.length} submissions!`);
    } catch (err: any) {
      console.error("Batch apply error:", err);
      alert("Error applying batch grades: " + (err.message || "Unknown error"));
    } finally {
      setSavingGrade(false);
    }
  };

  const handleSaveGrade = async () => {
    if (!gradingSubmission) return;
    setSavingGrade(true);
    try {
      const isGroup = gradingSubmission.submissionType === "group" || !!gradingSubmission.groupId;

      if (isGroup) {
        await gradeGroupSubmission(
          gradingSubmission,
          Number(gradeScore),
          gradeFeedback.trim(),
          adminEmail || "Josef Marie"
        );
        const nowIso = new Date().toISOString();
        const memberUids = new Set(
          (gradingSubmission.groupMembers || []).map((m) => m.uid).concat(gradingSubmission.studentUid)
        );
        const applyLocalUpdate = (s: AssignmentSubmission) =>
          s.assignmentId === gradingSubmission.assignmentId && memberUids.has(s.studentUid)
            ? {
                ...s,
                status: "graded" as const,
                score: Number(gradeScore),
                feedback: gradeFeedback.trim(),
                gradedAt: nowIso,
                gradedBy: adminEmail || "Josef Marie"
              }
            : s;
        setSubmissions((prev) => prev.map(applyLocalUpdate));
        setAllSubmissionsList((prev) => prev.map(applyLocalUpdate));
      } else {
        const updated: AssignmentSubmission = {
          ...gradingSubmission,
          score: Number(gradeScore),
          feedback: gradeFeedback.trim(),
          status: "graded",
          gradedAt: new Date().toISOString(),
          gradedBy: adminEmail || "Josef Marie"
        };

        await saveAssignmentSubmission(updated);
        setSubmissions(prev => prev.map(s => s.id === updated.id ? updated : s));
        setAllSubmissionsList(prev => prev.map(s => s.id === updated.id ? updated : s));
      }
      setGradingSubmission(null);
    } catch (err) {
      console.error("Grading save error:", err);
      alert("Failed to save grade.");
    } finally {
      setSavingGrade(false);
    }
  };

  // Filter submissions by course, grading status, source (self vs assigned), and archive status
  const archivedCourseSubmissionsCount = useMemo(
    () => allSubmissionsList.filter(s => Boolean(s.archived)).length,
    [allSubmissionsList]
  );

  const filteredCourseSubmissions = useMemo(() => {
    return allSubmissionsList.filter(s => {
      const isArchived = Boolean(s.archived);
      if (submissionArchiveFilter === "active" && isArchived) return false;
      if (submissionArchiveFilter === "archived" && !isArchived) return false;

      const matchesCourse = courseFilter === "all" || s.courseCode === courseFilter;
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "graded" && s.status === "graded") ||
        (statusFilter === "pending" && s.status !== "graded");

      const isSelf = Boolean(s.isIndependentSubmission || s.assignmentId?.startsWith("indep_") || s.assignmentId === "independent");
      const matchesSource =
        submissionSourceFilter === "all" ||
        (submissionSourceFilter === "self" && isSelf) ||
        (submissionSourceFilter === "assigned" && !isSelf);

      return matchesCourse && matchesStatus && matchesSource;
    });
  }, [allSubmissionsList, courseFilter, statusFilter, submissionSourceFilter, submissionArchiveFilter]);

  // Group filtered submissions by Submission Date (YYYY-MM-DD) and Course / Module
  const groupedCourseSubmissions = useMemo(() => {
    const groupsMap = new Map<
      string,
      {
        key: string;
        dateKey: string;
        dateLabel: string;
        courseCode: string;
        courseTitle: string;
        items: AssignmentSubmission[];
        linkedAssignment?: Assignment;
        pendingCount: number;
        gradedCount: number;
        selfCount: number;
      }
    >();

    for (const sub of filteredCourseSubmissions) {
      const dt = sub.submittedAt ? new Date(sub.submittedAt) : new Date();
      const validDate = !isNaN(dt.getTime()) ? dt : new Date();
      const yyyy = validDate.getFullYear();
      const mm = String(validDate.getMonth() + 1).padStart(2, "0");
      const dd = String(validDate.getDate()).padStart(2, "0");
      const dateKey = `${yyyy}-${mm}-${dd}`;
      const dateLabel = validDate.toLocaleDateString(undefined, {
        weekday: "short",
        year: "numeric",
        month: "short",
        day: "numeric"
      });
      const courseCode = (sub.courseCode || "General").trim() || "General";
      const matchedSyl = syllabi.find(sy => sy.courseCode === courseCode);
      const courseTitle = matchedSyl?.title || sub.courseTitle || "";
      const key = `${dateKey}__${courseCode}`;

      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          key,
          dateKey,
          dateLabel,
          courseCode,
          courseTitle,
          items: [],
          pendingCount: 0,
          gradedCount: 0,
          selfCount: 0
        });
      }

      const grp = groupsMap.get(key)!;
      grp.items.push(sub);
      if (sub.status === "graded") grp.gradedCount += 1;
      else grp.pendingCount += 1;

      const isSelf = Boolean(sub.isIndependentSubmission || sub.assignmentId?.startsWith("indep_") || sub.assignmentId === "independent");
      if (isSelf) grp.selfCount += 1;

      if (!grp.linkedAssignment) {
        const resolved = resolveLinkedAssignment(sub);
        if (resolved) grp.linkedAssignment = resolved;
      }
    }

    return Array.from(groupsMap.values()).sort((a, b) => {
      const dateCmp = b.dateKey.localeCompare(a.dateKey);
      if (dateCmp !== 0) return dateCmp;
      return a.courseCode.localeCompare(b.courseCode);
    });
  }, [filteredCourseSubmissions, syllabi, assignments]);

  // Export assignment marks to an Excel-compatible CSV spreadsheet
  const downloadAssignmentMarksCsv = (
    titleLabel: string,
    courseCodeLabel: string,
    subsToExport: AssignmentSubmission[],
    defaultMaxPoints: number = 100
  ) => {
    if (!subsToExport || subsToExport.length === 0) {
      alert("No student submissions available to export for this selection.");
      return;
    }

    const escapeCsv = (val: any): string => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/\r?\n|\r/g, " ").trim();
      return `"${str.replace(/"/g, '""')}"`;
    };

    const getLetterGrade = (pct: number): string => {
      if (pct >= 80) return "A";
      if (pct >= 70) return "B";
      if (pct >= 60) return "C";
      if (pct >= 50) return "D";
      return "F";
    };

    // Sort alphabetically by Class Level then Student Name
    const sorted = [...subsToExport].sort((a, b) => {
      const lvlCmp = (a.level || "").localeCompare(b.level || "");
      if (lvlCmp !== 0) return lvlCmp;
      return (a.studentName || "").localeCompare(b.studentName || "");
    });

    const headers = [
      "No.",
      "Student Name",
      "Username",
      "Class Level",
      "Course Code",
      "Assignment Title",
      "Submission Mode",
      "Group Name",
      "Score",
      "Max Score",
      "Percentage (%)",
      "Grade",
      "Status",
      "Submitted At",
      "Graded At",
      "Instructor Feedback"
    ];

    const rows = sorted.map((s, idx) => {
      const matchedAsg = assignments.find(a => a.id === s.assignmentId);
      const maxPts = s.maxScore || matchedAsg?.totalPoints || defaultMaxPoints || 100;
      const isGraded = s.status === "graded" && typeof s.score === "number";
      const pct = isGraded && maxPts > 0 ? Math.round((s.score! / maxPts) * 100) : null;
      const grade = pct !== null ? getLetterGrade(pct) : "Pending";

      return [
        idx + 1,
        s.studentName || "Unknown Student",
        s.studentUsername ? `@${s.studentUsername}` : "",
        s.level || matchedAsg?.level || "",
        s.courseCode || matchedAsg?.courseCode || courseCodeLabel || "General",
        s.submissionTitle || matchedAsg?.title || titleLabel || "Assignment",
        s.submissionType === "group" || s.groupId ? "Group" : "Individual",
        s.groupName || "",
        isGraded ? s.score : "Pending",
        maxPts,
        pct !== null ? `${pct}%` : "Pending",
        grade,
        isGraded ? "GRADED" : "SUBMITTED",
        s.submittedAt ? new Date(s.submittedAt).toLocaleString() : "",
        s.gradedAt ? new Date(s.gradedAt).toLocaleString() : "",
        s.feedback || ""
      ].map(escapeCsv).join(",");
    });

    // Prefix with UTF-8 BOM (\uFEFF) so Microsoft Excel opens special characters and columns cleanly
    const csvContent = "\uFEFF" + [headers.map(escapeCsv).join(","), ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const safeCourse = (courseCodeLabel || "Course").replace(/[^a-zA-Z0-9_-]/g, "_");
    const safeTitle = (titleLabel || "Assignment_Marks").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 45);
    const dateStamp = new Date().toISOString().slice(0, 10);

    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `${safeCourse}_${safeTitle}_Marks_${dateStamp}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const renderAssignmentCard = (asg: Assignment, isArchivedView: boolean = false) => {
    const targetTrade = trades.find(t => t.id === asg.tradeId);
    const isOverdue = isAssignmentPastDue(asg.dueDate);
    const taskSubmissions = allSubmissionsList.filter(s => doesSubmissionBelongToAssignment(s, asg));
    const taskSubmissionsCount = taskSubmissions.length;
    const gradedSubmissionsCount = taskSubmissions.filter(s => s.status === "graded").length;
    const isAllGraded = taskSubmissionsCount > 0 && gradedSubmissionsCount === taskSubmissionsCount;

    const targetCohort = getTargetStudentsForAssignment(asg, allStudents, courseGroups, trades);
    const cohortStatuses = targetCohort.map(st => getStudentAssignmentStatus(asg, st, allSubmissionsList, courseGroups));
    const receivedCount = cohortStatuses.filter(s => s.hasReceived).length;
    const openedCount = cohortStatuses.filter(s => s.hasOpened).length;
    const missingCount = cohortStatuses.filter(s => s.statusCode === "missing").length;

    return (
      <div
        key={asg.id}
        className={`flex flex-col justify-between rounded-2xl border p-5 transition-all shadow-xl group ${
          isArchivedView
            ? "border-amber-500/30 bg-[#1C1C1F]/60 hover:border-amber-400/50"
            : "border-[#2E2E34] bg-[#1C1C1F]/90 hover:border-[#EAEAE6]/50"
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-md bg-[#EAEAE6]/10 border border-[#EAEAE6]/30 px-2 py-0.5 text-[10px] font-mono font-bold text-[#EAEAE6]">
                {asg.courseCode || "General"}
              </span>
              {asg.assignmentCode ? (
                <button
                  type="button"
                  onClick={() => handleCopyAssignmentCode(asg.id, asg.assignmentCode!)}
                  title="Copy Assignment ID to share with students for self-submission linking"
                  className="inline-flex items-center space-x-1 rounded-md bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-indigo-300 hover:bg-indigo-500 hover:text-white transition-all"
                >
                  <Copy className="h-2.5 w-2.5" />
                  <span>{copiedCodeId === asg.id ? "Copied!" : `ID: ${asg.assignmentCode}`}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleGenerateAssignmentCode(asg)}
                  title="Generate a short Assignment ID for students who self-submit"
                  className="inline-flex items-center space-x-1 rounded-md bg-slate-800 border border-slate-600 px-2 py-0.5 text-[10px] font-mono font-bold text-slate-300 hover:border-indigo-400 hover:text-indigo-300 transition-all"
                >
                  <Link2 className="h-2.5 w-2.5" />
                  <span>Generate ID</span>
                </button>
              )}
              {isArchivedView && (
                <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-300">
                  Archived
                </span>
              )}
              {isAllGraded && (
                <span className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-emerald-300">
                  All Graded ({gradedSubmissionsCount}/{taskSubmissionsCount})
                </span>
              )}
            </div>
            <div className="flex items-center space-x-1.5 shrink-0">
              {asg.submissionType === "group" && (() => {
                const targetedGrp = courseGroups.find(g => g.id === asg.targetGroupId);
                return (
                  <span className="rounded-md bg-purple-500/10 border border-purple-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-purple-300 flex items-center space-x-1">
                    <Users className="h-3 w-3" />
                    <span>{targetedGrp ? `Team: ${targetedGrp.name}` : "Group Task"}</span>
                  </span>
                );
              })()}
              <span className="rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono text-emerald-400">
                {asg.totalPoints} Pts
              </span>
            </div>
          </div>

          <h3
            onClick={() => setViewingAssignment(asg)}
            className="text-sm font-extrabold text-white group-hover:text-[#EAEAE6] transition-colors line-clamp-2 mb-2 cursor-pointer"
            title="Click to view full assignment instructions"
          >
            {asg.title}
          </h3>

          <p className="text-xs text-[#A1A1AA] line-clamp-3 mb-4 leading-relaxed">
            {asg.description || asg.instructionsMarkdown}
          </p>

          <div className="space-y-1.5 mb-4 text-[11px] font-mono text-[#71717A]">
            <div className="flex items-center space-x-2">
              <Users className="h-3.5 w-3.5 text-[#A1A1AA]" />
              <span>Class: {asg.level === "all" ? "All Levels" : asg.level} • {asg.tradeId === "all" ? "All Trades" : targetTrade?.name || asg.tradeId}</span>
            </div>
            {asg.submissionType === "group" && (
              <div className="flex items-center space-x-2 text-[11px] text-purple-300">
                <Users className="h-3.5 w-3.5 text-purple-400 shrink-0" />
                <span>
                  {asg.targetGroupId && asg.targetGroupId !== "all_groups" ? (() => {
                    const targetedGrp = courseGroups.find(g => g.id === asg.targetGroupId);
                    if (!targetedGrp) return "Target: Specific Team";
                    const ldr = getGroupLeaderName(targetedGrp);
                    return (
                      <>
                        <span className="font-bold text-purple-200">Target Group:</span> {targetedGrp.name}
                        {" "}<span className="text-amber-300 font-semibold">(Leader: {ldr})</span>
                      </>
                    );
                  })() : (
                    <span>Assigned to: <strong className="text-purple-200">All Groups in Level</strong></span>
                  )}
                </span>
              </div>
            )}
            {asg.dueDate && (
              <div className={`flex items-center space-x-2 ${isOverdue ? "text-rose-400 font-bold" : "text-[#A1A1AA]"}`}>
                <Calendar className="h-3.5 w-3.5" />
                <span>Due: {formatAssignmentDueDate(asg.dueDate)} {isOverdue && "(Expired)"}</span>
              </div>
            )}

            {/* Live Delivery, "Clicked Start" & Missing Student Stats */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
              <span className="inline-flex items-center space-x-1 rounded-md bg-[#EAEAE6]/10 border border-[#EAEAE6]/30 px-2 py-0.5 text-[10px] font-mono text-[#EAEAE6]">
                <CheckCheck className="h-2.5 w-2.5" />
                <span>Got It: {receivedCount} / {targetCohort.length}</span>
              </span>
              <span className="inline-flex items-center space-x-1 rounded-md bg-purple-500/10 border border-purple-500/30 px-2 py-0.5 text-[10px] font-mono text-purple-300">
                <PlayCircle className="h-2.5 w-2.5" />
                <span>Clicked Start: {openedCount}</span>
              </span>
              {!isArchivedView && (
                missingCount > 0 ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleViewSubmissions(asg, "tracker");
                      setTrackerFilter("missing");
                    }}
                    className="inline-flex items-center space-x-1 rounded-md bg-amber-500/15 border border-amber-500/40 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-300 hover:bg-amber-500 hover:text-[#141416] transition-all cursor-pointer"
                    title="Click to view students who haven't received it and force-assign"
                  >
                    <Zap className="h-2.5 w-2.5" />
                    <span>{missingCount} Missing • Force Assign</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center space-x-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono text-emerald-400">
                    <Check className="h-2.5 w-2.5" />
                    <span>100% Delivered</span>
                  </span>
                )
              )}
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-[#2E2E34]/60 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleViewSubmissions(asg, "submissions")}
              className="inline-flex items-center space-x-1.5 text-xs font-bold text-[#EAEAE6] hover:text-white bg-emerald-500/10 hover:bg-emerald-500 hover:text-[#141416] px-2.5 py-1.5 rounded-lg border border-[#EAEAE6]/30 transition-all"
            >
              <Award className="h-3.5 w-3.5" />
              <span>Submissions ({taskSubmissionsCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setViewingAssignment(asg)}
              className="inline-flex items-center space-x-1 text-xs font-bold text-slate-200 hover:text-[#141416] bg-slate-800 hover:bg-emerald-500 px-2.5 py-1.5 rounded-lg border border-slate-700 transition-all"
              title="View full assignment instructions and questions you gave"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>View</span>
            </button>

            {!isArchivedView && (
              <button
                type="button"
                onClick={() => handleViewSubmissions(asg, "tracker")}
                className="inline-flex items-center space-x-1 text-xs font-bold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 rounded-lg border border-slate-700 transition-all"
                title="View who got it, who clicked Start, and force-assign missing students"
              >
                <Users className="h-3.5 w-3.5 text-[#EAEAE6]" />
                <span>Tracker</span>
              </button>
            )}

            {taskSubmissionsCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  downloadAssignmentMarksCsv(
                    asg.title,
                    asg.courseCode || "General",
                    taskSubmissions,
                    asg.totalPoints
                  )
                }
                title={`Download Marks Sheet (CSV) for "${asg.title}"`}
                className="inline-flex items-center space-x-1 text-xs font-bold text-emerald-400 hover:text-[#141416] bg-emerald-500/10 hover:bg-emerald-400 px-2.5 py-1.5 rounded-lg border border-emerald-500/30 transition-all"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Marks</span>
              </button>
            )}
          </div>

          <div className="flex items-center space-x-1 shrink-0">
            <button
              type="button"
              onClick={() => handleToggleArchive(asg)}
              title={
                isArchivedView
                  ? "Restore assignment back to active Instructor Tasks"
                  : "Archive corrected assignment (hide from active list)"
              }
              className={`p-1.5 rounded-lg transition-colors ${
                isArchivedView
                  ? "text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10"
                  : "text-amber-400 hover:text-amber-300 hover:bg-amber-500/10"
              }`}
            >
              {isArchivedView ? (
                <ArchiveRestore className="h-3.5 w-3.5" />
              ) : (
                <Archive className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => handleEdit(asg)}
              title="Edit Assignment"
              className="p-1.5 rounded-lg text-[#A1A1AA] hover:text-white hover:bg-[#2E2E34] transition-colors"
            >
              <Edit3 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleDelete(asg.id, asg.title)}
              title="Delete Assignment"
              className="p-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderSubmissionRow = (sub: AssignmentSubmission) => {
    const isGraded = sub.status === "graded";
    const linkedAsg = resolveLinkedAssignment(sub);
    const isSelf = Boolean(sub.isIndependentSubmission || sub.assignmentId?.startsWith("indep_") || sub.assignmentId === "independent");

    return (
      <tr key={sub.id} className="hover:bg-[#141416]/40 transition-colors">
        <td className="px-4 py-3">
          <span className="rounded-md bg-[#EAEAE6]/10 border border-[#EAEAE6]/30 px-2 py-0.5 font-mono text-[10px] font-bold text-[#EAEAE6]">
            {sub.courseCode || "General"}
          </span>
          {sub.courseTitle && (
            <span className="block text-[10px] text-[#A1A1AA] truncate max-w-[140px] mt-0.5">
              {sub.courseTitle}
            </span>
          )}
        </td>
        <td className="px-4 py-3 font-semibold text-white">
          {sub.studentName}
          <span className="block text-[10px] font-mono text-[#71717A]">
            @{sub.studentUsername} • {sub.level}
          </span>
        </td>
        <td className="px-4 py-3 text-white font-medium max-w-[220px]">
          <span className="block truncate">{sub.submissionTitle || "Course Assignment"}</span>
          {linkedAsg ? (
            <button
              type="button"
              onClick={() => setViewingAssignment(linkedAsg)}
              className="mt-0.5 inline-flex items-center space-x-1 rounded bg-indigo-500/15 border border-indigo-500/30 px-1.5 py-0.5 text-[10px] font-mono text-indigo-300 hover:bg-indigo-500 hover:text-white transition-all"
              title={`Linked to "${linkedAsg.title}" — click to view assignment prompt`}
            >
              <Link2 className="h-2.5 w-2.5" />
              <span className="truncate max-w-[170px]">
                {linkedAsg.assignmentCode || linkedAsg.title}
              </span>
            </button>
          ) : sub.linkedAssignmentCode ? (
            <span className="mt-0.5 inline-flex items-center space-x-1 rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-mono text-amber-300">
              <Link2 className="h-2.5 w-2.5" />
              <span>Code: {sub.linkedAssignmentCode}</span>
            </span>
          ) : null}
        </td>
        <td className="px-4 py-3">
          <div className="flex flex-col space-y-0.5">
            <span className="inline-flex items-center space-x-1 font-mono text-[10px] text-[#EAEAE6]">
              {sub.fileData ? <Upload className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
              <span className="truncate max-w-[120px]">{sub.fileData ? sub.fileData.name : "Text Answer"}</span>
            </span>
            {isSelf ? (
              <span className="text-[9px] font-mono text-purple-300">Self-Submitted</span>
            ) : (
              <span className="text-[9px] font-mono text-[#71717A]">Assigned Task</span>
            )}
          </div>
        </td>
        <td className="px-4 py-3 font-mono text-[11px] text-[#A1A1AA]">
          {new Date(sub.submittedAt).toLocaleDateString()} {new Date(sub.submittedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </td>
        <td className="px-4 py-3">
          {isGraded ? (
            <span className="inline-flex items-center space-x-1 rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-400 border border-emerald-500/30">
              <CheckCircle2 className="h-3 w-3" />
              <span>{sub.score} / {sub.maxScore}</span>
            </span>
          ) : (
            <span className="inline-flex items-center space-x-1 rounded-md bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-400 border border-amber-500/30">
              <Clock className="h-3 w-3" />
              <span>Needs Grading</span>
            </span>
          )}
        </td>
        <td className="px-4 py-3 text-right">
          <div className="flex items-center justify-end space-x-1.5">
            <button
              type="button"
              onClick={() => (sub.fileData ? setPreviewSubmission(sub) : setViewingSubmissionWork(sub))}
              className="inline-flex items-center space-x-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-semibold text-slate-300 hover:text-white hover:border-[#EAEAE6]/50 transition-all shadow-sm"
              title="View student submission"
            >
              <Eye className="h-3 w-3 text-[#EAEAE6]" />
              <span className="hidden sm:inline">{sub.fileData ? "Preview" : "Read"}</span>
            </button>
            <button
              type="button"
              onClick={() => openGradingModal(sub)}
              className="inline-flex items-center space-x-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-[#EAEAE6] hover:bg-emerald-500 hover:text-[#141416] transition-all border border-[#EAEAE6]/30"
            >
              <Award className="h-3.5 w-3.5" />
              <span>{isGraded ? "Edit Grade" : "Grade & Review"}</span>
            </button>
            <button
              type="button"
              onClick={() => handleToggleArchiveSubmission(sub)}
              className={`p-1 rounded-lg transition-colors ${
                sub.archived
                  ? "text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10"
                  : "text-amber-400 hover:text-amber-300 hover:bg-amber-500/10"
              }`}
              title={sub.archived ? "Restore submission to active review" : "Archive corrected submission"}
            >
              {sub.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => handleDeleteSubmission(sub)}
              className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
              title="Delete this submission"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      {/* Tab Navigation & Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#2E2E34] pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setActiveTab("list"); resetForm(); }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === "list"
                ? "bg-[#EAEAE6] text-[#141416] shadow-md"
                : "bg-[#1C1C1F] text-[#A1A1AA] hover:text-white border border-[#2E2E34]"
            }`}
          >
            Instructor Tasks ({activeAssignments.length})
          </button>

          <button
            onClick={() => { setActiveTab("archived"); resetForm(); }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 ${
              activeTab === "archived"
                ? "bg-amber-500 text-[#141416] shadow-md"
                : "bg-[#1C1C1F] text-[#A1A1AA] hover:text-white border border-[#2E2E34]"
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            <span>Archived ({archivedAssignments.length})</span>
          </button>

          <button
            onClick={() => setActiveTab("course_submissions")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 ${
              activeTab === "course_submissions"
                ? "bg-[#EAEAE6] text-[#141416] shadow-md"
                : "bg-[#1C1C1F] text-[#A1A1AA] hover:text-white border border-[#2E2E34]"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>All Course Submissions ({allSubmissionsList.length})</span>
          </button>

          {selectedAssignment && (
            <button
              onClick={() => setActiveTab("submissions")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTab === "submissions"
                  ? "bg-[#EAEAE6] text-[#141416] shadow-md"
                  : "bg-[#1C1C1F] text-[#A1A1AA] hover:text-white border border-[#2E2E34]"
              }`}
            >
              Task: {selectedAssignment.title.slice(0, 18)}...
            </button>
          )}
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          <button
            type="button"
            onClick={() => loadAllData()}
            className="p-2 rounded-xl bg-[#1C1C1F] border border-[#2E2E34] text-[#A1A1AA] hover:text-white hover:border-[#EAEAE6] transition-all shadow-md"
            title="Refresh Assignments & Submissions from Firestore"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin text-[#EAEAE6]" : ""}`} />
          </button>

          <button
            onClick={() => {
              resetForm();
              setActiveTab("create");
            }}
            className="inline-flex items-center space-x-2 rounded-xl bg-gradient-to-r from-[#EAEAE6] to-[#3B82F6] px-4 py-2 text-xs font-bold text-[#141416] shadow-lg hover:brightness-110 transition-all shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Create New Assignment</span>
          </button>
        </div>
      </div>

      {/* Publish / Sync Status Banner */}
      {publishBanner && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-semibold ${
            publishBanner.type === "success"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/40 bg-rose-500/10 text-rose-300"
          }`}
        >
          <span>{publishBanner.message}</span>
          <button
            type="button"
            onClick={() => setPublishBanner(null)}
            className="ml-4 text-[11px] underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. LIST VIEW (ACTIVE INSTRUCTOR ASSIGNMENTS) */}
      {activeTab === "list" && (
        <div className="space-y-4">
          {loading ? (
            <div className="py-12 text-center text-[#A1A1AA] text-xs font-mono">
              <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-[#EAEAE6] border-t-transparent mb-2" />
              Loading Assignments...
            </div>
          ) : activeAssignments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#2E2E34] p-12 text-center bg-[#1C1C1F]/40">
              <FileText className="mx-auto h-12 w-12 text-[#71717A] mb-3" />
              <h3 className="text-base font-bold text-white mb-1">
                {archivedAssignments.length > 0
                  ? "All Assignments Have Been Archived"
                  : "No Instructor Assignments Created Yet"}
              </h3>
              <p className="text-xs text-[#A1A1AA] max-w-md mx-auto mb-6">
                {archivedAssignments.length > 0
                  ? `You have ${archivedAssignments.length} corrected assignment(s) stored in your Archive. Create a new assignment or check the Archived tab.`
                  : "Create assignments, upload a PDF document or paste instructions. You can target specific classes, trades, or subjects."}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => { resetForm(); setActiveTab("create"); }}
                  className="inline-flex items-center space-x-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-md"
                >
                  <Plus className="h-4 w-4" />
                  <span>{archivedAssignments.length > 0 ? "Create New Assignment" : "Create First Assignment"}</span>
                </button>
                {archivedAssignments.length > 0 && (
                  <button
                    onClick={() => setActiveTab("archived")}
                    className="inline-flex items-center space-x-2 rounded-xl bg-amber-500/15 border border-amber-500/30 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500 hover:text-[#141416] transition-all shadow-md"
                  >
                    <Archive className="h-4 w-4" />
                    <span>View Archived ({archivedAssignments.length})</span>
                  </button>
                )}
                <button
                  onClick={() => setActiveTab("course_submissions")}
                  className="inline-flex items-center space-x-2 rounded-xl bg-[#1C1C1F] border border-[#2E2E34] px-4 py-2 text-xs font-semibold text-white hover:border-[#EAEAE6] transition-all shadow-md"
                >
                  <BookOpen className="h-4 w-4 text-[#EAEAE6]" />
                  <span>View Student Submissions</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeAssignments.map((asg) => renderAssignmentCard(asg, false))}
            </div>
          )}
        </div>
      )}

      {/* 1B. ARCHIVED ASSIGNMENTS VIEW (CORRECTED / COMPLETED) */}
      {activeTab === "archived" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start space-x-3">
              <Archive className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-extrabold text-white">Corrected &amp; Archived Assignments</h2>
                <p className="text-xs text-[#A1A1AA]">
                  Assignments you finished correcting are stored safely here out of your active list. All student marks remain saved in the Master Gradebook and Marks Sheets.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono font-bold text-amber-300 shrink-0">
              {archivedAssignments.length} Archived
            </span>
          </div>

          {archivedAssignments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#2E2E34] p-12 text-center bg-[#1C1C1F]/40">
              <Archive className="mx-auto h-12 w-12 text-[#71717A] mb-3" />
              <h3 className="text-base font-bold text-white mb-1">No Archived Assignments Yet</h3>
              <p className="text-xs text-[#A1A1AA] max-w-md mx-auto">
                When you finish correcting an assignment, click the Archive icon on its card (or inside its Submissions screen) to move it here and keep your active list clean.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {archivedAssignments.map((asg) => renderAssignmentCard(asg, true))}
            </div>
          )}
        </div>
      )}

      {/* 2. COURSE SUBMISSIONS DESK (GROUPED BY DATE & COURSE/MODULE + LINKING + ARCHIVE) */}
      {activeTab === "course_submissions" && (
        <div className="space-y-5">
          {/* Header & Filter Bar */}
          <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-extrabold text-white flex items-center space-x-2">
                  <BookOpen className="h-5 w-5 text-[#EAEAE6]" />
                  <span>Submitted Student Assignments By Date &amp; Course</span>
                </h2>
                <p className="text-xs text-[#A1A1AA] mt-0.5">
                  Self-submitted and assigned works grouped by date and module. Link a group to an official Assignment ID to grade against its rubric, then archive corrected ones.
                </p>
              </div>

              {/* View Mode + Archive Queue Switch */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-[#2E2E34] bg-[#141416] p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setSubmissionArchiveFilter("active")}
                    className={`px-3 py-1 rounded-lg transition-all ${
                      submissionArchiveFilter === "active"
                        ? "bg-[#EAEAE6] text-[#141416]"
                        : "text-[#A1A1AA] hover:text-white"
                    }`}
                  >
                    Active ({allSubmissionsList.length - archivedCourseSubmissionsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubmissionArchiveFilter("archived")}
                    className={`inline-flex items-center space-x-1 px-3 py-1 rounded-lg transition-all ${
                      submissionArchiveFilter === "archived"
                        ? "bg-amber-500 text-[#141416]"
                        : "text-[#A1A1AA] hover:text-white"
                    }`}
                  >
                    <Archive className="h-3 w-3" />
                    <span>Archived ({archivedCourseSubmissionsCount})</span>
                  </button>
                </div>

                <div className="inline-flex rounded-xl border border-[#2E2E34] bg-[#141416] p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setSubmissionViewMode("grouped")}
                    className={`px-3 py-1 rounded-lg transition-all ${
                      submissionViewMode === "grouped"
                        ? "bg-indigo-500 text-white"
                        : "text-[#A1A1AA] hover:text-white"
                    }`}
                  >
                    By Date &amp; Course
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubmissionViewMode("table")}
                    className={`px-3 py-1 rounded-lg transition-all ${
                      submissionViewMode === "table"
                        ? "bg-indigo-500 text-white"
                        : "text-[#A1A1AA] hover:text-white"
                    }`}
                  >
                    All Rows
                  </button>
                </div>
              </div>
            </div>

            {/* Filter controls */}
            <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[#2E2E34]/60">
              <div className="flex items-center space-x-2">
                <span className="text-xs font-mono text-[#A1A1AA]">Course:</span>
                <select
                  value={courseFilter}
                  onChange={(e) => setCourseFilter(e.target.value)}
                  className="rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-1.5 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                >
                  <option value="all">All Courses ({allSubmissionsList.length})</option>
                  {syllabi.map((s) => (
                    <option key={s.id} value={s.courseCode}>
                      {s.courseCode} ({allSubmissionsList.filter(sub => sub.courseCode === s.courseCode).length})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center space-x-2">
                <span className="text-xs font-mono text-[#A1A1AA]">Source:</span>
                <select
                  value={submissionSourceFilter}
                  onChange={(e) => setSubmissionSourceFilter(e.target.value as any)}
                  className="rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-1.5 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                >
                  <option value="all">All Submissions</option>
                  <option value="self">Self-Submitted Only</option>
                  <option value="assigned">Assigned Tasks Only</option>
                </select>
              </div>

              <div className="flex items-center space-x-2">
                <span className="text-xs font-mono text-[#A1A1AA]">Status:</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-1.5 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Needs Grading</option>
                  <option value="graded">Graded</option>
                </select>
              </div>

              {filteredCourseSubmissions.filter(s => s.status !== "graded").length > 0 ? (
                <button
                  type="button"
                  onClick={() => handleStartBatchAi(filteredCourseSubmissions.filter(s => s.status !== "graded"))}
                  className="inline-flex items-center space-x-1.5 rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/20 to-orange-500/20 px-3.5 py-1.5 text-xs font-bold text-amber-300 hover:from-amber-500/30 hover:to-orange-500/30 transition-all shadow-sm"
                  title="Auto-grade all pending submissions matching current filters using Question-by-Question AI Rubric"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  <span>Batch Auto-Grade ({filteredCourseSubmissions.filter(s => s.status !== "graded").length})</span>
                </button>
              ) : filteredCourseSubmissions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => handleStartBatchAi(filteredCourseSubmissions)}
                  className="inline-flex items-center space-x-1.5 rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/20 to-orange-500/20 px-3.5 py-1.5 text-xs font-bold text-amber-300 hover:from-amber-500/30 hover:to-orange-500/30 transition-all shadow-sm"
                  title="Re-evaluate all displayed submissions using Question-by-Question AI Rubric"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  <span>Re-Grade All with AI ({filteredCourseSubmissions.length})</span>
                </button>
              ) : null}

              {filteredCourseSubmissions.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    downloadAssignmentMarksCsv(
                      courseFilter === "all" ? "All_Courses_Submissions" : `${courseFilter}_Submissions`,
                      courseFilter === "all" ? "All_Courses" : courseFilter,
                      filteredCourseSubmissions
                    )
                  }
                  className="inline-flex items-center space-x-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-[#141416] transition-all shadow-sm"
                  title="Download Marks Sheet (CSV) for the displayed submissions"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Marks ({filteredCourseSubmissions.length})</span>
                </button>
              )}
            </div>
          </div>

          {/* Submissions Content: Grouped by Date & Course OR Flat Table */}
          {filteredCourseSubmissions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#2E2E34] p-12 text-center bg-[#1C1C1F]/40">
              <Users className="mx-auto h-10 w-10 text-[#71717A] mb-2" />
              <h3 className="text-sm font-bold text-white mb-1">
                {submissionArchiveFilter === "archived"
                  ? "No Archived Submissions Yet"
                  : statusFilter === "pending" && allSubmissionsList.some(s => s.status === "graded")
                  ? "All Caught Up! No Pending Submissions"
                  : "No Submissions Found"}
              </h3>
              <p className="text-xs text-[#A1A1AA] max-w-sm mx-auto">
                {submissionArchiveFilter === "archived"
                  ? "When you finish grading submissions (especially self-submitted work), archive them to keep your active grading queue clean."
                  : statusFilter === "pending" && allSubmissionsList.some(s => s.status === "graded")
                  ? "All student submissions matching this course have been graded. Switch the status filter above to 'All Statuses' or 'Graded' to review them."
                  : "No assignments have been submitted matching the selected course and filters."}
              </p>
              {statusFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  className="mt-4 inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500/10 border border-[#EAEAE6]/30 px-3.5 py-1.5 text-xs font-bold text-[#EAEAE6] hover:bg-emerald-500 hover:text-[#141416] transition-all"
                >
                  <span>View All Statuses ({allSubmissionsList.length})</span>
                </button>
              )}
            </div>
          ) : submissionViewMode === "grouped" ? (
            <div className="space-y-5">
              {groupedCourseSubmissions.map((group) => {
                const selectedAsgId = groupLinkTarget[group.key] ?? group.linkedAssignment?.id ?? "";
                const courseMatchedAssignments = assignments.filter(
                  a => !a.courseCode || a.courseCode === group.courseCode || group.courseCode === "General"
                );
                const otherAssignments = assignments.filter(
                  a => a.courseCode && a.courseCode !== group.courseCode && group.courseCode !== "General"
                );

                return (
                  <div key={group.key} className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] overflow-hidden shadow-xl">
                    {/* Group Header: Date + Module + Assignment Linking + Group Batch Actions */}
                    <div className="border-b border-[#2E2E34] bg-[#141416]/70 px-5 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center space-x-1.5 rounded-md bg-slate-800 border border-slate-700 px-2.5 py-1 text-xs font-mono font-bold text-white">
                            <Calendar className="h-3.5 w-3.5 text-[#EAEAE6]" />
                            <span>{group.dateLabel}</span>
                          </span>
                          <span className="rounded-md bg-[#EAEAE6]/15 border border-[#EAEAE6]/30 px-2.5 py-1 text-xs font-mono font-bold text-[#EAEAE6]">
                            {group.courseCode}
                          </span>
                          {group.courseTitle && (
                            <span className="text-xs font-semibold text-white">
                              {group.courseTitle}
                            </span>
                          )}
                          {group.selfCount > 0 && (
                            <span className="rounded-md bg-purple-500/15 border border-purple-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-purple-300">
                              {group.selfCount} Self-Submitted
                            </span>
                          )}
                          <span className="rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono text-emerald-300">
                            {group.gradedCount}/{group.items.length} Graded
                          </span>
                        </div>

                        {group.linkedAssignment && (
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-[#A1A1AA]">Linked Assignment:</span>
                            <button
                              type="button"
                              onClick={() => setViewingAssignment(group.linkedAssignment!)}
                              className="inline-flex items-center space-x-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-0.5 text-[11px] font-bold text-indigo-300 hover:bg-indigo-500 hover:text-white transition-all"
                            >
                              <Eye className="h-3 w-3" />
                              <span>
                                {group.linkedAssignment.assignmentCode ? `[${group.linkedAssignment.assignmentCode}] ` : ""}
                                {group.linkedAssignment.title} ({group.linkedAssignment.totalPoints} Pts)
                              </span>
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {/* Link Group to Official Assignment */}
                        <div className="flex items-center space-x-1.5">
                          <select
                            value={selectedAsgId}
                            onChange={(e) =>
                              setGroupLinkTarget(prev => ({ ...prev, [group.key]: e.target.value }))
                            }
                            className="rounded-xl border border-indigo-500/40 bg-[#141416] px-2.5 py-1.5 text-xs text-white focus:border-indigo-400 focus:outline-none max-w-[230px]"
                            title="Select official assignment rubric to link this Date+Course group against"
                          >
                            <option value="">-- Select Assignment to Link --</option>
                            {courseMatchedAssignments.map(a => (
                              <option key={a.id} value={a.id}>
                                {a.assignmentCode ? `[${a.assignmentCode}] ` : ""}{a.title.slice(0, 32)} ({a.totalPoints} Pts)
                              </option>
                            ))}
                            {otherAssignments.map(a => (
                              <option key={a.id} value={a.id}>
                                ({a.courseCode || "Gen"}) {a.assignmentCode ? `[${a.assignmentCode}] ` : ""}{a.title.slice(0, 26)}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!selectedAsgId}
                            onClick={() => handleLinkGroupToAssignment(group.items, selectedAsgId)}
                            className="inline-flex items-center space-x-1 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-bold text-indigo-300 hover:bg-indigo-500 hover:text-white transition-all disabled:opacity-40"
                            title="Link all submissions in this Date + Course group to the selected assignment"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            <span>Link Group</span>
                          </button>
                        </div>

                        {group.pendingCount > 0 && (
                          <button
                            type="button"
                            onClick={() => handleStartBatchAi(group.items.filter(s => s.status !== "graded"))}
                            className="inline-flex items-center space-x-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500 hover:text-[#141416] transition-all"
                            title="AI Grade all pending submissions in this Date + Course group"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>AI Grade ({group.pendingCount})</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            downloadAssignmentMarksCsv(
                              `${group.courseCode}_${group.dateKey}`,
                              group.courseCode,
                              group.items,
                              group.linkedAssignment?.totalPoints || 100
                            )
                          }
                          className="inline-flex items-center space-x-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-[#141416] transition-all"
                          title="Export CSV Marks for this Date + Course group"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>CSV</span>
                        </button>

                        {submissionArchiveFilter === "active" && group.gradedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => handleArchiveGradedInGroup(group.items, true)}
                            className="inline-flex items-center space-x-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500 hover:text-[#141416] transition-all"
                            title="Archive all graded submissions in this group"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            <span>Archive Graded ({group.gradedCount})</span>
                          </button>
                        )}

                        {submissionArchiveFilter === "archived" && (
                          <button
                            type="button"
                            onClick={() => handleArchiveGradedInGroup(group.items, false)}
                            className="inline-flex items-center space-x-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-[#141416] transition-all"
                          >
                            <ArchiveRestore className="h-3.5 w-3.5" />
                            <span>Restore Group</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#2E2E34] bg-[#141416]/40 text-[#A1A1AA] font-mono">
                          <tr>
                            <th className="px-4 py-2.5">Course / Subject</th>
                            <th className="px-4 py-2.5">Student Name</th>
                            <th className="px-4 py-2.5">Topic / Linked Assignment</th>
                            <th className="px-4 py-2.5">Submission Type</th>
                            <th className="px-4 py-2.5">Submitted At</th>
                            <th className="px-4 py-2.5">Status / Grade</th>
                            <th className="px-4 py-2.5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2E2E34]/60 text-[#EAEAE6]">
                          {group.items.map(renderSubmissionRow)}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#2E2E34] bg-[#141416]/50 text-[#A1A1AA] font-mono">
                    <tr>
                      <th className="px-4 py-3">Course / Subject</th>
                      <th className="px-4 py-3">Student Name</th>
                      <th className="px-4 py-3">Topic / Linked Assignment</th>
                      <th className="px-4 py-3">Submission Type</th>
                      <th className="px-4 py-3">Submitted At</th>
                      <th className="px-4 py-3">Status / Grade</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2E2E34]/60 text-[#EAEAE6]">
                    {filteredCourseSubmissions.map(renderSubmissionRow)}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. CREATE / EDIT VIEW */}
      {activeTab === "create" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 Cols: Form */}
          <div className="lg:col-span-2 space-y-6">
            <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-5 sm:p-7 shadow-xl">
              <h2 className="text-base font-extrabold text-white mb-4 flex items-center space-x-2">
                <FileText className="h-5 w-5 text-[#EAEAE6]" />
                <span>{editingId ? "Edit Course Assignment" : "Build & Publish Assignment"}</span>
              </h2>

              <form onSubmit={handleSave} noValidate className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                    Assignment Title <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g. Practical Lab: Implementing Binary Search Trees"
                    className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#EAEAE6] mb-1">Course / Subject</label>
                    <select
                      value={formCourseCode}
                      onChange={(e) => {
                        setFormCourseCode(e.target.value);
                        handleSelectSyllabus(syllabi.find(s => s.courseCode === e.target.value)?.id || "");
                      }}
                      className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-2.5 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                    >
                      <option value="">-- General / No Subject --</option>
                      {syllabi.map((s) => (
                        <option key={s.id} value={s.courseCode}>
                          {s.courseCode} - {s.title.slice(0, 30)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#EAEAE6] mb-1">Target Class / Level</label>
                    <select
                      value={formLevel}
                      onChange={(e) => setFormLevel(e.target.value as any)}
                      className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-2.5 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                    >
                      <option value="all">All Levels (Level 3, 4, 5)</option>
                      <option value="Level 3">Level 3</option>
                      <option value="Level 4">Level 4</option>
                      <option value="Level 5">Level 5</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#EAEAE6] mb-1">Academic Trade</label>
                    <select
                      value={formTradeId}
                      onChange={(e) => setFormTradeId(e.target.value)}
                      className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-2.5 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                    >
                      <option value="all">All Trades</option>
                      {trades.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#EAEAE6] mb-1">Total Points / Marks</label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={formTotalPoints}
                      onChange={(e) => setFormTotalPoints(Number(e.target.value))}
                      className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#EAEAE6] mb-1">Due Date</label>
                    <input
                      type="date"
                      value={formDueDate}
                      onChange={(e) => setFormDueDate(e.target.value)}
                      className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#EAEAE6] mb-1">Short Description / Summary</label>
                  <input
                    type="text"
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="Brief description or purpose of this assignment"
                    className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-[#EAEAE6]">
                      Detailed Instructions, Questions & Tasks (Markdown Supported)
                    </label>
                    <span className="text-[10px] font-mono text-[#EAEAE6]">Supports headings, tables, code blocks</span>
                  </div>
                  <textarea
                    rows={8}
                    value={formInstructions}
                    onChange={(e) => setFormInstructions(e.target.value)}
                    placeholder="## Instructions&#10;1. Create a function that implements...&#10;2. Analyze time complexity...&#10;&#10;```javascript&#10;// starter code&#10;```"
                    className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-xs font-mono text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none leading-relaxed"
                  />
                </div>

                {/* Submission Options */}
                <div className="flex items-center space-x-6 p-3 rounded-xl bg-[#141416] border border-[#2E2E34]">
                  <label className="flex items-center space-x-2 text-xs text-[#EAEAE6] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAllowText}
                      onChange={(e) => setFormAllowText(e.target.checked)}
                      className="rounded border-[#2E2E34] text-[#EAEAE6] focus:ring-0"
                    />
                    <span>Allow Text / Markdown Responses</span>
                  </label>

                  <label className="flex items-center space-x-2 text-xs text-[#EAEAE6] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAllowFile}
                      onChange={(e) => setFormAllowFile(e.target.checked)}
                      className="rounded border-[#2E2E34] text-[#EAEAE6] focus:ring-0"
                    />
                    <span>Allow File / Document Uploads</span>
                  </label>
                </div>

                {/* Submission Mode: Individual vs Group Project */}
                <div className="rounded-xl border border-[#2E2E34] bg-[#141416] p-3.5 space-y-3">
                  <label className="block text-xs font-bold text-white">
                    Assignment Type &amp; Submission Mode
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setFormSubmissionType("individual")}
                      className={`flex items-center justify-center space-x-2 rounded-xl p-2.5 text-xs font-bold transition-all border ${
                        formSubmissionType === "individual"
                          ? "bg-[#EAEAE6] text-[#141416] border-[#EAEAE6] shadow-md"
                          : "bg-[#1C1C1F] text-[#A1A1AA] border-[#2E2E34] hover:text-white"
                      }`}
                    >
                      <FileText className="h-4 w-4" />
                      <span>Individual Submission</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormSubmissionType("group")}
                      className={`flex items-center justify-center space-x-2 rounded-xl p-2.5 text-xs font-bold transition-all border ${
                        formSubmissionType === "group"
                          ? "bg-purple-600 text-white border-purple-500 shadow-md"
                          : "bg-[#1C1C1F] text-[#A1A1AA] border-[#2E2E34] hover:text-white"
                      }`}
                    >
                      <Users className="h-4 w-4" />
                      <span>Group Project / Team Task</span>
                    </button>
                  </div>

                  {formSubmissionType === "group" && (
                    <div className="pt-3 border-t border-[#2E2E34]/60 space-y-3">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="text-[11px] text-purple-300">
                          <span>👥 One submission represents the entire team. Grades &amp; feedback cascade to all members.</span>
                        </div>
                        <div className="flex items-center space-x-2">
                          <label className="text-[11px] font-bold text-[#EAEAE6] whitespace-nowrap">
                            Target Group:
                          </label>
                          <select
                            value={formTargetGroupId}
                            onChange={(e) => setFormTargetGroupId(e.target.value)}
                            className="rounded-xl border border-purple-500/40 bg-[#1C1C1F] px-3 py-2 text-xs text-white focus:border-purple-400 focus:outline-none min-w-[280px]"
                          >
                            <option value="all_groups">
                              Target: All Groups in {formLevel !== "all" ? formLevel : "Course"} ({targetableGroups.length} available)
                            </option>
                            {targetableGroups.map(g => {
                              const leader = getGroupLeaderName(g);
                              return (
                                <option key={g.id} value={g.id}>
                                  Specific: {g.name} — Leader: {leader} ({g.members?.length || 0} members)
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      </div>

                      {/* Targeted Group Preview Card */}
                      {formTargetGroupId !== "all_groups" && (() => {
                        const selectedGroup = targetableGroups.find(g => g.id === formTargetGroupId) || courseGroups.find(g => g.id === formTargetGroupId);
                        if (!selectedGroup) return null;
                        const leader = getGroupLeaderName(selectedGroup);
                        return (
                          <div className="p-3.5 rounded-xl bg-purple-950/40 border border-purple-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-inner">
                            <div className="space-y-1">
                              <div className="flex items-center space-x-2">
                                <span className="font-extrabold text-white text-sm">{selectedGroup.name}</span>
                                <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-mono text-[10px] font-bold border border-purple-500/30">
                                  {selectedGroup.level}
                                </span>
                                <span className="text-[#A1A1AA] text-xs">
                                  • {selectedGroup.members?.length || 0} registered members
                                </span>
                              </div>
                              <div className="flex items-center space-x-2 text-amber-300 text-xs font-semibold">
                                <Crown className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                                <span>Head / Group Leader: <strong className="text-white underline">{leader}</strong></span>
                              </div>
                              {selectedGroup.members && selectedGroup.members.length > 0 && (
                                <div className="text-[11px] text-[#A1A1AA] flex flex-wrap gap-1.5 items-center pt-1">
                                  <span className="text-[#71717A] font-mono">Members:</span>
                                  {selectedGroup.members.map((m, idx) => (
                                    <span
                                      key={m.uid || idx}
                                      className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                                        m.isLeader || m.fullName === leader
                                          ? "bg-amber-400/20 text-amber-200 border border-amber-400/40 font-bold"
                                          : "bg-[#141416] text-[#EAEAE6] border border-[#2E2E34]"
                                      }`}
                                    >
                                      {m.fullName} {m.isLeader || m.fullName === leader ? "👑" : ""}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="shrink-0 sm:text-right">
                              <span className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-mono font-bold">
                                <span>✓ Assigned to this Team</span>
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      {targetableGroups.length === 0 && (
                        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center space-x-2">
                          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
                          <span>
                            No student groups found matching {formLevel !== "all" ? formLevel : "All Levels"} {formTradeId !== "all" ? `(${trades.find(t => t.id === formTradeId)?.name || formTradeId})` : ""}.
                            You can create new groups in the <strong>Groups</strong> tab, or adjust Level/Trade filters.
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {formError && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-300 flex items-center space-x-2">
                    <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="flex items-center justify-end space-x-3 pt-4 border-t border-[#2E2E34]">
                  <button
                    type="button"
                    onClick={() => { resetForm(); setActiveTab("list"); }}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-[#A1A1AA] hover:text-white bg-[#141416] border border-[#2E2E34] transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-5 py-2 rounded-xl text-xs font-bold text-[#141416] bg-emerald-500 hover:bg-emerald-400 hover:text-[#141416] transition-all shadow-lg disabled:opacity-50 flex items-center space-x-2"
                  >
                    {isSaving && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {isSaving
                        ? (editingId ? "Updating Assignment..." : "Publishing Assignment...")
                        : (editingId ? "Update Assignment" : "Publish Assignment")}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Right 1 Col: Document Upload & AI Parser */}
          <div className="space-y-5">
            <div className="rounded-2xl border border-dashed border-[#EAEAE6]/40 bg-[#EAEAE6]/5 p-5 shadow-xl">
              <div className="flex items-center space-x-2 text-xs font-extrabold text-[#EAEAE6] mb-2">
                <Sparkles className="h-4 w-4" />
                <span>AI Assignment Extractor</span>
              </div>
              <p className="text-xs text-[#EAEAE6] mb-4 leading-relaxed">
                Upload an existing <strong>PDF document</strong> or <strong>text document</strong>. Our client-side parser &amp; Study Engine AI will automatically extract instructions, due date, course code, and questions directly into the form!
              </p>

              <label 
                onClick={() => {
                  if (typeof window !== "undefined") {
                    (window as any).__SYLLABUS_FILE_PICKER_ACTIVE = true;
                    (window as any).__SYLLABUS_FILE_PICKER_TIMESTAMP = Date.now();
                  }
                }}
                className="flex flex-col items-center justify-center p-6 rounded-xl border border-dashed border-[#2E2E34] bg-[#1C1C1F] hover:border-[#EAEAE6] hover:bg-[#1C1C1F]/80 cursor-pointer transition-all"
              >
                <Upload className="h-8 w-8 text-[#EAEAE6] mb-2" />
                <span className="text-xs font-bold text-white text-center">
                  {isParsingDoc ? (parseStatus || "Processing Document...") : "Upload Assignment PDF / Doc"}
                </span>
                <span className="text-[10px] text-[#A1A1AA] mt-1">.pdf, .txt, .md formats supported</span>
                <input
                  type="file"
                  accept=".pdf,.txt,.md"
                  disabled={isParsingDoc}
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      (window as any).__SYLLABUS_FILE_PICKER_ACTIVE = true;
                      (window as any).__SYLLABUS_FILE_PICKER_TIMESTAMP = Date.now();
                    }
                  }}
                  onChange={(e) => {
                    if (typeof window !== "undefined") {
                      setTimeout(() => {
                        (window as any).__SYLLABUS_FILE_PICKER_ACTIVE = false;
                        (window as any).__SYLLABUS_FILE_PICKER_TIMESTAMP = 0;
                      }, 1000);
                    }
                    handleFileUpload(e);
                  }}
                  className="hidden"
                />
              </label>

              <div className="my-4 flex items-center">
                <div className="flex-1 border-t border-[#2E2E34]"></div>
                <span className="px-3 text-[10px] font-mono text-[#71717A]">OR PASTE TEXT</span>
                <div className="flex-1 border-t border-[#2E2E34]"></div>
              </div>

              <div>
                <textarea
                  rows={4}
                  value={pastedRawText}
                  onChange={(e) => setPastedRawText(e.target.value)}
                  placeholder="Paste raw assignment questions or syllabus tasks here..."
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-2.5 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none mb-2"
                />
                <button
                  type="button"
                  disabled={isParsingDoc || !pastedRawText.trim()}
                  onClick={() => {
                    setIsParsingDoc(true);
                    setParseStatus("Parsing pasted text...");
                    processRawTextWithGemini(pastedRawText).finally(() => {
                      setIsParsingDoc(false);
                      setParseStatus(null);
                    });
                  }}
                  className="w-full inline-flex items-center justify-center space-x-1.5 rounded-xl border border-[#EAEAE6]/40 bg-emerald-500/10 py-2 text-xs font-bold text-[#EAEAE6] hover:bg-emerald-500 hover:text-[#141416] transition-all disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Parse With Study Engine AI</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. SUBMISSIONS & GRADING VIEW (FOR SPECIFIC INSTRUCTOR ASSIGNMENT) */}
      {activeTab === "submissions" && selectedAssignment && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="flex items-center space-x-2 text-xs font-mono text-[#EAEAE6] mb-1">
                <span>{selectedAssignment.courseCode || "General"}</span>
                <span>•</span>
                <span>Max Points: {selectedAssignment.totalPoints}</span>
                {selectedAssignment.submissionType === "group" && (
                  <>
                    <span>•</span>
                    <span className="text-purple-300 font-bold">
                      {selectedAssignment.targetGroupId && selectedAssignment.targetGroupId !== "all_groups"
                        ? `Target Group: ${courseGroups.find(g => g.id === selectedAssignment.targetGroupId)?.name || "Specific Group"}`
                        : "Target: All Groups"}
                    </span>
                  </>
                )}
              </div>
              <h2 className="text-base font-extrabold text-white">{selectedAssignment.title}</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-mono text-[#A1A1AA]">
                {submissions.length} Submissions ({submissions.filter(s => s.status === "graded").length} Graded)
              </span>
              <button
                type="button"
                onClick={() => setViewingAssignment(selectedAssignment)}
                className="inline-flex items-center space-x-1.5 rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-1.5 text-xs font-bold text-slate-200 hover:border-[#EAEAE6] hover:text-[#EAEAE6] transition-all"
                title="View the assignment prompt and instructions you gave"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>View Assignment</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleArchive(selectedAssignment)}
                className={`inline-flex items-center space-x-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                  selectedAssignment.status === "archived"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500 hover:text-[#141416]"
                    : "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500 hover:text-[#141416]"
                }`}
                title={
                  selectedAssignment.status === "archived"
                    ? "Restore this assignment to your active tasks"
                    : "Archive this assignment once finished correcting"
                }
              >
                {selectedAssignment.status === "archived" ? (
                  <>
                    <ArchiveRestore className="h-3.5 w-3.5" />
                    <span>Restore to Active</span>
                  </>
                ) : (
                  <>
                    <Archive className="h-3.5 w-3.5" />
                    <span>Archive Assignment</span>
                  </>
                )}
              </button>
              {submissions.filter(s => s.status !== "graded").length > 0 ? (
                <button
                  type="button"
                  onClick={() => handleStartBatchAi(submissions.filter(s => s.status !== "graded"))}
                  className="inline-flex items-center space-x-1.5 rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/20 to-orange-500/20 px-3.5 py-1.5 text-xs font-bold text-amber-300 hover:from-amber-500/30 hover:to-orange-500/30 transition-all shadow-sm"
                  title="Auto-grade all pending submissions for this assignment using Question-by-Question AI Rubric"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  <span>Batch Auto-Grade ({submissions.filter(s => s.status !== "graded").length})</span>
                </button>
              ) : submissions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => handleStartBatchAi(submissions)}
                  className="inline-flex items-center space-x-1.5 rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/20 to-orange-500/20 px-3.5 py-1.5 text-xs font-bold text-amber-300 hover:from-amber-500/30 hover:to-orange-500/30 transition-all shadow-sm"
                  title="Re-evaluate all submissions for this assignment using Question-by-Question AI Rubric"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  <span>Re-Grade All with AI ({submissions.length})</span>
                </button>
              ) : null}

              {submissions.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    downloadAssignmentMarksCsv(
                      selectedAssignment.title,
                      selectedAssignment.courseCode || "General",
                      submissions,
                      selectedAssignment.totalPoints
                    )
                  }
                  className="inline-flex items-center space-x-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-[#141416] transition-all shadow-sm"
                  title="Download Marks Sheet (CSV / Excel) for this assignment"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Marks (CSV)</span>
                </button>
              )}
            </div>
          </div>

          {/* Sub-Tab Navigation: Submissions vs Delivery & Start Tracker */}
          {(() => {
            const targetCohort = getTargetStudentsForAssignment(selectedAssignment, allStudents, courseGroups, trades);
            const cohortStatuses = targetCohort.map(st => getStudentAssignmentStatus(selectedAssignment, st, allSubmissionsList, courseGroups));
            const missingCohortCount = cohortStatuses.filter(s => s.statusCode === "missing").length;

            return (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2E2E34] pb-3">
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => setSubmissionSubTab("submissions")}
                    className={`inline-flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                      submissionSubTab === "submissions"
                        ? "bg-[#EAEAE6] text-[#141416] shadow-md"
                        : "bg-[#1C1C1F] text-[#A1A1AA] hover:text-white border border-[#2E2E34]"
                    }`}
                  >
                    <Award className="h-3.5 w-3.5" />
                    <span>Submitted Student Work ({submissions.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubmissionSubTab("tracker")}
                    className={`inline-flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                      submissionSubTab === "tracker"
                        ? "bg-[#EAEAE6] text-[#141416] shadow-md"
                        : "bg-[#1C1C1F] text-[#A1A1AA] hover:text-white border border-[#2E2E34]"
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Delivery, &quot;Clicked Start&quot; &amp; Force-Assign Tracker</span>
                    {missingCohortCount > 0 && (
                      <span className="rounded-full bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-300">
                        {missingCohortCount} Missing
                      </span>
                    )}
                  </button>
                </div>
              </div>
            );
          })()}

          {/* SUB-TAB 1: SUBMITTED STUDENT WORK */}
          {submissionSubTab === "submissions" && (
            <>
              {loadingSubmissions ? (
                <div className="py-12 text-center text-[#A1A1AA] text-xs font-mono">
                  <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-[#EAEAE6] border-t-transparent mb-2" />
                  Loading Submissions...
                </div>
              ) : submissions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#2E2E34] p-12 text-center bg-[#1C1C1F]/40">
                  <Users className="mx-auto h-10 w-10 text-[#71717A] mb-2" />
                  <h3 className="text-sm font-bold text-white mb-1">No Student Submissions Yet</h3>
                  <p className="text-xs text-[#A1A1AA] max-w-sm mx-auto mb-4">
                    Students enrolled in this class can view this assignment and submit their answers online.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSubmissionSubTab("tracker")}
                    className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500/15 border border-[#EAEAE6]/30 px-3.5 py-2 text-xs font-bold text-[#EAEAE6] hover:bg-emerald-500 hover:text-[#141416] transition-all"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Open Delivery &amp; Start Tracker</span>
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] overflow-hidden shadow-xl">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#2E2E34] bg-[#141416]/50 text-[#A1A1AA] font-mono">
                        <tr>
                          <th className="px-4 py-3">Student Name</th>
                          <th className="px-4 py-3">Class &amp; Trade</th>
                          <th className="px-4 py-3">Submitted At</th>
                          <th className="px-4 py-3">Format</th>
                          <th className="px-4 py-3">Status / Grade</th>
                          <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2E2E34]/60 text-[#EAEAE6]">
                        {submissions.map((sub) => {
                          const isGraded = sub.status === "graded";
                          return (
                            <tr key={sub.id} className="hover:bg-[#141416]/40 transition-colors">
                              <td className="px-4 py-3 font-semibold text-white">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span>{sub.studentName}</span>
                                  {(sub.isIndependentSubmission || sub.linkedAssignmentCode) && (
                                    <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[9px] font-mono font-bold text-emerald-300">
                                      via ID{sub.linkedAssignmentCode ? ` (${sub.linkedAssignmentCode})` : ""}
                                    </span>
                                  )}
                                </div>
                                <span className="block text-[10px] font-mono text-[#71717A]">@{sub.studentUsername}</span>
                                {sub.groupName && (
                                  <span className="inline-flex items-center space-x-1 rounded bg-purple-500/10 border border-purple-500/20 px-1.5 py-0.5 text-[9px] font-mono text-purple-300 mt-1">
                                    <Users className="h-2.5 w-2.5" />
                                    <span>Team: {sub.groupName}</span>
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 font-mono text-[11px] text-[#A1A1AA]">
                                {sub.level}
                              </td>
                              <td className="px-4 py-3 font-mono text-[11px] text-[#A1A1AA]">
                                {new Date(sub.submittedAt).toLocaleString()}
                              </td>
                              <td className="px-4 py-3">
                                <span className="inline-flex items-center space-x-1 font-mono text-[10px] text-[#EAEAE6]">
                                  {sub.fileData ? <Upload className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
                                  <span>{sub.fileData ? sub.fileData.name : "Text Answer"}</span>
                                </span>
                              </td>
                              <td className="px-4 py-3">
                                {isGraded ? (
                                  <span className="inline-flex items-center space-x-1 rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-400 border border-emerald-500/30">
                                    <CheckCircle2 className="h-3 w-3" />
                                    <span>{sub.score} / {sub.maxScore}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center space-x-1 rounded-md bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-400 border border-amber-500/30">
                                    <Clock className="h-3 w-3" />
                                    <span>Needs Grading</span>
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="flex items-center justify-end space-x-1.5">
                                  {sub.fileData && (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewSubmission(sub)}
                                      className="inline-flex items-center space-x-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-semibold text-slate-300 hover:text-white hover:border-[#EAEAE6]/50 transition-all shadow-sm"
                                      title="Open In-App Preview (no download needed)"
                                    >
                                      <Eye className="h-3 w-3 text-[#EAEAE6]" />
                                      <span className="hidden sm:inline">Preview</span>
                                    </button>
                                  )}
                                  <button
                                    onClick={() => openGradingModal(sub)}
                                    className="inline-flex items-center space-x-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-[#EAEAE6] hover:bg-emerald-500 hover:text-[#141416] transition-all border border-[#EAEAE6]/30"
                                  >
                                    <Award className="h-3.5 w-3.5" />
                                    <span>{isGraded ? "Edit Grade" : "Grade & Review"}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSubmission(sub)}
                                    className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                                    title="Delete this submission"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {/* SUB-TAB 2: DELIVERY, "CLICKED START" & FORCE-ASSIGN TRACKER */}
          {submissionSubTab === "tracker" && (() => {
            const targetCohort = getTargetStudentsForAssignment(selectedAssignment, allStudents, courseGroups, trades);
            const baseStudents = trackerCohort === "target" ? targetCohort : allStudents;

            const studentStatuses = baseStudents.map(st =>
              getStudentAssignmentStatus(selectedAssignment, st, allSubmissionsList, courseGroups)
            );

            const totalStudents = studentStatuses.length;
            const receivedCount = studentStatuses.filter(s => s.hasReceived).length;
            const openedCount = studentStatuses.filter(s => s.hasOpened).length;
            const submittedCount = studentStatuses.filter(s => s.isSubmitted).length;
            const missingStatuses = studentStatuses.filter(s => s.statusCode === "missing");
            const missingCount = missingStatuses.length;
            const missingStudents = missingStatuses.map(s => s.student);

            const filteredStatuses = studentStatuses.filter(item => {
              if (trackerFilter === "missing" && item.statusCode !== "missing") return false;
              if (trackerFilter === "got_it" && item.statusCode !== "received") return false;
              if (trackerFilter === "opened" && item.statusCode !== "opened") return false;
              if (trackerFilter === "submitted" && !item.isSubmitted) return false;

              if (trackerSearch.trim()) {
                const q = trackerSearch.toLowerCase().trim();
                const name = (item.student.fullName || "").toLowerCase();
                const uname = (item.student.username || "").toLowerCase();
                const email = (item.student.email || "").toLowerCase();
                if (!name.includes(q) && !uname.includes(q) && !email.includes(q)) return false;
              }

              return true;
            });

            return (
              <div className="space-y-5 animate-in fade-in">
                {/* 1. Stat Summary Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-4 text-center">
                    <span className="block text-[10px] font-mono uppercase text-[#A1A1AA]">Cohort Students</span>
                    <span className="text-xl font-extrabold text-white">{totalStudents}</span>
                    <span className="block text-[10px] text-[#71717A] mt-0.5 truncate">
                      {selectedAssignment.level || "All"}
                    </span>
                  </div>

                  <div className="rounded-2xl border border-[#EAEAE6]/30 bg-[#EAEAE6]/5 p-4 text-center">
                    <span className="block text-[10px] font-mono uppercase text-[#EAEAE6]">Got It (Received)</span>
                    <span className="text-xl font-extrabold text-[#EAEAE6]">{receivedCount}</span>
                    <span className="block text-[10px] text-[#EAEAE6]/70 mt-0.5 font-mono">
                      {totalStudents > 0 ? Math.round((receivedCount / totalStudents) * 100) : 0}% Delivered
                    </span>
                  </div>

                  <div className="rounded-2xl border border-purple-500/30 bg-purple-500/5 p-4 text-center">
                    <span className="block text-[10px] font-mono uppercase text-purple-400">Clicked &quot;Start&quot;</span>
                    <span className="text-xl font-extrabold text-purple-300">{openedCount}</span>
                    <span className="block text-[10px] text-purple-400/70 mt-0.5 font-mono">
                      {totalStudents > 0 ? Math.round((openedCount / totalStudents) * 100) : 0}% Opened
                    </span>
                  </div>

                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-center">
                    <span className="block text-[10px] font-mono uppercase text-emerald-400">Submitted</span>
                    <span className="text-xl font-extrabold text-emerald-300">{submittedCount}</span>
                    <span className="block text-[10px] text-emerald-400/70 mt-0.5 font-mono">
                      {totalStudents > 0 ? Math.round((submittedCount / totalStudents) * 100) : 0}% Turn-In
                    </span>
                  </div>

                  <div className={`rounded-2xl border p-4 text-center ${missingCount > 0 ? "border-amber-500/40 bg-amber-500/10" : "border-[#2E2E34] bg-[#1C1C1F]"}`}>
                    <span className="block text-[10px] font-mono uppercase text-amber-400">Not Received Yet</span>
                    <span className={`text-xl font-extrabold ${missingCount > 0 ? "text-amber-300" : "text-[#A1A1AA]"}`}>{missingCount}</span>
                    <span className="block text-[10px] text-amber-400/70 mt-0.5 font-mono">
                      {missingCount > 0 ? "Needs Push" : "All Delivered"}
                    </span>
                  </div>
                </div>

                {/* 2. Missing Students Bulk Banner */}
                {missingCount > 0 && (
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/15 via-orange-500/15 to-amber-500/10 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
                    <div className="flex items-start sm:items-center space-x-3">
                      <div className="h-10 w-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0 text-amber-300">
                        <AlertCircle className="h-5 w-5" />
                      </div>
                      <div>
                        <h4 className="text-xs font-bold text-white flex items-center space-x-2">
                          <span>{missingCount} student{missingCount === 1 ? "" : "s"} in this class haven&apos;t received or opened this assignment yet</span>
                        </h4>
                        <p className="text-[11px] text-[#EAEAE6] mt-0.5 leading-relaxed">
                          Force-assigning pushes the task directly to their screen immediately, overriding cohort filters, and triggers an instant notification.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={forceAssigningAll}
                      onClick={() => handleForceAssignBulk(selectedAssignment, missingStudents)}
                      className="inline-flex items-center space-x-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2.5 text-xs font-bold text-[#141416] hover:brightness-110 transition-all shadow-md shrink-0 disabled:opacity-50"
                    >
                      <Zap className={`h-4 w-4 ${forceAssigningAll ? "animate-spin" : ""}`} />
                      <span>{forceAssigningAll ? "Pushing Assignment..." : `⚡ Force Assign to All ${missingCount} Missing Students`}</span>
                    </button>
                  </div>
                )}

                {/* 3. Filter & Search Controls */}
                <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTrackerFilter("all")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all ${
                        trackerFilter === "all"
                          ? "bg-[#EAEAE6] text-[#141416]"
                          : "text-[#A1A1AA] hover:text-white bg-[#141416] border border-[#2E2E34]"
                      }`}
                    >
                      All ({studentStatuses.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setTrackerFilter("missing")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all ${
                        trackerFilter === "missing"
                          ? "bg-amber-400 text-[#141416]"
                          : "text-amber-400 hover:text-amber-300 bg-[#141416] border border-amber-500/30"
                      }`}
                    >
                      ⚠️ Did Not Get It ({missingCount})
                    </button>

                    <button
                      type="button"
                      onClick={() => setTrackerFilter("got_it")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all ${
                        trackerFilter === "got_it"
                          ? "bg-[#EAEAE6] text-[#141416]"
                          : "text-[#EAEAE6] hover:text-[#EAEAE6] bg-[#141416] border border-[#EAEAE6]/30"
                      }`}
                    >
                      ✓ Got It • Not Started ({studentStatuses.filter(s => s.statusCode === "received").length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setTrackerFilter("opened")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all ${
                        trackerFilter === "opened"
                          ? "bg-purple-400 text-[#141416]"
                          : "text-purple-400 hover:text-purple-300 bg-[#141416] border border-purple-500/30"
                      }`}
                    >
                      ▶ Clicked &quot;Start&quot; / Working ({studentStatuses.filter(s => s.statusCode === "opened").length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setTrackerFilter("submitted")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all ${
                        trackerFilter === "submitted"
                          ? "bg-emerald-400 text-[#141416]"
                          : "text-emerald-400 hover:text-emerald-300 bg-[#141416] border border-emerald-500/30"
                      }`}
                    >
                      ★ Submitted ({submittedCount})
                    </button>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0">
                    <select
                      value={trackerCohort}
                      onChange={(e) => setTrackerCohort(e.target.value as any)}
                      className="rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-1.5 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                    >
                      <option value="target">Target Cohort ({targetCohort.length})</option>
                      <option value="all">All School Students ({allStudents.length})</option>
                    </select>

                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={trackerSearch}
                        onChange={(e) => setTrackerSearch(e.target.value)}
                        placeholder="Search student..."
                        className="rounded-xl border border-[#2E2E34] bg-[#141416] pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none w-36 sm:w-48"
                      />
                    </div>
                  </div>
                </div>

                {/* 4. Table */}
                {filteredStatuses.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#2E2E34] p-12 text-center bg-[#1C1C1F]/40">
                    <Users className="mx-auto h-10 w-10 text-[#71717A] mb-2" />
                    <h3 className="text-sm font-bold text-white mb-1">No Students Match Current Filter</h3>
                    <p className="text-xs text-[#A1A1AA]">
                      Try switching to &quot;All Students&quot; or clearing search text.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] overflow-hidden shadow-xl">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#2E2E34] bg-[#141416]/50 text-[#A1A1AA] font-mono">
                          <tr>
                            <th className="px-4 py-3">Student Name</th>
                            <th className="px-4 py-3">Got It (Received)</th>
                            <th className="px-4 py-3">Clicked &quot;Start&quot; (Opened)</th>
                            <th className="px-4 py-3">Submission &amp; Grade</th>
                            <th className="px-4 py-3 text-right">Direct Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2E2E34]/60 text-[#EAEAE6]">
                          {filteredStatuses.map((item) => {
                            const { student, statusCode, hasReceived, receivedAt, isForceAssigned, hasOpened, openedAt, openCount, isSubmitted, isGraded, score, maxScore, submittedAt } = item;
                            const studentGroup = courseGroups.find(g => g.members?.some(m => m.uid === student.uid));
                            const isBeingAssigned = forceAssigningUid === student.uid;
                            const studentExtension = selectedAssignment.studentExtensions?.[student.uid];

                            return (
                              <tr key={student.uid} className="hover:bg-[#141416]/40 transition-colors">
                                <td className="px-4 py-3 font-semibold text-white">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span>{student.fullName}</span>
                                    {isForceAssigned && (
                                      <span className="rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.5 text-[9px] font-mono font-bold">
                                        ⚡ Force-Assigned
                                      </span>
                                    )}
                                    {studentExtension && (
                                      <span
                                        className="rounded bg-[#EAEAE6]/20 text-[#EAEAE6] border border-[#EAEAE6]/40 px-1.5 py-0.5 text-[9px] font-mono font-bold"
                                        title={studentExtension.reason || "Instructor-approved deadline extension"}
                                      >
                                        ⏳ Extended: {studentExtension.extendedDueDate}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center space-x-2 text-[10px] font-mono text-[#71717A] mt-0.5">
                                    <span>@{student.username || "user"}</span>
                                    <span>•</span>
                                    <span>{student.level || "No Level"}</span>
                                    {studentGroup && (
                                      <>
                                        <span>•</span>
                                        <span className="text-purple-300 font-semibold">{studentGroup.name}</span>
                                      </>
                                    )}
                                  </div>
                                </td>

                                <td className="px-4 py-3">
                                  {hasReceived ? (
                                    <div className="space-y-0.5">
                                      <span className="inline-flex items-center space-x-1 rounded-md bg-[#EAEAE6]/10 border border-[#EAEAE6]/30 px-2 py-0.5 font-mono text-[10px] font-bold text-[#EAEAE6]">
                                        <CheckCheck className="h-3 w-3" />
                                        <span>Delivered</span>
                                      </span>
                                      {receivedAt && (
                                        <span className="block text-[10px] font-mono text-[#71717A]">
                                          {new Date(receivedAt).toLocaleDateString()} {new Date(receivedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="inline-flex items-center space-x-1 rounded-md bg-rose-500/10 border border-rose-500/30 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-400">
                                      <Clock className="h-3 w-3" />
                                      <span>Not Received Yet</span>
                                    </span>
                                  )}
                                </td>

                                <td className="px-4 py-3">
                                  {hasOpened ? (
                                    <div className="space-y-0.5">
                                      <span className="inline-flex items-center space-x-1 rounded-md bg-purple-500/10 border border-purple-500/30 px-2 py-0.5 font-mono text-[10px] font-bold text-purple-300">
                                        <PlayCircle className="h-3 w-3" />
                                        <span>Clicked &quot;Start&quot;</span>
                                      </span>
                                      <div className="text-[10px] font-mono text-[#71717A] flex items-center space-x-1.5">
                                        {openedAt && (
                                          <span>{new Date(openedAt).toLocaleDateString()} {new Date(openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                        )}
                                        {openCount > 1 && <span>({openCount}x opened)</span>}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="inline-flex items-center space-x-1 rounded-md bg-slate-800 border border-slate-700 px-2 py-0.5 font-mono text-[10px] text-slate-400">
                                      <span>Not Started</span>
                                    </span>
                                  )}
                                </td>

                                <td className="px-4 py-3">
                                  {isGraded ? (
                                    <span className="inline-flex items-center space-x-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                                      <CheckCircle2 className="h-3 w-3" />
                                      <span>Graded: {score} / {maxScore}</span>
                                    </span>
                                  ) : isSubmitted ? (
                                    <div className="space-y-0.5">
                                      <span className="inline-flex items-center space-x-1 rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                                        <FileCheck className="h-3 w-3" />
                                        <span>Submitted (Pending)</span>
                                      </span>
                                      {submittedAt && (
                                        <span className="block text-[10px] font-mono text-[#71717A]">
                                          {new Date(submittedAt).toLocaleDateString()}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-[11px] font-mono text-[#71717A]">
                                      No submission
                                    </span>
                                  )}
                                </td>

                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                    {!isGraded && (
                                      <button
                                        type="button"
                                        onClick={() => handleOpenExtensionModal(selectedAssignment, student)}
                                        className={`inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm ${
                                          studentExtension
                                            ? "bg-[#EAEAE6]/20 border border-[#EAEAE6]/40 text-[#EAEAE6] hover:bg-[#EAEAE6]/30"
                                            : "bg-slate-800 border border-slate-700 text-[#EAEAE6] hover:border-[#EAEAE6] hover:text-white"
                                        }`}
                                        title="Approve or update a deadline extension for this student"
                                      >
                                        <Clock className="h-3.5 w-3.5" />
                                        <span>{studentExtension ? "Edit Ext." : "Extend"}</span>
                                      </button>
                                    )}
                                    {studentExtension && !isGraded && (
                                      <button
                                        type="button"
                                        onClick={() => handleRevokeExtension(selectedAssignment, student)}
                                        className="inline-flex items-center px-2 py-1.5 rounded-lg text-xs font-bold bg-rose-500/15 border border-rose-500/30 text-rose-300 hover:bg-rose-500/25"
                                        title="Revoke deadline extension"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isBeingAssigned}
                                      onClick={() => handleForceAssignSingle(selectedAssignment, student)}
                                      className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm ${
                                        statusCode === "missing"
                                          ? "bg-amber-400 text-[#141416] hover:bg-amber-300"
                                          : "bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:border-[#EAEAE6]"
                                      }`}
                                      title={statusCode === "missing" ? "Force-assign this assignment to student immediately" : "Re-push notification to student"}
                                    >
                                      <Zap className={`h-3.5 w-3.5 ${isBeingAssigned ? "animate-spin" : statusCode === "missing" ? "text-[#141416]" : "text-amber-400"}`} />
                                      <span>
                                        {isBeingAssigned ? "Assigning..." : statusCode === "missing" ? "Force Assign" : "Re-Push"}
                                      </span>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* GRADING MODAL */}
      {gradingSubmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-[#2E2E34] pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-white">Review Student Submission</h3>
                <p className="text-xs text-[#A1A1AA]">
                  {gradingSubmission.studentName} (@{gradingSubmission.studentUsername}) • {gradingSubmission.courseCode || "Course"} • {gradingSubmission.submissionTitle || "Assignment"}
                </p>
              </div>
              <button
                onClick={() => setGradingSubmission(null)}
                className="rounded-lg p-1 text-[#A1A1AA] hover:text-white hover:bg-[#2E2E34]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Link to Official Assignment Rubric (for Self-Submissions & Manual Linking) */}
            {(() => {
              const linked = resolveLinkedAssignment(gradingSubmission);
              return (
                <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-indigo-200 flex items-center space-x-1.5">
                      <Link2 className="h-3.5 w-3.5 text-indigo-400" />
                      <span>Linked Assignment / Grading Rubric</span>
                    </span>
                    {linked && (
                      <button
                        type="button"
                        onClick={() => setViewingAssignment(linked)}
                        className="inline-flex items-center space-x-1 rounded-lg bg-indigo-500/20 border border-indigo-400/40 px-2.5 py-1 text-[11px] font-bold text-indigo-200 hover:bg-indigo-500 hover:text-white transition-all"
                      >
                        <Eye className="h-3 w-3" />
                        <span>View Assignment Prompt</span>
                      </button>
                    )}
                  </div>
                  <select
                    value={linked?.id || ""}
                    onChange={(e) => handleLinkSubmissionToAssignment(gradingSubmission, e.target.value)}
                    className="w-full rounded-xl border border-indigo-500/40 bg-[#141416] px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
                  >
                    <option value="">-- No Official Assignment Linked (General Course Rubric) --</option>
                    {assignments.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.assignmentCode ? `[${a.assignmentCode}] ` : ""}{a.courseCode ? `${a.courseCode} • ` : ""}{a.title} ({a.totalPoints} Pts)
                      </option>
                    ))}
                  </select>
                  {gradingSubmission.linkedAssignmentCode && !linked && (
                    <p className="text-[11px] text-amber-300 font-mono">
                      Student entered Assignment ID: {gradingSubmission.linkedAssignmentCode}
                    </p>
                  )}
                </div>
              );
            })()}

            {/* Group Project Notice */}
            {gradingSubmission.groupName && (
              <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-3.5 text-xs text-purple-200">
                <div className="flex items-center space-x-2 font-bold mb-1">
                  <Users className="h-4 w-4 text-purple-400" />
                  <span>Group Project: {gradingSubmission.groupName}</span>
                </div>
                <p className="text-[11px] text-purple-300 leading-relaxed">
                  <strong>Team Roster:</strong> {gradingSubmission.groupMembers?.map(m => m.fullName).join(", ") || gradingSubmission.studentName}.
                  <br />
                  Saving this grade will automatically apply the score and instructor feedback to all team members!
                </p>
              </div>
            )}

            {/* Student's answer content */}
            <div className="rounded-xl border border-[#2E2E34] bg-[#141416] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono text-[#EAEAE6] uppercase tracking-wider block">Submitted Solution:</span>
                {gradingSubmission.fileData && (
                  <button
                    type="button"
                    onClick={() => setPreviewSubmission(gradingSubmission)}
                    className="inline-flex items-center space-x-1.5 rounded-lg border border-[#EAEAE6]/40 bg-[#EAEAE6]/10 px-2.5 py-1 text-xs font-bold text-[#EAEAE6] hover:bg-[#EAEAE6]/20 transition-all shadow-sm"
                  >
                    <Eye className="h-3.5 w-3.5 text-[#EAEAE6]" />
                    <span>In-App Preview (No Download)</span>
                  </button>
                )}
              </div>
              
              {gradingSubmission.contentMarkdown ? (
                <div className="prose prose-invert prose-xs max-w-none leading-relaxed text-[#EAEAE6]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {gradingSubmission.contentMarkdown}
                  </ReactMarkdown>
                </div>
              ) : null}

              {gradingSubmission.fileData && (
                <div className="mt-3 flex items-center justify-between rounded-lg border border-[#2E2E34] bg-[#1C1C1F] p-3">
                  <div className="flex items-center space-x-2">
                    <FileCheck className="h-5 w-5 text-[#EAEAE6]" />
                    <div>
                      <span className="block text-xs font-bold text-white">{gradingSubmission.fileData.name}</span>
                      <span className="block text-[10px] font-mono text-[#A1A1AA]">{(gradingSubmission.fileData.size / 1024).toFixed(1)} KB</span>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={() => setPreviewSubmission(gradingSubmission)}
                      className="inline-flex items-center space-x-1 rounded-lg border border-[#EAEAE6]/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-[#EAEAE6] hover:bg-emerald-500 hover:text-[#141416] transition-all shadow-sm"
                    >
                      <Eye className="h-3 w-3" />
                      <span>Preview File</span>
                    </button>
                    {gradingSubmission.fileData.base64Url && (
                      <a
                        href={gradingSubmission.fileData.base64Url}
                        download={gradingSubmission.fileData.name}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center space-x-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:text-white transition-all"
                        title="Download file copy (optional)"
                      >
                        <Upload className="h-3 w-3 rotate-180" />
                        <span className="hidden sm:inline">Download</span>
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* AI AUTO-CORRECTION ENGINE PANEL */}
            <div className="rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/5 p-4 shadow-lg">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center space-x-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-400">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-white flex items-center space-x-1.5">
                      <span>Study Engine AI Auto-Correction</span>
                      <span className="rounded-full bg-amber-500/20 px-2 py-0.2 text-[9px] font-mono text-amber-300 border border-amber-500/40">
                        Multimodal
                      </span>
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Evaluates student's files &amp; answers against assignment rubric in 2–3 seconds.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isAiGrading}
                  onClick={() => handleTriggerAiGrade(gradingSubmission)}
                  className="inline-flex items-center justify-center space-x-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2 text-xs font-extrabold text-[#141416] hover:from-amber-400 hover:to-orange-400 transition-all shadow-lg disabled:opacity-50"
                >
                  <Sparkles className={`h-4 w-4 ${isAiGrading ? "animate-spin" : ""}`} />
                  <span>{isAiGrading ? "Analyzing Submission..." : "Auto-Correct with AI"}</span>
                </button>
              </div>

              {/* Live AI Grading Results Breakdown */}
              {aiGradingResult && (
                <div className="mt-3.5 pt-3.5 border-t border-amber-500/20 space-y-2.5 text-xs animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-white">Suggested Score:</span>
                      <span className="font-mono font-bold text-amber-300 text-sm">
                        {aiGradingResult.suggestedScore} / {aiGradingResult.maxScore}
                      </span>
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-500/30">
                        Grade {aiGradingResult.letterGrade}
                      </span>
                    </div>
                    <span className="text-[10px] text-emerald-400 font-mono flex items-center space-x-1">
                      <Check className="h-3 w-3" />
                      <span>Applied to inputs below</span>
                    </span>
                  </div>

                  <p className="text-slate-300 text-[11px] leading-relaxed italic bg-black/30 p-2.5 rounded-lg border border-white/5">
                    "{aiGradingResult.summary}"
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-2.5">
                      <span className="font-bold text-emerald-400 block mb-1">Key Strengths:</span>
                      <ul className="list-disc list-inside space-y-0.5 text-slate-300">
                        {aiGradingResult.strengths.slice(0, 3).map((st, i) => (
                          <li key={i}>{st}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg bg-rose-500/10 border border-rose-500/20 p-2.5">
                      <span className="font-bold text-rose-400 block mb-1">Areas for Improvement:</span>
                      <ul className="list-disc list-inside space-y-0.5 text-slate-300">
                        {aiGradingResult.weaknesses.slice(0, 3).map((wk, i) => (
                          <li key={i}>{wk}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Grading inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  Awarded Score (out of {gradingSubmission.maxScore || 100})
                </label>
                <input
                  type="number"
                  min={0}
                  max={gradingSubmission.maxScore || 100}
                  value={gradeScore}
                  onChange={(e) => setGradeScore(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2 text-xs font-bold text-[#EAEAE6] focus:border-[#EAEAE6] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">Feedback / Corrections</label>
                <textarea
                  rows={3}
                  value={gradeFeedback}
                  onChange={(e) => setGradeFeedback(e.target.value)}
                  placeholder="Provide constructive feedback for the student..."
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-2.5 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end space-x-3 pt-3 border-t border-[#2E2E34]">
              <button
                type="button"
                onClick={() => setGradingSubmission(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#A1A1AA] hover:text-white bg-[#141416] border border-[#2E2E34]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingGrade}
                onClick={handleSaveGrade}
                className="px-5 py-2 rounded-xl text-xs font-bold text-[#141416] bg-emerald-400 hover:bg-emerald-500 hover:text-white transition-all shadow-lg"
              >
                {savingGrade ? "Saving Grade..." : "Submit Grade & Feedback"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IN-APP SUBMISSION FILE VIEWER MODAL */}
      <SubmissionFileViewerModal
        isOpen={!!previewSubmission}
        onClose={() => setPreviewSubmission(null)}
        submission={previewSubmission}
        assignment={assignments.find(a => a.id === previewSubmission?.assignmentId)}
        onTriggerAiGrade={(sub) => {
          setPreviewSubmission(null);
          openGradingModal(sub);
          handleTriggerAiGrade(sub);
        }}
        isAiGrading={isAiGrading}
      />

      {/* BATCH AI AUTO-GRADING MODAL */}
      {isBatchAiModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md animate-in fade-in">
          <div className="flex flex-col w-full max-w-4xl max-h-[90vh] rounded-2xl border border-amber-500/40 bg-[#141416] shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-800 bg-[#1C1C1F]/90 px-6 py-4">
              <div className="flex items-center space-x-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/40">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                    <span>Batch AI Auto-Grading</span>
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-mono text-amber-300 border border-amber-500/40">
                      {batchAiList.length} Submissions Queued
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Study Engine AI evaluates each submission and prepares scores &amp; feedback for bulk approval.
                  </p>
                </div>
              </div>
              <button
                onClick={() => !batchAiInProgress && setIsBatchAiModalOpen(false)}
                disabled={batchAiInProgress}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-40"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* List */}
            <div className="flex-1 overflow-auto p-6 space-y-3">
              <div className="rounded-xl border border-slate-800 bg-[#141416] overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-slate-900/60 font-mono text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={batchAiList.length > 0 && batchAiList.every(b => b.selected)}
                          onChange={(e) => {
                            const val = e.target.checked;
                            setBatchAiList(prev => prev.map(p => ({ ...p, selected: val })));
                          }}
                          className="rounded border-slate-700 bg-slate-800 text-[#EAEAE6] focus:ring-0"
                        />
                      </th>
                      <th className="px-4 py-2.5">Student</th>
                      <th className="px-4 py-2.5">Submission Artifact</th>
                      <th className="px-4 py-2.5">AI Proposed Score</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {batchAiList.map((item, idx) => {
                      const sub = item.submission;
                      return (
                        <tr key={sub.id} className="hover:bg-slate-900/40 transition-colors">
                          <td className="px-4 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={(e) => {
                                const val = e.target.checked;
                                setBatchAiList(prev => prev.map((p, i) => i === idx ? { ...p, selected: val } : p));
                              }}
                              className="rounded border-slate-700 bg-slate-800 text-[#EAEAE6] focus:ring-0"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <span className="block font-bold text-white">{sub.studentName}</span>
                            <span className="block text-[10px] font-mono text-slate-500">
                              @{sub.studentUsername} • {sub.courseCode}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-mono text-xs text-[#EAEAE6]">
                              {sub.fileData ? sub.fileData.name : "Text Response"}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono font-bold">
                            {item.result ? (
                              <div className="flex items-center space-x-2">
                                <span className="text-amber-300">
                                  {item.result.suggestedScore} / {item.result.maxScore}
                                </span>
                                <span className="rounded bg-emerald-500/20 px-1.5 py-0.2 text-[10px] text-emerald-300 border border-emerald-500/30">
                                  Grade {item.result.letterGrade}
                                </span>
                              </div>
                            ) : item.isGrading ? (
                              <span className="text-[#EAEAE6] animate-pulse text-[11px]">Evaluating...</span>
                            ) : (
                              <span className="text-slate-500 text-[11px]">Pending AI</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {item.result ? (
                              <span className="inline-flex items-center space-x-1 text-emerald-400 text-xs font-semibold">
                                <Check className="h-3.5 w-3.5" />
                                <span>Ready to Apply</span>
                              </span>
                            ) : item.isGrading ? (
                              <span className="text-amber-400 animate-spin inline-block">⚡</span>
                            ) : (
                              <span className="text-slate-500 text-xs">Waiting</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-slate-800 bg-[#1C1C1F] px-6 py-4">
              <span className="text-xs text-slate-400 font-mono">
                {batchAiList.filter(b => b.result).length} of {batchAiList.length} graded
              </span>

              <div className="flex items-center space-x-3">
                <button
                  type="button"
                  onClick={() => setIsBatchAiModalOpen(false)}
                  disabled={batchAiInProgress || savingGrade}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Cancel
                </button>

                {batchAiList.some(b => !b.result) && (
                  <button
                    type="button"
                    disabled={batchAiInProgress}
                    onClick={handleRunBatchAi}
                    className="inline-flex items-center space-x-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2 text-xs font-extrabold text-[#141416] hover:from-amber-400 hover:to-orange-400 shadow-lg disabled:opacity-50"
                  >
                    <Sparkles className={`h-3.5 w-3.5 ${batchAiInProgress ? "animate-spin" : ""}`} />
                    <span>{batchAiInProgress ? "AI is Grading..." : "Run AI Auto-Grade"}</span>
                  </button>
                )}

                {batchAiList.some(b => b.result) && (
                  <button
                    type="button"
                    disabled={savingGrade || batchAiInProgress}
                    onClick={handleApplyBatchGrades}
                    className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-extrabold text-[#141416] hover:bg-emerald-400 shadow-lg disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{savingGrade ? "Saving Grades..." : "Approve & Release All Grades"}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW ASSIGNMENT MODAL (READ-ONLY PREVIEW OF THE ASSIGNMENT GIVEN) */}
      {viewingAssignment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
          onClick={() => setViewingAssignment(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[#2E2E34] bg-[#141416]/80 px-6 py-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span className="rounded-md bg-[#EAEAE6]/15 border border-[#EAEAE6]/30 px-2 py-0.5 font-bold text-[#EAEAE6]">
                    {viewingAssignment.courseCode || "General"}
                  </span>
                  {viewingAssignment.assignmentCode ? (
                    <button
                      type="button"
                      onClick={() => handleCopyAssignmentCode(viewingAssignment.id, viewingAssignment.assignmentCode!)}
                      className="inline-flex items-center space-x-1 rounded-md bg-indigo-500/20 border border-indigo-500/40 px-2 py-0.5 font-bold text-indigo-300 hover:bg-indigo-500 hover:text-white transition-all"
                    >
                      <Copy className="h-3 w-3" />
                      <span>{copiedCodeId === viewingAssignment.id ? "Copied ID!" : `ID: ${viewingAssignment.assignmentCode}`}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleGenerateAssignmentCode(viewingAssignment)}
                      className="inline-flex items-center space-x-1 rounded-md bg-slate-800 border border-slate-600 px-2 py-0.5 font-bold text-slate-300 hover:border-indigo-400 hover:text-indigo-300 transition-all"
                    >
                      <Link2 className="h-3 w-3" />
                      <span>Generate Assignment ID</span>
                    </button>
                  )}
                  <span className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-emerald-300 font-bold">
                    {viewingAssignment.totalPoints} Points
                  </span>
                  {viewingAssignment.status === "archived" ? (
                    <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-amber-300 font-bold">
                      Archived
                    </span>
                  ) : (
                    <span className="rounded-md bg-[#EAEAE6]/10 border border-[#EAEAE6]/30 px-2 py-0.5 text-[#EAEAE6]">
                      Published
                    </span>
                  )}
                  {viewingAssignment.submissionType === "group" && (
                    <span className="rounded-md bg-purple-500/15 border border-purple-500/30 px-2 py-0.5 text-purple-300 font-bold">
                      {viewingAssignment.targetGroupId && viewingAssignment.targetGroupId !== "all_groups"
                        ? `Group: ${courseGroups.find(g => g.id === viewingAssignment.targetGroupId)?.name || "Specific Team"}`
                        : "Group Project (All Groups)"}
                    </span>
                  )}
                </div>
                <h2 className="text-base sm:text-lg font-extrabold text-white break-words">
                  {viewingAssignment.title}
                </h2>
                {viewingAssignment.courseTitle && (
                  <p className="text-xs text-[#A1A1AA]">{viewingAssignment.courseTitle}</p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setViewingAssignment(null)}
                className="p-1.5 rounded-lg text-[#A1A1AA] hover:text-white hover:bg-[#2E2E34] transition-colors shrink-0"
                title="Close preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Metadata Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-b border-[#2E2E34] bg-[#141416] px-6 py-3 text-[11px] font-mono">
              <div>
                <span className="block text-[#71717A]">Target Class</span>
                <span className="text-white font-bold">
                  {viewingAssignment.level === "all" ? "All Levels" : viewingAssignment.level}
                </span>
              </div>
              <div>
                <span className="block text-[#71717A]">Trade / Program</span>
                <span className="text-white font-bold truncate block">
                  {viewingAssignment.tradeId === "all"
                    ? "All Trades"
                    : trades.find(t => t.id === viewingAssignment.tradeId)?.name || viewingAssignment.tradeId}
                </span>
              </div>
              <div>
                <span className="block text-[#71717A]">Due Date</span>
                <span className={`font-bold ${isAssignmentPastDue(viewingAssignment.dueDate) ? "text-rose-400" : "text-white"}`}>
                  {viewingAssignment.dueDate ? formatAssignmentDueDate(viewingAssignment.dueDate) : "No deadline"}
                </span>
              </div>
              <div>
                <span className="block text-[#71717A]">Allowed Formats</span>
                <span className="text-[#EAEAE6] font-bold">
                  {[
                    viewingAssignment.allowTextSubmission && "Text",
                    viewingAssignment.allowFileUpload && "File Upload"
                  ]
                    .filter(Boolean)
                    .join(" + ") || "Standard"}
                </span>
              </div>
            </div>

            {/* Scrollable Instructions Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {viewingAssignment.description && (
                <div className="rounded-xl border border-[#2E2E34] bg-[#141416] p-4">
                  <span className="block text-[10px] font-mono uppercase tracking-wider text-[#71717A] mb-1">
                    Summary / Overview
                  </span>
                  <p className="text-xs text-[#EAEAE6] leading-relaxed">
                    {viewingAssignment.description}
                  </p>
                </div>
              )}

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-wider text-[#EAEAE6] mb-2">
                  Instructions, Questions &amp; Tasks Given to Students
                </span>
                <div className="rounded-xl border border-[#2E2E34] bg-[#141416] p-5 prose prose-invert prose-sm max-w-none prose-headings:text-white prose-p:text-[#EAEAE6] prose-li:text-[#EAEAE6] prose-strong:text-white prose-code:text-[#EAEAE6] prose-pre:bg-[#141416] prose-pre:border prose-pre:border-[#2E2E34]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {viewingAssignment.instructionsMarkdown || viewingAssignment.description || "*No detailed instructions provided.*"}
                  </ReactMarkdown>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#71717A] pt-1">
                <span>
                  Created by: <strong className="text-[#A1A1AA]">{viewingAssignment.createdBy || "Instructor"}</strong>
                </span>
                <span>
                  Published: <strong className="text-[#A1A1AA]">{new Date(viewingAssignment.createdAt).toLocaleString()}</strong>
                </span>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2E2E34] bg-[#141416]/80 px-6 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingAssignment;
                    setViewingAssignment(null);
                    handleEdit(target);
                  }}
                  className="inline-flex items-center space-x-1.5 rounded-xl border border-[#2E2E34] bg-[#1C1C1F] px-3.5 py-2 text-xs font-bold text-white hover:border-[#EAEAE6] transition-all"
                >
                  <Edit3 className="h-3.5 w-3.5 text-[#EAEAE6]" />
                  <span>Edit Assignment</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = viewingAssignment;
                    setViewingAssignment(null);
                    handleViewSubmissions(target, "submissions");
                  }}
                  className="inline-flex items-center space-x-1.5 rounded-xl border border-[#EAEAE6]/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-[#EAEAE6] hover:bg-emerald-500 hover:text-[#141416] transition-all"
                >
                  <Award className="h-3.5 w-3.5" />
                  <span>View Submissions</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleArchive(viewingAssignment)}
                  className={`inline-flex items-center space-x-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-all ${
                    viewingAssignment.status === "archived"
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500 hover:text-[#141416]"
                      : "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500 hover:text-[#141416]"
                  }`}
                >
                  {viewingAssignment.status === "archived" ? (
                    <>
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      <span>Restore to Active</span>
                    </>
                  ) : (
                    <>
                      <Archive className="h-3.5 w-3.5" />
                      <span>Archive Assignment</span>
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setViewingAssignment(null)}
                className="rounded-xl bg-[#2E2E34] px-4 py-2 text-xs font-bold text-white hover:bg-[#3F3F46] transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW TEXT/MARKDOWN SUBMISSION MODAL (QUICK READ WITHOUT DOWNLOAD OR GRADING) */}
      {viewingSubmissionWork && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
          onClick={() => setViewingSubmissionWork(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#2E2E34] bg-[#141416]/80 px-6 py-4">
              <div>
                <span className="text-[10px] font-mono text-[#EAEAE6] uppercase tracking-wider">
                  {viewingSubmissionWork.courseCode || "General"} • Submitted Solution
                </span>
                <h3 className="text-base font-extrabold text-white mt-0.5">
                  {viewingSubmissionWork.submissionTitle || "Student Submission"}
                </h3>
                <p className="text-xs text-[#A1A1AA]">
                  By {viewingSubmissionWork.studentName} (@{viewingSubmissionWork.studentUsername}) • {new Date(viewingSubmissionWork.submittedAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingSubmissionWork(null)}
                className="p-1.5 rounded-lg text-[#A1A1AA] hover:text-white hover:bg-[#2E2E34]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              <div className="rounded-xl border border-[#2E2E34] bg-[#141416] p-5 prose prose-invert prose-sm max-w-none prose-headings:text-white prose-p:text-[#EAEAE6] prose-code:text-[#EAEAE6]">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {viewingSubmissionWork.contentMarkdown || "*No text content provided.*"}
                </ReactMarkdown>
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-[#2E2E34] bg-[#141416]/80 px-6 py-3.5">
              <button
                type="button"
                onClick={() => {
                  const target = viewingSubmissionWork;
                  setViewingSubmissionWork(null);
                  openGradingModal(target);
                }}
                className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-400 hover:text-[#141416] transition-all"
              >
                <Award className="h-3.5 w-3.5" />
                <span>Grade This Submission</span>
              </button>
              <button
                type="button"
                onClick={() => setViewingSubmissionWork(null)}
                className="rounded-xl bg-[#2E2E34] px-4 py-2 text-xs font-bold text-white hover:bg-[#3F3F46] transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: APPROVE STUDENT DEADLINE EXTENSION */}
      {extensionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between border-b border-[#2E2E34] pb-3">
              <div>
                <h3 className="text-base font-extrabold text-white flex items-center space-x-2">
                  <Clock className="h-4 w-4 text-[#EAEAE6]" />
                  <span>Approve Deadline Extension</span>
                </h3>
                <p className="text-xs text-[#A1A1AA] mt-1">
                  Allow <strong className="text-white">{extensionTarget.student.fullName}</strong> to upload or edit their submission for{" "}
                  <strong className="text-[#EAEAE6]">{extensionTarget.assignment.title}</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExtensionTarget(null)}
                className="rounded-lg p-1 text-[#A1A1AA] hover:text-white hover:bg-[#2E2E34]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveExtension} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  New Extended Due Date *
                </label>
                <input
                  type="date"
                  required
                  value={extensionDate}
                  onChange={(e) => setExtensionDate(e.target.value)}
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-2 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                />
                <p className="text-[10px] text-[#A1A1AA] mt-1">
                  Student can upload or edit their work until 11:59 PM on the selected date.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  Reason / Note (Optional)
                </label>
                <input
                  type="text"
                  value={extensionReason}
                  onChange={(e) => setExtensionReason(e.target.value)}
                  placeholder="e.g., Medical excuse, network outage, approved retake..."
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-2 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-[#2E2E34]">
                <button
                  type="button"
                  onClick={() => setExtensionTarget(null)}
                  className="rounded-xl border border-[#2E2E34] bg-[#141416] px-4 py-2 text-xs font-semibold text-[#A1A1AA] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingExtension || !extensionDate}
                  className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-400 hover:text-[#141416] transition-all disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{savingExtension ? "Approving..." : "Approve Extension"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
