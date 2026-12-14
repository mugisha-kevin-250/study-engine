# Practical Assessment and Render deployment

## Architecture
- Existing Firebase sign-in, Firestore curriculum, assignments, exams and other Study Engine features are retained.
- Next.js runs as a Node server on Render; static export is disabled so authenticated API routes can run.
- MongoDB Atlas stores practical tasks, session events, assessment records and GridFS recording/evidence files in the separate `study_engine` database.
- Gemini produces provisional rubric-based feedback. A teacher reviews the work and approves the final mark.

## Render environment variables
Set these in Render Environment settings (never commit credentials):
- `MONGODB_URI`: Atlas connection string for a dedicated database user.
- `MONGODB_DATABASE=study_engine`
- `GEMINI_API_KEY`: server-side Gemini API key; do not use a NEXT_PUBLIC_ prefix.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: service-account JSON for the Firebase project used by the current frontend.
- `GEMINI_MODEL=gemini-2.5-flash` (optional).
Also copy the existing `NEXT_PUBLIC_FIREBASE_*` values from the current Firebase deployment so existing authentication and Firestore features continue working.

Create a dedicated Atlas database user with read/write access only to `study_engine`; allow the Render service to connect through Atlas Network Access. Do not reuse or overwrite other project databases.

## Teacher authorization
The API accepts teacher actions only when the verified Firebase ID token has `role: teacher`, `role: instructor`, `role: admin`, a matching entry in `roles`, or `admin: true`. Add custom claims through a trusted admin process. Students can read published tasks, create their own sessions, upload their own evidence and submit work.

## Recording and fair assessment
The browser requests screen-share permission before a session begins. Students choose the screen/window to share. Recording uploads in segments (8 MB maximum per segment); evidence files are also limited to 8 MB each. Focus changes and in-page copy/paste events are logged. A website cannot reliably inspect Windows processes or prove AI-assistant use. Signals must never trigger an automatic zero. Gemini scores only the supplied task, rubric, event log and uploaded-file metadata; teachers must inspect the actual recording and submitted files before confirming marks.

## Render service
Use a Node web service in Frankfurt:
- Build: `npm install && npm run build`
- Start: `npm run start`
- Health check: `/`
- Plan: Free (suitable for initial testing; long recordings and large classes may need paid compute and storage).

The app can compile without the private secrets, but practical API operations return a configuration error until the variables above are set.
