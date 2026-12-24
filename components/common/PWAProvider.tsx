"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { WifiOff, RefreshCw, X } from "lucide-react";
import { subscribeToGlobalClientRefresh } from "@/lib/auth";
import { getPendingOfflineProgress, onSyncStatusChange, syncPendingOfflineChanges } from "@/lib/sync";

interface PWAContextType {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  canInstall: boolean;
  promptInstall: () => Promise<void>;
  syncNow: () => Promise<void>;
}
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const PWAContext = createContext<PWAContextType>({
  isOnline: true, isSyncing: false, pendingCount: 0, canInstall: false,
  promptInstall: async () => {}, syncNow: async () => {},
});
export function usePWA() { return useContext(PWAContext); }

export default function PWAProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [updateWorker, setUpdateWorker] = useState<ServiceWorker | null>(null);
  const [isForcingRefresh, setIsForcingRefresh] = useState(false);
  const [offlineDismissed, setOfflineDismissed] = useState(false);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    setPendingCount(getPendingOfflineProgress().length);
    const unsubscribeSync = onSyncStatusChange((status) => {
      setIsOnline(status !== "offline");
      setIsSyncing(status === "syncing");
      if (status === "online") setPendingCount(getPendingOfflineProgress().length);
    });
    const onOnline = () => { setIsOnline(true); setOfflineDismissed(false); };
    const onOffline = () => { setIsOnline(false); setOfflineDismissed(false); };
    const onInstall = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPromptEvent); };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onInstall);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" })
        .then((registration) => {
          if (registration.waiting) setUpdateWorker(registration.waiting);
          registration.addEventListener("updatefound", () => {
            const worker = registration.installing;
            worker?.addEventListener("statechange", () => {
              if (worker.state === "installed" && navigator.serviceWorker.controller) setUpdateWorker(worker);
            });
          });
        })
        .catch((error) => console.warn("[pwa] service worker registration failed", error));
      navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload());
    }

    const unsubRefresh = subscribeToGlobalClientRefresh(() => setIsForcingRefresh(true));
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onInstall);
      unsubRefresh();
      unsubscribeSync();
    };
  }, []);

  const promptInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };
  const syncNow = async () => { setIsSyncing(true); try { await syncPendingOfflineChanges(); } finally { setPendingCount(getPendingOfflineProgress().length); setIsSyncing(false); } };
  const applyUpdate = () => {
    updateWorker?.postMessage({ type: "SKIP_WAITING" });
    setUpdateWorker(null);
  };

  return (
    <PWAContext.Provider value={{ isOnline, isSyncing, pendingCount, canInstall: Boolean(installPrompt), promptInstall, syncNow }}>
      {children}
      {installPrompt && (
        <div role="status" className="fixed bottom-4 left-4 right-4 z-[95] mx-auto flex max-w-lg flex-wrap items-center gap-3 rounded-2xl border border-blue-200 bg-white p-4 text-slate-900 shadow-2xl">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold">Install Study Engine</p>
            <p className="mt-1 text-xs text-slate-600">Add the learning workspace to your device for quicker access.</p>
          </div>
          <button type="button" onClick={() => void promptInstall()} className="rounded-full bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400">Install app</button>
          <button type="button" onClick={() => setInstallPrompt(null)} aria-label="Dismiss install prompt" className="rounded-full p-2 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4"/></button>
        </div>
      )}
      {!isOnline && !offlineDismissed && (
        <div role="status" aria-live="polite" className="fixed bottom-4 left-4 right-4 z-[90] mx-auto flex max-w-xl items-center gap-3 rounded-xl border border-amber-400/30 bg-[#1C1C1F]/95 p-3 text-sm text-amber-100 shadow-2xl backdrop-blur">
          <WifiOff className="h-5 w-5 shrink-0 text-amber-300" />
          <p className="min-w-0 flex-1"><strong>You're offline.</strong> Previously opened syllabus pages, saved learning progress and cached marks remain available. Publishing, new submissions and refreshing marks require internet.</p>
          <button type="button" aria-label="Dismiss offline notice" onClick={() => setOfflineDismissed(true)} className="rounded-lg p-1 hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
      )}
      {updateWorker && (
        <div role="status" className="fixed bottom-4 right-4 z-[100] flex max-w-sm items-center gap-3 rounded-xl border border-white/15 bg-[#1C1C1F] p-3 text-sm text-white shadow-2xl">
          <RefreshCw className="h-5 w-5 shrink-0 text-emerald-300" />
          <span className="flex-1">A new SkillTrack update is ready.</span>
          <button type="button" onClick={applyUpdate} className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-[#141416]">Update</button>
        </div>
      )}
      {isForcingRefresh && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-md">
          <div className="flex items-center gap-3 rounded-2xl border border-white/20 bg-[#141416] px-6 py-4 shadow-2xl">
            <RefreshCw className="h-5 w-5 animate-spin text-white" />
            <p className="text-sm font-bold text-white">Updating platform content…</p>
          </div>
        </div>
      )}
    </PWAContext.Provider>
  );
}
