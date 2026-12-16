import { Syllabus, Citation } from "@/types/syllabus";
import { Trade, UserProfile, AccountStatus, StudentLevel } from "@/types/auth";
import { StudentNotification, StudentProgressSummary } from "@/types/notification";
import { ActivityLog } from "@/types/activity";
import { StudentTopicTimeRecord } from "@/types/timeTracking";
import { StudentGroup, GroupMember, GroupEvaluation, MemberEvaluation } from "@/types/group";
import { Exam, ExamQuestion, ExamAttempt, QuestionGrade, LiveProctoringSession } from "@/types/exam";
import { DeveloperTip } from "@/types/tip";
import { StudentSuggestion, SuggestionStatus } from "@/types/suggestion";
import { BroadcastBulletin } from "@/types/bulletin";
import { CodingChallenge, ChallengeSubmission } from "@/types/challenge";
import { db, isFirebaseConfigured } from "./firebase";
import { 
  collection, 
  doc, 
  getDocs, 
  getDoc, 
  setDoc, 
  updateDoc,
  deleteDoc, 
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  deleteField
} from "firebase/firestore";
import { 
  removePendingOfflineSyllabus, 
  getPendingOfflineSyllabi
} from "./sync";
import { 
  getSystemRestrictions, 
  setSystemRestrictions, 
  subscribeToSystemRestrictions, 
  getLocalRestrictions 
} from "./restrictions";

const STORAGE_KEY = "syllabus_platform_syllabi_v1";
const PROGRESS_KEY = "syllabus_platform_progress_v1";
const TRADES_KEY = "syllabus_platform_trades_v1";
const USERS_KEY = "syllabus_platform_users_v1";
const ACTIVITIES_KEY = "syllabus_platform_activities_v1";

const MOCK_TRADE_IDS = new Set([
  "trade-sw-eng",
  "trade-networking",
  "trade-data-ai"
]);

/**
 * Sanitizes object by converting undefined values to null or deleting them,
 * preventing Firestore 'invalid data: undefined' rejection errors.
 */
/**
 * Sanitizes object by converting undefined values to null or deleting them,
 * preventing Firestore 'invalid data: undefined' rejection errors.
 */
export function sanitizeForFirestore(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj)) {
    return obj.filter((item) => item !== undefined).map(sanitizeForFirestore);
  }
  if (typeof obj === "object") {
    if (obj instanceof Date) {
      return obj.toISOString();
    }
    const clean: any = {};
    for (const key of Object.keys(obj)) {
      const val = obj[key];
      if (val !== undefined && typeof val !== "function") {
        clean[key] = sanitizeForFirestore(val);
      }
    }
    return clean;
  }
  return obj;
}

// Helper to check if a syllabus is obsolete mock/demo data
function isDemoOrMockSyllabus(s: Syllabus): boolean {
  if (!s) return true;
  const id = (s.id || "").toLowerCase();
  const code = (s.courseCode || "").toLowerCase();
  const title = (s.title || "").toLowerCase();

  if (
    id.includes("demo-") ||
    id === "cs100" ||
    id === "cs101" ||
    id === "cs102" ||
    code === "cs100" ||
    code === "cs101" ||
    code === "cs102" ||
    title.includes("fundamentals of computer systems") ||
    title.includes("modern full-stack web development") ||
    title.includes("advanced distributed systems & llm")
  ) {
    return true;
  }
  return false;
}

const SINGLE_SYLLABUS_PREFIX = "syllabus_single_v2_";

/**
 * Frees up localStorage if QuotaExceededError is encountered.
 * Aggressively purges bloated caches and preserves only critical session tokens.
 */
export function cleanupLocalStorageQuota(): void {
  if (typeof window === "undefined") return;
  try {
    const preservedKeys = new Set([
      "syllabus_platform_current_user_v1",
      "syllabus_platform_admin_session_v1",
      "syllabus_admin_session_v1",
      "syllabus_auth_session_v1",
      "syllabus_admin_presence_sound",
      "syllabus_platform_users_v1",
      "syllabus_platform_exams_v1",
      "syllabus_platform_exam_attempts_v1",
      "syllabus_platform_activities_v1"
    ]);

    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (preservedKeys.has(k)) continue;
      if (k.startsWith("firebase:authUser")) continue;

      // Purge all firestore internal tokens, old offline queues, and old dumps
      if (
        k.startsWith("firestore_") ||
        k.startsWith("firebase:") ||
        k.startsWith("syllabus_offline_queue_") ||
        k === "syllabus_platform_syllabi_v1" ||
        k.startsWith("syllabus_single_")
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (e) {
    // Ignore cleanup errors
  }
}

/**
 * Creates a lightweight summary of a syllabus for the catalog/admin list
 * to prevent exceeding browser localStorage 5MB quota.
 */
function getSyllabusSummary(s: Syllabus): Syllabus {
  return {
    ...s,
    learningOutcomes: (s.learningOutcomes || []).map((lo) => ({
      id: lo.id,
      code: lo.code,
      order: lo.order,
      title: lo.title,
      description: lo.description,
      indicativeContents: (lo.indicativeContents || []).map((ic) => ({
        id: ic.id,
        code: ic.code,
        order: ic.order,
        title: ic.title,
        topics: (ic.topics || []).map((top) => ({
          id: top.id,
          order: top.order,
          title: top.title,
          subtopics: (top.subtopics || []).map((sub) => ({
            id: sub.id,
            order: sub.order,
            title: sub.title,
            contentMarkdown: "", // Truncate content in summary to save localStorage quota
          }))
        }))
      }))
    }))
  };
}

// Helper to load local storage syllabi
export function getLocalSyllabi(): Syllabus[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];

    // Scrub any legacy mock/demo syllabi from past sessions
    const cleaned = parsed.filter((s) => !isDemoOrMockSyllabus(s));
    return cleaned;
  } catch (e) {
    console.error("Error reading local syllabi store:", e);
    return [];
  }
}

// Helper to save local storage syllabi safely without throwing QuotaExceededError
function saveLocalSyllabi(list: Syllabus[]) {
  if (typeof window === "undefined") return;
  try {
    const summaryList = list.map((s) => getSyllabusSummary(s));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(summaryList));
  } catch (e) {
    console.warn("Storage quota warning on saveLocalSyllabi, cleaning up quota...", e);
    try {
      cleanupLocalStorageQuota();
      const minimalList = list.map((s) => ({
        id: s.id,
        title: s.title || "Untitled Course",
        courseCode: s.courseCode || "",
        department: s.department || "",
        instructor: s.instructor || "",
        description: s.description || "",
        status: s.status || "draft",
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        tradeId: s.tradeId,
        level: s.level,
        learningOutcomes: []
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(minimalList));
    } catch (e2) {
      console.error("Error saving minimal local syllabi store:", e2);
    }
  }
}

export function getSingleLocalSyllabus(id: string): Syllabus | null {
  if (typeof window === "undefined" || !id) return null;
  const key = `${SINGLE_SYLLABUS_PREFIX}${id}`;
  // 1. Check sessionStorage first (per-tab buffer, never hits localStorage quota)
  try {
    const sessRaw = sessionStorage.getItem(key);
    if (sessRaw) {
      const parsed = JSON.parse(sessRaw);
      if (parsed && parsed.id === id) return parsed;
    }
  } catch (e) {
    // Ignore
  }

  // 2. Check localStorage
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.id === id) return parsed;
    }
  } catch (e) {
    // Ignore
  }
  return null;
}

export function saveSingleLocalSyllabus(syllabus: Syllabus): void {
  if (typeof window === "undefined" || !syllabus || !syllabus.id) return;
  const key = `${SINGLE_SYLLABUS_PREFIX}${syllabus.id}`;
  const serialized = JSON.stringify(syllabus);

  // 1. Always save in sessionStorage (failsafe against localStorage quota exhaustion)
  try {
    sessionStorage.setItem(key, serialized);
  } catch (sessErr) {
    // Ignore session storage errors
  }

  // 2. Save in localStorage with auto-cleanup
  try {
    localStorage.setItem(key, serialized);
  } catch (quotaErr) {
    try {
      cleanupLocalStorageQuota();
      localStorage.setItem(key, serialized);
    } catch (e) {
      console.warn("Could not cache single syllabus to localStorage even after cleanup:", e);
    }
  }

  // Online-Always mode: skip disk IndexedDB writes on hot path
}

export function removeSingleLocalSyllabus(id: string): void {
  if (typeof window === "undefined" || !id) return;
  try {
    localStorage.removeItem(`${SINGLE_SYLLABUS_PREFIX}${id}`);
  } catch (e) {
    // Ignore
  }
}

export async function getSingleLocalSyllabusAsync(id: string): Promise<Syllabus | null> {
  return getSingleLocalSyllabus(id);
}

// Build fast lookup citations map across the 5 levels
export function buildCitationsDictionary(syllabus: Syllabus): Record<string, Citation> {
  const dictionary: Record<string, Citation> = { ...(syllabus.citationsDictionary || {}) };

  syllabus.learningOutcomes?.forEach((lo) => {
    lo.indicativeContents?.forEach((ic) => {
      ic.topics?.forEach((top) => {
        top.subtopics?.forEach((sub) => {
          sub.citations?.forEach((cit) => {
            if (cit && cit.term && cit.term.trim()) {
              const lower = cit.term.trim().toLowerCase();
              if (!dictionary[lower]) {
                dictionary[lower] = cit;
              }
            }
          });
        });
      });
    });
  });

  return dictionary;
}

export async function getAllSyllabi(): Promise<Syllabus[]> {
  const mergedMap = new Map<string, Syllabus>();

  const localList = getLocalSyllabi();
  const pendingList = getPendingOfflineSyllabi();
  const localCandidates = [...localList, ...pendingList];

  // Prime map with local candidates immediately so UI displays instantly without lag
  localCandidates.forEach((localSyl) => {
    if (!localSyl || !localSyl.id || isDemoOrMockSyllabus(localSyl)) return;
    mergedMap.set(localSyl.id, localSyl);
  });

  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "syllabi"));
      const fetchPromise = getDocs(q);
      // Online-Always: prioritize fresh Firestore response with a generous 8s network timeout
      const timeoutMs = 8000;
      const timeoutPromise = new Promise<null>((resolve) => 
        setTimeout(() => resolve(null), timeoutMs)
      );
      const snapshot = await Promise.race([fetchPromise, timeoutPromise]);
      if (snapshot && 'forEach' in snapshot) {
        const firestoreDb = db;
        const firestoreList: Syllabus[] = [];
        const staleMockSyllabusIds: string[] = [];
        snapshot.forEach((docSnap) => {
          const val = { id: docSnap.id, ...docSnap.data() } as Syllabus;
          if (isDemoOrMockSyllabus(val)) {
            staleMockSyllabusIds.push(docSnap.id);
            return;
          }
          firestoreList.push(val);
          const existing = mergedMap.get(docSnap.id);
          if (!existing) {
            mergedMap.set(docSnap.id, val);
          } else {
            const firestoreTime = new Date(val.updatedAt || 0).getTime();
            const existingTime = new Date(existing.updatedAt || 0).getTime();
            if (firestoreTime >= existingTime) {
              mergedMap.set(docSnap.id, val);
            }
          }
        });
        if (staleMockSyllabusIds.length > 0) {
          Promise.allSettled(
            staleMockSyllabusIds.map((docId) => deleteDoc(doc(firestoreDb, "syllabi", docId)))
          ).catch(() => {});
        }
        // Cache refreshed list locally
        if (firestoreList.length > 0) {
          saveLocalSyllabi(Array.from(mergedMap.values()));
        }
      } else if (localCandidates.length > 0) {
        // Fire-and-forget background sync if timeout was hit
        fetchPromise.then((snap) => {
          if (snap && 'forEach' in snap) {
            const bgList: Syllabus[] = [];
            snap.forEach((docSnap) => {
              const val = { id: docSnap.id, ...docSnap.data() } as Syllabus;
              if (!isDemoOrMockSyllabus(val)) {
                bgList.push(val);
                mergedMap.set(docSnap.id, val);
              }
            });
            if (bgList.length > 0) {
              saveLocalSyllabi(Array.from(mergedMap.values()));
            }
          }
        }).catch(() => {});
      }
    } catch (err) {
      console.warn("Firestore fetch error, using cached store:", err);
    }
  }

  const items = Array.from(mergedMap.values());
  return items;
}

/**
 * Partitions subtopic contentMarkdown into subcollection chunks if the syllabus
 * exceeds Firestore's 1MB single-document limit.
 */
export function partitionContentIntoChunks(syllabus: Syllabus): {
  skeletonSyllabus: Syllabus;
  chunks: Record<string, string>[];
} {
  const contentMap: Record<string, string> = {};

  const skeleton: Syllabus = {
    ...syllabus,
    _isChunked: true,
    learningOutcomes: (syllabus.learningOutcomes || []).map((lo) => ({
      ...lo,
      indicativeContents: (lo.indicativeContents || []).map((ic) => ({
        ...ic,
        topics: (ic.topics || []).map((top) => ({
          ...top,
          subtopics: (top.subtopics || []).map((sub) => {
            if (sub && sub.id) {
              contentMap[sub.id] = sub.contentMarkdown || "";
            }
            return {
              ...sub,
              contentMarkdown: "" // emptied to keep root document lightweight (<50 KB)
            };
          })
        }))
      }))
    }))
  };

  const chunks: Record<string, string>[] = [];
  let currentChunk: Record<string, string> = {};
  let currentSize = 0;

  for (const [subId, markdown] of Object.entries(contentMap)) {
    const itemSize = subId.length + (markdown ? markdown.length : 0) + 16;
    if (currentSize + itemSize > 350000 && Object.keys(currentChunk).length > 0) {
      chunks.push(currentChunk);
      currentChunk = {};
      currentSize = 0;
    }
    currentChunk[subId] = markdown;
    currentSize += itemSize;
  }
  if (Object.keys(currentChunk).length > 0) {
    chunks.push(currentChunk);
  }

  skeleton._chunkCount = chunks.length;
  return { skeletonSyllabus: skeleton, chunks };
}

/**
 * Reassembles a chunked syllabus by populating each subtopic's contentMarkdown
 * from fetched subcollection chunks.
 */
export function reassembleChunkedSyllabus(
  skeleton: Syllabus,
  chunkDocs: { index?: number; contents?: Record<string, string> }[]
): Syllabus {
  const fullContentMap: Record<string, string> = {};
  const sorted = [...chunkDocs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  for (const c of sorted) {
    if (c.contents && typeof c.contents === "object") {
      Object.assign(fullContentMap, c.contents);
    }
  }

  return {
    ...skeleton,
    learningOutcomes: (skeleton.learningOutcomes || []).map((lo) => ({
      ...lo,
      indicativeContents: (lo.indicativeContents || []).map((ic) => ({
        ...ic,
        topics: (ic.topics || []).map((top) => ({
          ...top,
          subtopics: (top.subtopics || []).map((sub) => ({
            ...sub,
            contentMarkdown: fullContentMap[sub.id] !== undefined ? fullContentMap[sub.id] : (sub.contentMarkdown || "")
          }))
        }))
      }))
    }))
  };
}

export async function getSyllabusById(id: string): Promise<Syllabus | null> {
  if (!id) return null;

  // 1. Check dedicated single syllabus cache first (has full content markdown)
  const singleDoc = getSingleLocalSyllabus(id);
  const localList = getLocalSyllabi();
  const localDoc = singleDoc || localList.find((s) => s.id === id) || null;
  const pendingList = getPendingOfflineSyllabi();
  const pendingDoc = pendingList.find((s) => s.id === id) || null;

  let firestoreDoc: Syllabus | null = null;
  if (isFirebaseConfigured && db) {
    try {
      const docRef = doc(db, "syllabi", id);
      // If we already have a complete local version with content, allow 900ms max.
      // Firestore's IndexedDB responds in <20ms; if on slow Wi-Fi, return local immediately and update in background.
      const hasFullContent = Boolean(
        localDoc &&
        localDoc.learningOutcomes &&
        localDoc.learningOutcomes.length > 0 &&
        localDoc.learningOutcomes[0]?.indicativeContents?.[0]?.topics?.[0]?.subtopics?.[0]?.contentMarkdown
      );
      // Online-Always: always wait up to 8s for fresh Firestore document (no 900ms short-circuit)
      const timeoutMs = 8000;
      const fetchPromise = getDoc(docRef);
      const timeoutPromise = new Promise<null>((resolve) => 
        setTimeout(() => resolve(null), timeoutMs)
      );
      const docSnap = await Promise.race([fetchPromise, timeoutPromise]);
      if (docSnap && 'exists' in docSnap && docSnap.exists()) {
        const rawData = { id: docSnap.id, ...docSnap.data() } as Syllabus;
        if (rawData._isChunked) {
          try {
            const chunksSnap = await getDocs(collection(db, "syllabi", id, "chunks"));
            const chunkList: { index?: number; contents?: Record<string, string> }[] = [];
            chunksSnap.forEach((cSnap) => {
              chunkList.push(cSnap.data() as any);
            });
            firestoreDoc = reassembleChunkedSyllabus(rawData, chunkList);
          } catch (chunkErr) {
            console.warn("Could not fetch syllabus content chunks:", chunkErr);
            firestoreDoc = rawData;
          }
        } else {
          firestoreDoc = rawData;
        }
        saveSingleLocalSyllabus(firestoreDoc);
      } else if (hasFullContent) {
        // Asynchronous background update if initial window timed out
        fetchPromise.then(async (snap) => {
          if (snap && snap.exists() && db) {
            const rawData = { id: snap.id, ...snap.data() } as Syllabus;
            let completeDoc = rawData;
            if (rawData._isChunked) {
              try {
                const chunksSnap = await getDocs(collection(db, "syllabi", id, "chunks"));
                const chunkList: { index?: number; contents?: Record<string, string> }[] = [];
                chunksSnap.forEach((cSnap) => chunkList.push(cSnap.data() as any));
                completeDoc = reassembleChunkedSyllabus(rawData, chunkList);
              } catch (e) {}
            }
            saveSingleLocalSyllabus(completeDoc);
          }
        }).catch(() => {});
      }
    } catch (err) {
      console.warn("Firestore doc fetch error:", err);
    }
  }

  // Resolve freshest version between cloud, local cache, and pending offline edits
  let freshest: Syllabus | null = firestoreDoc;

  if (localDoc) {
    if (!freshest) {
      freshest = localDoc;
    } else {
      const freshestTime = new Date(freshest.updatedAt || 0).getTime();
      const localTime = new Date(localDoc.updatedAt || 0).getTime();
      if (localTime >= freshestTime) {
        freshest = localDoc;
      }
    }
  }

  if (pendingDoc) {
    if (!freshest) {
      freshest = pendingDoc;
    } else {
      const freshestTime = new Date(freshest.updatedAt || 0).getTime();
      const pendingTime = new Date(pendingDoc.updatedAt || 0).getTime();
      if (pendingTime >= freshestTime) {
        freshest = pendingDoc;
      }
    }
  }

  if (freshest) {
    freshest.citationsDictionary = buildCitationsDictionary(freshest);
  }
  return freshest;
}

export async function saveSyllabus(syllabus: Syllabus): Promise<Syllabus> {
  const updated: Syllabus = {
    ...syllabus,
    updatedAt: new Date().toISOString(),
    citationsDictionary: buildCitationsDictionary(syllabus),
  };

  const sanitized = sanitizeForFirestore(updated);

  let firestoreSaved = false;
  let firestoreError: any = null;

  // 1. Always save full syllabus in dedicated local cache immediately
  saveSingleLocalSyllabus(updated);

  // 2. Update summary list in local storage
  try {
    const list = getLocalSyllabi();
    const index = list.findIndex((s) => s.id === updated.id);
    if (index >= 0) {
      list[index] = updated;
    } else {
      list.unshift(updated);
    }
    saveLocalSyllabi(list);
  } catch (localErr) {
    console.warn("Local storage cache save warning:", localErr);
  }

  // 3. Persist to Firestore if online
  if (isFirebaseConfigured && db && (typeof navigator === "undefined" || navigator.onLine)) {
    try {
      const serialized = JSON.stringify(sanitized);
      const isLarge = serialized.length > 600000;

      if (isLarge) {
        const { skeletonSyllabus, chunks } = partitionContentIntoChunks(updated);
        const cleanSkeleton = sanitizeForFirestore(skeletonSyllabus);

        // 1. Write root skeleton document
        const setRootPromise = setDoc(doc(db, "syllabi", updated.id), cleanSkeleton);
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error("Database write took longer than expected")), 20000)
        );
        await Promise.race([setRootPromise, timeoutPromise]);

        // 2. Write all content chunks to subcollection
        for (let i = 0; i < chunks.length; i++) {
          await setDoc(doc(db, "syllabi", updated.id, "chunks", `chunk_${i}`), {
            index: i,
            contents: sanitizeForFirestore(chunks[i])
          });
        }
      } else {
        const cleanDoc = { ...sanitized, _isChunked: false, _chunkCount: 0 };
        const setPromise = setDoc(doc(db, "syllabi", updated.id), cleanDoc);
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error("Database write took longer than expected")), 15000)
        );
        await Promise.race([setPromise, timeoutPromise]);
      }

      firestoreSaved = true;
      removePendingOfflineSyllabus(updated.id);
    } catch (err: any) {
      console.error("Firestore write failed:", err);
      firestoreError = err;
      throw new Error(`Failed to save syllabus to cloud database: ${err?.message || err}`);
    }
  } else {
    throw new Error("Cloud database is not configured or unavailable.");
  }

  return updated;
}

