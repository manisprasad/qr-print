import { NextResponse } from "next/server";

import { getOrderByCode } from "@/lib/db";

export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params;
  const order = await getOrderByCode(code.toUpperCase());
  if (!order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  return NextResponse.json({
    code: order.code,
    status: order.status,
    total: order.total,
    photoCount: order.photos.length,
    createdAt: order.createdAt,
  });
}
