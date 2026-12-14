"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Trade, UserProfile } from "@/types/auth";
import { InternshipPlacement, InternshipStatus, RWANDA_PROVINCES_DISTRICTS } from "@/types/internship";
import {
  getAllInternships,
  getAllUserProfiles,
  saveInternshipPlacement,
  deleteInternshipPlacement,
} from "@/lib/db";
import {
  Briefcase,
  Search,
  Download,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Eye,
  Trash2,
  X,
  RefreshCw,
  MapPin,
  Phone,
  Building2,
} from "lucide-react";

interface InternshipManagerProps {
  adminUser?: UserProfile | null;
  trades?: Trade[];
}

export default function InternshipManager({ adminUser }: InternshipManagerProps) {
  const [internships, setInternships] = useState<InternshipPlacement[]>([]);
  const [eligibleStudents, setEligibleStudents] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [levelFilter, setLevelFilter] = useState<"all" | "Level 4" | "Level 5">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | InternshipStatus | "missing">("all");
  const [provinceFilter, setProvinceFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [viewingItem, setViewingItem] = useState<InternshipPlacement | null>(null);
  const [noteInput, setNoteInput] = useState("");
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [list, users] = await Promise.all([getAllInternships(), getAllUserProfiles()]);
      setInternships(list);
      setEligibleStudents(
        users.filter(
          (u) => u.role === "student" && u.status === "approved" && (u.level === "Level 4" || u.level === "Level 5")
        )
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const submittedUids = useMemo(() => new Set(internships.map((i) => i.studentUid)), [internships]);
  const missingStudents = useMemo(
    () =>
      eligibleStudents.filter((st) => {
        if (submittedUids.has(st.uid)) return false;
        if (levelFilter !== "all" && st.level !== levelFilter) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          return st.fullName.toLowerCase().includes(q) || st.username.toLowerCase().includes(q);
        }
        return true;
      }),
    [eligibleStudents, submittedUids, levelFilter, search]
  );

  const filteredInternships = useMemo(() => {
    return internships.filter((item) => {
      if (levelFilter !== "all" && item.studentLevel !== levelFilter) return false;
      if (statusFilter !== "all" && statusFilter !== "missing" && item.status !== statusFilter) return false;
      if (provinceFilter !== "all" && item.province !== provinceFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${item.studentName} ${item.studentUsername} ${item.companyName} ${item.district} ${item.sector}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [internships, levelFilter, statusFilter, provinceFilter, search]);

  const handleStatusUpdate = async (item: InternshipPlacement, nextStatus: InternshipStatus) => {
    setUpdatingStatus(true);
    try {
      const updated: InternshipPlacement = {
        ...item,
        status: nextStatus,
        adminNote: noteInput.trim() || undefined,
        reviewedBy: adminUser?.fullName || "Instructor",
        reviewedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await saveInternshipPlacement(updated);
      setInternships((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setViewingItem(updated);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDelete = async (item: InternshipPlacement) => {
    if (!confirm(`Delete internship placement for ${item.studentName}?`)) return;
    await deleteInternshipPlacement(item.id);
    setInternships((prev) => prev.filter((x) => x.id !== item.id));
    if (viewingItem?.id === item.id) setViewingItem(null);
  };

  const handleExportCSV = () => {
    const headers = [
      "Student Name",
      "Username",
      "Level",
      "Student Phone",
      "Company Name",
      "Company Province",
      "Company District",
      "Company Sector",
      "Company Cell",
      "Supervisor Name",
      "Supervisor Phone",
      "Relationship",
      "Parent/Guardian Name",
      "Parent/Guardian Phone",
      "Other Info",
      "Status",
    ];
    const esc = (v?: string) => `"${String(v || "").replace(/"/g, '""')}"`;
    const rows = filteredInternships.map((i) =>
      [
        i.studentName,
        i.studentUsername,
        i.studentLevel,
        i.studentPhone,
        i.companyName,
        i.province,
        i.district,
        i.sector,
        i.cell,
        i.supervisorName,
        i.supervisorPhone,
        i.guardianRelation || "Parent",
        i.parentName,
        i.parentPhone,
        i.otherInfo,
        i.status,
      ]
        .map(esc)
        .join(",")
    );
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `internships_L4_L5_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const level4Count = internships.filter((i) => i.studentLevel === "Level 4").length;
  const level5Count = internships.filter((i) => i.studentLevel === "Level 5").length;
  const approvedCount = internships.filter((i) => i.status === "approved").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#2E2E34] pb-4">
        <div className="flex items-center space-x-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <Briefcase className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-xl font-extrabold text-white tracking-tight">
              Internship Placements (Level 4 &amp; Level 5)
            </h3>
            <p className="text-xs text-[#A1A1AA]">
              Review host companies, Rwanda administrative locations, supervisor contacts, and parent/guardian details.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center space-x-1.5 rounded-full border border-[#2E2E34] bg-[#141416] px-3.5 py-2 text-xs font-bold text-[#EAEAE6] hover:border-[#EAEAE6] transition-all"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={filteredInternships.length === 0}
            className="inline-flex items-center space-x-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-2xl border border-[#2E2E34] bg-[#141416] p-4">
          <span className="text-[10px] font-mono uppercase text-[#A1A1AA]">Submitted</span>
          <div className="text-2xl font-extrabold text-white mt-1">{internships.length}</div>
        </div>
        <div className="rounded-2xl border border-[#2E2E34] bg-[#141416] p-4">
          <span className="text-[10px] font-mono uppercase text-[#A1A1AA]">Level 4</span>
          <div className="text-2xl font-extrabold text-white mt-1">{level4Count}</div>
        </div>
        <div className="rounded-2xl border border-[#2E2E34] bg-[#141416] p-4">
          <span className="text-[10px] font-mono uppercase text-[#A1A1AA]">Level 5</span>
          <div className="text-2xl font-extrabold text-white mt-1">{level5Count}</div>
        </div>
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <span className="text-[10px] font-mono uppercase text-emerald-300">Approved</span>
          <div className="text-2xl font-extrabold text-emerald-400 mt-1">{approvedCount}</div>
        </div>
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4">
          <span className="text-[10px] font-mono uppercase text-rose-300">Not Submitted</span>
          <div className="text-2xl font-extrabold text-rose-400 mt-1">{missingStudents.length}</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#141416] p-3.5 rounded-2xl border border-[#2E2E34]">
        <div className="flex flex-wrap items-center gap-2">
          {(["all", "Level 4", "Level 5"] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className={`rounded-full px-3 py-1 text-xs font-mono font-bold transition-all ${
                levelFilter === lvl ? "bg-[#EAEAE6] text-[#141416]" : "bg-[#1C1C1F] text-[#A1A1AA] hover:text-white"
              }`}
            >
              {lvl === "all" ? "All Levels" : lvl}
            </button>
          ))}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="rounded-xl border border-[#2E2E34] bg-[#1C1C1F] px-3 py-1.5 text-xs text-white focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending Review</option>
            <option value="approved">Approved</option>
            <option value="needs_update">Needs Update</option>
            <option value="missing">Not Yet Submitted ({missingStudents.length})</option>
          </select>

          <select
            value={provinceFilter}
            onChange={(e) => setProvinceFilter(e.target.value)}
            className="rounded-xl border border-[#2E2E34] bg-[#1C1C1F] px-3 py-1.5 text-xs text-white focus:outline-none"
          >
            <option value="all">All Provinces</option>
            {Object.keys(RWANDA_PROVINCES_DISTRICTS).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#A1A1AA]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student, company, district..."
            className="w-full rounded-xl border border-[#2E2E34] bg-[#1C1C1F] py-1.5 pl-8 pr-3 text-xs text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Table */}
      {statusFilter === "missing" ? (
        <div className="rounded-2xl border border-[#2E2E34] bg-[#141416] overflow-hidden">
          <div className="px-5 py-3 border-b border-[#2E2E34] text-xs font-mono font-bold text-rose-300">
            Level 4 &amp; Level 5 Students Without Internship Submission ({missingStudents.length})
          </div>
          <div className="divide-y divide-[#2E2E34]/60">
            {missingStudents.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#71717A] font-mono">
                All eligible Level 4 &amp; Level 5 students have submitted!
              </div>
            ) : (
              missingStudents.map((st) => (
                <div key={st.uid} className="px-5 py-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-bold text-white">{st.fullName}</span>
                    <span className="ml-2 font-mono text-[#71717A]">@{st.username}</span>
                  </div>
                  <span className="rounded-full bg-[#1C1C1F] border border-[#2E2E34] px-2.5 py-0.5 text-[10px] font-mono text-[#EAEAE6]">
                    {st.level}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#2E2E34] bg-[#141416] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead className="border-b border-[#2E2E34] bg-[#1C1C1F] font-mono text-[#A1A1AA] uppercase">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Company &amp; Location</th>
                  <th className="px-4 py-3">Parent / Guardian</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2E2E34]/60">
                {filteredInternships.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-[#71717A] font-mono">
                      No internship placements found matching your filters.
                    </td>
                  </tr>
                ) : (
                  filteredInternships.map((item) => (
                    <tr key={item.id} className="hover:bg-[#1C1C1F]/60 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-bold text-white">{item.studentName}</div>
                        <div className="text-[10px] font-mono text-[#71717A]">
                          {item.studentLevel} &bull; {item.studentPhone}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#EAEAE6]">{item.companyName}</div>
                        <div className="text-[10px] font-mono text-[#A1A1AA]">
                          {item.province}, {item.district}, {item.sector}
                          {item.cell ? ` (${item.cell})` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-white">
                          {item.parentName}{" "}
                          <span className="text-[10px] font-mono text-[#71717A]">
                            ({item.guardianRelation || "Parent"})
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-[#A1A1AA]">{item.parentPhone}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center space-x-1 rounded-full px-2.5 py-0.5 text-[10px] font-mono font-bold border ${
                            item.status === "approved"
                              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                              : item.status === "needs_update"
                              ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                              : "bg-amber-500/15 border-amber-500/40 text-amber-300"
                          }`}
                        >
                          {item.status === "approved" ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : item.status === "needs_update" ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          <span className="uppercase">{item.status.replace("_", " ")}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center space-x-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setViewingItem(item);
                              setNoteInput(item.adminNote || "");
                            }}
                            className="inline-flex items-center space-x-1 rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-[#141416] transition-all"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Review</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            className="rounded-xl bg-rose-500/15 border border-rose-500/40 p-1.5 text-rose-300 hover:bg-rose-500 hover:text-white transition-all"
                            title="Delete Placement"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Details & Review Modal */}
      {viewingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-xl rounded-3xl border border-[#2E2E34] bg-[#141416] p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#2E2E34] pb-3">
              <div>
                <span className="text-[10px] font-mono uppercase text-emerald-400 font-bold block">
                  {viewingItem.studentLevel} Internship Placement
                </span>
                <h4 className="text-base font-extrabold text-white">
                  {viewingItem.studentName} (@{viewingItem.studentUsername})
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setViewingItem(null)}
                className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-3.5 space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#71717A] flex items-center gap-1">
                  <Building2 className="h-3 w-3" /> Host Company
                </span>
                <div className="font-bold text-white">{viewingItem.companyName}</div>
                <div className="text-[#A1A1AA] flex items-start gap-1">
                  <MapPin className="h-3 w-3 shrink-0 mt-0.5" />
                  <span>
                    {viewingItem.province}, {viewingItem.district}, {viewingItem.sector}
                    {viewingItem.cell ? `, Cell: ${viewingItem.cell}` : ""}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-3.5 space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#71717A] flex items-center gap-1">
                  <Phone className="h-3 w-3" /> Contacts
                </span>
                <div className="text-[#EAEAE6]">
                  <strong>Student:</strong> {viewingItem.studentPhone}
                </div>
                <div className="text-[#EAEAE6]">
                  <strong>{viewingItem.guardianRelation || "Parent"}:</strong> {viewingItem.parentName} ({viewingItem.parentPhone})
                </div>
                {(viewingItem.supervisorName || viewingItem.supervisorPhone) && (
                  <div className="text-[#A1A1AA]">
                    <strong>Supervisor:</strong> {viewingItem.supervisorName || "N/A"} {viewingItem.supervisorPhone ? `(${viewingItem.supervisorPhone})` : ""}
                  </div>
                )}
              </div>
            </div>

            {viewingItem.otherInfo && (
              <div className="rounded-2xl border border-[#2E2E34] bg-[#1C1C1F] p-3.5 text-xs space-y-1">
                <span className="text-[10px] font-mono uppercase text-[#71717A] block">Other Information</span>
                <p className="text-[#EAEAE6] whitespace-pre-wrap">{viewingItem.otherInfo}</p>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-[#A1A1AA] mb-1">
                Instructor Review Note (Optional)
              </label>
              <textarea
                rows={2}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Add approval note or explain what needs updating..."
                className="w-full rounded-xl border border-[#2E2E34] bg-[#1C1C1F] px-3 py-2 text-xs text-white placeholder-[#71717A] focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#2E2E34]">
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => handleStatusUpdate(viewingItem, "needs_update")}
                className="inline-flex items-center space-x-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 px-4 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500 hover:text-white transition-all"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Request Update</span>
              </button>
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => handleStatusUpdate(viewingItem, "approved")}
                className="inline-flex items-center space-x-1.5 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-[#141416] hover:bg-emerald-400 transition-all"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Approve Placement</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