export async function deleteSyllabus(id: string): Promise<boolean> {
  const localList = getLocalSyllabi();
  const existing = localList.find((s) => s.id === id);

  if (isFirebaseConfigured && db) {
    try {
      try {
        const chunksSnap = await getDocs(collection(db, "syllabi", id, "chunks"));
        for (const cDoc of chunksSnap.docs) {
          await deleteDoc(doc(db, "syllabi", id, "chunks", cDoc.id));
        }
      } catch (chunkErr) {
        // Ignore if no chunks
      }
      await deleteDoc(doc(db, "syllabi", id));
    } catch (err) {
      console.warn("Firestore delete error:", err);
    }
  }

  removeSingleLocalSyllabus(id);
  removePendingOfflineSyllabus(id);
  const list = localList.filter((s) => s.id !== id);
  saveLocalSyllabi(list);

  if (existing) {
    try {
      await logActivity({
        userId: "admin",
        userName: "Josef Marie",
        userEmail: "admin@platform.local",
        action: "DELETE_SYLLABUS",
        details: `Permanently deleted syllabus "${existing.title}" (${existing.courseCode || "N/A"})`,
      });
    } catch (e) {
      // Ignore activity log failure
    }
  }

  return true;
}

const CURRENT_USER_KEY = "syllabus_platform_current_user_v1";

export function getLocalCurrentUser(): UserProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(CURRENT_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function saveLocalCurrentUser(user: UserProfile | null) {
  if (typeof window === "undefined") return;
  if (!user) {
    localStorage.removeItem(CURRENT_USER_KEY);
  } else {
    localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
  }
}

function isUserExcluded(u: UserProfile): boolean {
  if (!u) return true;
  if (u.uid?.startsWith("demo-") || u.fullName === "Alson Johns" || u.fullName === "Angel Vanca" || u.status === 'deleted') {
    return true;
  }
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem("deleted_student_uids_cache");
      if (raw) {
        const blacklist: string[] = JSON.parse(raw);
        if (blacklist.includes(u.uid)) return true;
      }
    } catch {}
  }
  return false;
}

export function getLocalUserProfiles(): UserProfile[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem(USERS_KEY);
    const list: UserProfile[] = saved ? JSON.parse(saved) : [];
    return list.filter(u => !isUserExcluded(u));
  } catch (e) {
    return [];
  }
}

export function subscribeToAllUserProfiles(
  callback: (users: UserProfile[]) => void
): () => void {
  // 1. Immediately emit local cached profiles (0ms)
  const localList = getLocalUserProfiles();
  if (localList.length > 0) {
    callback(localList);
  }

  let unsubFirestore: (() => void) | null = null;
  if (isFirebaseConfigured && db) {
    try {
      unsubFirestore = onSnapshot(
        collection(db, "users"),
        (snap) => {
          const items: UserProfile[] = [];
          snap.forEach((docSnap) => {
            items.push({ uid: docSnap.id, ...docSnap.data() } as UserProfile);
          });
          const filtered = items.filter(u => !isUserExcluded(u));
          if (filtered.length > 0 && typeof window !== "undefined") {
            try {
              localStorage.setItem(USERS_KEY, JSON.stringify(filtered));
            } catch (e) {}
          }
          callback(filtered);
        },
        (err) => {
          console.warn("Firestore subscribeToAllUserProfiles error:", err);
        }
      );
    } catch (e) {
      console.warn("Failed to attach subscribeToAllUserProfiles onSnapshot:", e);
    }
  }

  return () => {
    if (unsubFirestore) unsubFirestore();
  };
}

export async function getAllUserProfiles(): Promise<UserProfile[]> {
  purgeStaleMockDataOnce();
  const local = getLocalUserProfiles();

  if (isFirebaseConfigured && db) {
    try {
      const fetchPromise = getDocs(collection(db, "users"));
      // Fast race: if we already have local profiles, allow 1500ms max. IndexedDB returns in <20ms.
      // If empty, allow 12000ms.
      const timeoutMs = local.length > 0 ? 1500 : 12000;
      const timeoutPromise = new Promise<null>((resolve) => 
        setTimeout(() => resolve(null), timeoutMs)
      );
      const snapshot = await Promise.race([fetchPromise, timeoutPromise]);
      if (snapshot && 'forEach' in snapshot) {
        const firestoreDb = db;
        const items: UserProfile[] = [];
        const staleMockUserIds: string[] = [];
        snapshot.forEach((docSnap) => {
          const userObj = { uid: docSnap.id, ...docSnap.data() } as UserProfile;
          if (isUserExcluded(userObj)) {
            staleMockUserIds.push(docSnap.id);
          } else {
            items.push(userObj);
          }
        });
        if (staleMockUserIds.length > 0) {
          Promise.allSettled(
            staleMockUserIds.map((docId) => deleteDoc(doc(firestoreDb, "users", docId)))
          ).catch(() => {});
        }
        if (items.length > 0) {
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(USERS_KEY, JSON.stringify(items));
            } catch (e) {}
          }
          return items;
        }
      } else if (local.length > 0) {
        // Fire-and-forget background sync if initial timeout was hit
        fetchPromise.then((snap) => {
          if (snap && 'forEach' in snap) {
            const items: UserProfile[] = [];
            snap.forEach((docSnap) => {
              items.push({ uid: docSnap.id, ...docSnap.data() } as UserProfile);
            });
            const filtered = items.filter(u => !isUserExcluded(u));
            if (filtered.length > 0 && typeof window !== "undefined") {
              try {
                localStorage.setItem(USERS_KEY, JSON.stringify(filtered));
              } catch (e) {}
            }
          }
        }).catch(() => {});
      }
    } catch (err) {
      console.warn("Firestore fetch users error:", err);
    }
  }

  return local;
}

export async function saveUserProfile(profile: UserProfile): Promise<void> {
  const sanitized = sanitizeForFirestore(profile);
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "users", profile.uid), sanitized);
    } catch (err) {
      console.warn("Firestore save user error:", err);
    }
  }

  if (typeof window === "undefined") return;
  try {
    const saved = localStorage.getItem(USERS_KEY);
    const users: UserProfile[] = saved ? JSON.parse(saved) : [];
    const idx = users.findIndex((u) => u.uid === profile.uid);
    if (idx >= 0) {
      users[idx] = profile;
    } else {
      users.push(profile);
    }
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch (e) {
    console.error("Error saving user profile locally:", e);
  }
}

export async function updateUserStatus(uid: string, status: AccountStatus): Promise<void> {
  const updatePayload: any = { status };
  if (status === 'approved') {
    updatePayload.unfocusedCount = 0;
    updatePayload.suspensionReason = "";
  }

  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "users", uid), updatePayload, { merge: true });
      if (status === 'approved') {
        await setDoc(doc(db, "presence", uid), { unfocusedCount: 0 }, { merge: true });
      }
    } catch (err) {
      console.warn("Firestore update status error:", err);
    }
  }

  if (typeof window === "undefined") return;
  try {
    const saved = localStorage.getItem(USERS_KEY);
    if (saved) {
      const users: UserProfile[] = JSON.parse(saved);
      const idx = users.findIndex((u) => u.uid === uid);
      if (idx >= 0) {
        users[idx].status = status;
        if (status === 'approved') {
          users[idx].unfocusedCount = 0;
          users[idx].suspensionReason = "";
        }
        localStorage.setItem(USERS_KEY, JSON.stringify(users));
      }
    }

    const current = getLocalCurrentUser();
    if (current && current.uid === uid) {
      current.status = status;
      if (status === 'approved') {
        current.unfocusedCount = 0;
        current.suspensionReason = "";
      }
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(current));
    }
    window.dispatchEvent(new CustomEvent("syllabus_presence_updated"));
    window.dispatchEvent(new CustomEvent("syllabus_user_profile_updated", { detail: { uid, status, unfocusedCount: status === 'approved' ? 0 : undefined } }));
  } catch (e) {
    console.error("Error updating user status locally:", e);
  }
}

export async function clearStudentPasswordReset(uid: string): Promise<void> {
  const all = await getAllUserProfiles();
  const target = all.find(u => u.uid === uid);
  if (target) {
    target.resetRequested = false;
    target.recoveryCode = undefined;
    target.recoveryCodeExpiresAt = undefined;
    target.resetRequestedAt = undefined;
    await saveUserProfile(target);
  }
}

export async function generateTeacherStudentResetCode(uid: string): Promise<string> {
  const code = Math.floor(100000 + Math.random() * 900000).toString();
  const all = await getAllUserProfiles();
  const target = all.find(u => u.uid === uid);
  if (target) {
    target.recoveryCode = code;
    target.recoveryCodeExpiresAt = Date.now() + 60 * 60 * 1000; // 1 hour
    target.resetRequested = true;
    target.resetRequestedAt = new Date().toISOString();
    await saveUserProfile(target);
  }
  return code;
}

/**
 * Records a student side-window / unfocused incident (strike).
 * If strikes reach 10, the student's account is automatically set to 'rejected' (suspended),
 * requiring the teacher to re-approve them in the admin portal before they can study again.
 */
export async function recordStudentUnfocusedIncident(userId: string): Promise<{ unfocusedCount: number; suspended: boolean }> {
  // 0. If instructor has disabled restrictions (e.g. for group work), do NOT record strikes
  const restrictions = await getSystemRestrictions();
  if (restrictions.restrictionsDisabled) {
    return { unfocusedCount: 0, suspended: false };
  }

  let count = 0;
  let user: UserProfile | null = null;

  // 1. Fetch latest authoritative user doc from Firestore if available
  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDoc(doc(db, "users", userId));
      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        user = { ...data, uid: data.uid || snap.id };
        count = typeof data.unfocusedCount === 'number' ? data.unfocusedCount : 0;

        // If the account is already suspended/rejected, lock at 10 and do NOT keep incrementing to 11, 12, 14...
        if (data.status === 'rejected') {
          return { unfocusedCount: Math.min(count || 10, 10), suspended: true };
        }
        // If the account is pending approval, do NOT increment strikes
        if (data.status === 'pending_approval') {
          return { unfocusedCount: 0, suspended: false };
        }
      }
    } catch (e) {}
  }

  // 2. Check local storage if Firestore wasn't queried or user wasn't found
  if (!user && typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(USERS_KEY);
      if (saved) {
        const users: UserProfile[] = JSON.parse(saved);
        user = users.find(u => u.uid === userId) || null;
        if (user) {
          count = user.unfocusedCount || 0;
          if (user.status === 'rejected') {
            return { unfocusedCount: Math.min(count || 10, 10), suspended: true };
          }
          if (user.status === 'pending_approval') {
            return { unfocusedCount: 0, suspended: false };
          }
        }
      }
    } catch (e) {}
  }

  // Also check if current local session is already suspended or pending approval
  if (typeof window !== "undefined") {
    const current = getLocalCurrentUser();
    if (current && current.uid === userId) {
      if (current.status === 'rejected') {
        return { unfocusedCount: Math.min(current.unfocusedCount || 10, 10), suspended: true };
      }
      if (current.status === 'pending_approval') {
        return { unfocusedCount: 0, suspended: false };
      }
    }
  }

  const newCount = count + 1;
  const suspended = newCount >= 10;
  const suspensionReason = suspended ? "Account suspended: Exceeded 10 side-window / focus violations." : "";

  // 3. Persist to Firestore
  if (isFirebaseConfigured && db) {
    try {
      const updateData: any = { unfocusedCount: newCount };
      if (suspended) {
        updateData.status = 'rejected';
        updateData.suspensionReason = suspensionReason;
      }
      await updateDoc(doc(db, "users", userId), updateData);
      // Mirror strike count to presence doc so admin sees it in real time
      await setDoc(doc(db, "presence", userId), { unfocusedCount: newCount }, { merge: true });
    } catch (e) {
      console.warn("Firestore recordStudentUnfocusedIncident error:", e);
    }
  }

  // 4. Persist to localStorage
  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(USERS_KEY);
      if (saved) {
        const users: UserProfile[] = JSON.parse(saved);
        const idx = users.findIndex(u => u.uid === userId);
        if (idx >= 0) {
          users[idx].unfocusedCount = newCount;
          if (suspended) {
            users[idx].status = 'rejected';
            users[idx].suspensionReason = suspensionReason;
          }
          localStorage.setItem(USERS_KEY, JSON.stringify(users));
        }
      }

      // If current session is this student, update session and fire suspension event
      const current = getLocalCurrentUser();
      if (current && current.uid === userId) {
        current.unfocusedCount = newCount;
        if (suspended) {
          current.status = 'rejected';
          current.suspensionReason = suspensionReason;
        }
        localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(current));
        if (suspended) {
          window.dispatchEvent(new CustomEvent("syllabus_student_suspended", { 
            detail: { userId, count: newCount, reason: suspensionReason } 
          }));
        }
      }

      window.dispatchEvent(new CustomEvent("syllabus_presence_updated"));
      window.dispatchEvent(new CustomEvent("syllabus_user_profile_updated", { detail: { uid: userId, unfocusedCount: newCount, status: suspended ? 'rejected' : undefined } }));
    } catch (e) {
      console.error("Localstorage recordStudentUnfocusedIncident error:", e);
    }
  }

  // 5. Log security incident for suspension or major strike milestones (3, 5, 8, 10)
  if (user && (suspended || newCount === 3 || newCount === 5 || newCount === 8)) {
    logActivity({
      userId: user.uid,
      userName: user.fullName,
      userEmail: user.email || `${user.username} (No Email)`,
      userLevel: user.level,
      action: "STUDENT_SUSPENDED_FOCUS",
      details: suspended
        ? `Account auto-suspended: Student ${user.fullName} reached ${newCount}/10 side-window/unfocused violations. Requires teacher approval.`
        : `Security focus warning: Student ${user.fullName} reached focus strike ${newCount}/10 (side-window/tab switch detected).`,
    }).catch(() => {});
  }

  return { unfocusedCount: newCount, suspended };
}

/**
 * Automatically suspends and locks down a student who remained continuously in a side window
 * or unfocused application for >= 3 minutes (180 seconds).
 */
export async function suspendStudentForUnfocusedTimeout(userId: string): Promise<boolean> {
  // 0. If instructor has disabled restrictions (e.g. for group work), do NOT suspend
  const restrictions = await getSystemRestrictions();
  if (restrictions.restrictionsDisabled) {
    return false;
  }

  const suspensionReason = "Account suspended: Exceeded 3 minutes continuously in a side window / unfocused application without learning focus.";
  let user: UserProfile | null = null;

  // 1. Fetch user doc to get details for audit log
  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDoc(doc(db, "users", userId));
      if (snap.exists()) {
        user = snap.data() as UserProfile;
      }
    } catch (e) {}
  }

  if (!user && typeof window !== "undefined") {
    user = getLocalCurrentUser();
  }

  // 2. Persist to Firestore
  if (isFirebaseConfigured && db) {
    try {
      await updateDoc(doc(db, "users", userId), {
        status: "rejected",
        suspensionReason,
      });
      await setDoc(doc(db, "presence", userId), { 
        state: "tab_unfocused",
        unfocusedDurationSeconds: 180 
      }, { merge: true });
    } catch (e) {
      console.warn("Firestore suspendStudentForUnfocusedTimeout error:", e);
    }
  }

  // 3. Persist to localStorage and notify active UI
  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(USERS_KEY);
      if (saved) {
        const users: UserProfile[] = JSON.parse(saved);
        const idx = users.findIndex((u) => u.uid === userId);
        if (idx >= 0) {
          users[idx].status = "rejected";
          users[idx].suspensionReason = suspensionReason;
          localStorage.setItem(USERS_KEY, JSON.stringify(users));
        }
      }

      const current = getLocalCurrentUser();
      if (current && current.uid === userId) {
        current.status = "rejected";
        current.suspensionReason = suspensionReason;
        localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(current));
        window.dispatchEvent(new CustomEvent("syllabus_student_suspended", { 
          detail: { userId, count: current.unfocusedCount || 10, reason: suspensionReason } 
        }));
      }

      window.dispatchEvent(new CustomEvent("syllabus_presence_updated"));
      window.dispatchEvent(new CustomEvent("syllabus_user_profile_updated", { 
        detail: { uid: userId, status: "rejected" } 
      }));
    } catch (e) {
      console.error("Localstorage suspendStudentForUnfocusedTimeout error:", e);
    }
  }

  // 4. Log to teacher security audit log
  if (user) {
    logActivity({
      userId: user.uid,
      userName: user.fullName,
      userEmail: user.email || `${user.username} (No Email)`,
      userLevel: user.level,
      action: "STUDENT_SUSPENDED_FOCUS",
      details: `Disciplinary lockdown: Student ${user.fullName} remained in a side window for over 3 minutes continuously without focus.`,
    }).catch(() => {});
  }

  return true;
}

/**
 * Resets a student's unfocused strikes back to 0 and transitions account to pending_approval.
 * This changes the student's disciplinary lockdown screen to pending approval in real-time,
 * allowing the instructor to approve them to resume studying where they left off.
 */
export async function resetStudentUnfocusedCount(userId: string): Promise<void> {
  const updateData = {
    unfocusedCount: 0,
    suspensionReason: "",
    status: "pending_approval" as AccountStatus,
  };

  if (isFirebaseConfigured && db) {
    try {
      await updateDoc(doc(db, "users", userId), updateData);
      await setDoc(doc(db, "presence", userId), { unfocusedCount: 0 }, { merge: true });
    } catch (e) {
      console.warn("Firestore resetStudentUnfocusedCount error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(USERS_KEY);
      if (saved) {
        const users: UserProfile[] = JSON.parse(saved);
        const idx = users.findIndex(u => u.uid === userId);
        if (idx >= 0) {
          users[idx].unfocusedCount = 0;
          users[idx].suspensionReason = "";
          users[idx].status = "pending_approval";
          localStorage.setItem(USERS_KEY, JSON.stringify(users));
        }
      }

      const current = getLocalCurrentUser();
      if (current && current.uid === userId) {
        current.unfocusedCount = 0;
        current.suspensionReason = "";
        current.status = "pending_approval";
        localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(current));
      }
      window.dispatchEvent(new CustomEvent("syllabus_presence_updated"));
      window.dispatchEvent(new CustomEvent("syllabus_user_profile_updated", { 
        detail: { uid: userId, unfocusedCount: 0, status: "pending_approval" } 
      }));
    } catch (e) {}
  }
}

/**
 * Real-time subscription to a specific student's profile (status, unfocusedCount, etc.)
 * Listens to Firestore onSnapshot on /users/{userId} and syncs cross-device updates in real time.
 */
export function subscribeToUserProfile(
  userId: string,
  callback: (user: UserProfile | null) => void
): () => void {
  if (!userId) {
    return () => {};
  }

  let unsubFirestore: (() => void) | null = null;

  if (isFirebaseConfigured && db) {
    try {
      unsubFirestore = onSnapshot(
        doc(db, "users", userId),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as UserProfile;
            const updatedProfile: UserProfile = {
              ...data,
              uid: data.uid || snap.id,
            };

            // Keep local storage synchronized in real-time across devices
            if (typeof window !== "undefined") {
              try {
                const current = getLocalCurrentUser();
                if (current && current.uid === userId) {
                  const merged = { ...current, ...updatedProfile };
                  localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(merged));
                }

                const saved = localStorage.getItem(USERS_KEY);
                if (saved) {
                  const users: UserProfile[] = JSON.parse(saved);
                  const idx = users.findIndex((u) => u.uid === userId);
                  if (idx >= 0) {
                    users[idx] = { ...users[idx], ...updatedProfile };
                    localStorage.setItem(USERS_KEY, JSON.stringify(users));
                  }
                }
              } catch (e) {}
            }

            callback(updatedProfile);
          } else {
            callback(null);
          }
        },
        (err) => {
          console.warn("Firestore subscribeToUserProfile error:", err);
        }
      );
    } catch (e) {
      console.warn("Failed to attach subscribeToUserProfile onSnapshot:", e);
    }
  }

  // Also listen to local custom events for instant same-tab or cross-tab updates
  const handleLocalUpdate = (e: any) => {
    if (e.detail && e.detail.uid === userId) {
      const user = getLocalCurrentUser();
      if (user && user.uid === userId) {
        callback(user);
      }
    }
  };

  const handleStorageChange = (e: StorageEvent) => {
    if (e.key === CURRENT_USER_KEY || e.key === USERS_KEY) {
      const user = getLocalCurrentUser();
      if (user && user.uid === userId) {
        callback(user);
      }
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("syllabus_user_profile_updated", handleLocalUpdate);
    window.addEventListener("storage", handleStorageChange);
  }

  return () => {
    if (unsubFirestore) unsubFirestore();
    if (typeof window !== "undefined") {
      window.removeEventListener("syllabus_user_profile_updated", handleLocalUpdate);
      window.removeEventListener("storage", handleStorageChange);
    }
  };
}

const TRADES_INIT_KEY = "syllabus_platform_trades_init_v1";
const STARTER_TVET_TRADES: Trade[] = [
  { id: "starter-accounting", name: "Accounting", description: "Bookkeeping, Sage, QuickBooks, taxation and financial reporting.", createdAt: "2026-12-16T00:00:00.000Z" },
  { id: "starter-software-development", name: "Software Development", description: "Programming, web development, databases and software testing.", createdAt: "2026-12-16T00:00:00.000Z" },
  { id: "starter-computer-systems", name: "Computer Systems and Architecture", description: "Computer hardware, operating systems, maintenance and troubleshooting.", createdAt: "2026-12-16T00:00:00.000Z" },
  { id: "starter-networking", name: "Networking and Internet Technology", description: "LAN/WAN setup, routing, switching, network security and support.", createdAt: "2026-12-16T00:00:00.000Z" },
  { id: "starter-electronics", name: "Electronics and Telecommunications", description: "Electronic circuits, installation, diagnostics and telecommunications.", createdAt: "2026-12-16T00:00:00.000Z" },
  { id: "starter-building", name: "Building Construction", description: "Construction materials, drawing, site practice and building methods.", createdAt: "2026-12-16T00:00:00.000Z" },
  { id: "starter-hospitality", name: "Tourism and Hospitality", description: "Front office, food and beverage service, housekeeping and tourism operations.", createdAt: "2026-12-16T00:00:00.000Z" },
  { id: "starter-automotive", name: "Automobile Technology", description: "Vehicle servicing, engine systems, diagnostics and repair.", createdAt: "2026-12-16T00:00:00.000Z" },
  { id: "starter-agriculture", name: "Agriculture and Animal Production", description: "Crop production, livestock, farm management and agribusiness.", createdAt: "2026-12-16T00:00:00.000Z" },
  { id: "starter-fashion", name: "Fashion Design and Garment Technology", description: "Pattern drafting, garment construction, textiles and finishing.", createdAt: "2026-12-16T00:00:00.000Z" },
];

