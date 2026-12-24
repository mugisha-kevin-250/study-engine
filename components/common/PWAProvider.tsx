"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { WifiOff, RefreshCw, Download, X } from "lucide-react";
import { subscribeToGlobalClientRefresh } from "@/lib/auth";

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
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [updateWorker, setUpdateWorker] = useState<ServiceWorker | null>(null);
  const [isForcingRefresh, setIsForcingRefresh] = useState(false);
  const [offlineDismissed, setOfflineDismissed] = useState(false);
  const [isMobileDevice, setIsMobileDevice] = useState(false);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    // Only offer installation on mobile devices; do not rely on viewport width,
    // since desktop browsers can be resized to narrow windows.
    const mobileDevice = /Android|iPhone|iPod|iPad|Mobile/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsMobileDevice(mobileDevice);
    const onOnline = () => { setIsOnline(true); setOfflineDismissed(false); };
    const onOffline = () => { setIsOnline(false); setOfflineDismissed(false); };
    const onInstall = (event: Event) => {
      event.preventDefault();
      if (mobileDevice && !isStandalone) setInstallPrompt(event as InstallPromptEvent);
    };
    const onAppInstalled = () => setInstallPrompt(null);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onInstall);
    window.addEventListener("appinstalled", onAppInstalled);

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
      window.removeEventListener("appinstalled", onAppInstalled);
      unsubRefresh();
    };
  }, []);

  const promptInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };
  const syncNow = async () => { window.location.reload(); };
  const applyUpdate = () => {
    updateWorker?.postMessage({ type: "SKIP_WAITING" });
    setUpdateWorker(null);
  };

  return (
    <PWAContext.Provider value={{ isOnline, isSyncing: false, pendingCount: 0, canInstall: Boolean(installPrompt), promptInstall, syncNow }}>
      {children}
      {!isOnline && !offlineDismissed && (
        <div role="status" aria-live="polite" className="fixed bottom-4 left-4 right-4 z-[90] mx-auto flex max-w-xl items-center gap-3 rounded-xl border border-amber-400/30 bg-[#1C1C1F]/95 p-3 text-sm text-amber-100 shadow-2xl backdrop-blur">
          <WifiOff className="h-5 w-5 shrink-0 text-amber-300" />
          <p className="min-w-0 flex-1"><strong>You're offline.</strong> New data and submissions need an internet connection. Previously loaded static files may remain available.</p>
          <button type="button" aria-label="Dismiss offline notice" onClick={() => setOfflineDismissed(true)} className="rounded-lg p-1 hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
      )}
      {isMobileDevice && installPrompt && (
        <button type="button" onClick={promptInstall} className="fixed bottom-4 right-4 z-[80] inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold text-[#141416] shadow-xl hover:bg-white/90">
          <Download className="h-4 w-4" /> Install Study Engine
        </button>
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
