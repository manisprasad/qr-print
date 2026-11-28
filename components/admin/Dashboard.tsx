"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Clipboard,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  LogOut,
  Pause,
  Printer,
  QrCode,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
} from "lucide-react";

import { calculateQuote } from "@/lib/pricing";
import {
  COLOR_LABELS,
  PAPER_LABELS,
  PRINT_SIZES,
  formatMoney,
  isPdfPhoto,
  type Order,
  type OrderStatus,
  type PaperId,
  type PrintSettings,
  type RateCard,
  type ShopSettings,
  type SizeId,
} from "@/lib/types";

type Tab = "queue" | "rates" | "qr" | "activity";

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
  const [draft, setDraft] = useState<PrintSettings | null>(initialOrders[0]?.settings ?? null);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>("queue");
  const [busyCode, setBusyCode] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [qrSvg, setQrSvg] = useState("");
  const [customerUrl, setCustomerUrl] = useState("");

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
    setDraft(selected?.settings ?? null);
  }, [selectedCode]);

  useEffect(() => {
    if (!dirty) setDraft(selected?.settings ?? null);
  }, [selected, dirty]);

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
  const effectiveSettings = draft ?? selected?.settings ?? null;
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

  async function acceptOrder(order: Order) {
    setError("");
    const printWindow = window.open(`/admin/print/${order.code}?autoprint=1`, "_blank");
    setBusyCode(order.code);
    try {
      const updated = await patchOrder(order.code, "accept");
      setDraft(updated.settings);
      setDirty(false);
      setMessage(`${order.code} accepted. Print sheet opened in a new tab.`);
    } catch (caught) {
      printWindow?.close();
      setError(caught instanceof Error ? caught.message : "Could not accept the order.");
    } finally {
      setBusyCode("");
    }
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

  async function saveAdjustments() {
    if (!selected || !draft) return;
    setBusyCode(selected.code);
    setError("");
    try {
      const updated = await patchOrder(selected.code, "update", draft);
      setDraft(updated.settings);
      setDirty(false);
      setMessage(`Settings saved. New charge: ${formatMoney(updated.total)}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save settings.");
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

  function updateDraft<K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) {
    setDirty(true);
    setDraft((previous) => (previous ? { ...previous, [key]: value } : previous));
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
                        <span>{order.photos.length} photos · {PRINT_SIZES.find((size) => size.id === order.settings.size)?.label}</span>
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

                    <div className="photo-strip">
                      {selected.photos.map((photo) => {
                        const src = photo.url || `/api/files/${photo.fileName}`;
                        return isPdfPhoto(photo) ? (
                          <div className="pdf-card" key={photo.id} title={photo.originalName}>
                            <object
                              className="pdf-frame"
                              data={`${src}#toolbar=0&navpanes=0&view=Fit`}
                              type="application/pdf"
                              aria-label={photo.originalName}
                            >
                              <div className="pdf-preview">
                                <FileText size={24} />
                                <span className="tiny">PDF</span>
                              </div>
                            </object>
                            <a className="pdf-card-link" href={src} target="_blank" rel="noreferrer">Open</a>
                          </div>
                        ) : (
                          <img
                            key={photo.id}
                            src={src}
                            alt={photo.originalName}
                            title={photo.originalName}
                          />
                        );
                      })}
                    </div>

                    {draft ? (
                      <div className="stack">
                        <div className="spread">
                          <h3 className="h3"><SlidersHorizontal size={17} style={{ verticalAlign: -3, marginRight: 6 }} />Adjust before printing</h3>
                          <span className="tiny muted">Charge recalculates on save</span>
                        </div>
                        <div className="field-grid">
                          <div className="field">
                            <label htmlFor="admin-size">Size</label>
                            <select id="admin-size" className="select" value={draft.size} onChange={(event) => updateDraft("size", event.target.value as SizeId)}>
                              {PRINT_SIZES.map((size) => <option key={size.id} value={size.id}>{size.label}</option>)}
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="admin-copies">Copies</label>
                            <select id="admin-copies" className="select" value={draft.copies} onChange={(event) => updateDraft("copies", Number(event.target.value))}>
                              {Array.from({ length: 50 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="admin-mode">Mode</label>
                            <select id="admin-mode" className="select" value={draft.colorMode} onChange={(event) => updateDraft("colorMode", event.target.value as PrintSettings["colorMode"])}>
                              <option value="color">{COLOR_LABELS.color}</option>
                              <option value="bw">{COLOR_LABELS.bw}</option>
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="admin-paper">Paper</label>
                            <select id="admin-paper" className="select" value={draft.paper} onChange={(event) => updateDraft("paper", event.target.value as PaperId)}>
                              {(Object.keys(PAPER_LABELS) as PaperId[]).map((paper) => <option key={paper} value={paper}>{PAPER_LABELS[paper]}</option>)}
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="admin-fit">Image fit</label>
                            <select id="admin-fit" className="select" value={draft.fit} onChange={(event) => updateDraft("fit", event.target.value as PrintSettings["fit"])}>
                              <option value="cover">Fill page (crop)</option>
                              <option value="contain">Fit whole photo</option>
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="admin-orientation">Orientation</label>
                            <select id="admin-orientation" className="select" value={draft.orientation} onChange={(event) => updateDraft("orientation", event.target.value as PrintSettings["orientation"])}>
                              <option value="auto">Match photo</option>
                              <option value="portrait">Portrait</option>
                              <option value="landscape">Landscape</option>
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="admin-layout">Layout</label>
                            <select id="admin-layout" className="select" value={draft.layout} onChange={(event) => updateDraft("layout", event.target.value as PrintSettings["layout"])}>
                              <option value="one">One photo per page</option>
                              <option value="contact">Four photos per page</option>
                            </select>
                          </div>
                          <label className="checkbox">
                            <input type="checkbox" checked={draft.border} onChange={(event) => updateDraft("border", event.target.checked)} />
                            White border
                          </label>
                          <div className="field">
                            <label htmlFor="admin-brightness">Brightness · {draft.brightness}%</label>
                            <input id="admin-brightness" className="range" type="range" min={40} max={160} value={draft.brightness} onChange={(event) => updateDraft("brightness", Number(event.target.value))} />
                          </div>
                          <div className="field">
                            <label htmlFor="admin-contrast">Contrast · {draft.contrast}%</label>
                            <input id="admin-contrast" className="range" type="range" min={40} max={160} value={draft.contrast} onChange={(event) => updateDraft("contrast", Number(event.target.value))} />
                          </div>
                        </div>
                        <button className="btn btn-secondary btn-sm" onClick={saveAdjustments} disabled={busyCode === selected.code}>
                          {busyCode === selected.code ? <Loader2 size={15} className="spin" /> : <Settings2 size={15} />}
                          Save & recalculate
                        </button>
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
                          {busyCode === selected.code ? "Accepting…" : "Accept & print"}
                        </button>
                      ) : null}
                      {selected.status === "printing" ? (
                        <>
                          <button className="btn btn-primary" onClick={() => window.open(`/admin/print/${selected.code}`, "_blank")}>
                            <Printer size={16} /> Open print sheet
                          </button>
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
    </main>
  );
}