export function getLocalTrades(): Trade[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem(TRADES_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter((t: Trade) => t && t.id && !MOCK_TRADE_IDS.has(t.id));
        if (cleaned.length !== parsed.length) {
          localStorage.setItem(TRADES_KEY, JSON.stringify(cleaned));
        }
        return cleaned;
      }
    }
  } catch (e) {}
  return [];
}

export async function getAllTrades(): Promise<Trade[]> {
  let localList = getLocalTrades();
  const initialized = typeof window !== "undefined" && localStorage.getItem(TRADES_INIT_KEY) === "true";

  if (isFirebaseConfigured && db) {
    try {
      const firestoreDb = db;
      const fetchPromise = getDocs(collection(firestoreDb, "trades"));
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 8000)
      );
      const snapshot = await Promise.race([fetchPromise, timeoutPromise]);
      if (snapshot && "forEach" in snapshot) {
        const remoteItems: Trade[] = [];
        const staleMockDocIds: string[] = [];

        snapshot.forEach((docSnap) => {
          if (docSnap.id === "_meta") return;
          const data = docSnap.data();
          const resolvedId = data.id || docSnap.id;
          if (MOCK_TRADE_IDS.has(docSnap.id) || MOCK_TRADE_IDS.has(resolvedId)) {
            staleMockDocIds.push(docSnap.id);
            return;
          }
          remoteItems.push({ ...data, id: resolvedId } as Trade);
        });

        if (staleMockDocIds.length > 0) {
          Promise.allSettled(
            staleMockDocIds.map((docId) => deleteDoc(doc(firestoreDb, "trades", docId)))
          ).catch(() => {});
        }

        // Keep locally-created trades visible even when Firestore is empty,
        // slow, or temporarily unavailable. Remote entries take precedence.
        const merged = new Map<string, Trade>();
        for (const item of localList) merged.set(item.id, item);
        for (const item of remoteItems) merged.set(item.id, item);
        // Seed only a genuinely new/empty trades collection; never mix demo
        // defaults into an existing school's real trade catalogue.
        if (remoteItems.length === 0 && !initialized) {
          localList = localList.length ? localList : [...STARTER_TVET_TRADES];
          for (const item of localList) merged.set(item.id, item);
          await Promise.allSettled(localList.map((item) =>
            setDoc(doc(firestoreDb, "trades", item.id), sanitizeForFirestore(item))
          ));
        }
        const items = Array.from(merged.values());

        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(TRADES_KEY, JSON.stringify(items));
            localStorage.setItem(TRADES_INIT_KEY, "true");
          } catch (e) {}
        }
        return items;
      }
    } catch (err) {
      console.warn("Firestore fetch trades error:", err);
    }
  }

  // Offline/new-project fallback: seed locally only once if no cloud list exists.
  if (!initialized && localList.length === 0 && typeof window !== "undefined") {
    localList = [...STARTER_TVET_TRADES];
    localStorage.setItem(TRADES_KEY, JSON.stringify(localList));
    localStorage.setItem(TRADES_INIT_KEY, "true");
    window.dispatchEvent(new CustomEvent("syllabus_trades_updated"));
  }
  return localList;
}

export async function saveTrade(trade: Trade): Promise<Trade> {
  const sanitized = sanitizeForFirestore(trade);
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "trades", "_meta"), { initialized: true });
      await setDoc(doc(db, "trades", trade.id), sanitized);
    } catch (err) {
      console.warn("Firestore save trade error:", err);
    }
  }

  let list: Trade[] = [];
  if (typeof window !== "undefined") {
    const saved = localStorage.getItem(TRADES_KEY);
    if (saved) {
      try { list = JSON.parse(saved); } catch (e) {}
    }
  }
  const idx = list.findIndex((t) => t.id === trade.id);
  if (idx >= 0) {
    list[idx] = trade;
  } else {
    list.unshift(trade);
  }
  if (typeof window !== "undefined") {
    localStorage.setItem(TRADES_KEY, JSON.stringify(list));
    localStorage.setItem(TRADES_INIT_KEY, "true");
    window.dispatchEvent(new CustomEvent("syllabus_trades_updated"));
  }
  return trade;
}

export async function deleteTrade(id: string): Promise<boolean> {
  if (isFirebaseConfigured && db) {
    try {
      // Set meta doc so empty collection doesn't re-seed default trades
      await setDoc(doc(db, "trades", "_meta"), { initialized: true });

      // 1. Delete directly by document ID matching id
      await deleteDoc(doc(db, "trades", id));

      // 2. Query and delete any docs where field 'id' matches (handles auto-generated Firestore doc IDs)
      const q = query(collection(db, "trades"), where("id", "==", id));
      const qSnap = await getDocs(q);
      for (const docSnap of qSnap.docs) {
        if (docSnap.id !== "_meta") {
          await deleteDoc(doc(db, "trades", docSnap.id));
        }
      }
    } catch (err) {
      console.warn("Firestore delete trade error:", err);
    }
  }

  if (typeof window !== "undefined") {
    localStorage.setItem(TRADES_INIT_KEY, "true");
    const saved = localStorage.getItem(TRADES_KEY);
    if (saved) {
      try {
        const list = JSON.parse(saved).filter((t: Trade) => t.id !== id);
        localStorage.setItem(TRADES_KEY, JSON.stringify(list));
        window.dispatchEvent(new CustomEvent("syllabus_trades_updated"));
      } catch (e) {}
    }
  }
  return true;
}

export async function getStudentProgressMap(userId: string): Promise<Record<string, boolean>> {
  if (isFirebaseConfigured && db) {
    try {
      const docRef = doc(db, "userProgress", userId);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        return docSnap.data().progressMap || {};
      }
    } catch (err) {
      console.warn("Firestore progress fetch error:", err);
    }
  }

  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(`${PROGRESS_KEY}_${userId}`);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

export async function saveStudentProgressMap(userId: string, progressMap: Record<string, boolean>): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "userProgress", userId), { progressMap, updatedAt: new Date().toISOString() }, { merge: true });
    } catch (err) {
      console.warn("Firestore progress save error:", err);
    }
  }

  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${PROGRESS_KEY}_${userId}`, JSON.stringify(progressMap));
  } catch (e) {
    console.error("Error saving progress map locally:", e);
  }
}

export function getLocalStudentProgressSummaries(): StudentProgressSummary[] {
  if (typeof window === "undefined") return [];
  try {
    const savedUsers = localStorage.getItem(USERS_KEY);
    const users: UserProfile[] = savedUsers ? JSON.parse(savedUsers) : [];
    const students = users.filter(u => u.role === 'student' && !u.uid.startsWith("demo-") && u.fullName !== "Alson Johns" && u.fullName !== "Angel Vanca");
    const allSyllabi = getLocalSyllabi();
    const publishedSyllabi = allSyllabi.filter(s => s.status === 'published' || !s.status);

    const savedNotifs = localStorage.getItem(NOTIFICATIONS_KEY);
    const notifs: StudentNotification[] = savedNotifs ? JSON.parse(savedNotifs) : [];

    const summaries: StudentProgressSummary[] = [];
    for (const student of students) {
      const pMap = getSubtopicProgress(student.uid);
      const unreadCount = notifs.filter(n => 
        (n.userId === student.uid || (n as any).studentUid === student.uid) && !n.read && !(n as any).isRead
      ).length;

      const studentSyllabi = publishedSyllabi.filter(syl => {
        const sylLevel = syl.level || (syl.courseCode?.includes("5") ? "Level 5" : syl.courseCode?.includes("3") ? "Level 3" : "Level 4");
        const matchesLevel = !student.level || sylLevel === student.level;
        const matchesTrade = !student.tradeId || student.tradeId === "all" || syl.tradeId === student.tradeId;
        return matchesLevel && matchesTrade;
      });

      let totalSubtopicsCount = 0;
      let completedSubtopicsCount = 0;

      studentSyllabi.forEach(syl => {
        syl.learningOutcomes?.forEach(lo => {
          lo.indicativeContents?.forEach(ic => {
            ic.topics?.forEach(top => {
              top.subtopics?.forEach(sub => {
                totalSubtopicsCount++;
                if (pMap && pMap[sub.id]) completedSubtopicsCount++;
              });
            });
          });
        });
      });

      const progressPercent = totalSubtopicsCount > 0
        ? Math.min(100, Math.round((completedSubtopicsCount / totalSubtopicsCount) * 100))
        : 0;

      summaries.push({
        userId: student.uid,
        fullName: student.fullName,
        email: student.email,
        username: student.username,
        tradeId: student.tradeId,
        level: student.level,
        status: student.status,
        completedSubtopicsCount,
        totalSubtopicsCount,
        progressPercent,
        lastActive: student.createdAt || new Date().toISOString(),
        unreadNotificationsCount: unreadCount,
        unfocusedCount: student.unfocusedCount || 0,
        suspensionReason: student.suspensionReason || ""
      });
    }
    return summaries;
  } catch (e) {
    return [];
  }
}

export async function getAllStudentProgressSummaries(): Promise<StudentProgressSummary[]> {
  try {
    // 1. Initial fast local emission to avoid waiting on network
    const localSummaries = getLocalStudentProgressSummaries();

    if (!isFirebaseConfigured || !db) {
      return localSummaries;
    }

    // 2. Fetch all collections in parallel with a 3.5s timeout wrapper
    const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500));

    const result: any = await Promise.race([
      Promise.all([
        getDocs(collection(db, "users")),
        getAllSyllabi(),
        getDocs(collection(db, "userProgress")),
        getDocs(collection(db, "studentNotifications")),
      ]),
      timeoutPromise
    ]);

    if (!result || !result[0]) {
      return localSummaries;
    }

    const [usersSnap, syllabiList, progressSnap, notifsSnap] = result;

    // Process users
    const users: UserProfile[] = [];
    usersSnap.forEach((docSnap: any) => {
      users.push({ uid: docSnap.id, ...docSnap.data() } as UserProfile);
    });
    const students = users.filter(u => u.role === 'student' && !u.uid.startsWith("demo-") && u.fullName !== "Alson Johns" && u.fullName !== "Angel Vanca");
    if (typeof window !== "undefined" && students.length > 0) {
      try {
        localStorage.setItem(USERS_KEY, JSON.stringify(students));
      } catch (e) {}
    }

    const publishedSyllabi = (syllabiList || []).filter((s: Syllabus) => s.status === 'published' || !s.status);

    // Map progress by user
    const progressMapByUser: Record<string, Record<string, boolean>> = {};
    if (progressSnap) {
      progressSnap.forEach((d: any) => {
        progressMapByUser[d.id] = d.data()?.progressMap || {};
      });
    }

    // Map unread notifications by user
    const unreadCountByUser: Record<string, number> = {};
    if (notifsSnap) {
      notifsSnap.forEach((d: any) => {
        const data = d.data();
        const uid = data.userId || data.studentUid;
        if (uid && !data.read && !data.isRead) {
          unreadCountByUser[uid] = (unreadCountByUser[uid] || 0) + 1;
        }
      });
    }

    const summaries: StudentProgressSummary[] = [];
    for (const student of students) {
      const pMap = progressMapByUser[student.uid] || getSubtopicProgress(student.uid);
      const unreadCount = unreadCountByUser[student.uid] || 0;

      const studentSyllabi = publishedSyllabi.filter((syl: Syllabus) => {
        const sylLevel = syl.level || (syl.courseCode?.includes("5") ? "Level 5" : syl.courseCode?.includes("3") ? "Level 3" : "Level 4");
        const matchesLevel = !student.level || sylLevel === student.level;
        const matchesTrade = !student.tradeId || student.tradeId === "all" || syl.tradeId === student.tradeId;
        return matchesLevel && matchesTrade;
      });

      let totalSubtopicsCount = 0;
      let completedSubtopicsCount = 0;

      studentSyllabi.forEach((syl: Syllabus) => {
        syl.learningOutcomes?.forEach(lo => {
          lo.indicativeContents?.forEach(ic => {
            ic.topics?.forEach(top => {
              top.subtopics?.forEach(sub => {
                totalSubtopicsCount++;
                if (pMap && pMap[sub.id]) {
                  completedSubtopicsCount++;
                }
              });
            });
          });
        });
      });

      const progressPercent = totalSubtopicsCount > 0
        ? Math.min(100, Math.round((completedSubtopicsCount / totalSubtopicsCount) * 100))
        : 0;

      summaries.push({
        userId: student.uid,
        fullName: student.fullName,
        email: student.email,
        username: student.username,
        tradeId: student.tradeId,
        level: student.level,
        status: student.status,
        completedSubtopicsCount,
        totalSubtopicsCount,
        progressPercent,
        lastActive: student.createdAt || new Date().toISOString(),
        unreadNotificationsCount: unreadCount,
        unfocusedCount: student.unfocusedCount || 0,
        suspensionReason: student.suspensionReason || ""
      });
    }

    return summaries.length > 0 ? summaries : localSummaries;
  } catch (err) {
    console.warn("getAllStudentProgressSummaries encountered an error, falling back to local:", err);
    return getLocalStudentProgressSummaries();
  }
}

const NOTIFICATIONS_KEY = "syllabus_platform_notifications_v1";

export async function sendNotificationToStudent(
  studentUidOrNotification: string | Omit<StudentNotification, 'id' | 'createdAt'>,
  senderNameArg?: string,
  messageArg?: string
): Promise<StudentNotification> {
  let notificationData: any;

  if (typeof studentUidOrNotification === 'string') {
    notificationData = {
      userId: studentUidOrNotification,
      senderName: (!senderNameArg || senderNameArg === "Teacher Admin") ? "Josef Marie" : senderNameArg,
      message: messageArg || "",
      read: false,
    };
  } else {
    notificationData = {
      ...studentUidOrNotification,
      senderName: (!studentUidOrNotification.senderName || studentUidOrNotification.senderName === "Teacher Admin") ? "Josef Marie" : studentUidOrNotification.senderName,
      read: false,
    };
  }

  const newNotif: StudentNotification = {
    ...notificationData,
    id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    createdAt: new Date().toISOString(),
    read: false
  };

  const sanitized = sanitizeForFirestore(newNotif);

  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "studentNotifications", newNotif.id), sanitized);
    } catch (err) {
      console.warn("Firestore notification save error:", err);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(NOTIFICATIONS_KEY);
      const list: StudentNotification[] = saved ? JSON.parse(saved) : [];
      list.unshift(newNotif);
      localStorage.setItem(NOTIFICATIONS_KEY, JSON.stringify(list));
      window.dispatchEvent(new CustomEvent("syllabus_notification_received", { detail: newNotif }));
    } catch (e) {
      console.error("Local notification save error:", e);
    }
  }

  return newNotif;
}

export async function getStudentNotifications(studentUid: string): Promise<StudentNotification[]> {
  if (isFirebaseConfigured && db) {
    try {
      const q = query(
        collection(db, "studentNotifications"),
        where("userId", "==", studentUid)
      );
      const snapshot = await getDocs(q);
      const items: StudentNotification[] = [];
      snapshot.forEach((docSnap) => {
        const item = { id: docSnap.id, ...docSnap.data() } as StudentNotification;
        if (!item.senderName || item.senderName === "Teacher Admin") {
          item.senderName = "Josef Marie";
        }
        items.push(item);
      });
      if (items.length > 0) {
        return items.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      }
    } catch (err) {
      console.warn("Firestore notifications fetch error:", err);
    }
  }

  if (typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem(NOTIFICATIONS_KEY);
    const list: StudentNotification[] = saved ? JSON.parse(saved) : [];
    return list
      .filter(n => n.userId === studentUid || (n as any).studentUid === studentUid)
      .map(n => ({
        ...n,
        senderName: (!n.senderName || n.senderName === "Teacher Admin") ? "Josef Marie" : n.senderName
      }))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    return [];
  }
}

/**
 * Real-time subscription to student messages/notifications without page refresh.
 * Combines Firestore onSnapshot with local cross-tab event listeners and safety polling.
 */
export function subscribeToStudentNotifications(
  studentUid: string,
  callback: (notifications: StudentNotification[]) => void
): () => void {
  if (!studentUid) return () => {};

  let unsubFirestore: (() => void) | null = null;

  const emitLatest = async () => {
    try {
      const notifs = await getStudentNotifications(studentUid);
      callback(notifs);
    } catch (e) {}
  };

  // 1. Initial emission
  emitLatest();

  // 2. Real-time Firestore live listener
  if (isFirebaseConfigured && db) {
    try {
      const q = query(
        collection(db, "studentNotifications"),
        where("userId", "==", studentUid)
      );
      unsubFirestore = onSnapshot(
        q,
        (snapshot) => {
          const items: StudentNotification[] = [];
          snapshot.forEach((docSnap) => {
            const item = { id: docSnap.id, ...docSnap.data() } as StudentNotification;
            if (!item.senderName || item.senderName === "Teacher Admin") {
              item.senderName = "Josef Marie";
            }
            items.push(item);
          });
          items.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
          callback(items);
        },
        (err) => {
          console.warn("Firestore real-time notification listener error:", err);
          emitLatest();
        }
      );
    } catch (e) {
      console.warn("Failed to attach Firestore snapshot listener:", e);
    }
  }

  // 3. Browser Storage and Custom Event Listeners (for cross-tab & local instant delivery)
  const handleStorage = (e: StorageEvent) => {
    if (e.key === NOTIFICATIONS_KEY) {
      emitLatest();
    }
  };

  const handleCustomEvent = (e: any) => {
    const notif = e.detail as StudentNotification;
    if (notif && (notif.userId === studentUid || (notif as any).studentUid === studentUid)) {
      emitLatest();
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
    window.addEventListener("syllabus_notification_received", handleCustomEvent);
  }

  // 4. Low-frequency fallback check (only if Firestore live listener is not active)
  const intervalId = !unsubFirestore
    ? setInterval(() => {
        emitLatest();
      }, 60000)
    : null;

  return () => {
    if (unsubFirestore) {
      unsubFirestore();
    }
    if (intervalId) {
      clearInterval(intervalId);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("syllabus_notification_received", handleCustomEvent);
    }
  };
}

export async function markNotificationAsRead(id: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await updateDoc(doc(db, "studentNotifications", id), { read: true, isRead: true });
    } catch (err) {
      console.warn("Firestore update notification error:", err);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(NOTIFICATIONS_KEY);
      if (saved) {
        const list: StudentNotification[] = JSON.parse(saved);
        const idx = list.findIndex(n => n.id === id);
        if (idx >= 0) {
          list[idx].read = true;
          (list[idx] as any).isRead = true;
          localStorage.setItem(NOTIFICATIONS_KEY, JSON.stringify(list));
          window.dispatchEvent(new CustomEvent("syllabus_notification_received", { detail: list[idx] }));
        }
      }
    } catch (e) {
      console.error("Local update notification error:", e);
    }
  }
}

export async function deleteStudentNotification(id: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "studentNotifications", id));
    } catch (err) {
      console.warn("Firestore delete notification error:", err);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(NOTIFICATIONS_KEY);
      if (saved) {
        const list: StudentNotification[] = JSON.parse(saved);
        const filtered = list.filter(n => n.id !== id);
        localStorage.setItem(NOTIFICATIONS_KEY, JSON.stringify(filtered));
        window.dispatchEvent(new CustomEvent("syllabus_notification_received", { detail: { id, deleted: true } }));
      }
    } catch (e) {
      console.error("Local delete notification error:", e);
    }
  }
}

export async function clearAllReadStudentNotifications(studentUid: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "studentNotifications"), where("userId", "==", studentUid));
      const snapshot = await getDocs(q);
      const deletePromises: Promise<any>[] = [];
      snapshot.forEach(docSnap => {
        const d = docSnap.data();
        if (d.read || d.isRead) {
          deletePromises.push(deleteDoc(docSnap.ref));
        }
      });
      await Promise.all(deletePromises);
    } catch (err) {
      console.warn("Firestore clear read notifications error:", err);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(NOTIFICATIONS_KEY);
      if (saved) {
        const list: StudentNotification[] = JSON.parse(saved);
        const filtered = list.filter(n => !(n.userId === studentUid && (n.read || (n as any).isRead)));
        localStorage.setItem(NOTIFICATIONS_KEY, JSON.stringify(filtered));
        window.dispatchEvent(new CustomEvent("syllabus_notification_received", { detail: { cleared: true } }));
      }
    } catch (e) {}
  }
}

function normalizeActivityLog(raw: ActivityLog, docId?: string): ActivityLog {
  return {
    ...raw,
    id: docId || raw.id,
    userName: raw.userName === "Teacher Admin" ? "Josef Marie" : (raw.userName || "Unknown User"),
    userEmail: raw.userEmail || "",
    details: (raw.details || "").replace(/Teacher Admin/g, "Josef Marie"),
  };
}

export function getLocalActivityLogs(): ActivityLog[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem(ACTIVITIES_KEY);
    if (!saved) return [];
    const rawList: ActivityLog[] = JSON.parse(saved);
    return rawList
      .map(l => normalizeActivityLog(l))
      .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
  } catch (e) {
    return [];
  }
}

export async function logActivity(entry: Omit<ActivityLog, 'id' | 'timestamp'>): Promise<ActivityLog> {
  const cleanUserName = entry.userName === "Teacher Admin" ? "Josef Marie" : entry.userName;
  const cleanDetails = (entry.details || "").replace(/Teacher Admin/g, "Josef Marie");

  const newLog: ActivityLog = {
    ...entry,
    userName: cleanUserName,
    details: cleanDetails,
    id: `act-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: new Date().toISOString()
  };

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(ACTIVITIES_KEY);
      const list: ActivityLog[] = saved ? JSON.parse(saved) : [];
      list.unshift(newLog);
      localStorage.setItem(ACTIVITIES_KEY, JSON.stringify(list.slice(0, 200)));
      window.dispatchEvent(new CustomEvent("syllabus_activities_updated"));
    } catch (e) {
      console.error("Local activity log error:", e);
    }
  }

  const sanitized = sanitizeForFirestore(newLog);

  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "activityLogs", newLog.id), sanitized);
    } catch (err) {
      console.warn("Firestore activity log error:", err);
    }
  }

  return newLog;
}

