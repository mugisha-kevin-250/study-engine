"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function TeacherPortalPage() {
  const router = useRouter();
  useEffect(() => { router.replace("/admin"); }, [router]);
  return <main className="flex min-h-screen items-center justify-center bg-[#141416] text-white"><div className="text-center"><div className="mx-auto mb-3 h-9 w-9 animate-spin rounded-full border-4 border-white/20 border-t-white" /><p className="font-semibold">Opening teacher dashboard…</p></div></main>;
}
