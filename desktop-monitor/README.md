# Study Engine Desktop

The desktop app opens the live Study Engine web application in its main window, preserving the website's deployed CSS, responsive layout, authentication and shared server-side data.

## Practical assessment monitoring

Open Study Engine > Practical Assessment Monitor from the desktop menu (or press Ctrl+Shift+M). The companion window provides consent-first full-screen recording, periodic screenshots, foreground-application evidence and submission uploads using the existing practical assessment API.

## Connection

The app connects to the live service at https://study-engine-w4fq.onrender.com. It requires an internet connection for website content, sign-in, teacher dashboards, shared records, Gemini marking and server submission. This build does not claim full offline website operation or offline submission queueing.

## Build

Run npm install and then npm run dist:win on Windows to create the NSIS installer. macOS and Linux builds use npm run dist:mac and npm run dist:linux.
