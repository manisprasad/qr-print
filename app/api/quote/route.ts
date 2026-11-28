import { NextResponse } from "next/server";

import { getShopSettings } from "@/lib/db";
import { calculateQuote, sanitizeSettings } from "@/lib/pricing";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { photoCount?: unknown; settings?: unknown };
    const photoCount = Math.min(50, Math.max(0, Math.round(Number(body.photoCount) || 0)));
    const settings = sanitizeSettings(body.settings);
    const shop = await getShopSettings();
    const quote = calculateQuote(photoCount, settings, shop.rates);
    return NextResponse.json(quote);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
}