export function subscribeToActivityLogs(
  limitCount: number = 100,
  callback: (logs: ActivityLog[]) => void
): () => void {
  const local = getLocalActivityLogs();
  if (local.length > 0) {
    callback(local.slice(0, limitCount));
  }

  const handleLocalUpdate = () => {
    callback(getLocalActivityLogs().slice(0, limitCount));
  };

  if (typeof window !== "undefined") {
    window.addEventListener("syllabus_activities_updated", handleLocalUpdate);
  }

  let unsubFirestore: (() => void) | null = null;
  if (isFirebaseConfigured && db) {
    try {
      const q = query(
        collection(db, "activityLogs"),
        orderBy("timestamp", "desc"),
        limit(limitCount)
      );
      unsubFirestore = onSnapshot(
        q,
        (snap) => {
          const items = snap.docs.map(d => normalizeActivityLog(d.data() as ActivityLog, d.id));
          items.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

          if (items.length > 0) {
            if (typeof window !== "undefined") {
              try {
                localStorage.setItem(ACTIVITIES_KEY, JSON.stringify(items.slice(0, 200)));
              } catch (e) {}
            }
            callback(items);
          } else {
            callback(getLocalActivityLogs().slice(0, limitCount));
          }
        },
        (err) => {
          console.warn("Firestore subscribeToActivityLogs error:", err);
          callback(getLocalActivityLogs().slice(0, limitCount));
        }
      );
    } catch (e) {
      console.warn("Failed to attach subscribeToActivityLogs:", e);
    }
  }

  return () => {
    if (unsubFirestore) unsubFirestore();
    if (typeof window !== "undefined") {
      window.removeEventListener("syllabus_activities_updated", handleLocalUpdate);
    }
  };
}

export async function getAllActivityLogs(limitCount?: number): Promise<ActivityLog[]> {
  // 1. Fast local cache retrieval
  const localItems = getLocalActivityLogs();

  // 2. Indexed query from Firestore (downloads only the newest N documents instead of full collection)
  if (isFirebaseConfigured && db) {
    try {
      const targetLimit = limitCount || 100;
      const orderedQuery = query(
        collection(db, "activityLogs"),
        orderBy("timestamp", "desc"),
        limit(targetLimit)
      );
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 9000));
      const fetchPromise = getDocs(orderedQuery);
      const snapshot: any = await Promise.race([fetchPromise, timeoutPromise]);

      if (snapshot && !snapshot.empty) {
        const items: ActivityLog[] = [];
        snapshot.forEach((docSnap: any) => {
          items.push(normalizeActivityLog(docSnap.data() as ActivityLog, docSnap.id));
        });

        items.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(ACTIVITIES_KEY, JSON.stringify(items.slice(0, 200)));
          } catch (e) {}
        }
        return limitCount ? items.slice(0, limitCount) : items;
      }
    } catch (err) {
      console.warn("Firestore fetch activities error:", err);
    }
  }

  return limitCount ? localItems.slice(0, limitCount) : localItems;
}

// Progress and user management aliases
export function getSubtopicProgress(userId?: string): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const user = userId ? null : getLocalCurrentUser();
    const uid = userId || user?.uid || "guest";
    const raw = localStorage.getItem(`${PROGRESS_KEY}_${uid}`);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

export async function getSubtopicProgressAsync(userId: string): Promise<Record<string, boolean>> {
  return getStudentProgressMap(userId);
}

export function toggleSubtopicProgress(userIdOrSubtopicId: string, maybeSubtopicId?: string): Record<string, boolean> {
  let uid: string;
  let subtopicId: string;

  if (maybeSubtopicId) {
    uid = userIdOrSubtopicId;
    subtopicId = maybeSubtopicId;
  } else {
    const user = getLocalCurrentUser();
    uid = user?.uid || "guest";
    subtopicId = userIdOrSubtopicId;
  }

  const current = getSubtopicProgress(uid);
  const updated = { ...current, [subtopicId]: !current[subtopicId] };
  saveStudentProgressMap(uid, updated);
  return updated;
}

export const registerUserProfile = saveUserProfile;
export const updateStudentStatus = updateUserStatus;
export const getStudentProgressSummaries = getAllStudentProgressSummaries;
export const sendStudentNotification = sendNotificationToStudent;
export const getAllActivities = getAllActivityLogs;

// ==========================================
// STUDENT LAST READ SUBTOPIC TRACKING (RESUME WHERE LEFT OFF)
// ==========================================

const LAST_READ_KEY = "syllabus_platform_last_read_v1";

export async function saveLastReadSubtopic(syllabusId: string, subtopicId: string, userId?: string): Promise<void> {
  if (!syllabusId || !subtopicId) return;
  const user = userId ? null : getLocalCurrentUser();
  const uid = userId || user?.uid || "guest";

  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(`${LAST_READ_KEY}_${uid}_${syllabusId}`, subtopicId);
    } catch (e) {}
  }

  if (isFirebaseConfigured && db && uid !== "guest") {
    try {
      await setDoc(doc(db, "userProgress", uid), {
        lastReadSubtopics: { [syllabusId]: subtopicId },
        updatedAt: new Date().toISOString()
      }, { merge: true });
    } catch (err) {
      console.warn("Firestore last-read save error:", err);
    }
  }
}

export async function getLastReadSubtopic(syllabusId: string, userId?: string): Promise<string | null> {
  if (!syllabusId) return null;
  const user = userId ? null : getLocalCurrentUser();
  const uid = userId || user?.uid || "guest";

  if (typeof window !== "undefined") {
    try {
      const local = localStorage.getItem(`${LAST_READ_KEY}_${uid}_${syllabusId}`);
      if (local) return local;
    } catch (e) {}
  }

  if (isFirebaseConfigured && db && uid !== "guest") {
    try {
      const fetchPromise = getDoc(doc(db, "userProgress", uid));
      const timeoutPromise = new Promise<null>((resolve) => 
        setTimeout(() => resolve(null), 2000)
      );
      const docSnap = await Promise.race([fetchPromise, timeoutPromise]);
      if (docSnap && 'exists' in docSnap && docSnap.exists()) {
        const data = docSnap.data();
        return data.lastReadSubtopics?.[syllabusId] || null;
      }
    } catch (err) {
      console.warn("Firestore last-read fetch error:", err);
    }
  }

  return null;
}

// ==========================================
// ACTIVE TOPIC TIME TRACKING (EXCLUDING AWAY TIME)
// ==========================================

const TOPIC_TIME_KEY = "syllabus_platform_topic_time_records_v1";

export async function recordActiveTopicTime(params: {
  userId: string;
  studentName: string;
  studentEmail?: string;
  studentUsername?: string;
  studentTradeId?: string;
  studentLevel?: string;
  syllabusId: string;
  syllabusTitle: string;
  topicId: string;
  topicTitle: string;
  subtopicId?: string;
  subtopicTitle?: string;
  date?: string;
  secondsToAdd: number;
}): Promise<StudentTopicTimeRecord> {
  const dateStr = params.date || new Date().toISOString().split('T')[0];
  const recordId = `${params.userId}_${params.syllabusId}_${params.topicId}_${dateStr}`.replace(/[^a-zA-Z0-9_-]/g, "_");

  let localList: StudentTopicTimeRecord[] = [];
  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(TOPIC_TIME_KEY);
      localList = saved ? JSON.parse(saved) : [];
    } catch (e) {
      localList = [];
    }
  }

  const existingIndex = localList.findIndex(r => r.id === recordId);
  const currentSeconds = existingIndex >= 0 ? localList[existingIndex].activeSeconds : 0;
  const newSeconds = currentSeconds + params.secondsToAdd;
  const newMinutes = Math.round((newSeconds / 60) * 10) / 10;

  const record: StudentTopicTimeRecord = {
    id: recordId,
    userId: params.userId,
    studentName: params.studentName,
    studentEmail: params.studentEmail || "",
    studentUsername: params.studentUsername || "",
    studentTradeId: params.studentTradeId || "",
    studentLevel: params.studentLevel || "",
    syllabusId: params.syllabusId,
    syllabusTitle: params.syllabusTitle,
    topicId: params.topicId,
    topicTitle: params.topicTitle,
    subtopicId: params.subtopicId,
    subtopicTitle: params.subtopicTitle,
    date: dateStr,
    activeSeconds: newSeconds,
    activeMinutes: newMinutes,
    lastUpdated: new Date().toISOString(),
  };

  if (existingIndex >= 0) {
    localList[existingIndex] = record;
  } else {
    localList.unshift(record);
  }

  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(TOPIC_TIME_KEY, JSON.stringify(localList));
    } catch (e) {
      console.error("Error saving topic time locally:", e);
    }
  }

  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "topicTimeRecords", recordId), sanitizeForFirestore(record), { merge: true });
    } catch (err) {
      console.warn("Firestore save topicTimeRecord error:", err);
    }
  }

  return record;
}

export function getLocalStudentTopicTimeRecords(): StudentTopicTimeRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem(TOPIC_TIME_KEY);
    const list: StudentTopicTimeRecord[] = saved ? JSON.parse(saved) : [];
    return list.sort((a, b) => (b.lastUpdated || "").localeCompare(a.lastUpdated || ""));
  } catch (e) {
    return [];
  }
}

export async function getAllStudentTopicTimeRecords(): Promise<StudentTopicTimeRecord[]> {
  const recordsMap: Record<string, StudentTopicTimeRecord> = {};

  // 1. Preload local records
  const localList = getLocalStudentTopicTimeRecords();
  localList.forEach(r => {
    recordsMap[r.id] = r;
  });

  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "topicTimeRecords"), orderBy("lastUpdated", "desc"));
      const fetchPromise = getDocs(q);
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000));
      const snapshot: any = await Promise.race([fetchPromise, timeoutPromise]);
      
      if (snapshot && !snapshot.empty) {
        snapshot.forEach((docSnap: any) => {
          const item = { id: docSnap.id, ...docSnap.data() } as StudentTopicTimeRecord;
          recordsMap[item.id] = item;
        });
      }
    } catch (err) {
      console.warn("Firestore fetch topicTimeRecords error:", err);
    }
  }

  const result = Object.values(recordsMap);
  return result.sort((a, b) => (b.lastUpdated || "").localeCompare(a.lastUpdated || ""));
}

/**
 * Real-time instant subscription to topic time records.
 * Listens to Firestore onSnapshot with local event fallbacks.
 */
export function subscribeToStudentTopicTimeRecords(
  callback: (records: StudentTopicTimeRecord[]) => void
): () => void {
  let unsubFirestore: (() => void) | null = null;

  // 1. Immediate local emission
  callback(getLocalStudentTopicTimeRecords());

  // 2. Real-time Firestore snapshot listener
  if (isFirebaseConfigured && db) {
    try {
      unsubFirestore = onSnapshot(
        collection(db, "topicTimeRecords"),
        (snap) => {
          const recordsMap: Record<string, StudentTopicTimeRecord> = {};
          snap.docs.forEach((docSnap) => {
            const item = { id: docSnap.id, ...docSnap.data() } as StudentTopicTimeRecord;
            recordsMap[item.id] = item;
          });
          const local = getLocalStudentTopicTimeRecords();
          local.forEach((r) => {
            recordsMap[r.id] = { ...recordsMap[r.id], ...r };
          });
          const result = Object.values(recordsMap).sort((a, b) => 
            (b.lastUpdated || "").localeCompare(a.lastUpdated || "")
          );
          callback(result);
        },
        (err) => {
          console.warn("Firestore topicTimeRecords subscription error:", err);
          callback(getLocalStudentTopicTimeRecords());
        }
      );
    } catch (e) {
      console.warn("Failed to attach topicTimeRecords onSnapshot:", e);
    }
  }

  // 3. Storage event listener for cross-tab updates
  const handleStorage = (e: StorageEvent) => {
    if (e.key === TOPIC_TIME_KEY) {
      callback(getLocalStudentTopicTimeRecords());
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }

  return () => {
    if (unsubFirestore) unsubFirestore();
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

// Stale mock data cleaner routine for browsers
export function purgeStaleMockDataOnce() {
  if (typeof window === "undefined") return;
  try {
    const PURGE_FLAG = "syllabus_mock_data_purged_v5";
    if (!localStorage.getItem(PURGE_FLAG)) {
      // 1. Clear fake seeded topic time records from browser
      localStorage.removeItem(TOPIC_TIME_KEY);
      // 2. Clear old test activities from browser
      localStorage.removeItem(ACTIVITIES_KEY);
      // 3. Clear old mock notifications from browser
      localStorage.removeItem(NOTIFICATIONS_KEY);
      // 4. Clear any auto-seeded developer tips & coding challenges caches
      localStorage.removeItem("syllabus_platform_developer_tips_v1");
      localStorage.removeItem("syllabus_platform_challenges_v1");
      // 5. Remove mock students from localStorage
      const savedUsers = localStorage.getItem(USERS_KEY);
      if (savedUsers) {
        const users: UserProfile[] = JSON.parse(savedUsers);
        const cleaned = users.filter(u => 
          !u.uid.startsWith("demo-") && 
          u.fullName !== "Alson Johns" && 
          u.fullName !== "Angel Vanca"
        );
        localStorage.setItem(USERS_KEY, JSON.stringify(cleaned));
      }
      localStorage.setItem(PURGE_FLAG, "true");
    }
  } catch (e) {
    console.error("Error purging stale mock data:", e);
  }
}

// Run purge immediately on load in browser
if (typeof window !== "undefined") {
  purgeStaleMockDataOnce();
}

export async function clearAllStudentTopicTimeRecords(): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(TOPIC_TIME_KEY);
    } catch (e) {
      console.error("Error clearing local topic time records:", e);
    }
  }

  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "topicTimeRecords"));
      for (const d of snap.docs) {
        await deleteDoc(doc(db, "topicTimeRecords", d.id));
      }
    } catch (e) {
      console.warn("Error clearing Firestore topic time records:", e);
    }
  }
}

export async function clearAllActivityLogs(): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(ACTIVITIES_KEY);
      window.dispatchEvent(new CustomEvent("syllabus_activities_updated"));
    } catch (e) {
      console.error("Error clearing local activity logs:", e);
    }
  }

  if (isFirebaseConfigured && db) {
    try {
      const firestoreDb = db;
      const snap = await getDocs(collection(firestoreDb, "activityLogs"));
      await Promise.allSettled(snap.docs.map(d => deleteDoc(doc(firestoreDb, "activityLogs", d.id))));
    } catch (e) {
      console.warn("Error clearing Firestore activity logs:", e);
    }
  }
}

export async function deleteUserProfile(uid: string): Promise<void> {
  // 1. In-memory & local storage purge immediately
  if (typeof window !== "undefined") {
    try {
      // Record deleted UID in deleted blacklist
      const deletedRaw = localStorage.getItem("deleted_student_uids_cache");
      const deletedList: string[] = deletedRaw ? JSON.parse(deletedRaw) : [];
      if (!deletedList.includes(uid)) {
        deletedList.push(uid);
        localStorage.setItem("deleted_student_uids_cache", JSON.stringify(deletedList));
      }

      const saved = localStorage.getItem(USERS_KEY);
      if (saved) {
        const users: UserProfile[] = JSON.parse(saved);
        const filtered = users.filter(u => u.uid !== uid);
        localStorage.setItem(USERS_KEY, JSON.stringify(filtered));
      }
      window.dispatchEvent(new CustomEvent("syllabus_user_profile_updated", { detail: { uid, status: 'deleted' } }));
    } catch (e) {
      console.error("Error deleting local user:", e);
    }
  }

  // 2. Direct hard delete in Firestore and associated presence/progress
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "users", uid));
    } catch (e) {
      console.warn("Error deleting Firestore user document:", e);
    }
    try {
      await deleteDoc(doc(db, "presence", uid));
    } catch (e) {}
    try {
      await deleteDoc(doc(db, "userProgress", uid));
    } catch (e) {}
  }
}

export async function seedInitialTopicTimeRecordsIfEmpty(): Promise<StudentTopicTimeRecord[]> {
  // Mock data seeding has been removed so the platform starts completely fresh.
  return [];
}

// ==========================================
// ASSIGNMENTS & STUDENT SUBMISSIONS
// ==========================================
import { Assignment, AssignmentSubmission, StudentDeadlineExtension } from "@/types/assignment";

const ASSIGNMENTS_KEY = "syllabus_platform_assignments_v1";
const DELETED_ASSIGNMENTS_KEY = "syllabus_platform_deleted_assignments_v1";
const SUBMISSIONS_KEY = "syllabus_platform_submissions_v1";

/**
 * Built-in baseline of active published assignments from Firestore.
 * Guarantees that even if a student's browser has an old partial localStorage cache
 * or Firestore is temporarily throttled on slow school Wi-Fi, all published assignments
 * (including newly published tasks like UI ReactJS) are immediately available.
 */
export const PUBLISHED_ASSIGNMENTS_BASELINE: Assignment[] = [];

function getDeletedAssignmentIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(DELETED_ASSIGNMENTS_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

export function mergeAssignmentsLists(...lists: Assignment[][]): Assignment[] {
  const deletedIds = getDeletedAssignmentIds();
  const map = new Map<string, Assignment>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || !item.id || deletedIds.has(item.id)) continue;
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        const existingTime = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
        const itemTime = new Date(item.updatedAt || item.createdAt || 0).getTime();
        const base = itemTime >= existingTime ? item : existing;
        const other = itemTime >= existingTime ? existing : item;

        // Always preserve and merge studentReceipts & forceAssignedStudentUids across sources
        const mergedReceipts: Record<string, any> = {
          ...(other.studentReceipts || {}),
          ...(base.studentReceipts || {})
        };
        if (other.studentReceipts && base.studentReceipts) {
          for (const uid of Object.keys(other.studentReceipts)) {
            if (base.studentReceipts[uid]) {
              const rOther = other.studentReceipts[uid];
              const rBase = base.studentReceipts[uid];
              mergedReceipts[uid] = {
                ...rOther,
                ...rBase,
                receivedAt: rOther.receivedAt || rBase.receivedAt,
                openedAt: rBase.openedAt || rOther.openedAt,
                openCount: Math.max(rBase.openCount || 0, rOther.openCount || 0)
              };
            }
          }
        }

        const mergedForceUids = Array.from(
          new Set([
            ...(other.forceAssignedStudentUids || []),
            ...(base.forceAssignedStudentUids || [])
          ])
        );

        // Preserve and merge per-student deadline extensions (newer grantedAt wins per student)
        const mergedExtensions: Record<string, StudentDeadlineExtension> = {
          ...(other.studentExtensions || {}),
          ...(base.studentExtensions || {})
        };
        if (other.studentExtensions && base.studentExtensions) {
          for (const uid of Object.keys(other.studentExtensions)) {
            const eOther = other.studentExtensions[uid];
            const eBase = base.studentExtensions[uid];
            if (eOther && eBase) {
              const tOther = new Date(eOther.grantedAt || 0).getTime();
              const tBase = new Date(eBase.grantedAt || 0).getTime();
              mergedExtensions[uid] = tBase >= tOther ? eBase : eOther;
            }
          }
        }

        map.set(item.id, {
          ...base,
          studentReceipts: Object.keys(mergedReceipts).length > 0 ? mergedReceipts : undefined,
          forceAssignedStudentUids: mergedForceUids.length > 0 ? mergedForceUids : undefined,
          studentExtensions: Object.keys(mergedExtensions).length > 0 ? mergedExtensions : undefined
        });
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
}

export function getLocalAssignments(): Assignment[] {
  if (typeof window === "undefined") return [...PUBLISHED_ASSIGNMENTS_BASELINE];
  try {
    const raw = localStorage.getItem(ASSIGNMENTS_KEY);
    const parsed: Assignment[] = raw ? JSON.parse(raw) : [];
    const merged = mergeAssignmentsLists(PUBLISHED_ASSIGNMENTS_BASELINE, parsed);
    if (merged.length !== parsed.length) {
      localStorage.setItem(ASSIGNMENTS_KEY, JSON.stringify(merged));
    }
    return merged;
  } catch (e) {
    return [...PUBLISHED_ASSIGNMENTS_BASELINE];
  }
}

export function subscribeToAssignments(callback: (assignments: Assignment[]) => void): () => void {
  // 1. Immediately emit merged local + baseline cache for instant UI rendering
  const local = getLocalAssignments();
  callback(local);

  const handleLocalUpdate = () => {
    callback(getLocalAssignments());
  };

  if (typeof window !== "undefined") {
    window.addEventListener("syllabus_assignments_updated", handleLocalUpdate);
    window.addEventListener("storage", (e) => {
      if (e.key === ASSIGNMENTS_KEY) handleLocalUpdate();
    });
  }

  // 2. Real-time Firestore sync
  let unsubscribeFirestore: (() => void) | null = null;
  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "assignments"));
      unsubscribeFirestore = onSnapshot(q, (snap) => {
        const remoteList = snap.docs.map(d => ({ ...d.data(), id: d.id } as Assignment));
        const merged = mergeAssignmentsLists(PUBLISHED_ASSIGNMENTS_BASELINE, getLocalAssignments(), remoteList);
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(ASSIGNMENTS_KEY, JSON.stringify(merged));
          } catch (e) {}
        }
        callback(merged);
      }, (err) => {
        console.warn("Firestore assignments subscription failed, using merged fallback:", err);
        callback(getLocalAssignments());
      });
    } catch (e) {
      console.warn("subscribeToAssignments setup error:", e);
    }
  }

  return () => {
    if (unsubscribeFirestore) unsubscribeFirestore();
    if (typeof window !== "undefined") {
      window.removeEventListener("syllabus_assignments_updated", handleLocalUpdate);
    }
  };
}

