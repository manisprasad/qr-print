export const PRINT_SIZES = [
  { id: "4x6", label: "4 × 6 in", page: "4in 6in" },
  { id: "5x7", label: "5 × 7 in", page: "5in 7in" },
  { id: "8x10", label: "8 × 10 in", page: "8in 10in" },
  { id: "a4", label: "A4", page: "A4" },
] as const;

export type SizeId = (typeof PRINT_SIZES)[number]["id"];
export type ColorMode = "color" | "bw";
export type PaperId = "standard" | "glossy" | "matte";
export type FitMode = "cover" | "contain";
export type Orientation = "auto" | "portrait" | "landscape";
export type LayoutMode = "one" | "contact";
export type OrderStatus = "pending" | "printing" | "completed" | "cancelled";

export interface PrintSettings {
  size: SizeId;
  colorMode: ColorMode;
  copies: number;
  paper: PaperId;
  fit: FitMode;
  orientation: Orientation;
  layout: LayoutMode;
  border: boolean;
  brightness: number;
  contrast: number;
}

export interface RateCard {
  sizes: Record<SizeId, number>;
  bwMultiplier: number;
  paperSurcharge: Record<PaperId, number>;
  borderFee: number;
  serviceFee: number;
}

export interface ShopSettings {
  shopName: string;
  tagline: string;
  rates: RateCard;
}

export interface Photo {
  id: number;
  fileName: string;
  url: string;
  originalName: string;
  position: number;
}

export function isPdfPhoto(photo: Pick<Photo, "fileName" | "url" | "originalName">): boolean {
  return (
    photo.fileName.toLowerCase().endsWith(".pdf") ||
    photo.originalName.toLowerCase().endsWith(".pdf") ||
    photo.url.toLowerCase().includes(".pdf")
  );
}

export interface Order {
  id: number;
  code: string;
  customerName: string;
  phone: string;
  status: OrderStatus;
  settings: PrintSettings;
  total: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  photos: Photo[];
}

export interface QuoteLine {
  label: string;
  amount: number;
}

export interface Quote {
  lines: QuoteLine[];
  total: number;
  photoCount: number;
}

export const DEFAULT_SETTINGS: PrintSettings = {
  size: "4x6",
  colorMode: "color",
  copies: 1,
  paper: "standard",
  fit: "cover",
  orientation: "auto",
  layout: "one",
  border: false,
  brightness: 100,
  contrast: 100,
};

export const PAPER_LABELS: Record<PaperId, string> = {
  standard: "Standard photo paper",
  glossy: "Glossy",
  matte: "Matte",
};

export const COLOR_LABELS: Record<ColorMode, string> = {
  color: "Colour",
  bw: "Black & white",
};

export function formatMoney(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  }).format(amount / 100);
}
