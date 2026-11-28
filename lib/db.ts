import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createClient, type Client, type Row } from "@libsql/client";

import { calculateQuote, DEFAULT_RATES, sanitizeRates, sanitizeSettings } from "./pricing";
import {
  type Order,
  type OrderStatus,
  type Photo,
  type PrintSettings,
  type ShopSettings,
} from "./types";

interface OrderRow {
  id: number;
  code: string;
  customer_name: string;
  phone: string;
  status: OrderStatus;
  settings: string;
  total: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

interface PhotoRow {
  id: number;
  order_id: number;
  file_name: string;
  original_name: string;
  position: number;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    customer_name TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    settings TEXT NOT NULL,
    total INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
  );
  CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    original_name TEXT NOT NULL,
    position INTEGER NOT NULL
  );
`;

const globalForDb = globalThis as unknown as {
  qrPrintClient?: Client;
  qrPrintInit?: Promise<Client>;
};

function createDbClient(): Client {
  if (globalForDb.qrPrintClient) return globalForDb.qrPrintClient;
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL is not set.");
  const client = createClient({
    url,
    authToken: process.env.TURSO_AUTH_TOKEN,
    intMode: "number",
  });
  globalForDb.qrPrintClient = client;
  return client;
}

async function initialize(): Promise<Client> {
  const db = createDbClient();
  await db.executeMultiple(SCHEMA);
  await db.execute("ALTER TABLE photos ADD COLUMN url TEXT NOT NULL DEFAULT ''").catch(() => undefined);
  const storedPassword = await getSettingFrom<string | null>(db, "adminPassword", null);
  if (!storedPassword || (await verifyPasswordOn(db, "admin123"))) {
    await setSettingOn(db, "adminPassword", hashPassword(process.env.ADMIN_PASSWORD ?? "kundan@123"));
  }
  return db;
}

async function database(): Promise<Client> {
  if (!globalForDb.qrPrintInit) {
    globalForDb.qrPrintInit = initialize().catch((error) => {
      globalForDb.qrPrintInit = undefined;
      throw error;
    });
  }
  return globalForDb.qrPrintInit;
}

async function getSettingFrom<T>(db: Client, key: string, fallback: T): Promise<T> {
  const result = await db.execute({
    sql: "SELECT value FROM settings WHERE key = ?",
    args: [key],
  });
  const row = result.rows[0];
  if (!row) return fallback;
  try {
    return JSON.parse(String(row.value)) as T;
  } catch {
    return fallback;
  }
}

async function setSettingOn(db: Client, key: string, value: unknown): Promise<void> {
  await db.execute({
    sql: "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    args: [key, JSON.stringify(value)],
  });
}

async function getSetting<T>(key: string, fallback: T): Promise<T> {
  return getSettingFrom(await database(), key, fallback);
}

async function setSetting(key: string, value: unknown): Promise<void> {
  await setSettingOn(await database(), key, value);
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

async function verifyPasswordOn(db: Client, password: string): Promise<boolean> {
  const stored = await getSettingFrom<string>(db, "adminPassword", "");
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const actual = scryptSync(password, salt, 64);
  const expectedBuffer = Buffer.from(expected, "hex");
  return actual.length === expectedBuffer.length && timingSafeEqual(actual, expectedBuffer);
}

export async function verifyPassword(password: string): Promise<boolean> {
  return verifyPasswordOn(await database(), password);
}

export async function setAdminPassword(password: string): Promise<void> {
  await setSetting("adminPassword", hashPassword(password));
}

export async function getShopSettings(): Promise<ShopSettings> {
  const [shopName, tagline, rates] = await Promise.all([
    getSetting<string>("shopName", "Kundan Digital world"),
    getSetting<string>("tagline", "Photos printed while you wait."),
    getSetting("rates", DEFAULT_RATES),
  ]);
  return {
    shopName,
    tagline,
    rates: sanitizeRates(rates),
  };
}

export async function updateShopSettings(patch: Partial<ShopSettings>): Promise<ShopSettings> {
  const current = await getShopSettings();
  const next: ShopSettings = {
    shopName:
      typeof patch.shopName === "string" && patch.shopName.trim()
        ? patch.shopName.trim().slice(0, 60)
        : current.shopName,
    tagline:
      typeof patch.tagline === "string" && patch.tagline.trim()
        ? patch.tagline.trim().slice(0, 120)
        : current.tagline,
    rates: patch.rates ? sanitizeRates(patch.rates) : current.rates,
  };
  await Promise.all([
    setSetting("shopName", next.shopName),
    setSetting("tagline", next.tagline),
    setSetting("rates", next.rates),
  ]);
  return next;
}

async function getPhotos(orderId: number): Promise<Photo[]> {
  const result = await (await database()).execute({
    sql: "SELECT id, file_name, url, original_name, position FROM photos WHERE order_id = ? ORDER BY position",
    args: [orderId],
  });
  return result.rows.map((row) => ({
    id: Number(row.id),
    fileName: String(row.file_name),
    url: String(row.url ?? ""),
    originalName: String(row.original_name),
    position: Number(row.position),
  }));
}

function nullableString(value: Row[string]): string | null {
  return value === null || value === undefined ? null : String(value);
}

async function serializeOrder(row: Row): Promise<Order> {
  let parsedSettings: unknown = {};
  try {
    parsedSettings = JSON.parse(String(row.settings)) as unknown;
  } catch {
    parsedSettings = {};
  }
  return {
    id: Number(row.id),
    code: String(row.code),
    customerName: String(row.customer_name),
    phone: String(row.phone),
    status: row.status as OrderStatus,
    settings: sanitizeSettings(parsedSettings),
    total: Number(row.total),
    createdAt: String(row.created_at),
    startedAt: nullableString(row.started_at),
    completedAt: nullableString(row.completed_at),
    photos: await getPhotos(Number(row.id)),
  };
}

export async function getAllOrders(): Promise<Order[]> {
  const result = await (await database()).execute("SELECT * FROM orders ORDER BY created_at DESC");
  return Promise.all(result.rows.map((row) => serializeOrder(row)));
}

export async function getOrderByCode(code: string): Promise<Order | null> {
  const result = await (await database()).execute({
    sql: "SELECT * FROM orders WHERE code = ?",
    args: [code],
  });
  const row = result.rows[0];
  return row ? serializeOrder(row) : null;
}

async function generateCode(): Promise<string> {
  const db = await database();
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const bytes = randomBytes(5);
    const code = `QP-${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;
    const result = await db.execute({
      sql: "SELECT 1 FROM orders WHERE code = ?",
      args: [code],
    });
    if (result.rows.length === 0) return code;
  }
  throw new Error("Could not generate an order code");
}

