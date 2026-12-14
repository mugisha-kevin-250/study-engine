"use client";

import React, { useState, useEffect } from "react";
import { UserProfile } from "@/types/auth";
import { InternshipPlacement, RWANDA_PROVINCES_DISTRICTS } from "@/types/internship";
import { getInternshipForStudent, saveInternshipPlacement } from "@/lib/db";
import {
  Briefcase,
  Building2,
  MapPin,
  Phone,
  UserCheck,
  Users,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Save,
  Lock,
} from "lucide-react";

interface StudentInternshipViewProps {
  currentUser: UserProfile;
}

export default function StudentInternshipView({ currentUser }: StudentInternshipViewProps) {
  const isEligible = currentUser.level === "Level 4" || currentUser.level === "Level 5";

  const [existing, setExisting] = useState<InternshipPlacement | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form fields
  const [studentPhone, setStudentPhone] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [province, setProvince] = useState("Kigali City");
  const [district, setDistrict] = useState("Gasabo");
  const [sector, setSector] = useState("");
  const [cell, setCell] = useState("");
  const [otherInfo, setOtherInfo] = useState("");
  const [supervisorName, setSupervisorName] = useState("");
  const [supervisorPhone, setSupervisorPhone] = useState("");
  const [guardianRelation, setGuardianRelation] = useState<"Parent" | "Guardian">("Parent");
  const [parentName, setParentName] = useState("");
  const [parentPhone, setParentPhone] = useState("");

  useEffect(() => {
    let active = true;
    if (!isEligible) {
      setLoading(false);
      return;
    }
    getInternshipForStudent(currentUser.uid).then((record) => {
      if (!active) return;
      if (record) {
        setExisting(record);
        setStudentPhone(record.studentPhone || "");
        setCompanyName(record.companyName || "");
        const prov = record.province || "Kigali City";
        setProvince(prov);
        setDistrict(record.district || (RWANDA_PROVINCES_DISTRICTS[prov]?.[0] ?? ""));
        setSector(record.sector || "");
        setCell(record.cell || "");
        setOtherInfo(record.otherInfo || "");
        setSupervisorName(record.supervisorName || "");
        setSupervisorPhone(record.supervisorPhone || "");
        setGuardianRelation(record.guardianRelation || "Parent");
        setParentName(record.parentName || "");
        setParentPhone(record.parentPhone || "");
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [currentUser.uid, isEligible]);

  if (!isEligible) {
    return (
      <div className="rounded-3xl border border-[#2E2E34] bg-[#1C1C1F] p-8 text-center space-y-3">
        <Lock className="mx-auto h-10 w-10 text-[#71717A]" />
        <h3 className="text-base font-extrabold text-white">Internship Placement (Level 4 &amp; Level 5 Only)</h3>
        <p className="text-xs text-[#A1A1AA] max-w-md mx-auto">
          Industrial attachment / internship placement registration is only open to Level 4 and Level 5 students.
        </p>
      </div>
    );
  }

  const isLockedApproved = existing?.status === "approved";
  const districtOptions = RWANDA_PROVINCES_DISTRICTS[province] || [];

  const normalizePhone = (raw: string): string => {
    const digits = raw.replace(/\D/g, "");
    if (digits.startsWith("00250") && digits.length === 14) {
      return `0${digits.slice(5)}`;
    }
    if (digits.startsWith("250") && digits.length === 12) {
      return `0${digits.slice(3)}`;
    }
    return digits;
  };

  const getPhoneConflict = (): string | null => {
    const normStudent = normalizePhone(studentPhone);
    const normParent = normalizePhone(parentPhone);
    const normSupervisor = normalizePhone(supervisorPhone);

    if (normStudent && normParent && normStudent === normParent) {
      return `Your phone number and your ${guardianRelation.toLowerCase()}'s phone number cannot be the same.`;
    }
    if (normStudent && normSupervisor && normStudent === normSupervisor) {
      return "Your phone number and the company supervisor's phone number cannot be the same.";
    }
    if (normParent && normSupervisor && normParent === normSupervisor) {
      return `Your ${guardianRelation.toLowerCase()}'s phone number and the company supervisor's phone number cannot be the same.`;
    }
    return null;
  };

  const phoneConflict = getPhoneConflict();

  const handleProvinceChange = (nextProv: string) => {
    setProvince(nextProv);
    const list = RWANDA_PROVINCES_DISTRICTS[nextProv] || [];
    setDistrict(list[0] || "");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedBanner(false);

    if (
      !studentPhone.trim() ||
      !companyName.trim() ||
      !province.trim() ||
      !district.trim() ||
      !sector.trim() ||
      !parentName.trim() ||
      !parentPhone.trim()
    ) {
      setErrorMsg("Please fill in all required (*) fields before submitting.");
      return;
    }

    if (phoneConflict) {
      setErrorMsg(phoneConflict);
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const payload: InternshipPlacement = {
        id: `intern_${currentUser.uid}`,
        studentUid: currentUser.uid,
        studentName: currentUser.fullName,
        studentUsername: currentUser.username,
        studentLevel: currentUser.level as "Level 4" | "Level 5",
        tradeId: currentUser.tradeId,
        studentPhone: studentPhone.trim(),
        companyName: companyName.trim(),
        province: province.trim(),
        district: district.trim(),
        sector: sector.trim(),
        cell: cell.trim() || undefined,
        otherInfo: otherInfo.trim() || undefined,
        supervisorName: supervisorName.trim() || undefined,
        supervisorPhone: supervisorPhone.trim() || undefined,
        guardianRelation,
        parentName: parentName.trim(),
        parentPhone: parentPhone.trim(),
        status: "pending",
        adminNote: existing?.adminNote,
        submittedAt: existing?.submittedAt || nowIso,
        updatedAt: nowIso,
      };
      await saveInternshipPlacement(payload);
      setExisting(payload);
      setSavedBanner(true);
    } catch (err) {
      console.error("Failed to save internship placement:", err);
      setErrorMsg("Failed to save your internship placement. Please check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#2E2E34] pb-4">
        <div className="flex items-center space-x-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">
            <Briefcase className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
              Internship Placement Registration
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Submit your host company location, supervisor details, and your &amp; parent/guardian contact information ({currentUser.level}).
            </p>
          </div>
        </div>

        {existing && (
          <span
            className={`inline-flex items-center space-x-1.5 rounded-full px-3.5 py-1.5 text-xs font-mono font-bold border self-start sm:self-auto ${
              existing.status === "approved"
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                : existing.status === "needs_update"
                ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                : "bg-amber-500/15 border-amber-500/40 text-amber-300"
            }`}
          >
            {existing.status === "approved" ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : existing.status === "needs_update" ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <Clock className="h-3.5 w-3.5" />
            )}
            <span>
              {existing.status === "approved"
                ? "Placement Approved"
                : existing.status === "needs_update"
                ? "Update Requested by Instructor"
                : "Pending Instructor Review"}
            </span>
          </span>
        )}
      </div>

      {existing?.adminNote && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-1">
          <span className="font-mono font-bold uppercase text-[10px] text-amber-300 block">
            Instructor Note
          </span>
          <p>{existing.adminNote}</p>
        </div>
      )}

      {savedBanner && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-300 flex items-center space-x-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Your internship placement details have been saved and sent to your instructor!</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-300 flex items-center space-x-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-xs font-mono text-[#A1A1AA]">
          Loading your internship record...
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Section 1: Company Details & Rwanda Administrative Location */}
          <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-5 space-y-4">
            <div className="flex items-center space-x-2 border-b border-[#2E2E34] pb-2.5">
              <Building2 className="h-4 w-4 text-emerald-400" />
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                Company Details &amp; Rwanda Location (Where You Will Intern)
              </h3>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                Company / Organization Name *
              </label>
              <input
                type="text"
                required
                disabled={isLockedApproved}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Kigali Tech Hub Ltd"
                className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  Company Province *
                </label>
                <select
                  required
                  disabled={isLockedApproved}
                  value={province}
                  onChange={(e) => handleProvinceChange(e.target.value)}
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                >
                  {Object.keys(RWANDA_PROVINCES_DISTRICTS).map((prov) => (
                    <option key={prov} value={prov}>
                      {prov}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  Company District *
                </label>
                <select
                  required
                  disabled={isLockedApproved}
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                >
                  {districtOptions.map((dist) => (
                    <option key={dist} value={dist}>
                      {dist}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  Company Sector *
                </label>
                <input
                  type="text"
                  required
                  disabled={isLockedApproved}
                  value={sector}
                  onChange={(e) => setSector(e.target.value)}
                  placeholder="e.g. Kimihurura"
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#A1A1AA] mb-1">
                  Company Cell (Optional)
                </label>
                <input
                  type="text"
                  disabled={isLockedApproved}
                  value={cell}
                  onChange={(e) => setCell(e.target.value)}
                  placeholder="e.g. Rugando"
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#A1A1AA] mb-1">
                Other Information (Optional)
              </label>
              <textarea
                rows={2}
                disabled={isLockedApproved}
                value={otherInfo}
                onChange={(e) => setOtherInfo(e.target.value)}
                placeholder="Landmark, street, department/role, or start date notes..."
                className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>

          {/* Section 2: Company Supervisor (Optional) */}
          <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-5 space-y-4">
            <div className="flex items-center space-x-2 border-b border-[#2E2E34] pb-2.5">
              <UserCheck className="h-4 w-4 text-[#EAEAE6]" />
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                Company Supervisor (Optional)
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#A1A1AA] mb-1">
                  Supervisor Name (Optional)
                </label>
                <input
                  type="text"
                  disabled={isLockedApproved}
                  value={supervisorName}
                  onChange={(e) => setSupervisorName(e.target.value)}
                  placeholder="e.g. Jean Paul Mugisha"
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#A1A1AA] mb-1">
                  Supervisor Phone Number (Optional)
                </label>
                <input
                  type="tel"
                  disabled={isLockedApproved}
                  value={supervisorPhone}
                  onChange={(e) => setSupervisorPhone(e.target.value)}
                  placeholder="e.g. 0788 000 000"
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs font-mono text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Student & Parent / Guardian Contact Information */}
          <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-5 space-y-4">
            <div className="flex items-center space-x-2 border-b border-[#2E2E34] pb-2.5">
              <Users className="h-4 w-4 text-emerald-400" />
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                Student &amp; Parent / Guardian Contact Information
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  Student Phone Number *
                </label>
                <input
                  type="tel"
                  required
                  disabled={isLockedApproved}
                  value={studentPhone}
                  onChange={(e) => setStudentPhone(e.target.value)}
                  placeholder="Your phone number (e.g. 078X XXX XXX)"
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs font-mono text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  Contact Relationship *
                </label>
                <select
                  disabled={isLockedApproved}
                  value={guardianRelation}
                  onChange={(e) => setGuardianRelation(e.target.value as "Parent" | "Guardian")}
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                >
                  <option value="Parent">Parent</option>
                  <option value="Guardian">Guardian (if no parent)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  {guardianRelation} Full Name *
                </label>
                <input
                  type="text"
                  required
                  disabled={isLockedApproved}
                  value={parentName}
                  onChange={(e) => setParentName(e.target.value)}
                  placeholder={`Enter ${guardianRelation.toLowerCase()}'s full name`}
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#EAEAE6] mb-1">
                  {guardianRelation} Phone Number *
                </label>
                <input
                  type="tel"
                  required
                  disabled={isLockedApproved}
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value)}
                  placeholder={`Enter ${guardianRelation.toLowerCase()}'s phone number`}
                  className="w-full rounded-xl border border-[#2E2E34] bg-[#141416] px-3.5 py-2.5 text-xs font-mono text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>
          </div>

          {phoneConflict && !isLockedApproved && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-center space-x-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>{phoneConflict} Please enter distinct phone numbers for each person.</span>
            </div>
          )}

          <div className="flex items-center justify-end">
            {isLockedApproved ? (
              <span className="inline-flex items-center space-x-2 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-5 py-2.5 text-xs font-bold text-emerald-300">
                <Lock className="h-3.5 w-3.5" />
                <span>Approved by Instructor (Locked)</span>
              </span>
            ) : (
              <button
                type="submit"
                disabled={saving || Boolean(phoneConflict)}
                className="inline-flex items-center space-x-2 rounded-full bg-emerald-500 px-6 py-3 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all shadow-lg disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>{saving ? "Saving..." : existing ? "Update Internship Info" : "Submit Internship Info"}</span>
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
