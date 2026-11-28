import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import QRCode from "qrcode";

import PrintButton from "@/components/admin/PrintButton";
import { isAdmin } from "@/lib/auth";
import { getShopSettings } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function QrPosterPage() {
  if (!(await isAdmin())) redirect("/admin/login");
  const shop = await getShopSettings();
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "localhost:3000";
  const protocol = headerList.get("x-forwarded-proto") ?? "http";
  const customerUrl = `${protocol}://${host}/p`;
  const qr = await QRCode.toString(customerUrl, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 2,
    width: 720,
    color: { dark: "#191817", light: "#ffffff" },
  });

  return (
    <main className="shell section">
      <div className="row no-print" style={{ justifyContent: "space-between", marginBottom: 18 }}>
        <Link href="/admin" className="btn btn-secondary">← Back to dashboard</Link>
        <PrintButton />
      </div>
      <div className="poster">
        <p className="eyebrow">{shop.shopName}</p>
        <h1 className="h1" style={{ fontSize: 46 }}>Scan to order your prints</h1>
        <p className="lede" style={{ margin: "14px auto 0", fontSize: 18 }}>
          Upload your photos, choose the size and copies, then bring the order code to the counter.
        </p>
        <div className="poster-qr" dangerouslySetInnerHTML={{ __html: qr }} />
        <div className="poster-code">{customerUrl}</div>
        <div className="poster-steps">
          <span>1 · Scan</span><span>2 · Upload</span><span>3 · Collect</span>
        </div>
      </div>
    </main>
  );
}
