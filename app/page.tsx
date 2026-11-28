import Link from "next/link";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { CheckCircle2, CreditCard, Printer, ScanLine, SlidersHorizontal } from "lucide-react";

import { getShopSettings } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const shop = await getShopSettings();
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "localhost:3000";
  const protocol = headerList.get("x-forwarded-proto") ?? "http";
  const customerUrl = `${protocol}://${host}/p`;
  const qr = await QRCode.toString(customerUrl, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 1,
    width: 320,
    color: { dark: "#191817", light: "#ffffff" },
  });

  return (
    <main>
      <div className="shell landing">
        <div>
          <p className="eyebrow">{shop.shopName} · QR print system</p>
          <h1 className="h1">One QR code. A clean print queue. The right charge.</h1>
          <p className="lede">
            Customers upload photos and pick their print options from their phone. You review,
            adjust, accept, print, and let the counter calculate every charge.
          </p>
          <div className="landing-actions">
            <Link className="btn btn-primary" href="/p">Open upload page <Printer size={17} /></Link>
          </div>
          <div className="step-list">
            <div className="step"><span className="step-num">01</span><strong>Scan</strong><span className="small muted">Customer opens your QR</span></div>
            <div className="step"><span className="step-num">02</span><strong>Review</strong><span className="small muted">You check photos and settings</span></div>
            <div className="step"><span className="step-num">03</span><strong>Print</strong><span className="small muted">Accept and charge accurately</span></div>
          </div>
        </div>
        <div className="card landing-card">
          <div>
            <h2 className="card-title">Customer upload QR</h2>
            <p className="card-sub">Print this beside the counter.</p>
          </div>
          <div className="qr-frame" dangerouslySetInnerHTML={{ __html: qr }} />
          <code className="small muted">{customerUrl}</code>
        </div>
      </div>

      <section className="shell section">
        <div className="grid grid-3">
          <div className="card card-pad stack">
            <ScanLine size={24} color="var(--accent)" />
            <h3 className="h3">No app to install</h3>
            <p className="small muted">One printed QR takes customers straight to the upload page on any phone.</p>
          </div>
          <div className="card card-pad stack">
            <SlidersHorizontal size={24} color="var(--accent)" />
            <h3 className="h3">Print controls that matter</h3>
            <p className="small muted">Size, copies, colour, paper, fit, border, brightness and contrast in one place.</p>
          </div>
          <div className="card card-pad stack">
            <CreditCard size={24} color="var(--accent)" />
            <h3 className="h3">Rates you can change</h3>
            <p className="small muted">Edit your rate card any time; each order total updates as settings change.</p>
          </div>
        </div>
        <div className="row" style={{ marginTop: 18 }}>
          <CheckCircle2 size={17} color="var(--success)" />
          <span className="small muted">Works with any browser-based printer: photo, inkjet or A4.</span>
        </div>
      </section>
    </main>
  );
}
