"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, FileText, Loader2, Pause, Printer, X } from "lucide-react";

import {
  COLOR_LABELS,
  PAPER_LABELS,
  PRINT_SIZES,
  formatMoney,
  isPdfPhoto,
  type Order,
  type Photo,
  type PrintSettings,
} from "@/lib/types";

const SIZE_DIMENSIONS: Record<PrintSettings["size"], { width: string; height: string; page: string }> = {
  "4x6": { width: "4in", height: "6in", page: "4in 6in" },
  "5x7": { width: "5in", height: "7in", page: "5in 7in" },
  "8x10": { width: "8in", height: "10in", page: "8in 10in" },
  a4: { width: "210mm", height: "297mm", page: "A4" },
};

function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

export default function PrintWorkspace({ order, autoPrint }: { order: Order; autoPrint: boolean }) {
  const [current, setCurrent] = useState(order);
  const [orientations, setOrientations] = useState<Record<number, "portrait" | "landscape">>({});
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const printed = useRef(false);

  const settings = current.settings;
  const dimension = SIZE_DIMENSIONS[settings.size];
  const landscapePage = settings.size === "a4" ? "A4 landscape" : `${dimension.height} ${dimension.width}`;

  useEffect(() => {
    current.photos.forEach((photo) => {
      if (isPdfPhoto(photo)) return;
      const image = new window.Image();
      image.onload = () => {
        const orientation = image.naturalWidth > image.naturalHeight ? "landscape" : "portrait";
        setOrientations((previous) => ({ ...previous, [photo.id]: orientation }));
      };
      image.src = photo.url || `/api/files/${photo.fileName}`;
    });
  }, [current.photos]);

  useEffect(() => {
    if (!autoPrint || current.status !== "printing" || printed.current) return;
    const timer = setTimeout(() => {
      window.print();
      printed.current = true;
    }, 700);
    return () => clearTimeout(timer);
  }, [autoPrint, current.status]);

  const pages = useMemo(() => {
    const result: { photos: Photo[]; orientation: "portrait" | "landscape" }[] = [];
    for (let copy = 1; copy <= settings.copies; copy += 1) {
      const groups = settings.layout === "contact" ? chunk(current.photos, 4) : current.photos.map((photo) => [photo]);
      groups.forEach((group) => {
        const detected = group[0] ? orientations[group[0].id] ?? "portrait" : "portrait";
        const orientation = settings.orientation === "auto" ? detected : settings.orientation;
        result.push({ photos: group, orientation });
      });
    }
    return result;
  }, [current.photos, orientations, settings.copies, settings.layout, settings.orientation]);

  async function changeStatus(action: "cancel" | "complete") {
    setBusy(action);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/orders/${current.code}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await response.json()) as { order?: Order; error?: string };
      if (!response.ok || !data.order) throw new Error(data.error ?? "Could not update the order.");
      setCurrent(data.order);
      setMessage(action === "cancel" ? "Print job cancelled." : "Order marked as collected.");
      if (action === "cancel") setTimeout(() => window.close(), 1200);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not update the order.");
    } finally {
      setBusy("");
    }
  }

  const closed = current.status === "cancelled" || current.status === "completed";
  const printStyle = `@page { size: ${dimension.page}; margin: 0; } @page landscape { size: ${landscapePage}; margin: 0; } .print-page[data-orientation="landscape"] { page: landscape; }`;

  return (
    <main>
      <style dangerouslySetInnerHTML={{ __html: printStyle }} />
      <div className="shell print-toolbar no-print">
        <div className="row">
          <Link className="btn btn-ghost btn-sm" href="/admin"><ArrowLeft size={15} /> Queue</Link>
          <div>
            <strong>{current.code}</strong>
            <div className="tiny muted">
              {current.photos.length} photos · {settings.copies} {settings.copies === 1 ? "copy" : "copies"} · {PRINT_SIZES.find((size) => size.id === settings.size)?.label} · {COLOR_LABELS[settings.colorMode]}
            </div>
          </div>
          <span className={`badge badge-${current.status}`}>{current.status}</span>
        </div>
        <div className="row">
          <span className="small muted money">{formatMoney(current.total)}</span>
          {!closed ? <button className="btn btn-primary btn-sm" onClick={() => window.print()}><Printer size={15} /> Print now</button> : null}
          {current.status === "printing" ? (
            <button className="btn btn-danger btn-sm" onClick={() => changeStatus("cancel")} disabled={Boolean(busy)}>
              {busy === "cancel" ? <Loader2 size={15} className="spin" /> : <Pause size={15} />} Stop print
            </button>
          ) : null}
          {current.status === "printing" ? (
            <button className="btn btn-success btn-sm" onClick={() => changeStatus("complete")} disabled={Boolean(busy)}>
              {busy === "complete" ? <Loader2 size={15} className="spin" /> : <Check size={15} />} Done
            </button>
          ) : null}
          <button className="btn btn-ghost btn-sm" onClick={() => window.close()} aria-label="Close print sheet"><X size={15} /></button>
        </div>
      </div>

      <div className="no-print shell" style={{ paddingTop: 12 }}>
        {message ? <div className="notice notice-success">{message}</div> : null}
        {closed ? <div className="notice notice-error">This order is closed. The preview is kept for reference only.</div> : null}
        <div className="notice" style={{ marginTop: 10 }}>
          {PAPER_LABELS[settings.paper]} · {settings.layout === "contact" ? "4 photos per page" : "one photo per page"} ·
          fit: {settings.fit} · brightness {settings.brightness}% · contrast {settings.contrast}%.
          Stop cancels this print job in the app. If the printer has already started, cancel it in your computer’s print queue too.
        </div>
      </div>

      <div className="print-stage">
        {pages.map((page, pageIndex) => (
          <div
            className="print-page"
            key={`${pageIndex}-${page.photos.map((photo) => photo.id).join("-")}`}
            data-orientation={page.orientation}
            style={
              {
                "--page-width": page.orientation === "landscape" ? dimension.height : dimension.width,
                "--page-height": page.orientation === "landscape" ? dimension.width : dimension.height,
                "--page-padding": settings.border ? "6mm" : "0mm",
                "--fit": settings.fit,
                "--gray": settings.colorMode === "bw" ? "1" : "0",
                "--brightness": String(settings.brightness / 100),
                "--contrast": String(settings.contrast / 100),
              } as React.CSSProperties
            }
          >
            <div className="print-grid" data-layout={settings.layout}>
              {page.photos.map((photo) => (
                <div className="print-photo" key={photo.id}>
                  {isPdfPhoto(photo) ? (
                    <object
                      className="pdf-frame"
                      data={`${photo.url || `/api/files/${photo.fileName}`}#toolbar=0&navpanes=0&view=Fit`}
                      type="application/pdf"
                      aria-label={photo.originalName}
                    >
                      <div className="pdf-print-note">
                        <FileText size={34} />
                        <strong>PDF document</strong>
                        <span className="tiny">{photo.originalName}</span>
                      </div>
                    </object>
                  ) : (
                    <img src={photo.url || `/api/files/${photo.fileName}`} alt={photo.originalName} />
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
