# Practical Assessment and Render deployment

## Architecture
- Existing Study Engine Firebase sign-in, Firestore curriculum, assignments, exams and other features remain in place.
- Next.js runs as a Node server on Render; static export is disabled so authenticated API routes can run.
- MongoDB Atlas stores practical tasks, session events, assessment records and GridFS recording/evidence files in the separate `study_engine` database.
- Gemini produces provisional rubric-based feedback. A teacher reviews the work and approves the final mark.

## Required Render environment variables
Set these in Render Environment settings. Never commit credentials:
- `MONGODB_URI`: Atlas connection string for a dedicated database user.
- `MONGODB_DATABASE=study_engine`
- `GEMINI_API_KEY`: server-side Gemini API key.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: service-account JSON for the existing Firebase project. It verifies existing Firebase teacher sessions and validates student profile sessions against Firestore.
- `ADMIN_TOTP_SECRET`: server-only copy of the existing Teacher Portal Base32 TOTP secret.
- `PRACTICAL_SESSION_SECRET`: random secret of at least 32 characters used to sign HttpOnly session cookies.
- `PRACTICAL_TEACHER_EMAIL=layjoe0001@gmail.com` (the existing teacher account).
- `GEMINI_MODEL=gemini-2.5-flash` (optional).
Also copy the existing `NEXT_PUBLIC_FIREBASE_*` values from the current app deployment so Firebase sign-in and Firestore features continue working.

Use a dedicated Atlas database user with read/write access only to `study_engine`; allow the Render service to connect through Atlas Network Access. Do not overwrite or migrate any other project database.

## Authentication
- Existing student sign-ins are verified against the existing Firestore `users` profile collection and receive a signed, HttpOnly practical-session cookie. The student password is checked server-side against the existing profile record; the password is not stored in the cookie.
- Teachers use the existing Firebase account and must enter their current Google Authenticator code again to unlock practical teacher controls. The server verifies TOTP and issues a short-lived HttpOnly cookie.
- API routes enforce ownership of student sessions, evidence files and recordings. Teacher-only task creation, cohort review and marking require teacher authorization.

## Recording and fair assessment
The browser requests screen-share permission before a session begins. Students choose the screen/window to share. Recording uploads in segments (8 MB maximum per segment); evidence files are also limited to 8 MB each. Focus changes and in-page copy/paste are logged. A website cannot reliably inspect Windows processes or prove AI-assistant use. Signals must never trigger an automatic zero. Gemini scores the task, rubric, event log and uploaded-file metadata; the teacher must inspect the actual recording and submitted files before confirming marks.

## Render service
- URL: https://study-engine-w4fq.onrender.com
- Region: Frankfurt
- Build: `npm install && npm run build`
- Start: `npm run start`
- Plan: Free for initial testing; long recordings and large classes may require paid compute and storage.

The application can compile without private secrets, but practical API operations remain unavailable until the environment variables above are configured.
