import type { Metadata } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "CookieBot",
  description: "Le tableau de bord de ton bot Discord",
};

// Runs before first paint, so the chosen roast is already on <html> and the
// page never flashes the wrong theme. Latte is the default: an unset
// preference means latte, whatever the OS is set to.
const THEME_INIT = `
try {
  var t = localStorage.getItem("roast");
  document.documentElement.dataset.theme = t === "espresso" ? "espresso" : "latte";
} catch (e) {
  document.documentElement.dataset.theme = "latte";
}
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fr"
      data-theme="latte"
      // The pre-paint script may have already swapped data-theme to espresso,
      // which the server cannot know. This attribute is the one legitimate
      // divergence; without this React logs a hydration mismatch for it.
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${bricolage.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
