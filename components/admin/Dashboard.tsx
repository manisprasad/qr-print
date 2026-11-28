"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactCrop, {
  centerCrop,
  convertToPercentCrop,
  makeAspectCrop,
  type Crop as ImageCrop,
  type PixelCrop,
} from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Clipboard,
  Contrast,
  Crop,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  LogOut,
  Palette,
  Pause,
  Printer,
  QrCode,
  RefreshCw,
  X,
} from "lucide-react";

import { calculateQuote } from "@/lib/pricing";
import {
  COLOR_LABELS,
  PAPER_LABELS,
  PRINT_SIZES,
  formatMoney,
  isPdfPhoto,
  type ColorMode,
  type Order,
  type OrderStatus,
  type PaperId,
  type Photo,
  type PrintSettings,
  type RateCard,
  type ShopSettings,
  type SizeId,
} from "@/lib/types";

type Tab = "queue" | "rates" | "qr" | "activity";
type Crop = (PixelCrop & { naturalWidth: number; naturalHeight: number }) | null;

const DEFAULT_CROP: Crop = null;

function makeDefaultSelection(
  aspect: number,
  naturalWidth: number,
  naturalHeight: number,
): ImageCrop {
  return centerCrop(
    makeAspectCrop({ unit: "%", width: 88 }, aspect, naturalWidth, naturalHeight),
    naturalWidth,
    naturalHeight,
  );
}

function selectionFromCrop(crop: Crop): ImageCrop | undefined {
  if (!crop || !crop.naturalWidth || !crop.naturalHeight) return undefined;
  return convertToPercentCrop(
    { unit: "px", x: crop.x, y: crop.y, width: crop.width, height: crop.height },
    crop.naturalWidth,
    crop.naturalHeight,
  );
}

function cropFromSelection(
  selection: ImageCrop,
  naturalWidth: number,
  naturalHeight: number,
): Crop {
  if (!naturalWidth || !naturalHeight) return null;
  return {
    unit: "px",
    x: (selection.x / 100) * naturalWidth,
    y: (selection.y / 100) * naturalHeight,
    width: (selection.width / 100) * naturalWidth,
    height: (selection.height / 100) * naturalHeight,
    naturalWidth,
    naturalHeight,
  };
}

interface RateInputs {
  sizes: Record<SizeId, string>;
  paperSurcharge: Record<PaperId, string>;
  bwMultiplier: string;
  borderFee: string;
  serviceFee: string;
}

function rateInputsFrom(settings: ShopSettings): RateInputs {
  return {
    sizes: Object.fromEntries(
      PRINT_SIZES.map((size) => [size.id, centsToRupees(settings.rates.sizes[size.id])]),
    ) as Record<SizeId, string>,
    paperSurcharge: Object.fromEntries(
      (Object.keys(PAPER_LABELS) as PaperId[]).map((paper) => [
        paper,
        centsToRupees(settings.rates.paperSurcharge[paper]),
      ]),
    ) as Record<PaperId, string>,
    bwMultiplier: String(settings.rates.bwMultiplier),
    borderFee: centsToRupees(settings.rates.borderFee),
    serviceFee: centsToRupees(settings.rates.serviceFee),
  };
}

function ratesFromInputs(inputs: RateInputs): RateCard {
  return {
    sizes: Object.fromEntries(
      PRINT_SIZES.map((size) => [size.id, rupeesToCents(inputs.sizes[size.id])]),
    ) as Record<SizeId, number>,
    paperSurcharge: Object.fromEntries(
      (Object.keys(PAPER_LABELS) as PaperId[]).map((paper) => [
        paper,
        rupeesToCents(inputs.paperSurcharge[paper]),
      ]),
    ) as Record<PaperId, number>,
    bwMultiplier: Math.min(1, Math.max(0.1, Number(inputs.bwMultiplier) || 0.7)),
    borderFee: rupeesToCents(inputs.borderFee),
    serviceFee: rupeesToCents(inputs.serviceFee),
  };
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Waiting",
  printing: "Printing",
  completed: "Completed",
  cancelled: "Cancelled",
};

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    day: "numeric",
    month: "short",
  }).format(new Date(value));
}

function centsToRupees(value: number): string {
  return (value / 100).toFixed(2);
}

