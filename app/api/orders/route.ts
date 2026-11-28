import { randomUUID } from "node:crypto";
import { del, put } from "@vercel/blob";
import { NextResponse } from "next/server";

import { createOrder, type NewPhoto } from "@/lib/db";
import { sanitizeSettings } from "@/lib/pricing";

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};
const MAX_FILE_SIZE = 20 * 1024 * 1024;

function blobToken(): string {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN is not set.");
  return token;
}

export async function POST(request: Request) {
  const uploadedFileNames: string[] = [];
  let token = "";

  try {
    token = blobToken();
    const form = await request.formData();
    const files = form
      .getAll("photos")
      .filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);

    if (files.length === 0) {
      return NextResponse.json({ error: "Add at least one photo." }, { status: 400 });
    }
    if (files.length > 20) {
      return NextResponse.json({ error: "Up to 20 photos per order." }, { status: 400 });
    }

    const validatedFiles: { file: File; extension: string }[] = [];
    for (const file of files) {
      const extension = MIME_EXTENSIONS[file.type];
      if (!extension) {
        return NextResponse.json(
          { error: "Only JPG, PNG, WebP, GIF and PDF files are supported." },
          { status: 400 },
        );
      }
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json({ error: "Each file must be under 20 MB." }, { status: 400 });
      }
      validatedFiles.push({ file, extension });
    }

    const settingsRaw = form.get("settings");
    let parsedSettings: unknown = {};
    if (typeof settingsRaw === "string" && settingsRaw) {
      parsedSettings = JSON.parse(settingsRaw);
    }

    const photos: NewPhoto[] = [];
    for (const { file, extension } of validatedFiles) {
      const fileName = `${randomUUID()}.${extension}`;
      const blob = await put(fileName, Buffer.from(await file.arrayBuffer()), {
        access: "public",
        contentType: file.type,
        token,
      });
      uploadedFileNames.push(fileName);
      photos.push({ fileName, url: blob.url, originalName: file.name });
    }

    const order = await createOrder({
      customerName: typeof form.get("name") === "string" ? String(form.get("name")) : "",
      phone: typeof form.get("phone") === "string" ? String(form.get("phone")) : "",
      settings: sanitizeSettings(parsedSettings),
      photos,
    });

    return NextResponse.json(
      {
        code: order.code,
        total: order.total,
        status: order.status,
        photoCount: order.photos.length,
      },
      { status: 201 },
    );
  } catch (error) {
    if (token && uploadedFileNames.length > 0) {
      try {
        await del(uploadedFileNames, { token });
      } catch {
        console.error("Blob cleanup failed");
      }
    }
    console.error("Order creation failed", error);
    return NextResponse.json({ error: "We could not save that order. Please try again." }, { status: 500 });
  }
}
