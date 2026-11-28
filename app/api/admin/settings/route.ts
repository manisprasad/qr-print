import { NextResponse } from "next/server";

import { isAdmin } from "@/lib/auth";
import { getShopSettings, setAdminPassword, updateShopSettings } from "@/lib/db";
import type { RateCard } from "@/lib/types";

export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  return NextResponse.json(await getShopSettings());
}

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      shopName?: unknown;
      tagline?: unknown;
      rates?: unknown;
      newPassword?: unknown;
    };
    const settings = await updateShopSettings({
      shopName: typeof body.shopName === "string" ? body.shopName : undefined,
      tagline: typeof body.tagline === "string" ? body.tagline : undefined,
      rates: body.rates as RateCard | undefined,
    });

    if (typeof body.newPassword === "string" && body.newPassword) {
      if (body.newPassword.length < 8) {
        return NextResponse.json(
          { error: "Use at least 8 characters for the admin password." },
          { status: 400 },
        );
      }
      await setAdminPassword(body.newPassword);
    }

    return NextResponse.json(settings);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
}
