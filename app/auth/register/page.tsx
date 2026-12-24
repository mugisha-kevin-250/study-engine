"use client";

import React, { useEffect, useState, useRef } from "react";
import { Trade, StudentLevel } from "@/types/auth";
import { getAllTrades } from "@/lib/db";
import { registerStudent, checkUsernameAvailability } from "@/lib/auth";
import { PasswordStrengthMeter } from "@/components/common/PasswordStrengthMeter";
import Link from "next/link";
import { 
  UserPlus, 
  Eye, 
  EyeOff, 
  CheckCircle2, 
  AlertCircle, 
  BookOpen, 
  ArrowLeft,
  GraduationCap,
  Loader2,
  Check,
  X
} from "lucide-react";

export default function RegisterPage() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loadingTrades, setLoadingTrades] = useState(true);

  // Form fields
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [tradeId, setTradeId] = useState("");
  const [level, setLevel] = useState<StudentLevel>("Level 3");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Username availability state
  const [usernameStatus, setUsernameStatus] = useState<"idle" | "checking" | "available" | "unavailable">("idle");
  const [usernameMsg, setUsernameMsg] = useState("");
  const usernameTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Visibility toggles
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Submission feedback
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    async function load() {
      const list = await getAllTrades();
      setTrades(list);
      if (list.length > 0) setTradeId(list[0].id);
      setLoadingTrades(false);
    }
    load();
  }, []);

  // Debounced username availability checker
  useEffect(() => {
    const trimmed = username.trim().toLowerCase();
    if (!trimmed) {
      setUsernameStatus("idle");
      setUsernameMsg("");
      return;
    }

    if (trimmed.length < 3) {
      setUsernameStatus("unavailable");
      setUsernameMsg("Username must be at least 3 characters");
      return;
    }

    setUsernameStatus("checking");
    if (usernameTimerRef.current) clearTimeout(usernameTimerRef.current);

    usernameTimerRef.current = setTimeout(async () => {
      try {
        const res = await checkUsernameAvailability(trimmed);
        if (res.available) {
          setUsernameStatus("available");
          setUsernameMsg("Username is available!");
        } else {
          setUsernameStatus("unavailable");
          setUsernameMsg(res.message || "Username is already taken");
        }
      } catch (e) {
        setUsernameStatus("idle");
        setUsernameMsg("");
      }
    }, 450);

    return () => {
      if (usernameTimerRef.current) clearTimeout(usernameTimerRef.current);
    };
  }, [username]);

  const triggerShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 600);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!fullName || !username || !tradeId || !password || !confirmPassword || false) {
      setErrorMsg("Please fill in all required fields.");
      triggerShake();
      return;
    }

    if (usernameStatus === "unavailable") {
      setErrorMsg(usernameMsg || "Please select a valid, available username.");
      triggerShake();
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg("Passwords do not match. Please verify your entry.");
      triggerShake();
      return;
    }

    if (password.length < 6) {
      setErrorMsg("Password must be at least 6 characters long.");
      triggerShake();
      return;
    }

    setSubmitting(true);
    try {
      const res = await registerStudent({
        fullName,
        email: email ? email.trim() : undefined,
        username: username.trim().toLowerCase(),
        tradeId,
        level,
        password,
        accountType: "student",
      });

      if (!res.success) {
        setErrorMsg(res.message || "Registration failed.");
        triggerShake();
      } else {
        setSuccess(true);
      }
    } catch (err: any) {
      setErrorMsg(err.message || "An unexpected error occurred.");
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="st-auth-page st-auth-register-page flex min-h-screen items-center justify-center bg-[#141416] p-4 text-[#EAEAE6]">
      <div className={`w-full max-w-lg rounded-[28px] border border-[#2E2E34] bg-[#1C1C1F] p-8 shadow-2xl transition-all ${shake ? "animate-shake border-rose-500/60" : ""}`}>
        <div className="mb-6 flex items-center justify-between border-b border-[#2E2E34] pb-4">
          <Link
            href="/"
            prefetch={false}
            className="inline-flex items-center space-x-1.5 rounded-full border border-[#323238] bg-[#141416] px-3 py-1.5 text-xs text-[#A1A1AA] hover:text-white transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Catalog</span>
          </Link>

          <div className="flex items-center space-x-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#EAEAE6] text-[#141416]">
              <GraduationCap className="h-4 w-4" />
            </div>
            <span className="font-mono text-sm font-bold text-[#EAEAE6]">Student Registration</span>
          </div>
        </div>

        {success ? (
          <div className="space-y-4 text-center py-6">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#10B981]/20 text-[#10B981]">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h2 className="text-xl font-bold text-white">Registration Submitted!</h2>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              Your student registration for <strong className="text-white">{level}</strong> is <span className="text-[#F59E0B] font-mono">pending administrator approval</span>. You can sign in after the administrator approves your account.
            </p>

            <div className="pt-4">
              <Link
                href="/auth/login"
                prefetch={false}
                className="inline-flex w-full items-center justify-center rounded-full bg-emerald-500 py-3 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all shadow-lg"
              >
                Go to Student Login
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            
            {errorMsg && (
              <div className="flex items-center space-x-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-mono text-rose-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label className="text-xs font-mono text-[#A1A1AA]">Full Name *</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter your full name"
                className="mt-1 w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-xs text-[#EAEAE6] placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-mono text-[#A1A1AA]">Email Address (Optional)</label>
                <input
                  type="email"
                  required={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@school.rw"
                  className="mt-1 w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-xs text-[#EAEAE6] placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-[#A1A1AA]">Username *</label>
                  {usernameStatus === "checking" && (
                    <span className="flex items-center space-x-1 text-[10px] text-[#A1A1AA]">
                      <Loader2 className="h-2.5 w-2.5 animate-spin text-[#EAEAE6]" />
                      <span>Checking...</span>
                    </span>
                  )}
                  {usernameStatus === "available" && (
                    <span className="flex items-center space-x-1 text-[10px] text-emerald-400 font-mono">
                      <Check className="h-3 w-3" />
                      <span>Available</span>
                    </span>
                  )}
                  {usernameStatus === "unavailable" && (
                    <span className="flex items-center space-x-1 text-[10px] text-rose-400 font-mono">
                      <X className="h-3 w-3" />
                      <span>Unavailable</span>
                    </span>
                  )}
                </div>
                <div className="relative mt-1">
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ""))}
                    placeholder="your_username"
                    className={`w-full rounded-xl border bg-[#141416] p-3 pr-8 text-xs text-[#EAEAE6] placeholder-[#71717A] focus:outline-none transition-colors ${
                      usernameStatus === "available"
                        ? "border-emerald-500/70 focus:border-emerald-400"
                        : usernameStatus === "unavailable"
                        ? "border-rose-500/70 focus:border-rose-400"
                        : "border-[#2E2E34] focus:border-[#EAEAE6]"
                    }`}
                  />
                  {usernameStatus === "available" && (
                    <Check className="absolute right-3 top-3.5 h-4 w-4 text-emerald-400 pointer-events-none" />
                  )}
                  {usernameStatus === "unavailable" && (
                    <X className="absolute right-3 top-3.5 h-4 w-4 text-rose-400 pointer-events-none" />
                  )}
                </div>
                {usernameMsg && (
                  <p className={`mt-1 text-[10px] font-mono ${usernameStatus === "available" ? "text-emerald-400" : "text-rose-400"}`}>
                    {usernameMsg}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-mono text-[#A1A1AA]">Select Trade *</label>
                {loadingTrades ? (
                  <div className="mt-1 p-3 text-xs text-[#A1A1AA]">Loading trades...</div>
                ) : (
                  <select
                    value={tradeId}
                    onChange={(e) => setTradeId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-xs text-white focus:border-[#EAEAE6] focus:outline-none"
                  >
                    {trades.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="text-xs font-mono text-[#A1A1AA]">Select Level *</label>
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value as StudentLevel)}
                  className="mt-1 w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-xs text-[#EAEAE6] focus:border-[#EAEAE6] focus:outline-none"
                >
                  <option value="Level 3">Level 3</option>
                  <option value="Level 4">Level 4</option>
                  <option value="Level 5">Level 5</option>
                </select>
              </div>
            </div>

            {/* Password with Eye Toggle */}
            <div>
              <label className="text-xs font-mono text-[#A1A1AA]">Password *</label>
              <div className="relative mt-1">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 pr-10 text-xs text-[#EAEAE6] placeholder-[#71717A] focus:border-[#EAEAE6] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3 text-[#A1A1AA] hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {/* Password Strength Meter */}
              <PasswordStrengthMeter password={password} />
            </div>

            {/* Confirm Password with Eye Toggle */}
            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-mono text-[#A1A1AA]">Confirm Password *</label>
                {confirmPassword && password && (
                  <span className={`text-[10px] font-mono ${password === confirmPassword ? "text-emerald-400" : "text-rose-400"}`}>
                    {password === confirmPassword ? "Passwords match ✓" : "Passwords do not match ✕"}
                  </span>
                )}
              </div>
              <div className="relative mt-1">
                <input
                  type={showConfirmPassword ? "text" : "password"}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`w-full rounded-xl border bg-[#141416] p-3 pr-10 text-xs text-[#EAEAE6] placeholder-[#71717A] focus:outline-none ${
                    confirmPassword && password && password !== confirmPassword
                      ? "border-rose-500/70 focus:border-rose-400"
                      : confirmPassword && password && password === confirmPassword
                      ? "border-emerald-500/70 focus:border-emerald-400"
                      : "border-[#2E2E34] focus:border-[#EAEAE6]"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-3 text-[#A1A1AA] hover:text-white"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || (usernameStatus === "unavailable")}
              className="mt-2 w-full rounded-full bg-emerald-500 py-3 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all shadow-lg disabled:opacity-50"
            >
              {submitting ? "Submitting Registration..." : "Register Account"}
            </button>

            <div className="pt-2 text-center text-xs text-[#A1A1AA]">
              Already have a student account?{" "}
              <Link href="/auth/login" prefetch={false} className="font-bold text-[#EAEAE6] hover:underline">
                Log In
              </Link>
            </div>
            <p className="pt-2 text-center text-xs text-[#A1A1AA]">Registering as a teacher? <Link href="/teacher/register" className="font-bold text-emerald-300 hover:underline">Open teacher registration</Link></p>
          </form>
        )}
      </div>
      <aside className="st-auth-story">
        <header className="st-auth-story-heading"><span>START YOUR STUDY ENGINE JOURNEY</span><h1>Make learning<br/><em>your advantage.</em></h1><p>Choose your TVET path, develop practical ability and take confident steps towards your future.</p></header>
        <div className="st-auth-story-grid">
          <article className="st-auth-story-card"><div><b>01 · CHOOSE YOUR PATH</b><h2>Your trade, your future</h2><p>Join a learning path that matches your interests and ambitions.</p></div><img src="https://images.unsplash.com/photo-1581092921461-eab62e97a780?auto=format&fit=crop&w=900&q=85" alt="Hands-on technical training"/></article>
          <article className="st-auth-story-card"><div><b>02 · LEARN BY DOING</b><h2>Practice with purpose</h2><p>Build confidence through practical tasks and meaningful learning.</p></div><img src="https://images.unsplash.com/photo-1523580846011-d3a5bc25702b?auto=format&fit=crop&w=900&q=85" alt="Students collaborating in a classroom"/></article>
          <article className="st-auth-story-card"><div><b>03 · GROW EVERY DAY</b><h2>Unlock your potential</h2><p>Keep improving your knowledge and prepare for real opportunities.</p></div><img src="https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=900&q=85" alt="Students celebrating their learning achievements" onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = "https://images.unsplash.com/photo-1523580846011-d3a5bc25702b?auto=format&fit=crop&w=900&q=85"; }}/></article>
        </div>
      </aside>
    </div>
  );
}