export async function getAllAssignments(): Promise<Assignment[]> {
  const localList = getLocalAssignments();

  if (isFirebaseConfigured && db) {
    try {
      const fetchPromise = getDocs(collection(db, "assignments")).then((snap) => {
        if (!snap.empty) {
          const remoteList = snap.docs.map((d: any) => ({ ...d.data(), id: d.id } as Assignment));
          const merged = mergeAssignmentsLists(PUBLISHED_ASSIGNMENTS_BASELINE, localList, remoteList);
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(ASSIGNMENTS_KEY, JSON.stringify(merged));
            } catch (e) {}
          }
          return merged;
        }
        return localList;
      });

      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 10000));
      const res = await Promise.race([fetchPromise, timeoutPromise]);
      if (res && res.length > 0) {
        return res;
      }
    } catch (e) {
      console.warn("Firestore assignments fetch failed, falling back to merged local:", e);
    }
  }

  return localList;
}

export function generateAssignmentCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `ASG-${suffix}`;
}

export async function saveAssignment(assignment: Assignment): Promise<void> {
  const sanitized = sanitizeForFirestore(assignment);

  // 1. LocalStorage (with quota recovery if submissions cache filled storage)
  if (typeof window !== "undefined") {
    const saveLocal = () => {
      const deletedIds = getDeletedAssignmentIds();
      if (deletedIds.has(assignment.id)) {
        deletedIds.delete(assignment.id);
        localStorage.setItem(DELETED_ASSIGNMENTS_KEY, JSON.stringify(Array.from(deletedIds)));
      }
      const existing = getLocalAssignments();
      const merged = mergeAssignmentsLists(existing, [assignment]);
      localStorage.setItem(ASSIGNMENTS_KEY, JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent("syllabus_assignments_updated"));
    };

    try {
      saveLocal();
    } catch (e) {
      console.warn("LocalStorage quota hit while saving assignment, trimming heavy submission cache...", e);
      try {
        localStorage.removeItem(SUBMISSIONS_KEY);
        saveLocal();
      } catch (retryErr) {
        console.error("Local save assignment error after cache cleanup:", retryErr);
      }
    }
  }

  // 2. Firestore (race against 7s timeout so offline/queued writes don't hang UI, but surface real errors)
  if (isFirebaseConfigured && db) {
    const writePromise = setDoc(doc(db, "assignments", assignment.id), sanitized, { merge: true });
    const timeoutPromise = new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 7000));
    const outcome = await Promise.race([
      writePromise.then(() => "ok" as const),
      timeoutPromise
    ]);
    if (outcome === "timeout") {
      console.warn("Firestore saveAssignment timed out (write remains queued in persistent offline cache).");
    }
  }
}

/**
 * Records that a student received an assignment on their dashboard ("received")
 * or clicked Start / opened the assignment modal ("opened").
 */
const sessionRecordedReceipts = new Set<string>();

export async function recordAssignmentStudentReceipt(
  assignmentId: string,
  student: UserProfile,
  action: "received" | "opened"
): Promise<void> {
  if (!assignmentId || !student?.uid) return;
  const sessionKey = `${assignmentId}_${student.uid}_${action}`;
  if (sessionRecordedReceipts.has(sessionKey)) return;

  const nowIso = new Date().toISOString();

  const localList = getLocalAssignments();
  const target = localList.find(a => a.id === assignmentId);
  const prevReceipt = target?.studentReceipts?.[student.uid];

  // If only recording "received" and already recorded both receivedAt (and openedAt if applicable), skip redundant write
  if (action === "received" && prevReceipt?.receivedAt) {
    sessionRecordedReceipts.add(sessionKey);
    return;
  }

  sessionRecordedReceipts.add(sessionKey);

  const nextReceipt = {
    studentUid: student.uid,
    studentName: student.fullName || "Student",
    studentUsername: student.username || "",
    level: student.level || "Level 3",
    receivedAt: prevReceipt?.receivedAt || nowIso,
    openedAt: action === "opened" ? (prevReceipt?.openedAt || nowIso) : prevReceipt?.openedAt,
    openCount: action === "opened" ? ((prevReceipt?.openCount || 0) + 1) : (prevReceipt?.openCount || 0)
  };

  const sanitizedReceipt = sanitizeForFirestore(nextReceipt);

  // 1. Update LocalStorage
  if (typeof window !== "undefined" && target) {
    try {
      const updatedAssignment: Assignment = {
        ...target,
        studentReceipts: {
          ...(target.studentReceipts || {}),
          [student.uid]: sanitizedReceipt
        }
      };
      const merged = mergeAssignmentsLists(localList, [updatedAssignment]);
      localStorage.setItem(ASSIGNMENTS_KEY, JSON.stringify(merged));
    } catch (e) {}
  }

  // 2. Update Firestore with atomic dot-notation field update
  // This guarantees we NEVER overwrite any other student's receipt,
  // NEVER overwrite teacher modifications (forceAssignedStudentUids, title, dueDate),
  // and keeps payload under 150 bytes to eliminate write contention!
  if (isFirebaseConfigured && db) {
    try {
      const docRef = doc(db, "assignments", assignmentId);
      try {
        await updateDoc(docRef, {
          [`studentReceipts.${student.uid}`]: sanitizedReceipt
        });
      } catch (updErr: any) {
        // Fallback to setDoc merge only if document doesn't exist yet, but ONLY updating the student's specific key!
        await setDoc(
          docRef,
          {
            studentReceipts: {
              [student.uid]: sanitizedReceipt
            }
          },
          { merge: true }
        );
      }
    } catch (e) {
      console.warn("Firestore recordAssignmentStudentReceipt error:", e);
    }
  }
}

/**
 * Force-assigns an assignment directly to one or more students.
 * Guarantees the assignment appears on their dashboard regardless of level/trade/group filters,
 * and sends a real-time notification alert to each student.
 */
export async function forceAssignAssignmentToStudents(
  assignment: Assignment,
  targetStudents: UserProfile[],
  instructorName: string = "Josef Marie"
): Promise<Assignment> {
  const newUids = targetStudents.map(s => s.uid).filter(Boolean);
  const mergedUids = Array.from(
    new Set([...(assignment.forceAssignedStudentUids || []), ...newUids])
  );

  const updatedAssignment: Assignment = {
    ...assignment,
    status: "published",
    forceAssignedStudentUids: mergedUids,
    updatedAt: new Date().toISOString()
  };

  await saveAssignment(updatedAssignment);

  // Also dispatch real-time notifications to each student so they get an instant alert banner
  await Promise.allSettled(
    targetStudents.map(st =>
      sendStudentNotification(
        st.uid,
        instructorName,
        `📋 New Assignment Force-Assigned to You: "${assignment.title}" (${assignment.courseCode || "General"}). Open the "My Class Assignments" tab and click Start to view instructions and submit your work.`
      )
    )
  );

  return updatedAssignment;
}

/**
 * Grants a deadline extension to a specific student for an assignment, allowing them
 * to upload a new submission or edit an existing ungraded submission until extendedDueDate.
 */
export async function grantAssignmentStudentExtension(
  assignment: Assignment,
  student: UserProfile,
  extendedDueDate: string,
  reason?: string,
  instructorName: string = "Josef Marie"
): Promise<Assignment> {
  const extension: StudentDeadlineExtension = {
    studentUid: student.uid,
    studentName: student.fullName,
    extendedDueDate,
    reason: reason?.trim() || undefined,
    grantedAt: new Date().toISOString(),
    grantedBy: instructorName
  };

  const nextExtensions: Record<string, StudentDeadlineExtension> = {
    ...(assignment.studentExtensions || {}),
    [student.uid]: extension
  };

  const updatedAssignment: Assignment = {
    ...assignment,
    studentExtensions: nextExtensions,
    updatedAt: new Date().toISOString()
  };

  await saveAssignment(updatedAssignment);

  // Notify student so they know their extension was approved
  try {
    await sendStudentNotification(
      student.uid,
      instructorName,
      `⏳ Deadline Extension Approved for "${assignment.title}": Your submission/edit window is now open until ${extendedDueDate}${extension.reason ? ` (${extension.reason})` : ""}.`
    );
  } catch {}

  return updatedAssignment;
}

/**
 * Revokes a previously granted deadline extension for a specific student.
 */
export async function revokeAssignmentStudentExtension(
  assignment: Assignment,
  studentUid: string
): Promise<Assignment> {
  const nextExtensions: Record<string, StudentDeadlineExtension> = {
    ...(assignment.studentExtensions || {})
  };
  delete nextExtensions[studentUid];

  const updatedAssignment: Assignment = {
    ...assignment,
    studentExtensions: Object.keys(nextExtensions).length > 0 ? nextExtensions : undefined,
    updatedAt: new Date().toISOString()
  };

  if (isFirebaseConfigured && db) {
    try {
      await setDoc(
        doc(db, "assignments", assignment.id),
        sanitizeForFirestore({
          studentExtensions: nextExtensions,
          updatedAt: updatedAssignment.updatedAt
        }),
        { merge: true }
      );
    } catch (e) {
      console.warn("Firestore revokeAssignmentStudentExtension error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const existing = getLocalAssignments();
      const idx = existing.findIndex(a => a.id === assignment.id);
      if (idx >= 0) {
        existing[idx] = updatedAssignment;
        localStorage.setItem(ASSIGNMENTS_KEY, JSON.stringify(existing));
        window.dispatchEvent(new CustomEvent("syllabus_assignments_updated"));
      }
    } catch {}
  }

  return updatedAssignment;
}

export async function deleteAssignment(assignmentId: string): Promise<void> {
  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const deletedIds = getDeletedAssignmentIds();
      deletedIds.add(assignmentId);
      localStorage.setItem(DELETED_ASSIGNMENTS_KEY, JSON.stringify(Array.from(deletedIds)));

      const raw = localStorage.getItem(ASSIGNMENTS_KEY);
      if (raw) {
        const list: Assignment[] = JSON.parse(raw);
        localStorage.setItem(ASSIGNMENTS_KEY, JSON.stringify(list.filter(a => a.id !== assignmentId)));
      }
      window.dispatchEvent(new CustomEvent("syllabus_assignments_updated"));
    } catch (e) {}
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "assignments", assignmentId));
    } catch (e) {
      console.warn("Firestore delete assignment error:", e);
    }
  }
}

export async function getSubmissionsForAssignment(
  assignmentId: string,
  assignmentCode?: string
): Promise<AssignmentSubmission[]> {
  const normalizedCode = assignmentCode?.trim().toUpperCase();
  if (isFirebaseConfigured && db) {
    try {
      const qDirect = query(collection(db, "submissions"), where("assignmentId", "==", assignmentId));
      const qLinked = query(collection(db, "submissions"), where("linkedAssignmentId", "==", assignmentId));
      const queries = [getDocs(qDirect), getDocs(qLinked)];
      if (normalizedCode) {
        const qByCode = query(collection(db, "submissions"), where("linkedAssignmentCode", "==", normalizedCode));
        queries.push(getDocs(qByCode));
      }
      const snaps = await Promise.all(queries);
      const map = new Map<string, AssignmentSubmission>();
      snaps.forEach((snap) => {
        snap.docs.forEach(d => map.set(d.id, { ...d.data(), id: d.id } as AssignmentSubmission));
      });
      return Array.from(map.values());
    } catch (e) {
      console.warn("Firestore getSubmissionsForAssignment error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUBMISSIONS_KEY);
      if (raw) {
        const all: AssignmentSubmission[] = JSON.parse(raw);
        return all.filter(
          s =>
            s.assignmentId === assignmentId ||
            s.linkedAssignmentId === assignmentId ||
            (normalizedCode && s.linkedAssignmentCode?.trim().toUpperCase() === normalizedCode)
        );
      }
    } catch (e) {}
  }
  return [];
}

export async function getStudentSubmissions(studentUid: string): Promise<AssignmentSubmission[]> {
  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "submissions"), where("studentUid", "==", studentUid));
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as AssignmentSubmission));
      return list;
    } catch (e) {
      console.warn("Firestore getStudentSubmissions error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUBMISSIONS_KEY);
      if (raw) {
        const all: AssignmentSubmission[] = JSON.parse(raw);
        return all.filter(s => s.studentUid === studentUid);
      }
    } catch (e) {}
  }
  return [];
}

export async function saveAssignmentSubmission(submission: AssignmentSubmission): Promise<void> {
  const sanitized = sanitizeForFirestore(submission);

  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUBMISSIONS_KEY);
      const list: AssignmentSubmission[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex(s => s.id === submission.id);
      if (idx >= 0) {
        list[idx] = submission;
      } else {
        list.push(submission);
      }
      localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  // 2. Firestore (race against 4s timeout so slow network ACKs never freeze UI; persistentLocalCache syncs in background)
  if (isFirebaseConfigured && db) {
    try {
      const writePromise = setDoc(doc(db, "submissions", submission.id), sanitized, { merge: true });
      const timeoutPromise = new Promise<void>((resolve) => setTimeout(resolve, 4000));
      await Promise.race([writePromise, timeoutPromise]);
    } catch (e) {
      console.error("Firestore saveAssignmentSubmission error:", e);
    }
  }
}

export async function deleteAssignmentSubmission(submissionId: string): Promise<void> {
  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUBMISSIONS_KEY);
      if (raw) {
        const list: AssignmentSubmission[] = JSON.parse(raw);
        const filtered = list.filter(s => s.id !== submissionId);
        localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(filtered));
      }
    } catch (e) {
      console.warn("LocalStorage deleteAssignmentSubmission error:", e);
    }
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "submissions", submissionId));
    } catch (e) {
      console.error("Firestore deleteAssignmentSubmission error:", e);
    }
  }
}

function cacheSubmissionsSafely(list: AssignmentSubmission[]): void {
  if (typeof window === "undefined") return;
  try {
    // Strip large inline base64 blobs from localStorage mirror (full payloads remain in Firestore/IndexedDB)
    const compact = list.map((sub) => {
      if (sub.fileData?.base64Url && sub.fileData.base64Url.length > 4096) {
        return {
          ...sub,
          fileData: {
            name: sub.fileData.name,
            size: sub.fileData.size,
            type: sub.fileData.type,
          },
        };
      }
      return sub;
    });
    localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(compact));
  } catch (e) {}
}

export function getLocalSubmissions(): AssignmentSubmission[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SUBMISSIONS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

export function subscribeToSubmissions(callback: (submissions: AssignmentSubmission[]) => void): () => void {
  const local = getLocalSubmissions();
  if (local && local.length > 0) callback(local);

  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "submissions"));
      const unsubscribe = onSnapshot(q, (snap) => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as AssignmentSubmission));
        list.sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());
        cacheSubmissionsSafely(list);
        callback(list);
      }, (err) => {
        console.warn("Firestore submissions subscription failed:", err);
        callback(getLocalSubmissions());
      });
      return unsubscribe;
    } catch (e) {
      console.warn("subscribeToSubmissions error:", e);
    }
  }

  callback(local);
  return () => {};
}

/**
 * Student-scoped submissions listener: ONLY queries documents where studentUid matches.
 * Prevents reading hundreds of submissions across all other students in Firestore.
 */
export function subscribeToStudentSubmissions(
  studentUid: string,
  callback: (submissions: AssignmentSubmission[]) => void
): () => void {
  if (!studentUid) {
    callback([]);
    return () => {};
  }

  // 1. Instant local cache emission (filtered to this student only)
  const local = getLocalSubmissions().filter(s => s.studentUid === studentUid);
  if (local && local.length > 0) callback(local);

  // 2. Scoped Firestore listener with where("studentUid", "==", studentUid)
  if (isFirebaseConfigured && db) {
    try {
      const q = query(
        collection(db, "submissions"),
        where("studentUid", "==", studentUid)
      );
      const unsubscribe = onSnapshot(q, (snap) => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as AssignmentSubmission));
        list.sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());
        callback(list);
      }, (err) => {
        console.warn("Firestore student submissions subscription failed:", err);
        callback(local);
      });
      return unsubscribe;
    } catch (e) {
      console.warn("subscribeToStudentSubmissions error:", e);
    }
  }

  callback(local);
  return () => {};
}

export async function getAllSubmissions(): Promise<AssignmentSubmission[]> {
  // 1. Fast local cache
  const localList = getLocalSubmissions();
  const hasLocal = localList.length > 0;

  // 2. Fetch from Firestore
  if (isFirebaseConfigured && db) {
    try {
      const fetchPromise = getDocs(collection(db, "submissions")).then((snap) => {
        if (!snap.empty) {
          const list = snap.docs.map((d: any) => ({ ...d.data(), id: d.id } as AssignmentSubmission));
          list.sort((a: AssignmentSubmission, b: AssignmentSubmission) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());
          cacheSubmissionsSafely(list);
          return list;
        }
        return [];
      });

      const timeoutMs = hasLocal ? 2500 : 8000;
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
      const res = await Promise.race([fetchPromise, timeoutPromise]);
      if (res && res.length > 0) return res;
    } catch (e) {
      console.warn("Firestore getAllSubmissions error:", e);
    }
  }

  return localList;
}

export async function getSubmissionsForCourse(courseCode: string): Promise<AssignmentSubmission[]> {
  const all = await getAllSubmissions();
  return all.filter(s => s.courseCode === courseCode);
}

// ==========================================
// STUDENT STUDY & PROJECT GROUPS SYSTEM
// ==========================================

const GROUPS_KEY = "syllabus_platform_groups_v1";

export function getLocalGroups(): StudentGroup[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(GROUPS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

export function subscribeToGroups(callback: (groups: StudentGroup[]) => void): () => void {
  const local = getLocalGroups();
  if (local && local.length > 0) callback(local);

  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "groups"));
      const unsubscribe = onSnapshot(q, (snap) => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as StudentGroup));
        list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(GROUPS_KEY, JSON.stringify(list));
          } catch (e) {}
        }
        callback(list);
      }, (err) => {
        console.warn("Firestore groups subscription failed:", err);
        callback(getLocalGroups());
      });
      return unsubscribe;
    } catch (e) {
      console.warn("subscribeToGroups error:", e);
    }
  }

  callback(local);
  return () => {};
}

// Helper: generate friendly join code (e.g., "GRP-782")
export function generateGroupJoinCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `GRP-${suffix}`;
}

export async function getAllGroups(): Promise<StudentGroup[]> {
  // 1. Fast local cache
  const localList = getLocalGroups();
  const hasLocal = localList.length > 0;

  // 2. Fetch from Firestore
  if (isFirebaseConfigured && db) {
    try {
      const fetchPromise = getDocs(collection(db, "groups")).then((snap) => {
        if (!snap.empty) {
          const list = snap.docs.map((d: any) => ({ ...d.data(), id: d.id } as StudentGroup));
          list.sort((a: StudentGroup, b: StudentGroup) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(GROUPS_KEY, JSON.stringify(list));
            } catch (e) {}
          }
          return list;
        }
        return [];
      });

      const timeoutMs = hasLocal ? 2500 : 8000;
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
      const res = await Promise.race([fetchPromise, timeoutPromise]);
      if (res && res.length > 0) return res;
    } catch (e) {
      console.warn("Firestore getAllGroups error, using local fallback:", e);
    }
  }

  return localList;
}

export async function getGroupsForCourse(courseCode: string): Promise<StudentGroup[]> {
  const all = await getAllGroups();
  // Groups are class-wide: return any group created for this course, or class-wide groups ("all" or unset)
  return all.filter(g => !g.courseCode || g.courseCode === "all" || g.courseCode === courseCode);
}

export async function getStudentGroups(studentUid: string): Promise<StudentGroup[]> {
  const all = await getAllGroups();
  return all.filter(g => g.members && g.members.some(m => m.uid === studentUid));
}

export async function saveGroup(group: StudentGroup): Promise<void> {
  const sanitized = sanitizeForFirestore(group);

  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(GROUPS_KEY);
      const list: StudentGroup[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex(g => g.id === group.id);
      if (idx >= 0) {
        list[idx] = group;
      } else {
        list.push(group);
      }
      localStorage.setItem(GROUPS_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "groups", group.id), sanitized, { merge: true });
    } catch (e) {
      console.error("Firestore saveGroup error:", e);
    }
  }
}

export async function deleteGroup(groupId: string): Promise<void> {
  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(GROUPS_KEY);
      if (raw) {
        const list: StudentGroup[] = JSON.parse(raw);
        const filtered = list.filter(g => g.id !== groupId);
        localStorage.setItem(GROUPS_KEY, JSON.stringify(filtered));
      }
    } catch (e) {}
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "groups", groupId));
    } catch (e) {
      console.error("Firestore deleteGroup error:", e);
    }
  }
}

export async function joinGroupByCode(
  student: UserProfile, 
  joinCode: string
): Promise<{ success: boolean; message: string; group?: StudentGroup }> {
  const code = joinCode.trim().toUpperCase();
  if (!code) {
    return { success: false, message: "Please enter a valid group join code." };
  }

  const all = await getAllGroups();
  const group = all.find(g => g.joinCode.trim().toUpperCase() === code);

  if (!group) {
    return { success: false, message: `No active study group found matching code "${code}".` };
  }

  if (group.isLocked) {
    return { success: false, message: "This group has been locked by the instructor. New members cannot join." };
  }

  if (group.members.some(m => m.uid === student.uid)) {
    return { success: false, message: "You are already a registered member of this group!" };
  }

  if (group.members.length >= group.maxMembers) {
    return { success: false, message: `This group has reached its maximum capacity of ${group.maxMembers} members.` };
  }

  // Strict Policy: No student can join two groups (even for different courses/modules)
  const existingGroup = all.find(
    g => g.id !== group.id && g.members.some(m => m.uid === student.uid)
  );
  if (existingGroup) {
    return { 
      success: false, 
      message: `You are already enrolled in "${existingGroup.name}". In this class, each student can only belong to one group across all courses. Please leave "${existingGroup.name}" before joining another group.` 
    };
  }

  // Add member
  const newMember: GroupMember = {
    uid: student.uid,
    fullName: student.fullName,
    username: student.username,
    joinedAt: new Date().toISOString(),
    isLeader: false
  };

  const updatedGroup: StudentGroup = {
    ...group,
    members: [...group.members, newMember],
    updatedAt: new Date().toISOString()
  };

  await saveGroup(updatedGroup);
  return { success: true, message: `Successfully joined "${group.name}"!`, group: updatedGroup };
}

