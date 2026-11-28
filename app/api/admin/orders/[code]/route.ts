import { NextResponse } from "next/server";

import { isAdmin } from "@/lib/auth";
import { getOrderByCode, setOrderStatus, updateOrderSettings } from "@/lib/db";
import { sanitizeSettings } from "@/lib/pricing";
import type { OrderStatus } from "@/lib/types";

const VALID_ACTIONS = ["accept", "complete", "cancel", "update"] as const;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { code } = await context.params;
  const orderCode = code.toUpperCase();
  const order = await getOrderByCode(orderCode);
  if (!order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  let body: { action?: unknown; settings?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  if (!VALID_ACTIONS.includes(body.action as (typeof VALID_ACTIONS)[number])) {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  if (body.action === "update") {
    if (!body.settings || typeof body.settings !== "object") {
      return NextResponse.json({ error: "Settings are required." }, { status: 400 });
    }
    return NextResponse.json({
      order: await updateOrderSettings(orderCode, sanitizeSettings(body.settings)),
    });
  }

  const status: OrderStatus | null =
    body.action === "accept" ? "printing" : body.action === "complete" ? "completed" : "cancelled";
  if (!status) return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  if (body.action === "accept" && order.status !== "pending") {
    return NextResponse.json({ error: "Only waiting orders can be accepted." }, { status: 409 });
  }

  return NextResponse.json({ order: await setOrderStatus(orderCode, status) });
}
