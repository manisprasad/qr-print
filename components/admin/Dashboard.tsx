"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  ZoomIn,
  ZoomOut,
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
type Crop = { zoom: number; x: number; y: number };
type CropGesture =
  | { mode: "drag"; startX: number; startY: number; crop: Crop }
  | { mode: "pinch"; distance: number; zoom: number }
  | null;

const DEFAULT_CROP: Crop = { zoom: 1, x: 0.5, y: 0.5 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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
  const ratio = width / height;
  let cropWidth = image.naturalWidth / crop.zoom;
  let cropHeight = cropWidth / ratio;
  if (cropHeight > image.naturalHeight / crop.zoom) {
    cropHeight = image.naturalHeight / crop.zoom;
    cropWidth = cropHeight * ratio;
  }
  const sourceX = (image.naturalWidth - cropWidth) * crop.x;
  const sourceY = (image.naturalHeight - cropHeight) * crop.y;
  context.drawImage(image, sourceX, sourceY, cropWidth, cropHeight, 0, 0, width, height);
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
  const [cropDraft, setCropDraft] = useState<Crop>(DEFAULT_CROP);
  const [cropImageSize, setCropImageSize] = useState({ width: 0, height: 0 });
  const [cropBoxSize, setCropBoxSize] = useState({ width: 0, height: 0 });
  const [pdfUrl, setPdfUrl] = useState("");
  const printFrame = useRef<HTMLIFrameElement>(null);
  const cropArea = useRef<HTMLDivElement>(null);
  const cropPointers = useRef(new Map<number, { x: number; y: number }>());
  const cropGesture = useRef<CropGesture>(null);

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
    if (!croppingPhoto) {
      cropPointers.current.clear();
      cropGesture.current = null;
      return;
    }
    const image = new window.Image();
    image.onload = () => setCropImageSize({ width: image.naturalWidth, height: image.naturalHeight });
    image.src = croppingPhoto.url || `/api/files/${croppingPhoto.fileName}`;
    return () => {
      image.onload = null;
    };
  }, [croppingPhoto]);

  useEffect(() => {
    if (!croppingPhoto || !cropArea.current) return;
    const node = cropArea.current;
    const measure = () => setCropBoxSize({ width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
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

  function openCrop(photo: Photo) {
    setCropDraft(crops[photo.id] ?? DEFAULT_CROP);
    setCropImageSize({ width: 0, height: 0 });
    setCroppingPhoto(photo);
  }

  function saveCrop() {
    if (!croppingPhoto) return;
    setCrops((previous) => ({ ...previous, [croppingPhoto.id]: cropDraft }));
    setPdfUrl("");
    setCroppingPhoto(null);
    setMessage(`Crop saved for ${croppingPhoto.originalName}. Prepare the PDF again.`);
  }

  function getCropMetrics() {
    if (!cropImageSize.width || !cropImageSize.height || !cropBoxSize.width || !cropBoxSize.height) return null;
    const sourceAspect = cropImageSize.width / cropImageSize.height;
    const boxAspect = cropBoxSize.width / cropBoxSize.height;
    const baseWidth = sourceAspect > boxAspect ? cropBoxSize.height * sourceAspect : cropBoxSize.width;
    const baseHeight = sourceAspect > boxAspect ? cropBoxSize.height : cropBoxSize.width / sourceAspect;
    const displayWidth = baseWidth * cropDraft.zoom;
    const displayHeight = baseHeight * cropDraft.zoom;
    return {
      displayWidth,
      displayHeight,
      maxX: Math.max(0, displayWidth - cropBoxSize.width),
      maxY: Math.max(0, displayHeight - cropBoxSize.height),
    };
  }

  function changeZoom(delta: number) {
    setCropDraft((previous) => ({ ...previous, zoom: clamp(previous.zoom + delta, 1, 2.5) }));
  }

  function handleCropPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    cropPointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (cropPointers.current.size === 1) {
      cropGesture.current = {
        mode: "drag",
        startX: event.clientX,
        startY: event.clientY,
        crop: { ...cropDraft },
      };
    } else if (cropPointers.current.size === 2) {
      const [first, second] = Array.from(cropPointers.current.values());
      cropGesture.current = {
        mode: "pinch",
        distance: Math.hypot(first.x - second.x, first.y - second.y),
        zoom: cropDraft.zoom,
      };
    }
  }

  function handleCropPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!cropPointers.current.has(event.pointerId)) return;
    event.preventDefault();
    cropPointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const metrics = getCropMetrics();
    if (!metrics) return;

    if (cropPointers.current.size >= 2 && cropGesture.current?.mode === "pinch") {
      const startZoom = cropGesture.current.zoom;
      const startDistance = Math.max(1, cropGesture.current.distance);
      const [first, second] = Array.from(cropPointers.current.values());
      const distance = Math.max(1, Math.hypot(first.x - second.x, first.y - second.y));
      setCropDraft((previous) => ({
        ...previous,
        zoom: clamp(startZoom * (distance / startDistance), 1, 2.5),
      }));
      return;
    }

    if (cropGesture.current?.mode === "drag") {
      const startCrop = cropGesture.current.crop;
      const dx = event.clientX - cropGesture.current.startX;
      const dy = event.clientY - cropGesture.current.startY;
      setCropDraft((previous) => ({
        ...previous,
        x: clamp(startCrop.x - dx / Math.max(1, metrics.maxX), 0, 1),
        y: clamp(startCrop.y - dy / Math.max(1, metrics.maxY), 0, 1),
      }));
    }
  }

  function handleCropPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    cropPointers.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (cropPointers.current.size === 1) {
      const remaining = Array.from(cropPointers.current.values())[0];
      cropGesture.current = {
        mode: "drag",
        startX: remaining.x,
        startY: remaining.y,
        crop: { ...cropDraft },
      };
    } else if (cropPointers.current.size === 0) {
      cropGesture.current = null;
    }
  }

  function handleCropWheel(event: React.WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    changeZoom(event.deltaY < 0 ? 0.08 : -0.08);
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
                                  style={{ objectPosition: `${crop.x * 100}% ${crop.y * 100}%` }}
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
            {(() => {
              const metrics = getCropMetrics();
              return (
                <div className="crop-layout">
                  <div
                    ref={cropArea}
                    className="crop-stage"
                    role="application"
                    aria-label="Drag photo to crop"
                    onPointerDown={handleCropPointerDown}
                    onPointerMove={handleCropPointerMove}
                    onPointerUp={handleCropPointerUp}
                    onPointerCancel={handleCropPointerUp}
                    onWheel={handleCropWheel}
                  >
                    {metrics ? (
                      <img
                        src={croppingPhoto.url || `/api/files/${croppingPhoto.fileName}`}
                        alt="Crop preview"
                        className="crop-image"
                        draggable={false}
                        style={{
                          width: metrics.displayWidth,
                          height: metrics.displayHeight,
                          transform: `translate(${-metrics.maxX * cropDraft.x}px, ${-metrics.maxY * cropDraft.y}px)`,
                          filter: draft?.colorMode === "bw" ? "grayscale(1)" : undefined,
                        }}
                      />
                    ) : (
                      <div className="crop-loading">Loading photo…</div>
                    )}
                    <div className="crop-grid" aria-hidden="true" />
                  </div>
                  <div className="crop-controls">
                    <span className="editor-label">Crop</span>
                    <span className="small muted">Drag the photo to reposition it. Pinch or scroll to zoom.</span>
                    <span className="tiny muted">Zoom · {Math.round(cropDraft.zoom * 100)}%</span>
                    <div className="row">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => changeZoom(-0.12)}>
                        <ZoomOut size={15} /> Zoom out
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => changeZoom(0.12)}>
                        <ZoomIn size={15} /> Zoom in
                      </button>
                    </div>
                    <span className="hint">The crop applies to this photo only. Regenerate the PDF after changing it.</span>
                  </div>
                </div>
              );
            })()}
            <div className="editor-footer">
              <button type="button" className="btn btn-ghost" onClick={() => setCropDraft(DEFAULT_CROP)}>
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
