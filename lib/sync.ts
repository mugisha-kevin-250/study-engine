import { Syllabus } from "@/types/syllabus";
import { db, isFirebaseConfigured } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";

export interface PendingProgressRecord {
  userId: string;
  syllabusId: string;
  progressMap: Record<string, boolean>;
  lastReadSubtopicId?: string;
  timestamp: string;
}
const SYLLABUS_QUEUE = "skilltrack_offline_syllabi_v1";
const PROGRESS_QUEUE = "skilltrack_offline_progress_v1";

function readQueue<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function writeQueue<T>(key: string, value: T[]) {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch (error) { console.warn("[offline-sync] local queue storage is full", error); }
}
export function isDeviceOnline(): boolean {
  if (typeof window === "undefined") return true;
  return navigator.onLine;
}
export function getPendingOfflineSyllabi(): Syllabus[] { return readQueue<Syllabus>(SYLLABUS_QUEUE); }
export function queueOfflineSyllabus(syllabus: Syllabus): void {
  if (!syllabus?.id) return;
  const list = getPendingOfflineSyllabi().filter(item => item.id !== syllabus.id);
  list.push(syllabus); writeQueue(SYLLABUS_QUEUE, list);
}
export function removePendingOfflineSyllabus(id: string): void {
  writeQueue(SYLLABUS_QUEUE, getPendingOfflineSyllabi().filter(item => item.id !== id));
}
export function getPendingOfflineProgress(): PendingProgressRecord[] { return readQueue<PendingProgressRecord>(PROGRESS_QUEUE); }
export function queueOfflineProgress(record: Omit<PendingProgressRecord, "timestamp">): void {
  const list = getPendingOfflineProgress().filter(item => !(item.userId === record.userId && item.syllabusId === record.syllabusId));
  list.push({ ...record, timestamp: new Date().toISOString() });
  writeQueue(PROGRESS_QUEUE, list);
}
export function removePendingOfflineProgress(userId: string): void {
  writeQueue(PROGRESS_QUEUE, getPendingOfflineProgress().filter(item => item.userId !== userId));
}
export function onSyncStatusChange(callback: (status: "online" | "offline" | "syncing") => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onOnline = () => { callback("syncing"); void syncPendingOfflineChanges().finally(() => callback("online")); };
  const onOffline = () => callback("offline");
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  return () => { window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
}
export async function syncPendingOfflineChanges(): Promise<{ syllabiCount: number; progressCount: number }> {
  if (!isDeviceOnline() || !isFirebaseConfigured || !db) return { syllabiCount: 0, progressCount: 0 };
  let progressCount = 0;
  for (const record of getPendingOfflineProgress()) {
    try {
      await setDoc(doc(db, "userProgress", record.userId), {
        progressMap: record.progressMap,
        lastReadSubtopicId: record.lastReadSubtopicId || null,
        updatedAt: record.timestamp,
      }, { merge: true });
      const remaining = getPendingOfflineProgress().filter(item => !(item.userId === record.userId && item.syllabusId === record.syllabusId));
      writeQueue(PROGRESS_QUEUE, remaining);
      progressCount++;
    } catch (error) {
      console.warn("[offline-sync] progress sync will retry", error);
      break;
    }
  }
  // Syllabus drafts remain on this device until the existing syllabus editor can
  // safely validate and publish them; never overwrite a server syllabus blindly.
  return { syllabiCount: 0, progressCount };
}
