# SkillTrack Rwanda

A digital learning and assessment platform for Rwanda's technical and vocational education community. Built with Next.js 16, React 19, Tailwind CSS v4, MongoDB Atlas, and Gemini AI.

## Product vision

SkillTrack Rwanda brings curriculum delivery, interactive learning, assignments, examinations, practical assessments, and teacher-reviewed AI feedback into one mobile-friendly platform.

## Core capabilities

- Structured TVET syllabi with course outcomes, topics, notes, progress tracking, and interactive code examples.
- Student accounts, instructor/admin workflows, assignments, submissions, and deadline management.
- Timed examinations, question banks, exam attempts, grading, and analytics.
- Study groups, collaboration, academic standing, and classroom presence.
- Practical task assessments with explicit student consent for screen recording, evidence uploads, rubric-based AI suggestions, and teacher approval.
- Installable PWA experience and offline-aware learning workflows.

## Technology

- Next.js App Router, React, TypeScript, Tailwind CSS.
- MongoDB Atlas for server-side application records and practical-assessment evidence.
- Gemini API for AI-assisted explanations and provisional assessment feedback.
- Render for application hosting.

## Environment

Copy `.env.example` to `.env.local` for local development and configure the equivalent variables in Render.

Required for MongoDB-backed features:
- `MONGODB_URI`
- `MONGODB_DATABASE=skilltrack_rwanda`

Required for Gemini-powered features:
- `GEMINI_API_KEY`
- `GEMINI_MODEL=gemini-2.5-flash`

Authentication migration variables:
- `AUTH_SESSION_SECRET` — random secret with at least 32 characters.
- `ADMIN_TOTP_SECRET` — server-only TOTP secret.
- `INITIAL_ADMIN_EMAIL` — email allowed to bootstrap the first administrator.

Practical assessment variables:
- `PRACTICAL_SESSION_SECRET` — random secret with at least 32 characters.
- `PRACTICAL_TEACHER_EMAIL` — teacher account email, if the practical module is configured to use it.

## Firebase migration status

Firebase is being retired as the platform's authentication and data provider in a staged migration. The existing workflows must not be disconnected until each Firestore collection, authentication flow, file-storage path, and security rule has a tested MongoDB/Render replacement. The legacy Firebase variables and packages are intentionally retained during this transition so existing features are not broken and user data is not silently abandoned.

Before final Firebase removal:
1. Export and back up all Firestore collections and Storage objects.
2. Migrate users and role/approval metadata to MongoDB, with secure password reset or account-linking for existing users.
3. Migrate syllabi, assignments, submissions, exams, attempts, groups, progress, activity and admin records.
4. Move uploaded files to an explicitly configured object-storage provider and verify every stored reference.
5. Test student login, admin login/2FA, all CRUD workflows, exam submission/recovery, and practical recordings.
6. Only then remove Firebase SDKs, configuration, rules, and project references.

## Local development

```bash
npm install
npm run dev
```

## Render deployment

Use a Render Node web service with:
- Build command: `npm install && npm run build`
- Start command: `npm run start`
- Health check: `/`

Set the environment variables in the Render Dashboard. Never commit API keys, database credentials, TOTP seeds, or session secrets.

## Screen recording and assessment integrity

Screen recording starts only after a student explicitly grants browser screen-sharing permission. It cannot silently record other Windows applications or processes. AI-generated marks are provisional; a teacher must review and approve final grades.