export type InternshipStatus = "pending" | "approved" | "needs_update";

export const RWANDA_PROVINCES_DISTRICTS: Record<string, string[]> = {
  "Kigali City": ["Gasabo", "Kicukiro", "Nyarugenge"],
  "Eastern Province": ["Bugesera", "Gatsibo", "Kayonza", "Kirehe", "Ngoma", "Nyagatare", "Rwamagana"],
  "Northern Province": ["Burera", "Gakenke", "Gicumbi", "Musanze", "Rulindo"],
  "Southern Province": ["Gisagara", "Huye", "Kamonyi", "Muhanga", "Nyamagabe", "Nyanza", "Nyaruguru", "Ruhango"],
  "Western Province": ["Karongi", "Ngororero", "Nyabihu", "Nyamasheke", "Rubavu", "Rusizi", "Rutsiro"],
};

export interface InternshipPlacement {
  id: string; // `intern_${studentUid}`
  studentUid: string;
  studentName: string;
  studentUsername: string;
  studentLevel: "Level 4" | "Level 5";
  tradeId?: string;
  studentPhone: string; // Required

  // Company & Rwanda Administrative Location
  companyName: string; // Required
  province: string; // Required
  district: string; // Required
  sector: string; // Required
  cell?: string; // Optional
  otherInfo?: string; // Optional

  // Company Supervisor (Optional)
  supervisorName?: string;
  supervisorPhone?: string;

  // Parent / Guardian Contact (Required)
  guardianRelation?: "Parent" | "Guardian";
  parentName: string;
  parentPhone: string;

  // Review Workflow
  status: InternshipStatus;
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  submittedAt: string;
  updatedAt: string;
}