export async function leaveGroup(
  studentUid: string, 
  groupId: string
): Promise<{ success: boolean; message: string }> {
  const all = await getAllGroups();
  const group = all.find(g => g.id === groupId);

  if (!group) {
    return { success: false, message: "Group not found." };
  }

  if (group.isLocked) {
    return { success: false, message: "Group membership has been locked by the course instructor." };
  }

  const isMember = group.members.some(m => m.uid === studentUid);
  if (!isMember) {
    return { success: false, message: "You are not a member of this group." };
  }

  const remaining = group.members.filter(m => m.uid !== studentUid);

  if (remaining.length === 0) {
    // Delete empty group
    await deleteGroup(groupId);
    return { success: true, message: "Left group. As the last member, the group was disbanded." };
  }

  // If the student leaving was the leader, promote next member
  const wasLeader = group.members.find(m => m.uid === studentUid)?.isLeader;
  if (wasLeader) {
    remaining[0].isLeader = true;
  }

  const updatedGroup: StudentGroup = {
    ...group,
    members: remaining,
    leaderName: remaining.find(m => m.isLeader)?.fullName || remaining[0].fullName,
    updatedAt: new Date().toISOString()
  };

  await saveGroup(updatedGroup);
  return { success: true, message: "You have left the group." };
}

export async function toggleGroupLock(groupId: string, isLocked: boolean): Promise<void> {
  const all = await getAllGroups();
  const group = all.find(g => g.id === groupId);
  if (group) {
    group.isLocked = isLocked;
    group.updatedAt = new Date().toISOString();
    await saveGroup(group);
  }
}

export async function addMemberToGroup(
  groupId: string, 
  student: UserProfile
): Promise<{ success: boolean; message: string }> {
  const all = await getAllGroups();
  const group = all.find(g => g.id === groupId);
  if (!group) return { success: false, message: "Group not found." };

  if (group.members.some(m => m.uid === student.uid)) {
    return { success: false, message: "Student is already in this group." };
  }

  // Strict Policy: Student cannot be in two groups anywhere in the class
  const existingGroup = all.find(g => g.id !== groupId && g.members.some(m => m.uid === student.uid));
  if (existingGroup) {
    return {
      success: false,
      message: `${student.fullName} is already enrolled in "${existingGroup.name}". A student can belong to only one group. Please remove them from "${existingGroup.name}" before adding them here.`
    };
  }

  const newMember: GroupMember = {
    uid: student.uid,
    fullName: student.fullName,
    username: student.username,
    joinedAt: new Date().toISOString(),
    isLeader: group.members.length === 0
  };

  group.members.push(newMember);
  // Admin override: Automatically expand group capacity if members exceed previous max
  if (group.members.length > group.maxMembers) {
    group.maxMembers = group.members.length;
  }
  group.updatedAt = new Date().toISOString();
  await saveGroup(group);
  return { success: true, message: `Added ${student.fullName} to ${group.name}.` };
}

export async function updateGroupCapacity(
  groupId: string,
  newMaxMembers: number
): Promise<{ success: boolean; message: string }> {
  const all = await getAllGroups();
  const group = all.find(g => g.id === groupId);
  if (!group) return { success: false, message: "Group not found." };

  const parsed = Math.max(group.members.length, Math.max(2, Number(newMaxMembers) || group.members.length));
  group.maxMembers = parsed;
  group.updatedAt = new Date().toISOString();
  await saveGroup(group);
  return { success: true, message: `Updated group capacity to ${parsed} members.` };
}

export async function removeMemberFromGroup(
  groupId: string, 
  studentUid: string
): Promise<{ success: boolean; message: string }> {
  return leaveGroup(studentUid, groupId);
}

// Teacher Auto-Balance / Divide Class into Groups
export async function autoGenerateGroups(
  courseCode: string,
  courseTitle: string,
  tradeId: string,
  level: StudentLevel,
  students: UserProfile[],
  groupSize: number = 4
): Promise<StudentGroup[]> {
  // 1. Fetch ALL existing groups across the entire class/system
  const allGroups = await getAllGroups();
  const enrolledUids = new Set<string>();
  allGroups.forEach(g => {
    g.members.forEach(m => enrolledUids.add(m.uid));
  });

  // 2. Filter unassigned students (students not enrolled in ANY group)
  const unassigned = students.filter(s => !enrolledUids.has(s.uid) && s.status === 'approved');
  if (unassigned.length === 0) {
    return [];
  }

  // 3. Shuffle students randomly
  const shuffled = [...unassigned].sort(() => Math.random() - 0.5);

  // 4. Divide into teams
  const generated: StudentGroup[] = [];
  const existingClassGroups = allGroups.filter(g => g.level === level);
  let teamNumber = existingClassGroups.length + 1;

  for (let i = 0; i < shuffled.length; i += groupSize) {
    const chunk = shuffled.slice(i, i + groupSize);
    const prefix = courseCode && courseCode !== "all" ? courseCode.toLowerCase() : "class";
    const groupId = `grp_${prefix}_${Date.now()}_${teamNumber}`;
    const joinCode = generateGroupJoinCode();

    const members: GroupMember[] = chunk.map((st, idx) => ({
      uid: st.uid,
      fullName: st.fullName,
      username: st.username,
      joinedAt: new Date().toISOString(),
      isLeader: idx === 0
    }));

    const displayName = courseCode && courseCode !== "all"
      ? `Team ${teamNumber} (${level} - ${courseCode})`
      : `Team ${teamNumber} (${level} Class)`;

    const newGroup: StudentGroup = {
      id: groupId,
      name: displayName,
      courseCode: courseCode || "all",
      courseTitle: courseTitle || "All Class Assignments",
      tradeId,
      level,
      joinCode,
      createdByUid: "teacher_auto",
      leaderName: members[0].fullName,
      members,
      maxMembers: Math.max(groupSize, members.length),
      isLocked: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await saveGroup(newGroup);
    generated.push(newGroup);
    teamNumber++;
  }

  return generated;
}

// Grade a group submission and cascade score & feedback to all members
export async function gradeGroupSubmission(
  submission: AssignmentSubmission,
  score: number,
  feedback: string,
  gradedBy: string
): Promise<void> {
  const gradedAt = new Date().toISOString();

  // 1. Update the primary submission
  const updatedSubmission: AssignmentSubmission = {
    ...submission,
    status: "graded",
    score,
    feedback: feedback.trim(),
    gradedAt,
    gradedBy
  };
  await saveAssignmentSubmission(updatedSubmission);

  // 2. Cascade score & feedback across all group members in parallel
  if (submission.groupMembers && submission.groupMembers.length > 0) {
    const memberWrites = submission.groupMembers
      .filter((member) => member.uid !== submission.studentUid)
      .map((member) => {
        const memberSubId = `${submission.assignmentId}_${member.uid}`;
        const memberSubmission: AssignmentSubmission = {
          ...updatedSubmission,
          id: memberSubId,
          studentUid: member.uid,
          studentName: member.fullName,
          studentUsername: member.username
        };
        return saveAssignmentSubmission(memberSubmission);
      });
    await Promise.all(memberWrites);
  }
}

// ==========================================
// GROUP PRESENTATION EVALUATIONS & GRADES
// ==========================================
export const GROUP_EVALUATIONS_KEY = "syllabus_platform_group_evaluations_v1";

export async function saveGroupEvaluation(evaluation: GroupEvaluation): Promise<void> {
  const sanitized = sanitizeForFirestore(evaluation);

  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(GROUP_EVALUATIONS_KEY);
      const list: GroupEvaluation[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex(e => e.id === evaluation.id);
      if (idx >= 0) {
        list[idx] = evaluation;
      } else {
        list.unshift(evaluation);
      }
      localStorage.setItem(GROUP_EVALUATIONS_KEY, JSON.stringify(list));
    } catch (e) {
      console.warn("LocalStorage saveGroupEvaluation error:", e);
    }
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "group_evaluations", evaluation.id), sanitized, { merge: true });
    } catch (e) {
      console.warn("Firestore saveGroupEvaluation error:", e);
    }
  }
}

export async function getAllGroupEvaluations(): Promise<GroupEvaluation[]> {
  // 1. Fast local cache
  let localList: GroupEvaluation[] = [];
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(GROUP_EVALUATIONS_KEY);
      if (raw) localList = JSON.parse(raw);
    } catch (e) {}
  }

  // 2. Fetch from Firestore
  if (isFirebaseConfigured && db) {
    try {
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500));
      const fetchPromise = getDocs(collection(db, "group_evaluations"));
      const snap: any = await Promise.race([fetchPromise, timeoutPromise]);

      if (snap && !snap.empty) {
        const list = snap.docs.map((d: any) => ({ ...d.data(), id: d.id } as GroupEvaluation));
        list.sort((a: GroupEvaluation, b: GroupEvaluation) => new Date(b.evaluatedAt || 0).getTime() - new Date(a.evaluatedAt || 0).getTime());
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(GROUP_EVALUATIONS_KEY, JSON.stringify(list));
          } catch (e) {}
        }
        return list;
      }
    } catch (e) {
      console.warn("Firestore getAllGroupEvaluations error, using local fallback:", e);
    }
  }

  return localList;
}

export async function getGroupEvaluations(groupId: string): Promise<GroupEvaluation[]> {
  const all = await getAllGroupEvaluations();
  return all.filter(e => e.groupId === groupId);
}

export async function getStudentGroupEvaluations(studentUid: string): Promise<GroupEvaluation[]> {
  const all = await getAllGroupEvaluations();
  return all.filter(e => e.members && Boolean(e.members[studentUid]));
}

export async function deleteGroupEvaluation(evalId: string): Promise<void> {
  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(GROUP_EVALUATIONS_KEY);
      if (raw) {
        const list: GroupEvaluation[] = JSON.parse(raw);
        const filtered = list.filter(e => e.id !== evalId);
        localStorage.setItem(GROUP_EVALUATIONS_KEY, JSON.stringify(filtered));
      }
    } catch (e) {}
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "group_evaluations", evalId));
    } catch (e) {
      console.warn("Firestore deleteGroupEvaluation error:", e);
    }
  }
}

// ==========================================
// EXAMS, QUIZZES & STUDENT ATTEMPTS
// ==========================================
const EXAMS_KEY = "syllabus_platform_exams_v1";
const EXAM_ATTEMPTS_KEY = "syllabus_platform_exam_attempts_v1";

export async function saveExam(exam: Exam): Promise<void> {
  const sanitized = sanitizeForFirestore(exam);

  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAMS_KEY);
      const list: Exam[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex(e => e.id === exam.id);
      if (idx >= 0) {
        list[idx] = exam;
      } else {
        list.unshift(exam);
      }
      localStorage.setItem(EXAMS_KEY, JSON.stringify(list));
    } catch (e) {
      console.error("Local save exam error:", e);
    }
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "exams", exam.id), sanitized, { merge: true });
    } catch (e) {
      console.error("Firestore save exam error:", e);
    }
  }
}

export async function deleteExam(examId: string): Promise<void> {
  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAMS_KEY);
      if (raw) {
        const list: Exam[] = JSON.parse(raw);
        localStorage.setItem(EXAMS_KEY, JSON.stringify(list.filter(e => e.id !== examId)));
      }
    } catch (e) {}
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "exams", examId));
    } catch (e) {
      console.warn("Firestore delete exam error:", e);
    }
  }
}

export async function getExams(courseCode?: string, level?: string, tradeId?: string): Promise<Exam[]> {
  let exams: Exam[] = [];

  // 1. Try Firestore
  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "exams"));
      exams = snap.docs.map(d => ({ ...d.data(), id: d.id } as Exam));
      if (typeof window !== "undefined" && exams.length > 0) {
        localStorage.setItem(EXAMS_KEY, JSON.stringify(exams));
      }
    } catch (e) {
      console.warn("Firestore getExams error, using local fallback:", e);
    }
  }

  // 2. Local fallback if empty or offline
  if (exams.length === 0 && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAMS_KEY);
      if (raw) {
        exams = JSON.parse(raw);
      }
    } catch (e) {}
  }

  // 3. Filter if requested
  return exams.filter(e => {
    if (courseCode && courseCode !== "all" && e.courseCode !== courseCode) return false;
    if (level && level !== "all" && e.level !== "all" && e.level !== level) return false;
    if (tradeId && tradeId !== "all" && e.tradeId !== "all" && e.tradeId !== tradeId) return false;
    return true;
  });
}

export async function getExamById(examId: string): Promise<Exam | null> {
  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDoc(doc(db, "exams", examId));
      if (snap.exists()) {
        return { ...snap.data(), id: snap.id } as Exam;
      }
    } catch (e) {}
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAMS_KEY);
      if (raw) {
        const list: Exam[] = JSON.parse(raw);
        return list.find(e => e.id === examId) || null;
      }
    } catch (e) {}
  }
  return null;
}

export function subscribeToExams(callback: (exams: Exam[]) => void): () => void {
  let localFired = false;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAMS_KEY);
      if (raw) {
        callback(JSON.parse(raw));
        localFired = true;
      }
    } catch (e) {}
  }

  if (!isFirebaseConfigured || !db) {
    return () => {};
  }

  try {
    const unsub = onSnapshot(collection(db, "exams"), (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as Exam));
      if (typeof window !== "undefined") {
        localStorage.setItem(EXAMS_KEY, JSON.stringify(list));
      }
      callback(list);
    }, (err) => {
      console.warn("subscribeToExams error:", err);
      if (!localFired) {
        getExams().then(callback);
      }
    });
    return unsub;
  } catch (e) {
    return () => {};
  }
}

// ATTEMPTS & SUBMISSIONS
export async function saveExamAttempt(attempt: ExamAttempt): Promise<void> {
  const sanitized = sanitizeForFirestore(attempt);

  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAM_ATTEMPTS_KEY);
      const list: ExamAttempt[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex(a => a.id === attempt.id);
      if (idx >= 0) {
        list[idx] = attempt;
      } else {
        list.unshift(attempt);
      }
      localStorage.setItem(EXAM_ATTEMPTS_KEY, JSON.stringify(list));

      // Also maintain student-specific cache for instant low-latency loading
      const studentKey = `${EXAM_ATTEMPTS_KEY}_${attempt.studentUid}`;
      const studentRaw = localStorage.getItem(studentKey);
      const studentList: ExamAttempt[] = studentRaw ? JSON.parse(studentRaw) : [];
      const sIdx = studentList.findIndex(a => a.id === attempt.id);
      if (sIdx >= 0) {
        studentList[sIdx] = attempt;
      } else {
        studentList.unshift(attempt);
      }
      localStorage.setItem(studentKey, JSON.stringify(studentList));
    } catch (e) {
      console.error("Local save attempt error:", e);
    }
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "exam_attempts", attempt.id), sanitized, { merge: true });
    } catch (e) {
      console.error("Firestore save attempt error:", e);
    }
  }
}

export async function getAllExamAttempts(): Promise<ExamAttempt[]> {
  let list: ExamAttempt[] = [];

  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "exam_attempts"));
      list = snap.docs.map(d => ({ ...d.data(), id: d.id } as ExamAttempt));
      if (typeof window !== "undefined" && list.length > 0) {
        localStorage.setItem(EXAM_ATTEMPTS_KEY, JSON.stringify(list));
      }
    } catch (e) {
      console.warn("Firestore getAllExamAttempts error:", e);
    }
  }

  if (list.length === 0 && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAM_ATTEMPTS_KEY);
      if (raw) list = JSON.parse(raw);
    } catch (e) {}
  }

  return list;
}

export async function getExamAttemptsForStudent(studentUid: string): Promise<ExamAttempt[]> {
  let list: ExamAttempt[] = [];
  const studentKey = `${EXAM_ATTEMPTS_KEY}_${studentUid}`;

  // 1. Instant Cache (for low internet / offline speed)
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(studentKey);
      if (raw) list = JSON.parse(raw);
    } catch (e) {}
  }

  // 2. Targeted query for this student only
  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "exam_attempts"), where("studentUid", "==", studentUid));
      const snap = await getDocs(q);
      const fetched = snap.docs.map(d => ({ ...d.data(), id: d.id } as ExamAttempt));
      if (typeof window !== "undefined" && fetched.length > 0) {
        localStorage.setItem(studentKey, JSON.stringify(fetched));
      }
      return fetched;
    } catch (e) {
      console.warn("Firestore getExamAttemptsForStudent error:", e);
    }
  }

  // 3. Fallback to generic local cache if student cache was empty
  if (list.length === 0 && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAM_ATTEMPTS_KEY);
      if (raw) {
        const all: ExamAttempt[] = JSON.parse(raw);
        list = all.filter(a => a.studentUid === studentUid);
      }
    } catch (e) {}
  }

  return list;
}

export const getStudentExamAttempts = getExamAttemptsForStudent;

export async function getExamAttemptsForExam(examId: string): Promise<ExamAttempt[]> {
  const all = await getAllExamAttempts();
  return all.filter(a => a.examId === examId);
}

export function subscribeToExamAttempts(examId: string, callback: (attempts: ExamAttempt[]) => void): () => void {
  if (!isFirebaseConfigured || !db) {
    getExamAttemptsForExam(examId).then(callback);
    return () => {};
  }

  try {
    const q = query(collection(db, "exam_attempts"), where("examId", "==", examId));
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as ExamAttempt));
      callback(list);
    }, (err) => {
      console.warn("subscribeToExamAttempts error:", err);
      getExamAttemptsForExam(examId).then(callback);
    });
    return unsub;
  } catch (e) {
    getExamAttemptsForExam(examId).then(callback);
    return () => {};
  }
}

export function subscribeToAllExamAttempts(callback: (attempts: ExamAttempt[]) => void): () => void {
  // 1. Instant local cache emission (0ms)
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAM_ATTEMPTS_KEY);
      if (raw) {
        const cached: ExamAttempt[] = JSON.parse(raw);
        callback(cached);
      }
    } catch {}
  }

  if (!isFirebaseConfigured || !db) {
    getAllExamAttempts().then(callback);
    return () => {};
  }

  try {
    const unsub = onSnapshot(collection(db, "exam_attempts"), (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as ExamAttempt));
      if (typeof window !== "undefined" && list.length > 0) {
        try {
          localStorage.setItem(EXAM_ATTEMPTS_KEY, JSON.stringify(list));
        } catch {}
      }
      callback(list);
    }, (err) => {
      console.warn("subscribeToAllExamAttempts error:", err);
      getAllExamAttempts().then(callback);
    });
    return unsub;
  } catch (e) {
    getAllExamAttempts().then(callback);
    return () => {};
  }
}

/**
 * Student-scoped exam attempts listener: ONLY queries documents where studentUid matches.
 * Prevents reading hundreds of exam attempts across all other students in Firestore.
 */
export function subscribeToStudentExamAttempts(
  studentUid: string,
  callback: (attempts: ExamAttempt[]) => void
): () => void {
  if (!studentUid) {
    callback([]);
    return () => {};
  }

  // 1. Instant local cache emission (filtered to this student only)
  let localAttempts: ExamAttempt[] = [];
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(EXAM_ATTEMPTS_KEY);
      if (raw) {
        localAttempts = (JSON.parse(raw) as ExamAttempt[]).filter(a => a.studentUid === studentUid);
        if (localAttempts.length > 0) callback(localAttempts);
      }
    } catch {}
  }

  if (!isFirebaseConfigured || !db) {
    getStudentExamAttempts(studentUid).then(callback);
    return () => {};
  }

  try {
    const q = query(
      collection(db, "exam_attempts"),
      where("studentUid", "==", studentUid)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as ExamAttempt));
      callback(list);
    }, (err) => {
      console.warn("subscribeToStudentExamAttempts error:", err);
      callback(localAttempts);
    });
    return unsub;
  } catch (e) {
    console.warn("subscribeToStudentExamAttempts failed:", e);
    callback(localAttempts);
    return () => {};
  }
}

