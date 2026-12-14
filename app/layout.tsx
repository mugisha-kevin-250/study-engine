import type { Metadata, Viewport } from "next";
import "./globals.css";
import PWAProvider from "@/components/common/PWAProvider";
import CommandPalette from "@/components/common/CommandPalette";
import PracticalLauncher from "@/components/practical/PracticalLauncher";

export const viewport: Viewport = {
  themeColor: "#141416",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  title: "SkillTrack Rwanda | Digital TVET Learning & Assessment",
  description: "SkillTrack Rwanda is a digital TVET learning platform for interactive syllabi, assignments, examinations, practical assessments, and AI-assisted feedback.",
  applicationName: "SkillTrack Rwanda",
  icons: { icon: "/icons/skilltrack-mark.svg", shortcut: "/icons/skilltrack-mark.svg", apple: "/icons/skilltrack-mark.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark">
      <head>
        <meta name="theme-color" content="#141416" />
        <link rel="apple-touch-icon" href="/icons/skilltrack-mark.svg" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400;1,600&display=swap" rel="stylesheet" />
        <script dangerouslySetInnerHTML={{ __html: `
          window.addEventListener('error', function(e) {
            var msg = (e && e.message) ? e.message : '';
            if (msg.indexOf('Loading chunk') !== -1 || msg.indexOf('ChunkLoadError') !== -1 || msg.indexOf('Unexpected token') !== -1) {
              var key = 'chunk_reload_lock'; var last = sessionStorage.getItem(key); var now = Date.now();
              if (!last || now - parseInt(last, 10) > 10000) { sessionStorage.setItem(key, String(now)); window.location.reload(); }
            }
          });
        ` }} />
      </head>
      <body className="bg-[#141416] text-[#EAEAE6] antialiased selection:bg-[#EAEAE6] selection:text-[#141416] relative min-h-screen">
        <PWAProvider><CommandPalette />{children}<PracticalLauncher /></PWAProvider>
      </body>
    </html>
  );
}