function rupeesToCents(value: string): number {
  return Math.max(0, Math.round(Number(value || 0) * 100));
}

function adminSettings(order: Order): PrintSettings {
  return { ...order.settings, size: "a4" };
}

function drawCrop(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  crop: Crop,
  width: number,
  height: number,
) {
  if (crop && crop.width > 0 && crop.height > 0) {
    const sourceX = Math.max(0, Math.min(crop.x, image.naturalWidth - crop.width));
    const sourceY = Math.max(0, Math.min(crop.y, image.naturalHeight - crop.height));
    context.drawImage(image, sourceX, sourceY, crop.width, crop.height, 0, 0, width, height);
    return;
  }
  const ratio = width / height;
  let cropWidth = image.naturalWidth;
  let cropHeight = cropWidth / ratio;
  if (cropHeight > image.naturalHeight) {
    cropHeight = image.naturalHeight;
    cropWidth = cropHeight * ratio;
  }
  context.drawImage(
    image,
    (image.naturalWidth - cropWidth) / 2,
    (image.naturalHeight - cropHeight) / 2,
    cropWidth,
    cropHeight,
    0,
    0,
    width,
    height,
  );
}

async function photoDataUrl(
  photo: Photo,
  crop: Crop,
  grayscale: boolean,
  width: number,
  height: number,
): Promise<string | null> {
  if (isPdfPhoto(photo)) return null;
  const src = /\.(jpg|jpeg|png|webp|gif)$/i.test(photo.fileName)
    ? `/api/files/${photo.fileName}`
    : photo.url;
  const response = await fetch(src);
  if (!response.ok) throw new Error(`Could not load ${photo.originalName}.`);
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const nextImage = new window.Image();
      nextImage.onload = () => resolve(nextImage);
      nextImage.onerror = () => reject(new Error(`Could not read ${photo.originalName}.`));
      nextImage.src = objectUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare this photo.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.filter = `grayscale(${grayscale ? 1 : 0})`;
    drawCrop(context, image, crop, width, height);
    return canvas.toDataURL("image/jpeg", 0.92);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function createOrderPdf(order: Order, crops: Record<number, Crop>): Promise<string> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const settings = order.settings;
  const margin = settings.border ? 8 : 0;
  const printableWidth = 210 - margin * 2;
  const printableHeight = 297 - margin * 2;
  const canvasWidth = 1240;
  const canvasHeight = Math.round((canvasWidth * printableHeight) / printableWidth);
  let pages = 0;

  for (let copy = 0; copy < settings.copies; copy += 1) {
    for (const photo of order.photos) {
      if (pages > 0) doc.addPage();
      pages += 1;
      try {
        const dataUrl = await photoDataUrl(
          photo,
          crops[photo.id] ?? DEFAULT_CROP,
          settings.colorMode === "bw",
          canvasWidth,
          canvasHeight,
        );
        if (dataUrl) {
          doc.addImage(dataUrl, "JPEG", margin, margin, printableWidth, printableHeight);
        } else {
          throw new Error("PDF photo");
        }
      } catch {
        doc.setFontSize(12);
        doc.text(`${photo.originalName} could not be added. Open the original file to print it.`, margin + 10, margin + 14);
      }
    }
  }

  if (pages === 0) {
    doc.setFontSize(14);
    doc.text("No photos in this order.", margin + 10, margin + 14);
  }
  return doc.output("bloburl").toString();
}

