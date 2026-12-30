"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bell, ClipboardList, CheckCheck, ExternalLink } from "lucide-react";

type AssessmentNotice = {
  id: string;
  title: string;
  trade?: string;
  level?: string;
  createdAt?: string;
  destination?: string;
};

export default function NotificationBell({ userId }: { userId: string }) {
  const [items, setItems] = useState<AssessmentNotice[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const previousIdsRef = useRef<Set<string> | null>(null);
  const storageKey = `study_engine_read_assessments_${userId}`;

  useEffect(() => {
    if (!userId) return;
    try {
      const saved = localStorage.getItem(storageKey);
      setReadIds(saved ? JSON.parse(saved) : []);
    } catch {
      setReadIds([]);
    }
  }, [storageKey, userId]);

  const loadAssessments = useCallback(async () => {
    if (!userId) return;
    setLoading((previous) => previous || items.length === 0);
    try {
      const response = await fetch("/api/practical", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" }
      });
      if (!response.ok) throw new Error("Could not load published assessments.");
      const data = await response.json();
      const tasks = Array.isArray(data.tasks) ? data.tasks : [];
      const next = tasks.map((task: any) => ({
        id: String(task._id || task.id || ""),
        title: String(task.title || task.name || "New practical assessment"),
        trade: String(task.trade || ""),
        level: String(task.level || ""),
        createdAt: task.createdAt ? String(task.createdAt) : "",
        destination: task.destination === "assessment" ? "assessment" : "examquiz"
      })).filter((task: AssessmentNotice) => task.id && task.title);
      const previousIds = previousIdsRef.current;
      if (previousIds) {
        next.filter((item: AssessmentNotice) => !previousIds.has(item.id)).forEach((item: AssessmentNotice) => {
          const body = item.title + (item.trade || item.level ? "\\n" + [item.trade, item.level].filter(Boolean).join(" · ") : "");
          try {
            const desktopBridge = (window as any).studyMonitor;
            if (desktopBridge && desktopBridge.notify) {
              void desktopBridge.notify({ title: "New Study Engine assessment", body, id: item.id });
            } else if ("Notification" in window && Notification.permission === "granted") {
              new Notification("New Study Engine assessment", { body, tag: "study-engine-" + item.id });
            }
          } catch (notificationError) {
            console.warn("[student-notifications] desktop notification unavailable:", notificationError);
          }
        });
      }
      previousIdsRef.current = new Set(next.map((item: AssessmentNotice) => item.id));
      setItems(next);
    } catch (error) {
      console.warn("[student-notifications] assessment refresh failed:", error);
    } finally {
      setLoading(false);
    }
  }, [userId, items.length]);

  useEffect(() => {
    if (!userId) return;
    void loadAssessments();
    const interval = window.setInterval(() => void loadAssessments(), 30000);
    const handleFocus = () => void loadAssessments();
    window.addEventListener("focus", handleFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [userId, loadAssessments]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [isOpen]);

  const unreadCount = items.filter((item) => !readIds.includes(item.id)).length;
  const markAllRead = () => {
    const ids = items.map((item) => item.id);
    setReadIds(ids);
    try { localStorage.setItem(storageKey, JSON.stringify(ids)); } catch {}
  };
  const openAssessment = (item: AssessmentNotice) => {
    const next = [...new Set([...readIds, item.id])];
    setReadIds(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
    setIsOpen(false);
    window.location.href = `/practical?taskId=${encodeURIComponent(item.id)}`;
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => { setIsOpen((open) => !open); if (!isOpen) { if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission(); void loadAssessments(); } }}
        aria-label={unreadCount ? `Notifications, ${unreadCount} new assessments` : "Notifications"}
        aria-expanded={isOpen}
        title="Published assessments and notifications"
        className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[#2E2E34] bg-[#1C1C1F] text-[#EAEAE6] hover:border-white hover:text-white transition-all shadow-sm"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-black text-white shadow-md">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-[min(92vw,24rem)] rounded-2xl border border-[#3f3f46] bg-[#18181b] text-white shadow-2xl z-[100] overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-blue-300" />
              <span className="text-sm font-bold">Assessments & notifications</span>
              {unreadCount > 0 && <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">{unreadCount} new</span>}
            </div>
            {unreadCount > 0 && (
              <button type="button" onClick={markAllRead} className="flex items-center gap-1 text-[11px] text-blue-300 hover:text-white">
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[min(70vh,26rem)] overflow-y-auto p-2">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-zinc-400">
                <ClipboardList className="mx-auto mb-2 h-7 w-7 opacity-50" />
                {loading ? "Checking for published assessments…" : "No published assessments yet."}
              </div>
            ) : items.map((item) => {
              const isNew = !readIds.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openAssessment(item)}
                  className={`mb-1 flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors hover:bg-white/10 ${isNew ? "border-blue-400/40 bg-blue-500/10" : "border-white/5 bg-white/[0.03]"}`}
                >
                  <span className="mt-0.5 rounded-lg bg-blue-500/15 p-2 text-blue-300"><ClipboardList className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-white">{item.title}</span>
                      {isNew && <span className="shrink-0 rounded-full bg-blue-400/20 px-1.5 py-0.5 text-[9px] font-bold text-blue-200">NEW</span>}
                    </span>
                    <span className="mt-1 block text-[10px] text-zinc-400">{[item.trade, item.level].filter(Boolean).join(" · ") || "Published assessment"}</span>
                    {item.createdAt && <span className="mt-1 block text-[10px] text-zinc-500">{new Date(item.createdAt).toLocaleDateString()}</span>}
                  </span>
                  <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-zinc-500" />
                </button>
              );
            })}
          </div>
          <div className="border-t border-white/10 px-4 py-2 text-[10px] text-zinc-500">
            Published assessments refresh automatically while this portal is open.
          </div>
        </div>
      )}
    </div>
  );
}