// AUTO-GRADING ENGINE
export function calculateAutoGrade(
  exam: Exam,
  answers: Record<string, any>,
  drawnQuestionIds?: string[]
): {
  score: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  questionGrades: Record<string, QuestionGrade>;
  hasSubjectiveQuestions: boolean;
} {
  let score = 0;
  const activeQuestions =
    drawnQuestionIds && drawnQuestionIds.length > 0
      ? exam.questions.filter((q) => drawnQuestionIds.includes(q.id))
      : exam.questions;
  let maxScore =
    drawnQuestionIds && drawnQuestionIds.length > 0
      ? activeQuestions.reduce((acc, q) => acc + (q.points || 1), 0)
      : exam.totalPoints || activeQuestions.reduce((acc, q) => acc + (q.points || 1), 0);
  const questionGrades: Record<string, QuestionGrade> = {};
  let hasSubjectiveQuestions = false;

  activeQuestions.forEach((q) => {
    const studentAns = answers[q.id];
    const points = q.points || 1;

    if (q.type === "multiple_choice") {
      const isCorrect = String(studentAns ?? "").trim() === String(q.correctAnswer ?? "").trim();
      const awarded = isCorrect ? points : 0;
      score += awarded;
      questionGrades[q.id] = {
        awardedPoints: awarded,
        maxPoints: points,
        autoGraded: true,
        feedback: isCorrect ? "Correct answer" : "Incorrect selection"
      };
    } else if (q.type === "true_false") {
      const isCorrect = String(studentAns).toLowerCase() === String(q.correctAnswer).toLowerCase();
      const awarded = isCorrect ? points : 0;
      score += awarded;
      questionGrades[q.id] = {
        awardedPoints: awarded,
        maxPoints: points,
        autoGraded: true,
        feedback: isCorrect ? "Correct" : "Incorrect"
      };
    } else if (q.type === "multiple_select") {
      const correctArr = Array.isArray(q.correctAnswer) ? q.correctAnswer.map(String) : [];
      const studentArr = Array.isArray(studentAns) ? studentAns.map(String) : [];
      
      const isExactMatch = correctArr.length === studentArr.length && 
        correctArr.every(val => studentArr.includes(val));
      
      const awarded = isExactMatch ? points : 0;
      score += awarded;
      questionGrades[q.id] = {
        awardedPoints: awarded,
        maxPoints: points,
        autoGraded: true,
        feedback: isExactMatch ? "All correct choices selected" : "Incomplete or incorrect selections"
      };
    } else if (q.type === "short_answer" || q.type === "predict_output") {
      const correctStr = String(q.correctAnswer ?? "").trim().toLowerCase();
      const studentStr = String(studentAns ?? "").trim().toLowerCase();
      const isCorrect = correctStr === studentStr;
      const awarded = isCorrect ? points : 0;
      score += awarded;
      questionGrades[q.id] = {
        awardedPoints: awarded,
        maxPoints: points,
        autoGraded: true,
        feedback: isCorrect ? "Exact match" : "Does not match expected terminal output"
      };
    } else if (q.type === "code_completion") {
      const blanks = q.codeBlanks || [];
      if (blanks.length > 0) {
        let correctCount = 0;
        const studentObj = (typeof studentAns === "object" && studentAns !== null) ? studentAns : {};

        blanks.forEach((b, bIdx) => {
          const rawVal = studentObj[b.id] ?? studentObj[String(bIdx + 1)] ?? studentObj[String(bIdx)] ?? "";
          const userVal = String(rawVal).trim().toLowerCase();
          const isMatch = b.acceptedAnswers.some(ans => ans.trim().toLowerCase() === userVal);
          if (isMatch) correctCount++;
        });

        // Award proportional points
        const awarded = Math.round((correctCount / blanks.length) * points);
        score += awarded;
        questionGrades[q.id] = {
          awardedPoints: awarded,
          maxPoints: points,
          autoGraded: true,
          feedback: correctCount === blanks.length 
            ? "All code blanks filled correctly!" 
            : `${correctCount} of ${blanks.length} code blanks correct`
        };
      } else {
        // Fallback: single answer comparison
        const correctStr = String(q.correctAnswer ?? "").trim().toLowerCase();
        const studentStr = String(studentAns ?? "").trim().toLowerCase();
        const isCorrect = correctStr === studentStr;
        const awarded = isCorrect ? points : 0;
        score += awarded;
        questionGrades[q.id] = {
          awardedPoints: awarded,
          maxPoints: points,
          autoGraded: true,
          feedback: isCorrect ? "Code blank filled correctly" : "Code token did not match"
        };
      }
    } else if (q.type === "code_ordering") {
      const expectedLines = Array.isArray(q.codeLines) && q.codeLines.length > 0
        ? q.codeLines
        : (Array.isArray(q.correctAnswer) ? q.correctAnswer : []);
      
      const studentLines = Array.isArray(studentAns) ? studentAns : [];

      const isExactMatch = expectedLines.length > 0 &&
        expectedLines.length === studentLines.length &&
        expectedLines.every((line, idx) => String(line).trim() === String(studentLines[idx]).trim());

      const awarded = isExactMatch ? points : 0;
      score += awarded;
      questionGrades[q.id] = {
        awardedPoints: awarded,
        maxPoints: points,
        autoGraded: true,
        feedback: isExactMatch ? "Code lines ordered correctly!" : "Sequence order is incorrect"
      };
    } else {
      // essay / subjective: pending teacher evaluation
      hasSubjectiveQuestions = true;
      questionGrades[q.id] = {
        awardedPoints: 0,
        maxPoints: points,
        autoGraded: false,
        feedback: "Pending instructor review"
      };
    }
  });

  const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
  const passed = percentage >= (exam.passPercentage || 70);

  return {
    score,
    maxScore,
    percentage,
    passed,
    questionGrades,
    hasSubjectiveQuestions
  };
}

// ============================================================================
// LIVE EXAM PROCTORING & REAL-TIME HALL MONITOR
// ============================================================================
const LIVE_PROCTORING_STORAGE_KEY = "syllabus_platform_live_proctoring_v1";

export async function saveLiveProctoringSession(session: LiveProctoringSession): Promise<void> {
  const sanitized = sanitizeForFirestore(session);

  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LIVE_PROCTORING_STORAGE_KEY);
      const list: LiveProctoringSession[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex(s => s.id === session.id);
      if (idx >= 0) {
        list[idx] = session;
      } else {
        list.unshift(session);
      }
      localStorage.setItem(LIVE_PROCTORING_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      console.warn("Local save live session error:", e);
    }
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "live_exam_sessions", session.id), sanitized, { merge: true });
    } catch (e) {
      console.warn("Firestore save live session error:", e);
    }
  }
}

export async function getLiveProctoringSessions(): Promise<LiveProctoringSession[]> {
  let list: LiveProctoringSession[] = [];

  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "live_exam_sessions"));
      list = snap.docs.map(d => ({ ...d.data(), id: d.id } as LiveProctoringSession));
      if (typeof window !== "undefined" && list.length > 0) {
        localStorage.setItem(LIVE_PROCTORING_STORAGE_KEY, JSON.stringify(list));
      }
    } catch (e) {
      console.warn("Firestore getLiveProctoringSessions error:", e);
    }
  }

  if (list.length === 0 && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LIVE_PROCTORING_STORAGE_KEY);
      if (raw) list = JSON.parse(raw);
    } catch (e) {}
  }

  return list;
}

export function subscribeToLiveProctoringSessions(callback: (sessions: LiveProctoringSession[]) => void): () => void {
  let localFired = false;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LIVE_PROCTORING_STORAGE_KEY);
      if (raw) {
        const list: LiveProctoringSession[] = JSON.parse(raw);
        callback(list);
        localFired = true;
      }
    } catch (e) {}
  }

  if (!isFirebaseConfigured || !db) {
    return () => {};
  }

  try {
    const unsub = onSnapshot(collection(db, "live_exam_sessions"), (snap) => {
      const sessions = snap.docs.map(d => ({ ...d.data(), id: d.id } as LiveProctoringSession));
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(LIVE_PROCTORING_STORAGE_KEY, JSON.stringify(sessions));
        } catch (e) {}
      }
      callback(sessions);
    }, (err) => {
      console.warn("Firestore live sessions subscription error:", err);
      if (!localFired) getLiveProctoringSessions().then(callback);
    });

    return unsub;
  } catch (e) {
    console.warn("Failed to subscribe to live exam sessions:", e);
    return () => {};
  }
}

export function subscribeToStudentLiveSession(
  studentUid: string, 
  examId: string, 
  callback: (session: LiveProctoringSession | null) => void
): () => void {
  const sessionId = `${examId}_${studentUid}`;

  if (!isFirebaseConfigured || !db) {
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(LIVE_PROCTORING_STORAGE_KEY);
        if (raw) {
          const list: LiveProctoringSession[] = JSON.parse(raw);
          const found = list.find(s => s.id === sessionId);
          callback(found || null);
        }
      } catch (e) {}
    }
    return () => {};
  }

  try {
    const unsub = onSnapshot(doc(db, "live_exam_sessions", sessionId), (snap) => {
      if (snap.exists()) {
        callback({ ...snap.data(), id: snap.id } as LiveProctoringSession);
      } else {
        callback(null);
      }
    }, (err) => {
      console.warn("Student live session snapshot error:", err);
    });

    return unsub;
  } catch (e) {
    console.warn("Failed to subscribe to student live session:", e);
    return () => {};
  }
}

export async function grantExtraExamTime(sessionId: string, additionalMinutes: number): Promise<void> {
  const nowIso = new Date().toISOString();

  // 1. Update in local storage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LIVE_PROCTORING_STORAGE_KEY);
      if (raw) {
        const list: LiveProctoringSession[] = JSON.parse(raw);
        const target = list.find(s => s.id === sessionId);
        if (target) {
          target.extraTimeGrantedMinutes = (target.extraTimeGrantedMinutes || 0) + additionalMinutes;
          target.timeRemainingSeconds = (target.timeRemainingSeconds || 0) + (additionalMinutes * 60);
          target.lastHeartbeat = nowIso;
          localStorage.setItem(LIVE_PROCTORING_STORAGE_KEY, JSON.stringify(list));
        }
      }
    } catch (e) {}
  }

  // 2. Direct Firestore update
  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDoc(doc(db, "live_exam_sessions", sessionId));
      if (snap.exists()) {
        const data = snap.data() as LiveProctoringSession;
        const newExtra = (data.extraTimeGrantedMinutes || 0) + additionalMinutes;
        const newRemaining = (data.timeRemainingSeconds || 0) + (additionalMinutes * 60);
        await setDoc(doc(db, "live_exam_sessions", sessionId), {
          extraTimeGrantedMinutes: newExtra,
          timeRemainingSeconds: newRemaining,
          lastHeartbeat: nowIso
        }, { merge: true });
      }
    } catch (e) {
      console.warn("grantExtraExamTime error:", e);
    }
  }
}

export async function flagExamSession(sessionId: string, flagged: boolean, reason?: string): Promise<void> {
  const nowIso = new Date().toISOString();

  // 1. Update in local storage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LIVE_PROCTORING_STORAGE_KEY);
      if (raw) {
        const list: LiveProctoringSession[] = JSON.parse(raw);
        const target = list.find(s => s.id === sessionId);
        if (target) {
          target.status = flagged ? 'flagged' : 'active';
          target.flagReason = flagged ? (reason || 'Flagged by instructor for review') : undefined;
          target.lastHeartbeat = nowIso;
          localStorage.setItem(LIVE_PROCTORING_STORAGE_KEY, JSON.stringify(list));
        }
      }
    } catch (e) {}
  }

  // 2. Direct Firestore update
  if (isFirebaseConfigured && db) {
    try {
      const patch: any = {
        status: flagged ? 'flagged' : 'active',
        lastHeartbeat: nowIso
      };
      if (flagged) {
        patch.flagReason = reason || 'Flagged by instructor for review';
      } else {
        patch.flagReason = deleteField();
      }
      await updateDoc(doc(db, "live_exam_sessions", sessionId), patch);
    } catch (e) {
      try {
        await setDoc(doc(db, "live_exam_sessions", sessionId), {
          status: flagged ? 'flagged' : 'active',
          flagReason: flagged ? (reason || 'Flagged by instructor for review') : "",
          lastHeartbeat: nowIso
        }, { merge: true });
      } catch (err2) {
        console.warn("flagExamSession error:", err2);
      }
    }
  }
}

export async function forceSubmitExamSession(sessionId: string, fallbackSession?: LiveProctoringSession): Promise<void> {
  const nowIso = new Date().toISOString();
  let sessionData: LiveProctoringSession | null = fallbackSession || null;

  // 1. Update in local storage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LIVE_PROCTORING_STORAGE_KEY);
      if (raw) {
        const list: LiveProctoringSession[] = JSON.parse(raw);
        const target = list.find(s => s.id === sessionId);
        if (target) {
          target.status = 'force_submitted';
          target.forceSubmitRequested = true;
          target.lastHeartbeat = nowIso;
          sessionData = { ...target };
          localStorage.setItem(LIVE_PROCTORING_STORAGE_KEY, JSON.stringify(list));
        }
      }
    } catch (e) {}
  }

  // 2. Direct Firestore update
  if (isFirebaseConfigured && db) {
    try {
      if (!sessionData) {
        const snap = await getDoc(doc(db, "live_exam_sessions", sessionId));
        if (snap.exists()) {
          sessionData = { ...snap.data(), id: snap.id } as LiveProctoringSession;
        }
      }

      await setDoc(doc(db, "live_exam_sessions", sessionId), {
        status: 'force_submitted',
        forceSubmitRequested: true,
        lastHeartbeat: nowIso
      }, { merge: true });
    } catch (e) {
      console.warn("forceSubmitExamSession error:", e);
    }
  }

  // 3. Immediately synthesize and record official ExamAttempt so it appears in Completed Tests / Submissions Desk
  if (sessionData && sessionData.examId && sessionData.studentUid) {
    try {
      const attemptId = `${sessionData.examId}_${sessionData.studentUid}_${Date.now()}`;
      const totalQ = sessionData.totalQuestions || 10;
      const totalPossible = totalQ * 5;

      const attemptPayload: ExamAttempt = {
        id: attemptId,
        examId: sessionData.examId,
        examTitle: sessionData.examTitle || "Assessment",
        courseCode: sessionData.courseCode || "CS",
        studentUid: sessionData.studentUid,
        studentName: sessionData.studentName || "Student",
        studentUsername: sessionData.studentUsername || "",
        studentLevel: sessionData.studentLevel || "Level 3",
        studentTradeId: sessionData.studentTradeId || "all",
        attemptNumber: 1,
        startedAt: sessionData.startedAt || nowIso,
        submittedAt: nowIso,
        timeSpentSeconds: Math.max(60, ((sessionData.timeLimitMinutes || 30) + (sessionData.extraTimeGrantedMinutes || 0)) * 60 - Math.max(0, sessionData.timeRemainingSeconds || 0)),
        answers: {},
        score: 0,
        maxScore: totalPossible,
        percentage: 0,
        passed: false,
        tabSwitchCount: sessionData.tabSwitchViolations || 0,
        status: 'submitted',
        teacherFeedback: `Force-submitted by instructor on ${new Date().toLocaleDateString()} at ${new Date().toLocaleTimeString()} (session completed).`
      };

      await saveExamAttempt(attemptPayload);
    } catch (errAttempt) {
      console.warn("Error creating attempt on forceSubmit:", errAttempt);
    }
  }
}

export async function clearStaleLiveExamSessions(): Promise<number> {
  const cutoffTime = Date.now() - (45 * 60 * 1000); // 45 minutes ago
  let removedCount = 0;

  // 1. Purge from local storage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LIVE_PROCTORING_STORAGE_KEY);
      if (raw) {
        const list: LiveProctoringSession[] = JSON.parse(raw);
        const filtered = list.filter(s => {
          const lastPing = new Date(s.lastHeartbeat || s.startedAt).getTime();
          const isStale = lastPing < cutoffTime || s.status === 'submitted' || s.status === 'force_submitted';
          if (isStale) removedCount++;
          return !isStale;
        });
        localStorage.setItem(LIVE_PROCTORING_STORAGE_KEY, JSON.stringify(filtered));
      }
    } catch (e) {}
  }

  // 2. Purge from Firestore
  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "live_exam_sessions"));
      for (const d of snap.docs) {
        const data = d.data() as LiveProctoringSession;
        const lastPing = new Date(data.lastHeartbeat || data.startedAt).getTime();
        if (lastPing < cutoffTime || data.status === 'submitted' || data.status === 'force_submitted') {
          await deleteDoc(doc(db, "live_exam_sessions", d.id));
          removedCount++;
        }
      }
    } catch (e) {
      console.warn("clearStaleLiveExamSessions error:", e);
    }
  }

  return removedCount;
}

export async function deleteLiveExamSession(sessionId: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "live_exam_sessions", sessionId));
    } catch (e) {
      console.warn("Firestore delete live session error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LIVE_PROCTORING_STORAGE_KEY);
      if (raw) {
        const list: LiveProctoringSession[] = JSON.parse(raw);
        const filtered = list.filter(s => s.id !== sessionId);
        localStorage.setItem(LIVE_PROCTORING_STORAGE_KEY, JSON.stringify(filtered));
      }
    } catch (e) {}
  }
}


export { 
  getSystemRestrictions, 
  setSystemRestrictions, 
  subscribeToSystemRestrictions, 
  getLocalRestrictions 
} from "./restrictions";

// ============================================================================
// DEVELOPER TIPS & PROGRAMMER INSIGHTS ENGINE
// ============================================================================
const TIPS_STORAGE_KEY = "syllabus_platform_developer_tips_v1";

export async function getDeveloperTips(includeDrafts = false): Promise<DeveloperTip[]> {
  let tips: DeveloperTip[] = [];

  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "developer_tips"));
      tips = snap.docs.map(d => ({ ...d.data(), id: d.id } as DeveloperTip));
      if (typeof window !== "undefined" && tips.length > 0) {
        localStorage.setItem(TIPS_STORAGE_KEY, JSON.stringify(tips));
      }
    } catch (e) {
      console.warn("Firestore getDeveloperTips error, using local fallback:", e);
    }
  }

  if (tips.length === 0 && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(TIPS_STORAGE_KEY);
      if (raw) {
        tips = JSON.parse(raw);
      }
    } catch (e) {}
  }

  if (!includeDrafts) {
    tips = tips.filter(t => t.status === "published");
  }

  // Sort: Featured first, then newest
  return tips.sort((a, b) => {
    if (a.isFeatured && !b.isFeatured) return -1;
    if (!a.isFeatured && b.isFeatured) return 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export async function getDeveloperTipById(id: string): Promise<DeveloperTip | null> {
  const all = await getDeveloperTips(true);
  return all.find(t => t.id === id) || null;
}

export async function saveDeveloperTip(tip: DeveloperTip): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "developer_tips", tip.id), tip, { merge: true });
    } catch (e) {
      console.warn("Firestore saveDeveloperTip error, saving locally:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const existing = await getDeveloperTips(true);
      const idx = existing.findIndex(t => t.id === tip.id);
      let updated: DeveloperTip[];
      if (idx >= 0) {
        updated = existing.map(t => t.id === tip.id ? tip : t);
      } else {
        updated = [tip, ...existing];
      }
      localStorage.setItem(TIPS_STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {}
  }
}

export async function deleteDeveloperTip(id: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "developer_tips", id));
    } catch (e) {
      console.warn("Firestore deleteDeveloperTip error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const existing = await getDeveloperTips(true);
      const filtered = existing.filter(t => t.id !== id);
      localStorage.setItem(TIPS_STORAGE_KEY, JSON.stringify(filtered));
    } catch (e) {}
  }
}

export function subscribeToDeveloperTips(callback: (tips: DeveloperTip[]) => void, includeDrafts = false): () => void {
  let localFired = false;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(TIPS_STORAGE_KEY);
      if (raw) {
        let list: DeveloperTip[] = JSON.parse(raw);
        if (!includeDrafts) list = list.filter(t => t.status === "published");
        callback(list.sort((a, b) => (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0)));
        localFired = true;
      }
    } catch (e) {}
  }

  if (!isFirebaseConfigured || !db) {
    if (!localFired) {
      getDeveloperTips(includeDrafts).then(callback);
    }
    return () => {};
  }

  try {
    const unsub = onSnapshot(collection(db, "developer_tips"), (snap) => {
      let list = snap.docs.map(d => ({ ...d.data(), id: d.id } as DeveloperTip));
      if (typeof window !== "undefined") {
        localStorage.setItem(TIPS_STORAGE_KEY, JSON.stringify(list));
      }
      if (!includeDrafts) {
        list = list.filter(t => t.status === "published");
      }
      callback(list.sort((a, b) => {
        if (a.isFeatured && !b.isFeatured) return -1;
        if (!a.isFeatured && b.isFeatured) return 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }));
    }, (err) => {
      console.warn("subscribeToDeveloperTips error:", err);
      if (!localFired) {
        getDeveloperTips(includeDrafts).then(callback);
      }
    });
    return unsub;
  } catch (e) {
    if (!localFired) {
      getDeveloperTips(includeDrafts).then(callback);
    }
    return () => {};
  }
}

// ============================================================================
// STUDENT SUGGESTIONS & FEEDBACK ENGINE
// ============================================================================
const SUGGESTIONS_STORAGE_KEY = "syllabus_platform_suggestions_v1";

export async function getSuggestions(): Promise<StudentSuggestion[]> {
  let localList: StudentSuggestion[] = [];
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUGGESTIONS_STORAGE_KEY);
      if (raw) localList = JSON.parse(raw);
    } catch (e) {}
  }

  const map = new Map<string, StudentSuggestion>();
  localList.forEach(s => map.set(s.id, s));

  if (isFirebaseConfigured && db) {
    try {
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500));
      const fetchPromise = getDocs(collection(db, "suggestions"));
      const snap: any = await Promise.race([fetchPromise, timeoutPromise]);

      if (snap && !snap.empty) {
        const remoteList = snap.docs.map((d: any) => ({ ...d.data(), id: d.id } as StudentSuggestion));
        remoteList.forEach((s: StudentSuggestion) => {
          const existing = map.get(s.id);
          if (!existing || new Date(s.updatedAt || s.createdAt || 0).getTime() >= new Date(existing.updatedAt || existing.createdAt || 0).getTime()) {
            map.set(s.id, s);
          }
        });
      }
    } catch (e) {
      console.warn("Firestore getSuggestions error, using local fallback:", e);
    }
  }

  const result = Array.from(map.values()).sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  if (typeof window !== "undefined" && result.length > 0) {
    try {
      localStorage.setItem(SUGGESTIONS_STORAGE_KEY, JSON.stringify(result));
    } catch (e) {}
  }
  return result;
}

