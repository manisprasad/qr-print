import QRCode from "qrcode";
import { NextResponse } from "next/server";

function customerUrl(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
  const protocol = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${protocol}://${host}/p`;
}

export async function GET(request: Request) {
  const url = customerUrl(request);
  const format = new URL(request.url).searchParams.get("format");

  try {
    if (format === "png") {
      const png = await QRCode.toBuffer(url, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 1024,
        color: { dark: "#18181b", light: "#ffffff" },
      });
      return new NextResponse(new Uint8Array(png), {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "no-store",
          "Content-Disposition": 'inline; filename="print-qr.png"',
        },
      });
    }

    const svg = await QRCode.toString(url, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 2,
      width: 512,
      color: { dark: "#18181b", light: "#ffffff" },
    });
    return new NextResponse(svg, {
      headers: {
        "Content-Type": "image/svg+xml",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Could not generate QR code." }, { status: 500 });
  }
}
