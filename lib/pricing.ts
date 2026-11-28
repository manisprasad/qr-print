import {
  DEFAULT_SETTINGS,
  PRINT_SIZES,
  PAPER_LABELS,
  type PrintSettings,
  type Quote,
  type QuoteLine,
  type RateCard,
} from "./types";

export const DEFAULT_RATES: RateCard = {
  sizes: {
    "4x6": 1500,
    "5x7": 2200,
    "8x10": 4000,
    a4: 3500,
  },
  bwMultiplier: 0.7,
  paperSurcharge: {
    standard: 0,
    glossy: 500,
    matte: 400,
  },
  borderFee: 100,
  serviceFee: 0,
};

function round(value: number): number {
  return Math.round(value);
}

export function sanitizeSettings(input: unknown): PrintSettings {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<PrintSettings>;
  const sizes = PRINT_SIZES.map((size) => size.id);

  const size = sizes.includes(raw.size as (typeof sizes)[number])
    ? (raw.size as PrintSettings["size"])
    : DEFAULT_SETTINGS.size;
  const copies = Number.isFinite(raw.copies)
    ? Math.min(50, Math.max(1, Math.round(Number(raw.copies))))
    : DEFAULT_SETTINGS.copies;
  const brightness = Number.isFinite(raw.brightness)
    ? Math.min(160, Math.max(40, Math.round(Number(raw.brightness))))
    : DEFAULT_SETTINGS.brightness;
  const contrast = Number.isFinite(raw.contrast)
    ? Math.min(160, Math.max(40, Math.round(Number(raw.contrast))))
    : DEFAULT_SETTINGS.contrast;

  return {
    size,
    colorMode: raw.colorMode === "bw" ? "bw" : "color",
    copies,
    paper: raw.paper === "glossy" || raw.paper === "matte" ? raw.paper : "standard",
    fit: raw.fit === "contain" ? "contain" : "cover",
    orientation:
      raw.orientation === "portrait" || raw.orientation === "landscape"
        ? raw.orientation
        : "auto",
    layout: raw.layout === "contact" ? "contact" : "one",
    border: Boolean(raw.border),
    brightness,
    contrast,
  };
}

export function sanitizeRates(input: unknown): RateCard {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<RateCard>;
  const sizes = { ...DEFAULT_RATES.sizes, ...(raw.sizes ?? {}) };
  const paperSurcharge = {
    ...DEFAULT_RATES.paperSurcharge,
    ...(raw.paperSurcharge ?? {}),
  };

  for (const key of Object.keys(sizes) as (keyof RateCard["sizes"])[]) {
    sizes[key] = Math.max(0, Math.round(Number(sizes[key]) || 0));
  }
  for (const key of Object.keys(paperSurcharge) as (keyof RateCard["paperSurcharge"])[]) {
    paperSurcharge[key] = Math.max(0, Math.round(Number(paperSurcharge[key]) || 0));
  }

  return {
    sizes,
    bwMultiplier: Math.min(1, Math.max(0.1, Number(raw.bwMultiplier) || DEFAULT_RATES.bwMultiplier)),
    paperSurcharge,
    borderFee: Math.max(0, Math.round(Number(raw.borderFee) || 0)),
    serviceFee: Math.max(0, Math.round(Number(raw.serviceFee) || 0)),
  };
}

export function calculateQuote(
  photoCount: number,
  inputSettings: PrintSettings,
  rates: RateCard,
): Quote {
  const settings = sanitizeSettings(inputSettings);
  const count = Math.max(0, Math.round(photoCount));
  const base = (rates.sizes[settings.size] ?? 0) * count;
  const discounted = settings.colorMode === "bw" ? round(base * rates.bwMultiplier) : base;
  const lines: QuoteLine[] = [
    {
      label: `${PRINT_SIZES.find((s) => s.id === settings.size)?.label ?? settings.size} · ${count} ${count === 1 ? "photo" : "photos"}`,
      amount: base,
    },
  ];

  if (settings.colorMode === "bw") {
    lines.push({ label: "Black & white rate", amount: discounted - base });
  }

  const paperFee = (rates.paperSurcharge[settings.paper] ?? 0) * count;
  if (paperFee > 0) {
    lines.push({ label: PAPER_LABELS[settings.paper], amount: paperFee });
  }

  const borderFee = settings.border ? rates.borderFee * count : 0;
  if (borderFee > 0) {
    lines.push({ label: "White border", amount: borderFee });
  }

  const perCopy = discounted + paperFee + borderFee;
  if (settings.copies > 1) {
    lines.push({
      label: `Extra copies · ${settings.copies - 1} more`,
      amount: perCopy * (settings.copies - 1),
    });
  }

  if (rates.serviceFee > 0 && count > 0) {
    lines.push({ label: "Service charge", amount: rates.serviceFee });
  }

  return {
    lines,
    total: perCopy * settings.copies + (count > 0 ? rates.serviceFee : 0),
    photoCount: count,
  };
}
