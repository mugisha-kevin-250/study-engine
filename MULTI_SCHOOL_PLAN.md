# Multi-School (Multi-Tenant) Scaling Plan — Syllabus Engine

## Goal Description
Transform **Syllabus Engine** from a single-school deployment into a secure, scalable **multi-school SaaS platform** where multiple schools can independently manage their own syllabi, trades/departments, levels, students, assignments, exams, study groups, and calendars with strict data isolation and per-school branding.

---

## Key Architectural Shifts Required for Multi-School SaaS

1. **Strict Tenant Isolation (`firestore.rules`):** Currently `firestore.rules` allows `read, write: if true;`. Before onboarding external schools, switch to **Firebase Auth + Custom Claims** (`schoolId`, `role`) and enforce `request.auth.token.schoolId == resource.data.schoolId` in Firestore Security Rules so School A can never read or modify School B's data.
2. **Moving Assignment Files to Firebase Storage:** Storing base64 files inside Firestore submission documents hits Firestore's 1 MB document limit and inflates read bandwidth across many schools. Moving uploads to **Firebase Storage** (`schools/{schoolId}/submissions/...`) keeps Firestore fast and cheap.
3. **Custom Levels & Trades:** Currently `StudentLevel` in `types/auth.ts` is hardcoded to `'Level 3' | 'Level 4' | 'Level 5'`. Multi-school support should let each school configure its own grade/level labels (e.g., `Grade 10–12`, `Year 1–3`, or `Level 3–5`).

---

## Open Decisions to Finalize Before Implementation

1. **URL / School Selection Model:** Should schools access the platform via **School Join Codes** on a shared login/register page, **Subpaths** (e.g., `app.com/s/school-slug`), or **Custom Subdomains** (e.g., `schoolname.syllabusengine.com`)?
2. **Shared Curriculum Library:** Should teachers in different schools be completely separate, or should the Super Admin be able to publish **Global Template Syllabi** that any school can clone into their own catalog?
3. **Plans / Quotas:** Will schools have free/paid tiers (e.g., max 50 students on Free vs unlimited on Pro, or monthly AI grading limits per school)?

---

## Target Multi-Tenant Architecture

```mermaid
flowchart TD
    SA["Super Admin Console (Foundation EA)"] -->|"Creates / Approves Schools & Global Templates"| SC["schools/{schoolId}"]
    SC -->|"Join Code / Slug"| SAdmin["School Admin / Principal"]
    SC -->|"Scoped by schoolId"| Teachers["Teachers (per school)"]
    SC -->|"Scoped by schoolId"| Students["Students (per school)"]

    subgraph TenantData["Firestore Data (All Partitioned by schoolId)"]
        U["users (role, schoolId)"]
        T["trades (schoolId)"]
        SY["syllabi (schoolId)"]
        AS["assignments & submissions (schoolId)"]
        EX["exams & exam_attempts (schoolId)"]
        GR["groups (schoolId)"]
        CA["calendar_events (schoolId)"]
        CFG["system_config/{schoolId}"]
    end

    SAdmin --> TenantData
    Teachers --> TenantData
    Students --> TenantData
```

---

## Phased Implementation Plan

### Phase 1: School Tenant Model & Data Partitioning
- **[NEW] `types/school.ts`**
  - Define `School` interface: `id`, `name`, `slug`, `joinCode` (e.g., `SCH-7492`), `logoUrl`, `levels: string[]`, `plan: 'free' | 'pro' | 'enterprise'`, `status: 'pending' | 'active' | 'suspended'`, `ownerUid`, `createdAt`.
- **[MODIFY] `types/auth.ts` & Domain Types (`types/syllabus.ts`, `types/assignment.ts`, `types/exam.ts`, `types/calendar.ts`)**
  - Expand `UserRole` to `'super_admin' | 'school_admin' | 'teacher' | 'student'`.
  - Add `schoolId: string` to `UserProfile`, `Trade`, `Syllabus`, `Assignment`, `AssignmentSubmission`, `Exam`, `ExamAttempt`, `StudentGroup`, `CalendarEvent`, and `LiveProctoringSession`.
