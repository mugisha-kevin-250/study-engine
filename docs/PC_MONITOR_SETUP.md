# Study Engine PC Monitor (Cross-platform · Advanced)

## Supported platforms
- Windows 10/11 x64: NSIS installer.
- macOS Intel and Apple silicon: DMG packages.
- Linux x64: AppImage and Debian package.

## Monitoring mode
Advanced mode is still consent-based. Students sign in with the existing approved Study Engine account, select a published task, read the notice, explicitly consent, and choose the entire display before recording starts.

During an active session the companion:
- Captures periodic timestamped JPEG screenshots from the explicitly selected display; no screen video is created or stored.
- Uploads periodic JPEG screen snapshots every 10 seconds.
- Checks the foreground application process every 5 seconds where supported (Windows via foreground process APIs, macOS via System Events/osascript, Linux via X11 xprop/ps).
- Logs application changes, recording start/stop and interruption events.
- Allows students to attach their own assessment deliverables.

Application detection is best-effort. macOS may require Accessibility/Automation permission. Linux detection works best on X11; Wayland desktop environments may restrict foreground-window inspection. Unknown means unavailable, not misconduct. The app does not collect keystrokes, passwords, clipboard contents, window text, webcam, microphone or background file contents. It does not lock the computer or prevent app switching. All alerts are review signals only.

## Student workflow
1. Open the Practical Assessments page.
2. Download the installer for Windows, macOS or Linux.
3. Install/open the companion and sign in with the same approved Study Engine username/password.
4. Select a published practical task, read the notice and explicitly consent.
5. Select the entire desktop display and start monitoring.
6. Complete the task in Sage, QuickBooks, Excel, VS Code or other required software.
7. Upload deliverables and stop monitoring to submit.

Browser-based recording remains available at /practical if the desktop app cannot be installed or the operating system does not support app detection.

## Existing backend and storage
The companion uses the existing Render service https://study-engine-w4fq.onrender.com and reuses:
- POST /api/practical/desktop for approved student sign-in and its short-lived HttpOnly session cookie.
- GET /api/practical for published practical tasks.
- POST /api/practical for session start, activity events, evidence files, recording segments, snapshots and submission.
- MongoDB Atlas study_engine database and existing GridFS bucket practical_recordings.

The desktop login verifies the existing MongoDB Atlas users record. It creates no second student account and does not save the password locally. Session metadata records monitor source and OS platform for teacher review.

## Build and release
GitHub Actions builds Windows, macOS and Linux installers on native runners, then publishes all artifacts together as one GitHub Release. No new Render service, database or secret is required.

## macOS and Linux notes
macOS downloads are not code-signed/notarized in this release workflow; users may need to approve the app in Privacy & Security. On Linux, AppImage may need executable permission (chmod +x) and X11 is recommended for foreground-app detection.
