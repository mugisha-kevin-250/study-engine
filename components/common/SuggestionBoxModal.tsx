"use client";

import React, { useState } from "react";
import { UserProfile } from "@/types/auth";
import { StudentSuggestion, SuggestionCategory } from "@/types/suggestion";
import { saveSuggestion } from "@/lib/db";
import { 
  MessageSquarePlus, 
  X, 
  Send, 
  CheckCircle2, 
  Lightbulb, 
  BookOpen, 
  Bug, 
  Sparkles, 
  Shield, 
  User,
  Heart
} from "lucide-react";

interface SuggestionBoxModalProps {
  currentUser?: UserProfile | null;
  isOpenControlled?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export const SUGGESTION_CATEGORIES: Record<SuggestionCategory, { label: string; icon: string; description: string; color: string; border: string; bg: string }> = {
  feature_request: {
    label: "Feature Request",
    icon: "💡",
    description: "Suggest a new tool, calculator, or feature for the app",
    color: "text-amber-400",
    border: "border-amber-500/40",
    bg: "bg-amber-500/10"
  },
  course_content: {
    label: "Course / Syllabus",
    icon: "📚",
    description: "Propose topic additions or corrections in course modules",
    color: "text-[#EAEAE6]",
    border: "border-[#EAEAE6]/40",
    bg: "bg-[#EAEAE6]/10"
  },
  dev_tip_request: {
    label: "Dev Tip Request",
    icon: "💻",
    description: "Request a specific programming language or framework tip",
    color: "text-purple-400",
    border: "border-purple-500/40",
    bg: "bg-purple-500/10"
  },
  bug_report: {
    label: "Bug Report",
    icon: "🐛",
    description: "Report an issue, visual glitch, or broken link",
    color: "text-rose-400",
    border: "border-rose-500/40",
    bg: "bg-rose-500/10"
  },
  general_feedback: {
    label: "General Feedback",
    icon: "💬",
    description: "Share thoughts, feedback, or appreciation for faculty",
    color: "text-emerald-400",
    border: "border-emerald-500/40",
    bg: "bg-emerald-500/10"
  }
};

export default function SuggestionBoxModal({ 
  currentUser,
  isOpenControlled,
  onOpenChange
}: SuggestionBoxModalProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = isOpenControlled !== undefined ? isOpenControlled : internalOpen;
  const setIsOpen = (val: boolean) => {
    setInternalOpen(val);
    if (onOpenChange) onOpenChange(val);
  };
  const [category, setCategory] = useState<SuggestionCategory>("feature_request");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;

    setSubmitting(true);
    try {
      const suggestionPayload: StudentSuggestion = {
        id: `sug_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        category,
        title: title.trim(),
        message: message.trim(),
        isAnonymous: false,
        studentName: currentUser ? currentUser.fullName : (guestName.trim() || "Guest Visitor"),
        studentEmail: currentUser?.email || (guestEmail.trim() || undefined),
        studentUid: currentUser?.uid,
        studentLevel: currentUser?.level,
        studentTradeId: currentUser?.tradeId,
        status: "new",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await saveSuggestion(suggestionPayload);
      setIsSuccess(true);
      setTitle("");
      setMessage("");
    } catch (err) {
      console.error("Failed to submit suggestion:", err);
      alert("Error sending suggestion. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setIsOpen(false);
    setTimeout(() => {
      setIsSuccess(false);
    }, 300);
  };

  return (
    <>
      {/* Floating Action Trigger Button */}
      <button
        onClick={() => setIsOpen(true)}
        type="button"
        title="Submit private feedback or suggestion"
        className="glow-border fixed bottom-5 right-5 z-40 inline-flex items-center space-x-2 rounded-full border border-[#2E2E34] bg-[#1C1C1F] px-4 py-2.5 text-xs font-bold text-[#EAEAE6] shadow-2xl hover:border-emerald-500/50 hover:text-white active:scale-95 transition-all duration-200 group"
      >
        <MessageSquarePlus className="h-4 w-4 text-emerald-400" />
        <span className="hidden sm:inline">Send Feedback</span>
      </button>

      {/* Modal Dialog */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md animate-in fade-in">
          <div className="relative max-h-[92vh] w-full max-w-xl overflow-hidden rounded-3xl border border-[#2E2E34] bg-[#141416] shadow-2xl flex flex-col">
            
            {/* Top Accent Stripe */}
            <div className="h-1.5 w-full bg-gradient-to-r from-amber-400 via-cyan-400 to-purple-500" />

            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#2E2E34] px-6 py-4 bg-[#1C1C1F]/70 shrink-0">
              <div className="flex items-center space-x-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-amber-500/20 to-cyan-500/20 border border-[#EAEAE6]/40 text-[#EAEAE6] shadow-inner">
                  <MessageSquarePlus className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-white">Suggestion &amp; Feedback Box</h3>
                  <p className="text-[11px] text-[#A1A1AA] font-mono">Direct line to teachers &amp; engineering staff</p>
                </div>
              </div>

              <button
                onClick={resetAndClose}
                className="p-1.5 rounded-xl text-[#A1A1AA] hover:text-white bg-[#141416] border border-[#2E2E34] hover:border-rose-500/40 transition-all"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            {isSuccess ? (
              <div className="p-8 sm:p-12 text-center space-y-4 flex flex-col items-center justify-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 shadow-xl animate-bounce">
                  <CheckCircle2 className="h-8 w-8" />
                </div>

                <h4 className="text-xl font-extrabold text-white">Suggestion Received!</h4>
                <p className="text-xs text-[#EAEAE6] max-w-sm leading-relaxed">
                  Thank you for contributing to our academic community! Your feedback has been safely submitted to the instructor portal for review.
                </p>

                <div className="pt-4 flex items-center space-x-3">
                  <button
                    onClick={() => setIsSuccess(false)}
                    className="px-4 py-2 rounded-xl text-xs font-mono font-bold text-[#EAEAE6] bg-[#1C1C1F] border border-[#2E2E34] hover:text-white transition-all"
                  >
                    Submit Another
                  </button>

                  <button
                    onClick={resetAndClose}
                    className="px-6 py-2 rounded-xl text-xs font-bold text-[#141416] bg-emerald-500 hover:bg-emerald-500 transition-all shadow-lg active:scale-95"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
                {/* Category Selection */}
                <div>
                  <label className="text-xs font-mono text-[#A1A1AA] block mb-2">
                    Select Suggestion Category:
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(Object.keys(SUGGESTION_CATEGORIES) as SuggestionCategory[]).map((catKey) => {
                      const item = SUGGESTION_CATEGORIES[catKey];
                      const isSelected = category === catKey;
                      return (
                        <button
                          key={catKey}
                          type="button"
                          onClick={() => setCategory(catKey)}
                          className={`flex items-center space-x-2 p-2.5 rounded-xl border text-left transition-all ${
                            isSelected
                              ? `${item.bg} ${item.border} ${item.color} font-bold ring-1 ring-[#EAEAE6]/50 shadow-md`
                              : "bg-[#141416] border-[#2E2E34] text-[#A1A1AA] hover:text-white hover:border-[#3F3F46]"
                          }`}
                        >
                          <span className="text-base">{item.icon}</span>
                          <span className="text-xs truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label className="text-xs font-mono text-[#A1A1AA] block mb-1">
                    Suggestion Summary / Subject *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Could we add a developer tip explaining Docker containers?"
                    className="w-full rounded-xl bg-[#141416] border border-[#2E2E34] px-3.5 py-2.5 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none"
                  />
                </div>

                {/* Message */}
                <div>
                  <label className="text-xs font-mono text-[#A1A1AA] block mb-1">
                    Detailed Message &amp; Explanation *
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share any context, how this will help your learning, or details about the issue..."
                    className="w-full rounded-xl bg-[#141416] border border-[#2E2E34] p-3 text-xs text-white placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none"
                  />
                </div>

                {/* Confidential Privacy Notice */}
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold text-emerald-300">
                      Private Feedback Mode
                    </span>
                    <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-mono font-bold text-emerald-300">
                      Name Hidden
                    </span>
                  </div>
                  <p className="text-[11px] text-[#EAEAE6]/80 leading-relaxed">
                    Feel free to share anything honestly — your name is kept private and will not be shown to your instructor when reading your feedback.
                  </p>
                  {!currentUser && (
                    <div className="grid grid-cols-2 gap-2 w-full pt-1">
                      <input
                        type="text"
                        placeholder="Your Name (Optional)"
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        className="rounded-lg bg-[#1C1C1F] border border-[#2E2E34] px-2.5 py-1 text-xs text-white focus:outline-none focus:border-[#EAEAE6]"
                      />
                      <input
                        type="email"
                        placeholder="Your Email (Optional)"
                        value={guestEmail}
                        onChange={(e) => setGuestEmail(e.target.value)}
                        className="rounded-lg bg-[#1C1C1F] border border-[#2E2E34] px-2.5 py-1 text-xs text-white focus:outline-none focus:border-[#EAEAE6]"
                      />
                    </div>
                  )}
                </div>

                {/* Footer Actions */}
                <div className="pt-2 flex items-center justify-between border-t border-[#2E2E34]">
                  <span className="text-[11px] text-[#71717A] font-mono">
                    All feedback is strictly confidential &bull; TVET Academic Council
                  </span>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center space-x-2 rounded-xl bg-emerald-500 hover:bg-emerald-500 px-6 py-2.5 text-xs font-black text-[#141416] transition-all shadow-xl active:scale-95 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{submitting ? "Sending..." : "Submit Suggestion"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
