import type { Metadata, Viewport } from "next";

import { PwaRegister } from "@/app/components/pwa";
import "./globals.css";

export const metadata: Metadata = {
  title: "Alfred",
  description: "A personal finance assistant for the website and Telegram.",
  appleWebApp: { capable: true, title: "Alfred", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#30302e" },
  ],
  // Lets iPhone content reach the safe areas and keeps the composer above the Android keyboard.
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

// Applies the saved appearance and privacy mask before first paint so dark mode and hidden amounts don't flash.
// Dark when they chose it, or when nothing is chosen and the phone is dark ("Match my phone").
// Hide amounts is out for now, so a mask saved earlier is no longer applied.
const themeScript = `try{var a=localStorage.getItem("alfred-appearance");if(a==="dark"||(a!=="light"&&window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.dataset.theme="dark"}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col bg-bg text-ink">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
