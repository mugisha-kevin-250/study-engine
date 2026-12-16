import type { Metadata, Viewport } from "next";
import "./globals.css";
import PWAProvider from "@/components/common/PWAProvider";
import ToastProvider from "@/components/common/ToastProvider";
import CommandPalette from "@/components/common/CommandPalette";
import PracticalLauncher from "@/components/practical/PracticalLauncher";

export const viewport: Viewport = {
  themeColor: "#141416",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  title: "SkillTrack Rwanda | Digital Learning & Assessment",
  description: "SkillTrack Rwanda helps students and instructors learn, teach, and assess practical and theoretical TVET skills.",
  manifest: "/manifest.json",
  icons: { icon: "/icons/icon-192.png", shortcut: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark">
      <head>
        <meta name="theme-color" content="#141416" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      </head>
      <body className="bg-[#141416] text-[#EAEAE6] antialiased selection:bg-[#EAEAE6] selection:text-[#141416] relative min-h-screen">
        <PWAProvider>
          <ToastProvider>
            <CommandPalette />
            {children}
            <PracticalLauncher />
          </ToastProvider>
        </PWAProvider>
      </body>
    </html>
  );
}
