import type { Metadata } from "next";
import Link from "next/link";
import { Printer } from "lucide-react";

import "./globals.css";

export const metadata: Metadata = {
  title: "Print Counter — QR photo printing",
  description: "Upload photos from your phone, set print options, and let the shop print and charge accurately.",
  openGraph: {
    title: "Print Counter — QR photo printing",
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
        <meta name="theme-color" content="#f6f5f2" />
      </head>
      <body>
        <header className="topbar">
          <div className="shell topbar-inner">
            <Link href="/" className="brand" aria-label="Print Counter home">
              <span className="brand-mark"><Printer size={18} strokeWidth={2.2} /></span>
              <span>Print<span className="brand-accent">Counter</span></span>
            </Link>
            <nav className="topnav" aria-label="Main navigation">
              <Link href="/p">Upload photos</Link>
            </nav>
          </div>
        </header>
        {children}
        <footer className="site-footer">
          <div className="shell footer-inner">
            <span>Print Counter · QR photo printing</span>
            <span>Set your rates once. Every order is charged correctly.</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
