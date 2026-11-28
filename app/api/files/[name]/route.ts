import { head } from "@vercel/blob";
import { NextResponse } from "next/server";

const SAFE_NAME = /^[a-f0-9-]+\.(jpg|png|webp|gif)$/;

export async function GET(
  _request: Request,
  context: { params: Promise<{ name: string }> },
) {
  const { name } = await context.params;
  if (!SAFE_NAME.test(name)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "File storage is not configured." }, { status: 500 });
  }

  try {
    const blob = await head(name, { token });
    const response = NextResponse.redirect(blob.url);
    response.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    return response;
  } catch {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
}
