"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Contrast, ImagePlus, Loader2, Palette, Pencil, Printer, RotateCcw, X } from "lucide-react";

import ImageEditorModal from "@/components/customer/ImageEditorModal";
import {
  COLOR_LABELS,
  DEFAULT_SETTINGS,
  PAPER_LABELS,
  PRINT_SIZES,
  formatMoney,
  type PrintSettings,
  type Quote,
} from "@/lib/types";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const PDF_TYPE = "application/pdf";
const MAX_FILES = 20;
const MAX_SIZE = 20 * 1024 * 1024;

type Ticket = { code: string; total: number; status: string };
type EditingPhoto = { index: number; file: File } | null;

function isPdfFile(file: File): boolean {
  return file.type === PDF_TYPE || file.name.toLowerCase().endsWith(".pdf");
}

async function pdfPagesToImages(file: File): Promise<File[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const pdfDoc = await task.promise;
  const images: File[] = [];
  const baseName = file.name.replace(/\.pdf$/i, "") || "pdf-page";

  try {
    for (let pageNumber = 1; pageNumber <= pdfDoc.numPages && images.length < MAX_FILES; pageNumber += 1) {
      const page = await pdfDoc.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(2.2, 1800 / Math.max(baseViewport.width, baseViewport.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) continue;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (blob) {
        images.push(
          new File([blob], `${baseName}-page-${pageNumber}.jpg`, {
            type: "image/jpeg",
            lastModified: Date.now(),
          }),
        );
      }
    }
  } finally {
    await task.destroy();
  }

  return images;
}

function updateSettings<K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) {
  return (previous: PrintSettings) => ({ ...previous, [key]: value });
}

function QuoteLines({ quote }: { quote: Quote | null }) {
  if (!quote) return <div className="empty">Add photos to see the price.</div>;
  return (
    <>
      {quote.lines.map((line) => (
        <div className="quote-line" key={line.label}>
          <span>{line.label}</span>
          <span className="money">{formatMoney(line.amount)}</span>
        </div>
      ))}
    </>
  );
}

