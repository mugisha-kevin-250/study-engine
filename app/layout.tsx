import type { Metadata, Viewport } from "next";
import "./globals.css";
import PWAProvider from "@/components/common/PWAProvider";
import ToastProvider from "@/components/common/ToastProvider";
import CommandPalette from "@/components/common/CommandPalette";
import NavigationLoader from "@/components/common/NavigationLoader";
import FooterParticleBackground from "@/components/common/FooterParticleBackground";

export const viewport: Viewport = {
  themeColor: "#0B2B62",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  title: "SkillTrack Rwanda | Study Engine",
  description: "SkillTrack Rwanda helps students and instructors learn, teach, and assess practical and theoretical TVET skills.",
  manifest: "/manifest.json",
  icons: {
    icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }],
    shortcut: "/icons/icon.svg",
    apple: "/icons/icon.svg",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark">
      <head>
        <meta name="theme-color" content="#0B2B62" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/icons/icon.svg" />
      </head>
      <body className="bg-[#141416] text-[#EAEAE6] antialiased selection:bg-[#EAEAE6] selection:text-[#141416] relative min-h-screen">
        <FooterParticleBackground variant="global" />
        <PWAProvider>
          <ToastProvider>
            <CommandPalette />
            <NavigationLoader />
            {children}
          </ToastProvider>
        </PWAProvider>
      </body>
    </html>
  );
}