export interface NewPhoto {
  fileName: string;
  url: string;
  originalName: string;
}

export async function createOrder(input: {
  customerName: string;
  phone: string;
  settings: PrintSettings;
  photos: NewPhoto[];
}): Promise<Order> {
  const settings = sanitizeSettings(input.settings);
  const [shop, code] = await Promise.all([getShopSettings(), generateCode()]);
  const total = calculateQuote(input.photos.length, settings, shop.rates).total;
  const createdAt = new Date().toISOString();
  const db = await database();
  const transaction = await db.transaction("write");

  try {
    const result = await transaction.execute({
      sql: `INSERT INTO orders (code, customer_name, phone, status, settings, total, created_at)
            VALUES (?, ?, ?, 'pending', ?, ?, ?)`,
      args: [
        code,
        input.customerName.slice(0, 80),
        input.phone.slice(0, 40),
        JSON.stringify(settings),
        total,
        createdAt,
      ],
    });
    const orderId = Number(result.lastInsertRowid ?? 0);
    for (const [index, photo] of input.photos.entries()) {
      await transaction.execute({
        sql: "INSERT INTO photos (order_id, file_name, url, original_name, position) VALUES (?, ?, ?, ?, ?)",
        args: [orderId, photo.fileName, photo.url, photo.originalName.slice(0, 160), index],
      });
    }
    await transaction.commit();
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    throw error;
  }

  return (await getOrderByCode(code))!;
}

export async function updateOrderSettings(
  code: string,
  rawSettings: PrintSettings,
): Promise<Order | null> {
  const existing = await getOrderByCode(code);
  if (!existing) return null;
  const settings = sanitizeSettings(rawSettings);
  const shop = await getShopSettings();
  const total = calculateQuote(existing.photos.length, settings, shop.rates).total;
  await (await database()).execute({
    sql: "UPDATE orders SET settings = ?, total = ? WHERE code = ?",
    args: [JSON.stringify(settings), total, code],
  });
  return getOrderByCode(code);
}

export async function setOrderStatus(code: string, status: OrderStatus): Promise<Order | null> {
  const existing = await getOrderByCode(code);
  if (!existing) return null;
  const now = new Date().toISOString();
  const startedAt = status === "printing" ? now : existing.startedAt;
  const completedAt = status === "completed" || status === "cancelled" ? now : null;
  await (await database()).execute({
    sql: "UPDATE orders SET status = ?, started_at = ?, completed_at = ? WHERE code = ?",
    args: [status, startedAt, completedAt, code],
  });
  return getOrderByCode(code);
}
