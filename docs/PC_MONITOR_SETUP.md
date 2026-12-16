# Study Engine PC Monitor (Windows)

## What it does
The Windows companion provides a consent-based whole-desktop recording workflow for practical assessments. It signs students in using the same Study Engine username/password, lists published practical tasks, records the display selected by the student, uploads 10-second WebM segments and 15-second JPEG snapshots, and logs the foreground application name/window title every eight seconds.

The app does not capture keystrokes, passwords, clipboard contents, webcam, microphone or files the student has not chosen to upload. It does not lock the computer or prevent application switching. Application names and focus events are review signals only.

## Student workflow
1. Download and install StudyEnginePCMonitorSetup.exe from the Practical Assessments page.
2. Sign in with the same approved Study Engine student username/password.
3. Select a published practical task and read the consent notice.
4. Tick the consent checkbox.
5. Select the entire desktop display (not a single application window).
6. Start monitoring and complete the task in Sage, QuickBooks, Excel, VS Code or other required software.
7. Upload requested deliverables, then Stop recording & submit.

The browser-based recording flow remains available at /practical if the student cannot install the desktop companion.

## Backend
The companion uses the existing Render service at https://study-engine-w4fq.onrender.com and reuses:
- POST /api/practical/desktop for student sign-in and a short-lived HttpOnly session cookie.
- GET /api/practical for published practical tasks.
- POST /api/practical for starting a session, activity events, evidence files, recording chunks, screenshots and submission.
- MongoDB Atlas study_engine database and existing GridFS bucket practical_recordings.

The desktop login verifies the existing MongoDB Atlas users record and requires an approved student account. It supports the current scrypt password hashes (and legacy plain-text records during migration), creates no second student account, and does not store a password locally.

## Build and release
GitHub Actions builds the Windows x64 NSIS installer on Windows runners and publishes it as a GitHub Release asset. The public download URL used by the website is:
https://github.com/mugisha-kevin-250/study-engine/releases/latest/download/StudyEnginePCMonitorSetup.exe

## Render configuration
No new Render service or database is required. The existing practical API needs its existing FIREBASE_SERVICE_ACCOUNT_JSON, PRACTICAL_SESSION_SECRET, MONGODB_URI and MONGODB_DATABASE=study_engine configuration. Keep the same MongoDB Atlas project and database. The desktop login uses the same MongoDB Atlas users collection as student registration and approval. No new Firebase or Render secret is required for the companion login.