export async function saveSuggestion(suggestion: StudentSuggestion): Promise<void> {
  const sanitized = sanitizeForFirestore(suggestion);

  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "suggestions", suggestion.id), sanitized, { merge: true });
    } catch (e) {
      console.warn("Firestore saveSuggestion error, saving locally:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUGGESTIONS_STORAGE_KEY);
      const existing: StudentSuggestion[] = raw ? JSON.parse(raw) : [];
      const idx = existing.findIndex(s => s.id === suggestion.id);
      let updated: StudentSuggestion[];
      if (idx >= 0) {
        updated = existing.map(s => s.id === suggestion.id ? suggestion : s);
      } else {
        updated = [suggestion, ...existing];
      }
      localStorage.setItem(SUGGESTIONS_STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {}
  }
}

export async function updateSuggestionStatus(
  id: string, 
  status: SuggestionStatus, 
  adminNotes?: string,
  isPublic?: boolean
): Promise<void> {
  const existing = await getSuggestions();
  const target = existing.find(s => s.id === id);
  if (!target) return;

  const updated: StudentSuggestion = {
    ...target,
    status,
    adminNotes: adminNotes !== undefined ? adminNotes : (target.adminNotes || ""),
    isPublic: isPublic !== undefined ? isPublic : !!target.isPublic,
    updatedAt: new Date().toISOString()
  };

  await saveSuggestion(updated);
}

export async function replyToSuggestion(
  id: string,
  reply: string,
  adminName: string,
  newStatus?: SuggestionStatus,
  isPublic?: boolean
): Promise<void> {
  let target: StudentSuggestion | null = null;

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUGGESTIONS_STORAGE_KEY);
      if (raw) {
        const list: StudentSuggestion[] = JSON.parse(raw);
        target = list.find(s => s.id === id) || null;
      }
    } catch (e) {}
  }

  if (!target && isFirebaseConfigured && db) {
    try {
      const snap = await getDoc(doc(db, "suggestions", id));
      if (snap.exists()) {
        target = { ...snap.data(), id: snap.id } as StudentSuggestion;
      }
    } catch (e) {}
  }

  if (!target) {
    const existing = await getSuggestions();
    target = existing.find(s => s.id === id) || null;
  }

  if (!target) return;

  const updated: StudentSuggestion = {
    ...target,
    adminReply: reply.trim(),
    adminRepliedAt: new Date().toISOString(),
    adminRepliedBy: adminName || "Josef Marie (Instructor)",
    status: newStatus || (target.status === "new" ? "in_review" : target.status),
    isPublic: isPublic !== undefined ? isPublic : !!target.isPublic,
    updatedAt: new Date().toISOString()
  };

  await saveSuggestion(updated);
}

export async function toggleSuggestionUpvote(
  id: string, 
  studentUid: string
): Promise<{ upvoted: boolean; count: number }> {
  const existing = await getSuggestions();
  const target = existing.find(s => s.id === id);
  if (!target) return { upvoted: false, count: 0 };

  const currentUpvoters = target.upvotedBy || [];
  const alreadyUpvoted = currentUpvoters.includes(studentUid);

  let newUpvoters: string[];
  if (alreadyUpvoted) {
    newUpvoters = currentUpvoters.filter(uid => uid !== studentUid);
  } else {
    newUpvoters = [...currentUpvoters, studentUid];
  }

  const updated: StudentSuggestion = {
    ...target,
    upvotes: newUpvoters.length,
    upvotedBy: newUpvoters,
    updatedAt: new Date().toISOString()
  };

  await saveSuggestion(updated);
  return { upvoted: !alreadyUpvoted, count: newUpvoters.length };
}

const recentlyDeletedSuggestionIds = new Set<string>();

export async function deleteSuggestion(id: string): Promise<void> {
  recentlyDeletedSuggestionIds.add(id);

  // 1. Remove from localStorage FIRST so onSnapshot never resurrects it
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUGGESTIONS_STORAGE_KEY);
      if (raw) {
        const existing: StudentSuggestion[] = JSON.parse(raw);
        const filtered = existing.filter(s => s.id !== id);
        localStorage.setItem(SUGGESTIONS_STORAGE_KEY, JSON.stringify(filtered));
      }
    } catch (e) {}
  }

  // 2. Delete from Firestore
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "suggestions", id));
    } catch (e) {
      console.warn("Firestore deleteSuggestion error:", e);
    }
  }
}

export function subscribeToSuggestions(callback: (suggestions: StudentSuggestion[]) => void): () => void {
  let localFired = false;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUGGESTIONS_STORAGE_KEY);
      if (raw) {
        const list: StudentSuggestion[] = JSON.parse(raw);
        callback(list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()));
        localFired = true;
      }
    } catch (e) {}
  }

  if (!isFirebaseConfigured || !db) {
    if (!localFired) {
      getSuggestions().then(callback);
    }
    return () => {};
  }

  try {
    const unsub = onSnapshot(collection(db, "suggestions"), (snap) => {
      const remoteList = snap.docs.map(d => ({ ...d.data(), id: d.id } as StudentSuggestion));
      let localList: StudentSuggestion[] = [];
      if (typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem(SUGGESTIONS_STORAGE_KEY);
          if (raw) localList = JSON.parse(raw);
        } catch (e) {}
      }

      // Merge remote & local by ID (never resurrect recently deleted IDs)
      const map = new Map<string, StudentSuggestion>();
      localList
        .filter(s => !recentlyDeletedSuggestionIds.has(s.id))
        .forEach(s => map.set(s.id, s));
      remoteList
        .filter(s => !recentlyDeletedSuggestionIds.has(s.id))
        .forEach(s => {
          const existing = map.get(s.id);
          if (!existing || new Date(s.updatedAt || s.createdAt || 0).getTime() >= new Date(existing.updatedAt || existing.createdAt || 0).getTime()) {
            map.set(s.id, s);
          }
        });

      // If any non-deleted local suggestion was missing remotely (e.g. offline draft), push it to Firestore
      if (!snap.metadata?.fromCache) {
        localList.forEach(s => {
          if (!recentlyDeletedSuggestionIds.has(s.id) && !remoteList.some(r => r.id === s.id)) {
            saveSuggestion(s).catch(() => {});
          }
        });
      }

      const merged = Array.from(map.values()).sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(SUGGESTIONS_STORAGE_KEY, JSON.stringify(merged));
        } catch (e) {}
      }
      callback(merged);
    }, (err) => {
      console.warn("subscribeToSuggestions error:", err);
      if (!localFired) {
        getSuggestions().then(callback);
      }
    });
    return unsub;
  } catch (e) {
    if (!localFired) {
      getSuggestions().then(callback);
    }
    return () => {};
  }
}

export async function getStudentSuggestions(studentUid: string): Promise<StudentSuggestion[]> {
  if (!studentUid) return [];
  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "suggestions"), where("studentUid", "==", studentUid));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ ...d.data(), id: d.id } as StudentSuggestion));
    } catch (e) {
      console.warn("Firestore getStudentSuggestions error:", e);
    }
  }
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(SUGGESTIONS_STORAGE_KEY);
      if (raw) {
        const list: StudentSuggestion[] = JSON.parse(raw);
        return list.filter(s => s.studentUid === studentUid);
      }
    } catch (e) {}
  }
  return [];
}

// ============================================================================
// BROADCAST BULLETIN & TARGETED SCHOOL ANNOUNCEMENTS
// ============================================================================
const BULLETINS_STORAGE_KEY = "syllabus_platform_broadcast_bulletins_v1";

export async function saveBulletin(bulletin: BroadcastBulletin): Promise<void> {
  const sanitized = sanitizeForFirestore(bulletin);

  // 1. LocalStorage
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(BULLETINS_STORAGE_KEY);
      const list: BroadcastBulletin[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex(b => b.id === bulletin.id);
      if (idx >= 0) {
        list[idx] = bulletin;
      } else {
        list.unshift(bulletin);
      }
      localStorage.setItem(BULLETINS_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      console.warn("Local save bulletin error:", e);
    }
  }

  // 2. Firestore
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "broadcast_bulletins", bulletin.id), sanitized, { merge: true });
    } catch (e) {
      console.warn("Firestore save bulletin error:", e);
    }
  }
}

export async function getBulletins(includeInactive = false): Promise<BroadcastBulletin[]> {
  let list: BroadcastBulletin[] = [];

  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "broadcast_bulletins"));
      list = snap.docs.map(d => ({ ...d.data(), id: d.id } as BroadcastBulletin));
      if (typeof window !== "undefined" && list.length > 0) {
        localStorage.setItem(BULLETINS_STORAGE_KEY, JSON.stringify(list));
      }
    } catch (e) {
      console.warn("Firestore getBulletins error:", e);
    }
  }

  if (list.length === 0 && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(BULLETINS_STORAGE_KEY);
      if (raw) list = JSON.parse(raw);
    } catch (e) {}
  }

  list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  if (!includeInactive) {
    const now = Date.now();
    return list.filter(b => {
      if (!b.active) return false;
      if (b.expiresAt && new Date(b.expiresAt).getTime() < now) return false;
      return true;
    });
  }

  return list;
}

export function subscribeToBulletins(callback: (bulletins: BroadcastBulletin[]) => void): () => void {
  let localFired = false;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(BULLETINS_STORAGE_KEY);
      if (raw) {
        const list: BroadcastBulletin[] = JSON.parse(raw);
        callback(list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
        localFired = true;
      }
    } catch (e) {}
  }

  if (!isFirebaseConfigured || !db) {
    return () => {};
  }

  try {
    const unsub = onSnapshot(collection(db, "broadcast_bulletins"), (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as BroadcastBulletin));
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(BULLETINS_STORAGE_KEY, JSON.stringify(list));
        } catch (e) {}
      }
      callback(list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
    }, (err) => {
      console.warn("subscribeToBulletins error:", err);
      if (!localFired) getBulletins(true).then(callback);
    });
    return unsub;
  } catch (e) {
    if (!localFired) getBulletins(true).then(callback);
    return () => {};
  }
}

export async function acknowledgeBulletin(
  bulletinId: string, 
  studentUid: string, 
  studentName: string
): Promise<void> {
  const list = await getBulletins(true);
  const target = list.find(b => b.id === bulletinId);
  if (!target) return;

  const existingReceipts = target.readReceipts || [];
  if (existingReceipts.some(r => r.studentUid === studentUid)) return; // Already acknowledged

  const updated: BroadcastBulletin = {
    ...target,
    readReceipts: [
      ...existingReceipts,
      {
        studentUid,
        studentName,
        readAt: new Date().toISOString()
      }
    ],
    updatedAt: new Date().toISOString()
  };

  await saveBulletin(updated);
}

export async function toggleBulletinActive(bulletinId: string, active: boolean): Promise<void> {
  const list = await getBulletins(true);
  const target = list.find(b => b.id === bulletinId);
  if (!target) return;

  const updated: BroadcastBulletin = {
    ...target,
    active,
    updatedAt: new Date().toISOString()
  };

  await saveBulletin(updated);
}

export async function deleteBulletin(bulletinId: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "broadcast_bulletins", bulletinId));
    } catch (e) {
      console.warn("Firestore deleteBulletin error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(BULLETINS_STORAGE_KEY);
      if (raw) {
        const list: BroadcastBulletin[] = JSON.parse(raw);
        const filtered = list.filter(b => b.id !== bulletinId);
        localStorage.setItem(BULLETINS_STORAGE_KEY, JSON.stringify(filtered));
      }
    } catch (e) {}
  }
}

// ==========================================
// WEEKLY CODING CHALLENGES & ARENA SYSTEM
// ==========================================

const CHALLENGES_STORAGE_KEY = "syllabus_platform_challenges_v1";
const CHALLENGE_SUBS_STORAGE_KEY = "syllabus_platform_challenge_submissions_v1";

export const INITIAL_CODING_CHALLENGES: CodingChallenge[] = [];

export async function saveChallenge(challenge: CodingChallenge): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "coding_challenges", challenge.id), challenge, { merge: true });
    } catch (e) {
      console.warn("Firestore saveChallenge error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(CHALLENGES_STORAGE_KEY);
      const list: CodingChallenge[] = raw ? JSON.parse(raw) : [...INITIAL_CODING_CHALLENGES];
      const idx = list.findIndex(c => c.id === challenge.id);
      if (idx >= 0) {
        list[idx] = challenge;
      } else {
        list.push(challenge);
      }
      localStorage.setItem(CHALLENGES_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {}
  }
}

export async function getChallenges(includeInactive = false): Promise<CodingChallenge[]> {
  let list: CodingChallenge[] = [];

  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "coding_challenges"));
      if (!snap.empty) {
        list = snap.docs.map(d => ({ ...d.data(), id: d.id } as CodingChallenge));
      }
    } catch (e) {
      console.warn("Firestore getChallenges error:", e);
    }
  }

  if (list.length === 0 && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(CHALLENGES_STORAGE_KEY);
      if (raw) {
        list = JSON.parse(raw);
      } else {
        list = [...INITIAL_CODING_CHALLENGES];
        localStorage.setItem(CHALLENGES_STORAGE_KEY, JSON.stringify(list));
      }
    } catch (e) {
      list = [...INITIAL_CODING_CHALLENGES];
    }
  }

  if (list.length === 0) {
    list = [...INITIAL_CODING_CHALLENGES];
  }

  return includeInactive ? list : list.filter(c => c.active !== false);
}

export function subscribeToChallenges(callback: (challenges: CodingChallenge[]) => void): () => void {
  let localFired = false;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(CHALLENGES_STORAGE_KEY);
      if (raw) {
        callback(JSON.parse(raw));
        localFired = true;
      } else {
        callback(INITIAL_CODING_CHALLENGES);
        localFired = true;
      }
    } catch (e) {}
  }

  if (isFirebaseConfigured && db) {
    try {
      const unsub = onSnapshot(collection(db, "coding_challenges"), (snap) => {
        if (!snap.empty) {
          const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as CodingChallenge));
          callback(list);
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(CHALLENGES_STORAGE_KEY, JSON.stringify(list));
            } catch (e) {}
          }
        } else if (!localFired) {
          getChallenges(true).then(callback);
        }
      }, (err) => {
        console.warn("subscribeToChallenges error:", err);
        if (!localFired) getChallenges(true).then(callback);
      });
      return unsub;
    } catch (e) {
      if (!localFired) getChallenges(true).then(callback);
    }
  }

  return () => {};
}

export async function toggleChallengeActive(challengeId: string, active: boolean): Promise<void> {
  const list = await getChallenges(true);
  const target = list.find(c => c.id === challengeId);
  if (!target) return;
  const updated: CodingChallenge = {
    ...target,
    active,
    updatedAt: new Date().toISOString()
  };
  await saveChallenge(updated);
}

export async function deleteChallenge(challengeId: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await deleteDoc(doc(db, "coding_challenges", challengeId));
    } catch (e) {
      console.warn("Firestore deleteChallenge error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(CHALLENGES_STORAGE_KEY);
      if (raw) {
        const list: CodingChallenge[] = JSON.parse(raw);
        const filtered = list.filter(c => c.id !== challengeId);
        localStorage.setItem(CHALLENGES_STORAGE_KEY, JSON.stringify(filtered));
      }
    } catch (e) {}
  }
}

export async function saveChallengeSubmission(submission: ChallengeSubmission): Promise<void> {
  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, "challenge_submissions", submission.id), submission, { merge: true });
    } catch (e) {
      console.warn("Firestore saveChallengeSubmission error:", e);
    }
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(CHALLENGE_SUBS_STORAGE_KEY);
      const list: ChallengeSubmission[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex(s => s.id === submission.id);
      if (idx >= 0) {
        list[idx] = submission;
      } else {
        list.push(submission);
      }
      localStorage.setItem(CHALLENGE_SUBS_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {}
  }
}

export async function getChallengeSubmissions(challengeId?: string): Promise<ChallengeSubmission[]> {
  let list: ChallengeSubmission[] = [];

  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "challenge_submissions"));
      if (!snap.empty) {
        list = snap.docs.map(d => ({ ...d.data(), id: d.id } as ChallengeSubmission));
      }
    } catch (e) {
      console.warn("Firestore getChallengeSubmissions error:", e);
    }
  }

  if (list.length === 0 && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(CHALLENGE_SUBS_STORAGE_KEY);
      if (raw) list = JSON.parse(raw);
    } catch (e) {}
  }

  if (challengeId) {
    return list.filter(s => s.challengeId === challengeId);
  }
  return list;
}

export async function getStudentChallengeSubmissions(studentUid: string): Promise<ChallengeSubmission[]> {
  if (!studentUid) return [];
  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, "challenge_submissions"), where("studentUid", "==", studentUid));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ ...d.data(), id: d.id } as ChallengeSubmission));
    } catch (e) {
      console.warn("Firestore getStudentChallengeSubmissions error:", e);
    }
  }
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(CHALLENGE_SUBS_STORAGE_KEY);
      if (raw) {
        const list: ChallengeSubmission[] = JSON.parse(raw);
        return list.filter(s => s.studentUid === studentUid);
      }
    } catch (e) {}
  }
  return [];
}

export function subscribeToChallengeSubmissions(callback: (subs: ChallengeSubmission[]) => void): () => void {
  let localFired = false;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(CHALLENGE_SUBS_STORAGE_KEY);
      if (raw) {
        callback(JSON.parse(raw));
        localFired = true;
      }
    } catch (e) {}
  }

  if (isFirebaseConfigured && db) {
    try {
      const unsub = onSnapshot(collection(db, "challenge_submissions"), (snap) => {
        if (!snap.empty) {
          const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as ChallengeSubmission));
          callback(list);
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(CHALLENGE_SUBS_STORAGE_KEY, JSON.stringify(list));
            } catch (e) {}
          }
        } else if (!localFired) {
          getChallengeSubmissions().then(callback);
        }
      }, (err) => {
        console.warn("subscribeToChallengeSubmissions error:", err);
        if (!localFired) getChallengeSubmissions().then(callback);
      });
      return unsub;
    } catch (e) {
      if (!localFired) getChallengeSubmissions().then(callback);
    }
  }

  return () => {};
}

// ============================================================================
// CUSTOMIZED CALENDAR EVENTS & TASKS
// ============================================================================
import type { CalendarEvent } from "@/types/calendar";

const CALENDAR_EVENTS_STORAGE_KEY = "syllabus_platform_calendar_events_v1";

export function getLocalCalendarEvents(): CalendarEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CALENDAR_EVENTS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CalendarEvent[]) : [];
  } catch {
    return [];
  }
}

export async function getCalendarEvents(): Promise<CalendarEvent[]> {
  let list: CalendarEvent[] = getLocalCalendarEvents();
  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "calendar_events"));
      const fetched = snap.docs.map((d) => ({ ...d.data(), id: d.id } as CalendarEvent));
      list = fetched.sort((a, b) => a.date.localeCompare(b.date));
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(CALENDAR_EVENTS_STORAGE_KEY, JSON.stringify(list));
        } catch {}
      }
    } catch (err) {
      console.warn("getCalendarEvents Firestore error:", err);
    }
  }
  return list;
}

export async function saveCalendarEvent(ev: CalendarEvent): Promise<void> {
  const cleanEv = JSON.parse(JSON.stringify(ev));
  if (typeof window !== "undefined") {
    try {
      const current = getLocalCalendarEvents();
      const idx = current.findIndex((item) => item.id === ev.id);
      const next = idx >= 0 ? current.map((item) => (item.id === ev.id ? ev : item)) : [ev, ...current];
      localStorage.setItem(CALENDAR_EVENTS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }
  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, "calendar_events", ev.id), cleanEv);
  }
}

export async function deleteCalendarEvent(id: string): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      const next = getLocalCalendarEvents().filter((item) => item.id !== id);
      localStorage.setItem(CALENDAR_EVENTS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }
  if (isFirebaseConfigured && db) {
    await deleteDoc(doc(db, "calendar_events", id));
  }
}

// ============================================================================
// INTERNSHIP PLACEMENTS (LEVEL 4 & LEVEL 5)
// ============================================================================
import type { InternshipPlacement } from "@/types/internship";

const INTERNSHIPS_STORAGE_KEY = "syllabus_platform_internships_v1";

export function getLocalInternships(): InternshipPlacement[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(INTERNSHIPS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as InternshipPlacement[]) : [];
  } catch {
    return [];
  }
}

export async function getAllInternships(): Promise<InternshipPlacement[]> {
  let list: InternshipPlacement[] = getLocalInternships();
  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, "internships"));
      const fetched = snap.docs.map((d) => ({ ...d.data(), id: d.id } as InternshipPlacement));
      list = fetched.sort((a, b) => (b.updatedAt || b.submittedAt || "").localeCompare(a.updatedAt || a.submittedAt || ""));
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(INTERNSHIPS_STORAGE_KEY, JSON.stringify(list));
        } catch {}
      }
    } catch (err) {
      console.warn("getAllInternships Firestore error:", err);
    }
  }
  return list;
}

export async function getInternshipForStudent(studentUid: string): Promise<InternshipPlacement | null> {
  const local = getLocalInternships().find((i) => i.studentUid === studentUid || i.id === `intern_${studentUid}`) || null;
  if (isFirebaseConfigured && db) {
    try {
      const snap = await getDoc(doc(db, "internships", `intern_${studentUid}`));
      if (snap.exists()) {
        return { ...snap.data(), id: snap.id } as InternshipPlacement;
      }
    } catch (err) {
      console.warn("getInternshipForStudent Firestore error:", err);
    }
  }
  return local;
}

export async function saveInternshipPlacement(placement: InternshipPlacement): Promise<void> {
  const clean = JSON.parse(JSON.stringify(placement));
  if (typeof window !== "undefined") {
    try {
      const current = getLocalInternships();
      const idx = current.findIndex((item) => item.id === placement.id);
      const next = idx >= 0 ? current.map((item) => (item.id === placement.id ? placement : item)) : [placement, ...current];
      localStorage.setItem(INTERNSHIPS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }
  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, "internships", placement.id), clean, { merge: true });
  }
}

export async function deleteInternshipPlacement(id: string): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      const next = getLocalInternships().filter((item) => item.id !== id);
      localStorage.setItem(INTERNSHIPS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }
  if (isFirebaseConfigured && db) {
    await deleteDoc(doc(db, "internships", id));
  }
}