export default function UploadFlow() {
  const [files, setFiles] = useState<File[]>([]);
  const [settings, setSettings] = useState<PrintSettings>(DEFAULT_SETTINGS);
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [converting, setConverting] = useState(false);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [editing, setEditing] = useState<EditingPhoto>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const previews = useMemo(
    () => files.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [files],
  );

  useEffect(() => {
    return () => previews.forEach((preview) => URL.revokeObjectURL(preview.url));
  }, [previews]);

  useEffect(() => {
    if (files.length === 0) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ photoCount: files.length, settings }),
        });
        if (!response.ok) throw new Error("Quote unavailable");
        const data = (await response.json()) as Quote;
        if (!cancelled) setQuote(data);
      } catch {
        if (!cancelled) setQuote(null);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [files.length, settings]);

  useEffect(() => {
    if (!ticket) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await fetch(`/api/orders/${ticket.code}`);
        if (!response.ok) return;
        const data = (await response.json()) as Pick<Ticket, "status" | "total">;
        if (!cancelled) {
          setTicket((previous) =>
            previous ? { ...previous, status: data.status, total: data.total } : previous,
          );
        }
      } catch {
        // keep the last known status
      }
    };
    const interval = setInterval(poll, 3500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [ticket?.code]);

  async function addFiles(incoming: FileList | File[]) {
    if (converting) return;
    setError("");
    setNotice("");
    const list = Array.from(incoming);
    const converted: File[] = [];
    let skipped = 0;
    let pdfPages = 0;
    const hasPdf = list.some(isPdfFile);

    if (hasPdf) setConverting(true);
    try {
      for (const file of list) {
        if (isPdfFile(file)) {
          if (file.size > MAX_SIZE) {
            skipped += 1;
            continue;
          }
          try {
            const pages = await pdfPagesToImages(file);
            if (pages.length === 0) {
              skipped += 1;
              continue;
            }
            converted.push(...pages);
            pdfPages += pages.length;
          } catch {
            skipped += 1;
          }
          continue;
        }
        if (ALLOWED_TYPES.includes(file.type) && file.size <= MAX_SIZE) {
          converted.push(file);
        } else {
          skipped += 1;
        }
      }
    } finally {
      if (hasPdf) setConverting(false);
    }

    if (skipped > 0) {
      setError("Some files were skipped. Use JPG, PNG, WebP, GIF or PDF under 20 MB.");
    }
    if (pdfPages > 0) {
      setNotice(`Converted ${pdfPages} PDF ${pdfPages === 1 ? "page" : "pages"} into images.`);
    }
    setFiles((previous) => {
      const combined = [...previous, ...converted];
      if (combined.length > MAX_FILES) {
        setError(`You can add up to ${MAX_FILES} files in one order.`);
        return combined.slice(0, MAX_FILES);
      }
      return combined;
    });
  }

  function removeFile(index: number) {
    setFiles((previous) => previous.filter((_, position) => position !== index));
  }

  function applyEdit(editedFile: File) {
    if (!editing) return;
    setFiles((previous) => previous.map((file, index) => (index === editing.index ? editedFile : file)));
    setEditing(null);
    setError("");
  }

  async function submitOrder() {
    if (files.length === 0) return;
    setSubmitting(true);
    setError("");
    try {
      const form = new FormData();
      form.set("name", customerName);
      form.set("phone", phone);
      form.set("settings", JSON.stringify(settings));
      files.forEach((file) => form.append("photos", file));
      const response = await fetch("/api/orders", {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(60000),
      });
      const text = await response.text();
      let data: Ticket & { error?: string } | null = null;
      try {
        data = JSON.parse(text) as Ticket & { error?: string };
      } catch {
        throw new Error("Unexpected response from the server. Please try again.");
      }
      if (!response.ok) throw new Error(data.error ?? "Could not place the order.");
      if (!data || !data.code) throw new Error("Could not place the order.");
      setTicket({ code: data.code, total: data.total, status: data.status });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "TimeoutError") {
        setError("Order took too long. Please try again.");
      } else {
        setError(caught instanceof Error ? caught.message : "Could not place the order.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setTicket(null);
    setFiles([]);
    setEditing(null);
    setSettings(DEFAULT_SETTINGS);
    setCustomerName("");
    setPhone("");
    setQuote(null);
    setError("");
  }

  const modePicker = (className: string) => (
    <div className={className} role="group" aria-label="Print type">
      {(["color", "bw"] as const).map((mode) => (
        <button
          type="button"
          key={mode}
          className="mode-toggle-button"
          aria-pressed={settings.colorMode === mode}
          onClick={() => setSettings(updateSettings("colorMode", mode))}
        >
          {mode === "color" ? <Palette size={15} aria-hidden="true" /> : <Contrast size={15} aria-hidden="true" />}
          {COLOR_LABELS[mode]}
        </button>
      ))}
    </div>
  );

  if (ticket) {
    const statusLabel: Record<string, string> = {
      pending: "Waiting at the counter",
      printing: "Printing now",
      completed: "Ready to collect",
      cancelled: "Cancelled",
    };
    return (
      <main className="shell section">
        <div className="card ticket">
          <span className="eyebrow">Order placed</span>
          <p className="muted" style={{ margin: 0 }}>Show this code at the counter</p>
          <div className="ticket-code">{ticket.code}</div>
          <span className={`badge badge-${ticket.status}`}>{statusLabel[ticket.status] ?? ticket.status}</span>
          <div className="divider" style={{ margin: "26px 0" }} />
          <p className="muted small" style={{ margin: 0 }}>Calculated charge</p>
          <div className="money big-money strong">{formatMoney(ticket.total)}</div>
          <p className="muted small" style={{ maxWidth: 420, margin: "10px auto 22px" }}>
            We will update the status here as the counter reviews and prints your photos.
          </p>
          <button className="btn btn-secondary" onClick={reset}>
            <RotateCcw size={16} /> Print another order
          </button>
        </div>
      </main>
    );
  }

  const isEmpty = files.length === 0;

  return (
    <main className="shell upload-shell">
      <div className="page-head compact">
        <h1 className="h1">Upload photo</h1>
      </div>

      <div className={isEmpty ? "grid grid-2 upload-start" : "grid grid-2"}>
        <div className="stack">
          <section className="card upload-card">
            <div className="card-pad stack">
              <div
                className={`dropzone${isEmpty ? " dropzone-empty" : ""}${dragActive ? " active" : ""}`}
                role="button"
                tabIndex={converting ? -1 : 0}
                aria-disabled={converting}
                aria-label={converting ? "Converting PDF pages" : isEmpty ? "Upload your photo here" : "Add more photos"}
                onClick={() => {
                  if (!converting) fileInput.current?.click();
                }}
                onKeyDown={(event) => {
                  if (converting) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    fileInput.current?.click();
                  }
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!converting) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                  void addFiles(event.dataTransfer.files);
                }}
              >
                <div className="stack" style={{ justifyItems: "center", gap: 8 }}>
                  {converting ? (
                    <Loader2 className="spin" size={isEmpty ? 48 : 32} color="var(--accent)" />
                  ) : (
                    <ImagePlus size={isEmpty ? 48 : 32} color="var(--accent)" />
                  )}
                  <div>
                    <strong className="dropzone-title">
                      {converting ? "Converting PDF pages…" : isEmpty ? "Upload your photo here" : "Add more photos"}
                    </strong>
                    <div className="small muted">
                      {converting
                        ? "Please wait, each page will be added as an image"
                        : isEmpty
                          ? "Drag and drop photos or a PDF here — PDFs are split into images"
                          : "or choose more from your device"}
                    </div>
                  </div>
                  <span className="btn btn-secondary btn-sm" aria-hidden="true">
                    {converting ? "Converting…" : isEmpty ? "Choose photos" : "Add photos"}
                  </span>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                    multiple
                    hidden
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => {
                      if (event.target.files) void addFiles(event.target.files);
                      event.target.value = "";
                    }}
                  />
                </div>
              </div>
              {previews.length > 0 ? (
                <div className="upload-preview-grid">
                  {previews.map((preview, index) => {
                    return (
                      <div className="upload-preview" key={`${preview.file.name}-${index}`}>
                        <img
                          src={preview.url}
                          alt={preview.file.name}
                          className={settings.colorMode === "bw" ? "preview-bw" : undefined}
                        />
                        <div className="upload-preview-actions">
                          <button
                            type="button"
                            className="photo-edit"
                            onClick={() => setEditing({ index, file: preview.file })}
                          >
                            <Pencil size={15} /> Edit
                          </button>
                          <button
                            type="button"
                            className="photo-remove"
                            aria-label={`Remove ${preview.file.name}`}
                            onClick={() => removeFile(index)}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
              {notice ? <div className="notice">{notice}</div> : null}
              {error ? <div className="notice notice-error">{error}</div> : null}
            </div>
          </section>

          {isEmpty ? null : (
          <section className="card">
            <div className="card-pad stack">
              <details className="more-settings">
                <summary>More settings</summary>
                <div className="more-settings-body">
                  <div className="field-grid">
                    <div className="field">
                      <label htmlFor="size">Photo size</label>
                      <select
                        id="size"
                        className="select"
                        value={settings.size}
                        onChange={(event) => setSettings(updateSettings("size", event.target.value as PrintSettings["size"]))}
                      >
                        {PRINT_SIZES.map((size) => (
                          <option key={size.id} value={size.id}>{size.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="copies">Copies of each photo</label>
                      <select
                        id="copies"
                        className="select"
                        value={settings.copies}
                        onChange={(event) => setSettings(updateSettings("copies", Number(event.target.value)))}
                      >
                        {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => (
                          <option key={count} value={count}>{count} {count === 1 ? "copy" : "copies"}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="paper">Paper</label>
                      <select
                        id="paper"
                        className="select"
                        value={settings.paper}
                        onChange={(event) => setSettings(updateSettings("paper", event.target.value as PrintSettings["paper"]))}
                      >
                        {(Object.keys(PAPER_LABELS) as (keyof typeof PAPER_LABELS)[]).map((paper) => (
                          <option key={paper} value={paper}>{PAPER_LABELS[paper]}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="field-grid">
                    <div className="field">
                      <label htmlFor="fit">Image fit</label>
                      <select
                        id="fit"
                        className="select"
                        value={settings.fit}
                        onChange={(event) => setSettings(updateSettings("fit", event.target.value as PrintSettings["fit"]))}
                      >
                        <option value="cover">Fill the page (crop edges)</option>
                        <option value="contain">Fit whole photo</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="orientation">Orientation</label>
                      <select
                        id="orientation"
                        className="select"
                        value={settings.orientation}
                        onChange={(event) => setSettings(updateSettings("orientation", event.target.value as PrintSettings["orientation"]))}
                      >
                        <option value="auto">Match photo</option>
                        <option value="portrait">Portrait</option>
                        <option value="landscape">Landscape</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="layout">Layout</label>
                      <select
                        id="layout"
                        className="select"
                        value={settings.layout}
                        onChange={(event) => setSettings(updateSettings("layout", event.target.value as PrintSettings["layout"]))}
                      >
                        <option value="one">One photo per page</option>
                        <option value="contact">Four photos per page</option>
                      </select>
                    </div>
                    <label className="checkbox">
                      <input
                        type="checkbox"
                        checked={settings.border}
                        onChange={(event) => setSettings(updateSettings("border", event.target.checked))}
                      />
                      Add a white border
                    </label>
                  </div>

                  <div className="divider" />
                  <div className="field-grid">
                    <div className="field">
                      <label htmlFor="customerName">Your name <span className="muted">(optional)</span></label>
                      <input
                        id="customerName"
                        className="input"
                        value={customerName}
                        maxLength={80}
                        placeholder="For the order slip"
                        onChange={(event) => setCustomerName(event.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="phone">Phone <span className="muted">(optional)</span></label>
                      <input
                        id="phone"
                        className="input"
                        value={phone}
                        maxLength={40}
                        placeholder="For a call when ready"
                        onChange={(event) => setPhone(event.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </details>
            </div>
          </section>
          )}
        </div>

        {isEmpty ? null : (
        <aside className="card card-pad stack desktop-summary" style={{ alignSelf: "start", position: "sticky", top: 88 }}>
          <div>
            <h2 className="card-title">Order summary</h2>
            <p className="card-sub">Charge is calculated from your choices.</p>
          </div>
          <div className="quote">
            <QuoteLines quote={quote} />
            <div className="quote-total">
              <span>Total</span>
              <span className="money big-money">{formatMoney(quote?.total ?? 0)}</span>
            </div>
          </div>
          {modePicker("mode-toggle desktop-mode-picker")}
          <button
            className="btn btn-primary btn-block"
            disabled={files.length === 0 || submitting}
            onClick={submitOrder}
          >
            {submitting ? <Loader2 size={17} className="spin" /> : <Printer size={17} />}
            {submitting ? "Placing order…" : "Place print order"}
          </button>
          <p className="tiny muted" style={{ margin: 0 }}>
            You will get an order code to show at the counter. Payment happens there.
          </p>
        </aside>
        )}
      </div>

      {isEmpty ? null : (
      <div className="mobile-checkout">
        <div className="mobile-checkout-inner">
          <details className="mobile-summary">
            <summary>
              <span className="mobile-summary-title">
                <strong>Order summary</strong>
                <span className="tiny muted">{files.length} {files.length === 1 ? "photo" : "photos"}</span>
              </span>
              <span className="mobile-summary-total money">{formatMoney(quote?.total ?? 0)}</span>
            </summary>
            <div className="mobile-summary-body quote">
              <QuoteLines quote={quote} />
              <div className="quote-total">
                <span>Total</span>
                <span className="money">{formatMoney(quote?.total ?? 0)}</span>
              </div>
            </div>
          </details>
          {modePicker("mode-toggle mobile-mode-picker")}
          <button
            className="btn btn-primary btn-block"
            disabled={files.length === 0 || submitting}
            onClick={submitOrder}
          >
            {submitting ? <Loader2 size={17} className="spin" /> : <Printer size={17} />}
            {submitting ? "Placing order…" : "Place print order"}
          </button>
        </div>
      </div>
      )}

      {editing ? (
        <ImageEditorModal
          file={editing.file}
          previewGrayscale={settings.colorMode === "bw"}
          onCancel={() => setEditing(null)}
          onApply={applyEdit}
        />
      ) : null}
    </main>
  );
}
