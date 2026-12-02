import type { Metadata, Viewport } from "next";

import { PwaRegister } from "@/app/components/pwa";
import { SITE_URL } from "@/lib/config";
import "./globals.css";

const SHARE_TITLE = "Alfred";
const SHARE_DESCRIPTION = "Text what you spent and see where your money went, in your own currency. No bank login.";

export const metadata: Metadata = {
  // Makes the share image's address absolute, so WhatsApp, iMessage, Slack and X can load it.
  // The picture itself is app/opengraph-image.png, which every page picks up.
  metadataBase: new URL(SITE_URL),
  title: SHARE_TITLE,
  description: SHARE_DESCRIPTION,
  openGraph: { type: "website", siteName: "Alfred", title: SHARE_TITLE, description: SHARE_DESCRIPTION },
  twitter: { card: "summary_large_image", title: SHARE_TITLE, description: SHARE_DESCRIPTION },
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
