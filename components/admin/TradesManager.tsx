"use client";

import React, { useEffect, useState } from "react";
import { getAuth } from "firebase/auth";
import { Plus, Trash2, Briefcase, AlertTriangle, Loader2 } from "lucide-react";

type Trade = { id: string; name: string; description?: string; createdAt?: string };

async function tradeRequest(action: "list" | "create" | "delete", payload: Record<string, unknown> = {}) {
  const auth = getAuth();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error("Your teacher session has expired. Sign in again.");
  const token = await user.getIdToken();
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  // Establish the short-lived, server-verified teacher session used by MongoDB routes.
  const unlock = await fetch("/api/practical", { method: "POST", headers, body: JSON.stringify({ action: "teacher-unlock" }), cache: "no-store" });
  const unlockData = await unlock.json().catch(() => ({}));
  if (!unlock.ok) throw new Error(unlockData.error || "Teacher authorization failed.");

  if (action === "list") {
    const response = await fetch("/api/practical/trades", { headers, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not load academic trades.");
    return (data.trades || []) as Trade[];
  }

  const response = await fetch("/api/practical/trades", { method: "POST", headers, body: JSON.stringify({ action, ...payload }), cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The trade operation failed.");
  return data;
}

export default function TradesManager() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);

  const loadTrades = async () => {
    try {
      const list = await tradeRequest("list");
      setTrades(list);
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Could not load trades." });
    } finally { setLoading(false); }
  };

  useEffect(() => { void loadTrades(); }, []);

  const handleAddTrade = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const result = await tradeRequest("create", { name: cleanName, description: description.trim() }) as { trade: Trade };
      setTrades(previous => [result.trade, ...previous]);
      setName("");
      setDescription("");
      setMessage({ type: "success", text: `"${result.trade.name}" was saved to MongoDB.` });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Unable to save this trade." });
    } finally { setSaving(false); }
  };

  const executeDelete = async (id: string) => {
    setDeletingId(id);
    setMessage(null);
    try {
      await tradeRequest("delete", { id });
      setTrades(previous => previous.filter(trade => trade.id !== id));
      setConfirmDeleteId(null);
      setMessage({ type: "success", text: "Trade deleted." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Unable to delete this trade." });
    } finally { setDeletingId(null); }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-6 space-y-4 shadow-xl">
        <div className="flex items-center space-x-2 text-xs font-mono text-[#EAEAE6]"><Briefcase className="h-4 w-4" /><span>Teacher Trades Management</span></div>
        <h3 className="text-lg font-bold text-white">Create New Academic Trade</h3>
        <p className="text-xs text-[#A1A1AA]">Each Trade contains Level 3, Level 4, and Level 5 student levels automatically.</p>
        <form onSubmit={handleAddTrade} className="space-y-3 pt-2">
          <div>
            <label htmlFor="academic-trade-name" className="text-xs font-mono text-[#A1A1AA]">Trade Name *</label>
            <input id="academic-trade-name" type="text" required maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Cybersecurity & Network Defense" className="mt-1 w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none" />
          </div>
          <div>
            <label htmlFor="academic-trade-description" className="text-xs font-mono text-[#A1A1AA]">Trade Description</label>
            <textarea id="academic-trade-description" rows={2} maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} placeholder="Overview of core competencies covered in this trade..." className="mt-1 w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none" />
          </div>
          <button type="submit" disabled={saving || !name.trim()} className="inline-flex items-center space-x-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all shadow-lg disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>{saving ? "Saving to database..." : "Add Trade"}</span>
          </button>
        </form>
        {message && <div role="status" aria-live="polite" className={`rounded-xl border p-3 text-xs ${message.type === "error" ? "border-rose-500/30 bg-rose-500/10 text-rose-300" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"}`}>{message.text}</div>}
      </div>
      <div className="space-y-3">
        <h4 className="text-xs font-mono text-[#A1A1AA] uppercase tracking-wider">Active Trades ({trades.length})</h4>
        {loading ? <div className="py-8 text-center text-xs text-[#A1A1AA]">Loading Trades...</div> :
          trades.length === 0 ? <div className="py-8 text-center text-xs text-[#A1A1AA] bg-[#1C1C1F]/40 rounded-xl border border-[#2E2E34]">No trades created yet. Add one above.</div> :
          <div className="grid gap-4 sm:grid-cols-2">
            {trades.map(trade => <div key={trade.id} className="flex items-start justify-between rounded-xl border border-[#2E2E34] bg-[#1C1C1F] p-4 shadow-md gap-3">
              <div className="flex-1 min-w-0">
                <h5 className="text-sm font-bold text-white truncate">{trade.name}</h5>
                <p className="mt-1 text-xs text-[#A1A1AA] line-clamp-2">{trade.description || "No description."}</p>
                <div className="mt-3 flex items-center space-x-2 text-[10px] font-mono text-[#EAEAE6]">
                  {["Level 3", "Level 4", "Level 5"].map(level => <span key={level} className="rounded bg-[#EAEAE6]/10 px-2 py-0.5 border border-[#EAEAE6]/20">{level}</span>)}
                </div>
              </div>
              <div className="shrink-0 pt-0.5">
                {confirmDeleteId === trade.id ? <div className="flex items-center space-x-2">
                  <button type="button" disabled={deletingId === trade.id} onClick={() => void executeDelete(trade.id)} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50 flex items-center space-x-1"><AlertTriangle className="h-3.5 w-3.5" /><span>{deletingId === trade.id ? "Deleting..." : "Delete"}</span></button>
                  <button type="button" disabled={deletingId === trade.id} onClick={() => setConfirmDeleteId(null)} className="rounded-lg bg-[#2E2E34] px-2.5 py-1.5 text-xs text-[#EAEAE6]">Cancel</button>
                </div> : <button type="button" onClick={() => setConfirmDeleteId(trade.id)} title="Delete Academic Trade" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2 text-rose-400 hover:bg-rose-500 hover:text-white transition-all shadow-md"><Trash2 className="h-4 w-4" /></button>}
              </div>
            </div>)}
          </div>}
      </div>
    </div>
  );
}
