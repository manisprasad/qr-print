import type { Metadata } from "next";
import Link from "next/link";
import { Printer } from "lucide-react";

import ThemeToggle from "@/components/ThemeToggle";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kundan Digital world — QR photo printing",
  description: "Upload photos from your phone, set print options, and let the shop print and charge accurately.",
  openGraph: {
    title: "Kundan Digital world — QR photo printing",
    description: "Upload photos from your phone, set print options, and let the shop print and charge accurately.",
    type: "website",
  },
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-type="software" data-radius="soft" data-buttons="solid" data-motion="reduced">
      <head>
        <meta name="page-type" content="software" />
        <meta name="site-kind" content="software" />
        <meta name="theme-color" content="#fafafa" />
        <script dangerouslySetInnerHTML={{ __html: "try{const t=localStorage.getItem('qr-theme');const d=t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}" }} />
      </head>
      <body>
        <header className="topbar">
          <div className="shell topbar-inner">
            <Link href="/" className="brand" aria-label="Kundan Digital world home">
              <span className="brand-mark"><Printer size={18} strokeWidth={2.2} /></span>
              <span>Kundan <span className="brand-accent">Digital world</span></span>
            </Link>
            <div className="header-actions">
              <nav className="topnav" aria-label="Main navigation">
                <Link href="/p">Upload photos</Link>
              </nav>
              <ThemeToggle />
            </div>
          </div>
        </header>
        {children}
        <footer className="site-footer">
          <div className="shell footer-inner">
            <span>Kundan Digital world · QR photo printing</span>
            <span>Set your rates once. Every order is charged correctly.</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
