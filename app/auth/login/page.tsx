"use client";

import React, { useState, useEffect, Suspense } from "react";
import { loginUser, getRememberedStudent, saveRememberedStudent, RememberedStudent } from "@/lib/auth";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import PasswordRecoveryModal from "@/components/common/PasswordRecoveryModal";
import AuthLoadingOverlay from "@/components/common/AuthLoadingOverlay";
import { 
  LogIn, 
  Eye, 
  EyeOff, 
  AlertCircle, 
  ArrowLeft,
  GraduationCap,
  ShieldCheck,
  Info,
  UserCheck,
  KeyRound,
  RotateCcw
} from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reason = searchParams.get('reason');

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [rememberedStudent, setRememberedStudent] = useState<RememberedStudent | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shakeError, setShakeError] = useState(false);
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);

  useEffect(() => {
    const remembered = getRememberedStudent();
    if (remembered) {
      setRememberedStudent(remembered);
      setIdentifier(remembered.username);
    }
  }, []);

  const triggerErrorShake = (msg: string) => {
    setErrorMsg(msg);
    setShakeError(true);
    setTimeout(() => setShakeError(false), 450);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!identifier || !password) {
      triggerErrorShake("Please enter your Email/Username and Password.");
      return;
    }

    setSubmitting(true);
    let navigating = false;
    try {
      const res = await loginUser(identifier, password, "student");

      if (!res.success) {
        triggerErrorShake(res.message || "Login failed.");
      } else {
        if (rememberMe && res.user) {
          saveRememberedStudent({
            username: res.user.username,
            fullName: res.user.fullName,
            level: res.user.level,
            avatarLetter: (res.user.fullName || res.user.username).charAt(0).toUpperCase(),
            lastLogin: Date.now()
          });
        }
        navigating = true;
        router.push("/");
      }
    } catch (err: any) {
      triggerErrorShake(err.message || "An unexpected error occurred.");
    } finally {
      if (!navigating) setSubmitting(false);
    }
  };

  const handleForgetQuickAccount = () => {
    saveRememberedStudent(null);
    setRememberedStudent(null);
    setIdentifier("");
    setPassword("");
  };

  return (
    <>
      {submitting && <AuthLoadingOverlay title="Signing in to SkillTrack Rwanda" detail="Verifying your account, creating your secure session and opening your dashboard…" />}
      <div className={`w-full max-w-md rounded-[28px] border border-[#2E2E34] bg-[#1C1C1F] p-7 sm:p-8 shadow-2xl transition-all ${
        shakeError ? "animate-shake border-rose-500/60" : ""
      }`}>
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
            <span className="font-mono text-sm font-bold text-[#EAEAE6]">Student Login</span>
          </div>
        </div>

        {/* Quick Switcher / Remembered Student Avatar Card */}
        {rememberedStudent && (
          <div className="mb-5 rounded-2xl border border-[#2E2E34] bg-[#141416] p-3.5 flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAEAE6] text-[#141416] font-bold font-mono shadow-md">
                {rememberedStudent.avatarLetter}
              </div>
              <div>
                <span className="block text-xs font-bold text-white">
                  {rememberedStudent.fullName}
                </span>
                <span className="block text-[10px] font-mono text-[#A1A1AA]">
                  {rememberedStudent.level} • @{rememberedStudent.username}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleForgetQuickAccount}
              className="text-[10px] font-mono text-[#A1A1AA] hover:text-rose-400 p-1.5 rounded-lg hover:bg-[#1C1C1F] transition-colors"
              title="Sign in with a different account"
            >
              Switch Account
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {reason === 'timeout' && (
            <div className="flex items-center space-x-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-mono text-amber-400">
              <Info className="h-4 w-4 shrink-0" />
              <span>Your session timed out after 5 minutes of inactivity. Please log in again.</span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-center space-x-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-mono text-rose-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <label className="text-xs font-mono text-[#A1A1AA]">Email or Username *</label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="mugisha.aime.kevin@school.edu or mugisha"
              className="mt-1 w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 text-xs text-[#EAEAE6] placeholder-[#71717A] focus:border-[#EAEAE6] focus:ring-2 focus:ring-[#EAEAE6]/15 focus:outline-none transition-all shadow-inner"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-mono text-[#A1A1AA]">Password *</label>
              <button
                type="button"
                onClick={() => setShowRecoveryModal(true)}
                className="text-[11px] font-mono text-[#EAEAE6] hover:text-white hover:underline"
              >
                Forgot Password?
              </button>
            </div>
            <div className="relative mt-1">
              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] p-3 pr-10 text-xs text-[#EAEAE6] placeholder-[#71717A] focus:border-[#EAEAE6] focus:ring-2 focus:ring-[#EAEAE6]/15 focus:outline-none transition-all shadow-inner"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-3 text-[#A1A1AA] hover:text-white transition-colors"
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Remember Me Checkbox */}
          <div className="flex items-center justify-between pt-1 text-xs">
            <label className="flex items-center space-x-2 text-[#A1A1AA] hover:text-white cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-[#2E2E34] bg-[#141416] accent-[#EAEAE6]"
              />
              <span className="font-mono text-[11px]">Remember on this device</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 w-full rounded-full bg-emerald-500 py-3 text-xs font-bold text-[#141416] hover:bg-emerald-400 active:scale-[0.99] transition-all shadow-lg disabled:opacity-50"
          >
            {submitting ? "Signing in..." : "Log In to Student Workspace"}
          </button>

          <div className="pt-4 border-t border-[#2E2E34] flex flex-col gap-2 text-center text-xs text-[#A1A1AA]">
            <div>
              Don't have an account?{" "}
              <Link href="/auth/register" prefetch={false} className="font-bold text-[#EAEAE6] hover:underline">
                Create Student Account
              </Link>
            </div>

            <div className="pt-2">Teacher? <Link href="/teacher/login" prefetch={false} className="font-bold text-emerald-300 hover:underline">Teacher login</Link></div>
            <div className="pt-2">
              <Link
                href="/teacher/login"
                prefetch={false}
                className="font-mono text-[11px] text-emerald-300 hover:underline"
              >
                Teacher sign in
              </Link>
            </div>
            <div className="pt-2">
              <Link
                href="/admin"
                prefetch={false}
                className="inline-flex items-center space-x-1.5 text-xs text-[#A1A1AA] hover:text-white transition-colors"
              >
                <ShieldCheck className="h-4 w-4 text-[#EAEAE6]" />
                <span>Teacher Admin Access</span>
              </Link>
            </div>
          </div>
        </form>
      </div>

      <PasswordRecoveryModal
        isOpen={showRecoveryModal}
        onClose={() => setShowRecoveryModal(false)}
        initialIdentifier={identifier}
        onPasswordResetSuccess={(id) => {
          setIdentifier(id);
          setErrorMsg(null);
        }}
      />
    </>
  );
}

export default function LoginPage() {
  return (
    <div className="st-auth-page st-auth-login-page flex min-h-screen items-center justify-center bg-[#141416] p-4 text-[#EAEAE6]">
      <Suspense fallback={
        <div className="w-full max-w-md rounded-[28px] border border-[#2E2E34] bg-[#1C1C1F] p-8 shadow-2xl flex justify-center items-center h-64">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#EAEAE6] border-t-transparent" />
        </div>
      }>
        <LoginForm />
      </Suspense>
      <aside className="st-auth-story">
        <header className="st-auth-story-heading"><span>STUDY ENGINE · SKILLTRACK RWANDA</span><h1>Learn skills that<br/><em>move you forward.</em></h1><p>Your next opportunity begins with practical knowledge, confidence and consistent learning.</p></header>
        <div className="st-auth-story-grid">
          <article className="st-auth-story-card"><div><b>01 · PRACTICAL LEARNING</b><h2>Build real skills</h2><p>Strengthen the abilities that matter in your chosen trade.</p></div><img src="https://images.unsplash.com/photo-1581092921461-eab62e97a780?auto=format&fit=crop&w=900&q=85" alt="Technical skills training"/></article>
          <article className="st-auth-story-card"><div><b>02 · YOUR PROGRESS</b><h2>See how you grow</h2><p>Follow learning, assessments and achievements in one place.</p></div><img src="https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=900&q=85" alt="Students learning together"/></article>
          <article className="st-auth-story-card"><div><b>03 · YOUR FUTURE</b><h2>Prepare for opportunity</h2><p>Turn knowledge into confidence and prepare for your next step.</p></div><img src="https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=900&q=85" alt="Students celebrating their learning achievements" onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = "https://images.unsplash.com/photo-1523580846011-d3a5bc25702b?auto=format&fit=crop&w=900&q=85"; }}/></article>
        </div>
      </aside>
    </div>
  );
}