- **[MODIFY] `lib/db.ts`**
  - Scope all Firestore reads (`getAllSyllabi`, `getAllTrades`, `getAllUserProfiles`, `getAssignments`, `getSubmissions`, `getExams`, `getCalendarEvents`, `system_config`) with `where("schoolId", "==", schoolId)`.
  - Namespace all `localStorage` cache keys with `schoolId` (`syllabus_platform_${schoolId}_...`) so switching accounts/schools never leaks cached data.
  - Add `firestore.indexes.json` composite indexes for `(schoolId, status)`, `(schoolId, courseCode)`, and `(schoolId, studentUid)`.

---

### Phase 2: Multi-School Auth, Onboarding & Security Rules
- **[MODIFY] `lib/auth.ts`, `app/auth/register/page.tsx`, `app/auth/login/page.tsx`, `app/admin/login/page.tsx`**
  - Migrate from single hardcoded admin credentials/TOTP secret to **Firebase Authentication** with Custom Claims (`{ schoolId, role }`) issued via a Firebase Cloud Function / Next.js server route.
  - Support **School Registration (`/school/register`)** where a school administrator creates a school, generates a `joinCode`, and becomes `school_admin`.
  - Update **Student/Teacher Registration (`/auth/register`)** to require a **School Join Code** (or pre-filled `?school=slug` URL) and dynamically load that school's configured `trades` and `levels`.
  - Replace hardcoded `"Josef Marie"` fallback labels with `currentUser.fullName` / `adminUser.fullName`.
- **[MODIFY] `firestore.rules`**
  - Enforce strict tenant isolation:
    ```js
    function isSignedIn() { return request.auth != null; }
    function isSameSchool(data) { return isSignedIn() && request.auth.token.schoolId == data.schoolId; }
    function isSuperAdmin() { return isSignedIn() && request.auth.token.role == 'super_admin'; }
    function isStaff(data) {
      return isSameSchool(data) && request.auth.token.role in ['school_admin', 'teacher'];
    }
    ```

---

### Phase 3: Super Admin Console & Shared Curriculum Marketplace
- **[NEW] `app/super-admin/page.tsx`**
  - Platform-level dashboard for Foundation EA to:
    - Approve or suspend newly registered schools.
    - View per-school metrics (active students, teachers, syllabi, exams, AI grading usage).
    - Publish **Global Template Syllabi** that any school can one-click clone into their own catalog.

---

### Phase 4: Firebase Storage & Cost/Quota Protection
- **[MODIFY] `components/student/StudentAssignmentsView.tsx`, `components/admin/AssignmentManager.tsx`**
  - Upload student PDFs/files to **Firebase Storage** (`schools/{schoolId}/submissions/{assignmentId}/{uid}/{filename}`) instead of storing base64 inside Firestore documents.
  - Add per-school Gemini AI usage counters (`aiGradesThisMonth`) so one school cannot exhaust the shared Gemini API quota.

---

### Phase 5: Zero-Downtime Migration of Your Existing School
- **[NEW] `scripts/migrate-single-to-multi-tenant.ts`**
  - Create a `schools/school_default` document for the current school.
  - Batch-tag all existing Firestore documents (`users`, `trades`, `syllabi`, `assignments`, `submissions`, `exams`, `exam_attempts`, `groups`, `calendar_events`) with `schoolId: "school_default"`.
  - Assign the existing teacher account `role: "super_admin"` + `schoolId: "school_default"`.

---

## Verification Plan

### Automated Verification
- `npx tsc --noEmit` (0 TypeScript errors across all tenant-scoped queries and portals).
- `npx next build --webpack` (build succeeds cleanly).
- Firestore Security Rules unit tests using Firebase Emulator (`@firebase/rules-unit-testing`) verifying School A cannot read/write School B documents.

### Manual Verification
1. Register two test schools (`School A` and `School B`) with different `joinCode`s.
2. Register a student and teacher in each school; verify `School A`'s teacher only sees `School A`'s approvals, syllabi, assignments, exams, and calendar events.
3. Verify existing `school_default` data remains intact after running the migration script.