export default function Dashboard({
  initialOrders,
  initialSettings,
}: {
  initialOrders: Order[];
  initialSettings: ShopSettings;
}) {
  const router = useRouter();
  const [orders, setOrders] = useState(initialOrders);
  const [shop, setShop] = useState(initialSettings);
  const [shopDraft, setShopDraft] = useState(initialSettings);
  const [rateInputs, setRateInputs] = useState(() => rateInputsFrom(initialSettings));
  const [newPassword, setNewPassword] = useState("");
  const [selectedCode, setSelectedCode] = useState<string | null>(initialOrders[0]?.code ?? null);
  const [draft, setDraft] = useState<PrintSettings | null>(
    initialOrders[0] ? adminSettings(initialOrders[0]) : null,
  );
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>("queue");
  const [busyCode, setBusyCode] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [qrSvg, setQrSvg] = useState("");
  const [customerUrl, setCustomerUrl] = useState("");
  const [crops, setCrops] = useState<Record<number, Crop>>({});
  const [croppingPhoto, setCroppingPhoto] = useState<Photo | null>(null);
  const [cropSelection, setCropSelection] = useState<ImageCrop | undefined>(undefined);
  const [cropArea, setCropArea] = useState<Crop>(DEFAULT_CROP);
  const [cropImageSize, setCropImageSize] = useState({ width: 0, height: 0 });
  const [pdfUrl, setPdfUrl] = useState("");
  const printFrame = useRef<HTMLIFrameElement>(null);

  const selected = useMemo(
    () => orders.find((order) => order.code === selectedCode) ?? null,
    [orders, selectedCode],
  );

  const loadOrders = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/orders", { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as { orders: Order[] };
        setOrders(data.orders);
      }
    } catch {
      // keep the current queue until the next refresh
    }
  }, []);

  useEffect(() => {
    const interval = setInterval(loadOrders, 4000);
    return () => clearInterval(interval);
  }, [loadOrders]);

  useEffect(() => {
    if (!selectedCode && orders.length > 0) setSelectedCode(orders[0].code);
  }, [orders, selectedCode]);

  useEffect(() => {
    setDirty(false);
    setDraft(selected ? adminSettings(selected) : null);
    setPdfUrl("");
  }, [selectedCode]);

  useEffect(() => {
    if (!dirty) setDraft(selected ? adminSettings(selected) : null);
  }, [selected, dirty]);

  useEffect(() => () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  useEffect(() => {
    if (!croppingPhoto) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCroppingPhoto(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [croppingPhoto]);

  useEffect(() => {
    setCustomerUrl(`${window.location.origin}/p`);
    fetch("/api/admin/qr")
      .then((response) => response.text())
      .then(setQrSvg)
      .catch(() => setQrSvg(""));
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 6000);
    return () => clearTimeout(timer);
  }, [message]);

  const pending = orders.filter((order) => order.status === "pending");
  const printing = orders.filter((order) => order.status === "printing");
  const completed = orders.filter((order) => order.status === "completed");
  const today = new Date().toDateString();
  const todayRevenue = completed
    .filter((order) => new Date(order.createdAt).toDateString() === today)
    .reduce((sum, order) => sum + order.total, 0);
  const totalRevenue = completed.reduce((sum, order) => sum + order.total, 0);
  const effectiveSettings = draft ?? (selected ? adminSettings(selected) : null);
  const quote = selected && effectiveSettings
    ? calculateQuote(selected.photos.length, effectiveSettings, shop.rates)
    : null;

  async function patchOrder(code: string, action: "accept" | "complete" | "cancel" | "update", settings?: PrintSettings) {
    const response = await fetch(`/api/admin/orders/${code}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, settings }),
    });
    const data = (await response.json()) as { order?: Order; error?: string };
    if (!response.ok || !data.order) throw new Error(data.error ?? "Could not update the order.");
    setOrders((previous) => previous.map((order) => (order.code === code ? data.order! : order)));
    return data.order;
  }

  async function preparePdf(order: Order) {
    const url = await createOrderPdf(order, crops);
    setPdfUrl(url);
  }

  async function acceptOrder(order: Order) {
    setError("");
    setBusyCode(order.code);
    try {
      await patchOrder(order.code, "update", adminSettings(order));
      const accepted = await patchOrder(order.code, "accept");
      setDraft(adminSettings(accepted));
      setDirty(false);
      await preparePdf(accepted);
      setMessage(`${order.code} accepted. PDF is ready — click Print PDF.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not accept the order.");
    } finally {
      setBusyCode("");
    }
  }

  async function prepareOrderPdf() {
    if (!selected) return;
    setError("");
    setBusyCode(selected.code);
    try {
      await preparePdf(selected);
      setMessage(`${selected.code} PDF is ready — click Print PDF.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not prepare the PDF.");
    } finally {
      setBusyCode("");
    }
  }

  async function changeColorMode(mode: ColorMode) {
    if (!selected || !draft || draft.colorMode === mode) return;
    const next = { ...draft, colorMode: mode };
    setDraft(next);
    setDirty(true);
    setPdfUrl("");
    setBusyCode(selected.code);
    setError("");
    try {
      const updated = await patchOrder(selected.code, "update", next);
      setDraft(adminSettings(updated));
      setDirty(false);
      setMessage(`Print mode set to ${COLOR_LABELS[mode]}. Charge: ${formatMoney(updated.total)}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not change print mode.");
    } finally {
      setBusyCode("");
    }
  }

  function printPdf() {
    printFrame.current?.contentWindow?.focus();
    printFrame.current?.contentWindow?.print();
  }

  async function stopOrder(order: Order) {
    setBusyCode(order.code);
    setError("");
    try {
      await patchOrder(order.code, "cancel");
      setMessage(`${order.code} stopped and cancelled.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not stop the print.");
    } finally {
      setBusyCode("");
    }
  }

  async function completeOrder(order: Order) {
    setBusyCode(order.code);
    setError("");
    try {
      await patchOrder(order.code, "complete");
      setMessage(`${order.code} marked as collected.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not complete the order.");
    } finally {
      setBusyCode("");
    }
  }

  async function saveShop() {
    setSavingSettings(true);
    setError("");
    try {
      const response = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shopName: shopDraft.shopName,
          tagline: shopDraft.tagline,
          rates: ratesFromInputs(rateInputs),
          newPassword: newPassword || undefined,
        }),
      });
      const data = (await response.json()) as ShopSettings & { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not save settings.");
      setShop(data);
      setShopDraft(data);
      setRateInputs(rateInputsFrom(data));
      setNewPassword("");
      setMessage("Shop settings and rate card saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save settings.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  function applyRateInputs(next: RateInputs) {
    setRateInputs(next);
    setShopDraft((previous) => ({ ...previous, rates: ratesFromInputs(next) }));
  }

  function updateRateInput(
    path: "sizes" | "paperSurcharge",
    key: string,
    value: string,
  ) {
    applyRateInputs({ ...rateInputs, [path]: { ...rateInputs[path], [key]: value } });
  }

  function cropAspectForSettings(settings: PrintSettings | null): number {
    const margin = settings?.border ? 8 : 0;
    return (210 - margin * 2) / (297 - margin * 2);
  }

  function openCrop(photo: Photo) {
    setCropImageSize({ width: 0, height: 0 });
    setCropSelection(undefined);
    setCropArea(crops[photo.id] ?? DEFAULT_CROP);
    setCroppingPhoto(photo);
  }

  function handleCropImageLoad(event: React.SyntheticEvent<HTMLImageElement>) {
    const { naturalWidth, naturalHeight } = event.currentTarget;
    if (!naturalWidth || !naturalHeight) return;
    setCropImageSize({ width: naturalWidth, height: naturalHeight });
    setCropSelection(
      selectionFromCrop(cropArea) ??
        makeDefaultSelection(cropAspectForSettings(draft), naturalWidth, naturalHeight),
    );
  }

  function handleCropComplete(pixelCrop: PixelCrop) {
    setCropArea({
      ...pixelCrop,
      naturalWidth: cropImageSize.width,
      naturalHeight: cropImageSize.height,
    });
  }

  function saveCrop() {
    if (!croppingPhoto) return;
    const nextCrop =
      cropSelection && cropImageSize.width && cropImageSize.height
        ? cropFromSelection(cropSelection, cropImageSize.width, cropImageSize.height)
        : cropArea;
    setCrops((previous) => ({ ...previous, [croppingPhoto.id]: nextCrop }));
    setPdfUrl("");
    setCroppingPhoto(null);
    setMessage(`Crop saved for ${croppingPhoto.originalName}. Prepare the PDF again.`);
  }

  function resetCrop() {
    if (!cropImageSize.width || !cropImageSize.height) return;
    const selection = makeDefaultSelection(
      cropAspectForSettings(draft),
      cropImageSize.width,
      cropImageSize.height,
    );
    setCropSelection(selection);
    setCropArea(cropFromSelection(selection, cropImageSize.width, cropImageSize.height));
  }

  return (
    <main>
      <div className="shell admin-head">
        <div>
          <p className="eyebrow">Counter dashboard</p>
          <h1 className="h2">Print queue</h1>
        </div>
        <div className="row">
          <button className="btn btn-ghost btn-sm" onClick={loadOrders}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button className="btn btn-secondary btn-sm" onClick={logout}>
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </div>

      <div className="shell">
        {message ? <div className="notice notice-success" style={{ marginBottom: 14 }}>{message}</div> : null}
        {error ? <div className="notice notice-error" style={{ marginBottom: 14 }}>{error}</div> : null}

        <div className="stat-grid">
          <div className="stat"><div className="stat-label">Waiting</div><div className="stat-value">{pending.length}</div></div>
          <div className="stat"><div className="stat-label">Printing</div><div className="stat-value">{printing.length}</div></div>
          <div className="stat"><div className="stat-label">Today’s charge</div><div className="stat-value money">{formatMoney(todayRevenue)}</div></div>
          <div className="stat"><div className="stat-label">Total collected</div><div className="stat-value money">{formatMoney(totalRevenue)}</div></div>
        </div>

        <div className="card" style={{ marginTop: 20 }}>
          <div className="tabs" role="tablist" aria-label="Admin sections">
            <button className={`tab${tab === "queue" ? " active" : ""}`} onClick={() => setTab("queue")} role="tab" aria-selected={tab === "queue"}>Orders</button>
            <button className={`tab${tab === "rates" ? " active" : ""}`} onClick={() => setTab("rates")} role="tab" aria-selected={tab === "rates"}>Rates & shop</button>
            <button className={`tab${tab === "qr" ? " active" : ""}`} onClick={() => setTab("qr")} role="tab" aria-selected={tab === "qr"}>Customer QR</button>
            <button className={`tab${tab === "activity" ? " active" : ""}`} onClick={() => setTab("activity")} role="tab" aria-selected={tab === "activity"}>History</button>
          </div>

          {tab === "queue" ? (
            <div className="queue-layout">
              <div className="queue-side">
                <div className="card-head" style={{ padding: 16 }}>
                  <div><h2 className="card-title">Live orders</h2><p className="card-sub">Updates every few seconds</p></div>
                  <span className="badge badge-pending">{orders.length} total</span>
                </div>
                <div className="queue">
                  {orders.length === 0 ? <div className="empty">No orders yet. Scan the QR to place one.</div> : null}
                  {orders.map((order) => (
                    <button
                      key={order.code}
                      className={`queue-item${order.code === selectedCode ? " active" : ""}`}
                      onClick={() => setSelectedCode(order.code)}
                    >
                      <div className="queue-meta">
                        <strong>{order.code}</strong>
                        <span className={`badge badge-${order.status}`}>{STATUS_LABELS[order.status]}</span>
                      </div>
                      <div className="queue-meta muted small">
                        <span>{order.photos.length} photos · {PRINT_SIZES.find((size) => size.id === adminSettings(order).size)?.label}</span>
                        <span className="money strong">{formatMoney(order.total)}</span>
                      </div>
                      <div className="tiny muted">{order.customerName || "Walk-in"} · {formatTime(order.createdAt)}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                {selected ? (
                  <div className="detail">
                    <div className="spread">
                      <div>
                        <p className="eyebrow">Order details</p>
                        <h2 className="h2" style={{ fontSize: 27 }}>{selected.code}</h2>
                        <p className="card-sub">{selected.customerName || "Walk-in customer"} · {formatTime(selected.createdAt)}</p>
                      </div>
                      <span className={`badge badge-${selected.status}`}>{STATUS_LABELS[selected.status]}</span>
                    </div>

                    <div className="admin-photo-grid">
                      {selected.photos.map((photo) => {
                        const src = photo.url || `/api/files/${photo.fileName}`;
                        const isPdf = isPdfPhoto(photo);
                        const crop = crops[photo.id] ?? DEFAULT_CROP;
                        return (
                          <div className="admin-photo-card" key={photo.id}>
                            <div
                              className={`admin-photo-frame${draft?.colorMode === "bw" ? " preview-bw" : ""}`}
                              title={photo.originalName}
                            >
                              {isPdf ? (
                                <object
                                  className="pdf-frame"
                                  data={`${src}#toolbar=0&navpanes=0&view=Fit`}
                                  type="application/pdf"
                                  aria-label={photo.originalName}
                                >
                                  <div className="pdf-preview">
                                    <FileText size={28} />
                                    <strong>PDF document</strong>
                                    <span className="tiny muted">{photo.originalName}</span>
                                  </div>
                                </object>
                              ) : (
                                  <img
                                    src={src}
                                    alt={photo.originalName}
                                    style={
                                      crop && crop.naturalWidth > 0 && crop.naturalHeight > 0
                                        ? {
                                            objectPosition: `${((crop.x + crop.width / 2) / crop.naturalWidth) * 100}% ${((crop.y + crop.height / 2) / crop.naturalHeight) * 100}%`,
                                          }
                                        : undefined
                                    }
                                  />
                              )}
                            </div>
                            <div className="admin-photo-actions">
                              {isPdf ? null : (
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openCrop(photo)}>
                                  <Crop size={14} /> Crop
                                </button>
                              )}
                              <a className="btn btn-ghost btn-sm" href={src} target="_blank" rel="noreferrer">
                                <ExternalLink size={14} /> Open
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {draft ? (
                      <div className="admin-mode-row">
                        <div>
                          <h3 className="h3">Print mode</h3>
                          <span className="tiny muted">
                            A4 by default · customer chose {COLOR_LABELS[selected.settings.colorMode]}
                          </span>
                        </div>
                        <div className="mode-toggle">
                          <button
                            type="button"
                            className="mode-toggle-button"
                            aria-pressed={draft.colorMode === "color"}
                            onClick={() => changeColorMode("color")}
                            disabled={Boolean(busyCode)}
                          >
                            <Palette size={15} /> Colour
                          </button>
                          <button
                            type="button"
                            className="mode-toggle-button"
                            aria-pressed={draft.colorMode === "bw"}
                            onClick={() => changeColorMode("bw")}
                            disabled={Boolean(busyCode)}
                          >
                            <Contrast size={15} /> Black &amp; white
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <div className="divider" />
                    <div className="quote">
                      <h3 className="h3">Charge breakdown</h3>
                      {quote?.lines.map((line) => (
                        <div className="quote-line" key={line.label}>
                          <span>{line.label}</span><span className="money">{formatMoney(line.amount)}</span>
                        </div>
                      ))}
                      <div className="quote-total">
                        <span>Charge to collect</span><span className="money big-money">{formatMoney(quote?.total ?? selected.total)}</span>
                      </div>
                      <span className="tiny muted">Saved charge: {formatMoney(selected.total)}</span>
                    </div>

                    <div className="actions">
                      {selected.status === "pending" ? (
                        <button className="btn btn-primary" onClick={() => acceptOrder(selected)} disabled={Boolean(busyCode)}>
                          {busyCode === selected.code ? <Loader2 size={16} className="spin" /> : <Printer size={16} />}
                          {busyCode === selected.code ? "Preparing…" : "Accept & prepare PDF"}
                        </button>
                      ) : null}
                      {selected.status === "printing" ? (
                        <>
                          {pdfUrl ? (
                            <button className="btn btn-primary" onClick={printPdf}>
                              <Printer size={16} /> Print PDF
                            </button>
                          ) : (
                            <button className="btn btn-primary" onClick={prepareOrderPdf} disabled={Boolean(busyCode)}>
                              {busyCode === selected.code ? <Loader2 size={16} className="spin" /> : <FileText size={16} />}
                              Prepare PDF
                            </button>
                          )}
                          <button className="btn btn-success" onClick={() => completeOrder(selected)} disabled={Boolean(busyCode)}>
                            <Check size={16} /> Mark collected
                          </button>
                          <button className="btn btn-danger" onClick={() => stopOrder(selected)} disabled={Boolean(busyCode)}>
                            <Pause size={16} /> Stop print
                          </button>
                        </>
                      ) : null}
                      {selected.status === "pending" ? (
                        <button className="btn btn-danger" onClick={() => stopOrder(selected)} disabled={Boolean(busyCode)}>
                          <Pause size={16} /> Cancel order
                        </button>
                      ) : null}
                      {selected.status === "completed" || selected.status === "cancelled" ? (
                        <span className="muted small">This order is closed. Select another order to continue.</span>
                      ) : null}
                    </div>

                    {pdfUrl && selected.status === "printing" ? (
                      <div className="pdf-panel">
                        <div className="spread">
                          <div>
                            <h3 className="h3">Print-ready PDF</h3>
                            <span className="tiny muted">
                              A4 · {COLOR_LABELS[draft?.colorMode ?? selected.settings.colorMode]}
                            </span>
                          </div>
                          <a className="btn btn-secondary btn-sm" href={pdfUrl} download={`${selected.code}.pdf`}>
                            <Download size={14} /> Download
                          </a>
                        </div>
                        <iframe ref={printFrame} src={pdfUrl} title={`${selected.code} print PDF`} />
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="empty" style={{ margin: 24 }}>Select an order to review its photos, settings and charge.</div>
                )}
              </div>
            </div>
          ) : null}

          {tab === "rates" ? (
            <div className="card-pad stack" style={{ maxWidth: 820 }}>
              <div>
                <h2 className="h2" style={{ fontSize: 25 }}>Rates & shop details</h2>
                <p className="card-sub">Prices are charged in rupees. Changes apply to new orders and when you save adjustments.</p>
              </div>
              <div className="field-grid">
                <div className="field">
                  <label htmlFor="shopName">Shop name</label>
                  <input id="shopName" className="input" value={shopDraft.shopName} onChange={(event) => setShopDraft({ ...shopDraft, shopName: event.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="tagline">Customer-facing line</label>
                  <input id="tagline" className="input" value={shopDraft.tagline} onChange={(event) => setShopDraft({ ...shopDraft, tagline: event.target.value })} />
                </div>
              </div>
              <div className="divider" />
              <h3 className="h3">Rate card</h3>
              <div className="field-grid">
                {PRINT_SIZES.map((size) => (
                  <div className="field" key={size.id}>
                    <label htmlFor={`rate-${size.id}`}>{size.label} · ₹ per photo</label>
                    <input
                      id={`rate-${size.id}`}
                      className="input"
                      type="number"
                      min="0"
                      step="0.5"
                      value={rateInputs.sizes[size.id]}
                      onChange={(event) => updateRateInput("sizes", size.id, event.target.value)}
                    />
                  </div>
                ))}
                <div className="field">
                  <label htmlFor="bw-rate">Black & white multiplier</label>
                  <input
                    id="bw-rate"
                    className="input"
                    type="number"
                    min="0.1"
                    max="1"
                    step="0.05"
                    value={rateInputs.bwMultiplier}
                    onChange={(event) => applyRateInputs({ ...rateInputs, bwMultiplier: event.target.value })}
                  />
                </div>
                {(Object.keys(PAPER_LABELS) as PaperId[]).map((paper) => (
                  <div className="field" key={paper}>
                    <label htmlFor={`paper-${paper}`}>{PAPER_LABELS[paper]} · extra ₹ per photo</label>
                    <input
                      id={`paper-${paper}`}
                      className="input"
                      type="number"
                      min="0"
                      step="0.5"
                      value={rateInputs.paperSurcharge[paper]}
                      onChange={(event) => updateRateInput("paperSurcharge", paper, event.target.value)}
                    />
                  </div>
                ))}
                <div className="field">
                  <label htmlFor="border-fee">White border · ₹ per photo</label>
                  <input id="border-fee" className="input" type="number" min="0" step="0.5" value={rateInputs.borderFee} onChange={(event) => applyRateInputs({ ...rateInputs, borderFee: event.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="service-fee">Service charge · ₹ per order</label>
                  <input id="service-fee" className="input" type="number" min="0" step="0.5" value={rateInputs.serviceFee} onChange={(event) => applyRateInputs({ ...rateInputs, serviceFee: event.target.value })} />
                </div>
              </div>
              <div className="divider" />
              <div className="field-grid">
                <div className="field">
                  <label htmlFor="new-password">New admin password <span className="muted">(optional)</span></label>
                  <input id="new-password" className="input" type="password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
                  <span className="hint">At least 8 characters. Leave blank to keep the current one.</span>
                </div>
              </div>
              <div className="row">
                <button className="btn btn-primary" onClick={saveShop} disabled={savingSettings}>
                  {savingSettings ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
                  Save settings
                </button>
                <button className="btn btn-ghost" onClick={() => { setShopDraft(shop); setRateInputs(rateInputsFrom(shop)); setNewPassword(""); }}>Discard changes</button>
              </div>
            </div>
          ) : null}

          {tab === "qr" ? (
            <div className="card-pad stack" style={{ maxWidth: 720, justifyItems: "center", textAlign: "center" }}>
              <div>
                <h2 className="h2" style={{ fontSize: 25 }}>Customer QR</h2>
                <p className="card-sub">Print this at the counter or add it to your posters and social posts.</p>
              </div>
              <div className="qr-frame" dangerouslySetInnerHTML={{ __html: qrSvg }} />
              <code className="small muted">{customerUrl}</code>
              <div className="row" style={{ justifyContent: "center" }}>
                <button className="btn btn-secondary" onClick={() => navigator.clipboard.writeText(customerUrl).then(() => setMessage("Customer link copied."))}>
                  <Clipboard size={16} /> Copy link
                </button>
                <a className="btn btn-secondary" href="/api/admin/qr?format=png" download="print-counter-qr.png">
                  <Download size={16} /> Download QR
                </a>
                <Link className="btn btn-primary" href="/admin/qr">
                  <QrCode size={16} /> Printable poster <ExternalLink size={14} />
                </Link>
              </div>
            </div>
          ) : null}

          {tab === "activity" ? (
            <div className="card-pad stack">
              <div><h2 className="h2" style={{ fontSize: 25 }}>Order history</h2><p className="card-sub">Completed and cancelled orders.</p></div>
              {completed.length + orders.filter((order) => order.status === "cancelled").length === 0 ? (
                <div className="empty">Nothing here yet.</div>
              ) : (
                <div className="stack">
                  {orders.filter((order) => order.status === "completed" || order.status === "cancelled").map((order) => (
                    <div className="spread" key={order.code} style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10 }}>
                      <div>
                        <strong>{order.code}</strong>
                        <div className="small muted">{order.customerName || "Walk-in"} · {formatTime(order.completedAt ?? order.createdAt)}</div>
                      </div>
                      <div className="row">
                        <span className={`badge badge-${order.status}`}>{STATUS_LABELS[order.status]}</span>
                        <strong className="money">{formatMoney(order.total)}</strong>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {croppingPhoto ? (
        <div className="editor-overlay" onMouseDown={(event) => event.target === event.currentTarget && setCroppingPhoto(null)}>
          <div className="editor-modal" role="dialog" aria-modal="true" aria-label="Crop photo">
            <div className="editor-head">
              <div>
                <h2 className="card-title">Crop photo</h2>
                <p className="card-sub">{croppingPhoto.originalName}</p>
              </div>
              <button type="button" className="editor-close" aria-label="Close crop editor" onClick={() => setCroppingPhoto(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="crop-layout">
              <div className="crop-shell">
                <ReactCrop
                  className="selection-crop"
                  crop={cropSelection}
                  aspect={cropAspectForSettings(draft)}
                  minWidth={80}
                  minHeight={80}
                  ruleOfThirds
                  onChange={(_, percentCrop) => setCropSelection(percentCrop)}
                  onComplete={handleCropComplete}
                >
                  <img
                    src={croppingPhoto.url || `/api/files/${croppingPhoto.fileName}`}
                    alt="Crop preview"
                    className={draft?.colorMode === "bw" ? "preview-bw" : undefined}
                    draggable={false}
                    onLoad={handleCropImageLoad}
                  />
                </ReactCrop>
              </div>
              <div className="crop-controls">
                <span className="editor-label">Selection</span>
                <span className="small muted">Drag on the photo to draw the crop. Drag inside to move it; drag corners to resize.</span>
                <span className="hint">The selection stays locked to A4. It applies to this photo only. Regenerate the PDF after changing it.</span>
              </div>
            </div>
            <div className="editor-footer">
              <button type="button" className="btn btn-ghost" onClick={resetCrop}>
                Reset
              </button>
              <div className="editor-footer-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setCroppingPhoto(null)}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={saveCrop}>
                  <Check size={16} /> Save crop
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
