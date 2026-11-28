"use client";

import { useEffect, useState } from "react";
import {
  Check,
  FlipHorizontal,
  FlipVertical,
  Loader2,
  RotateCcw,
  RotateCw,
  X,
} from "lucide-react";

type RatioId = "free" | "square" | "landscape" | "portrait";
type SizeId = "original" | "1200" | "1600" | "2000";

const RATIO_VALUES: Record<RatioId, number | null> = {
  free: null,
  square: 1,
  landscape: 4 / 3,
  portrait: 3 / 4,
};

const SIZE_VALUES: Record<SizeId, number | null> = {
  original: null,
  "1200": 1200,
  "1600": 1600,
  "2000": 2000,
};

function buildEditedCanvas(
  image: HTMLImageElement,
  options: {
    rotation: number;
    flipH: boolean;
    flipV: boolean;
    zoom: number;
    ratio: RatioId;
    brightness: number;
    contrast: number;
    grayscale: boolean;
    maxSize: SizeId;
  },
) {
  const turned = options.rotation === 90 || options.rotation === 270;
  const width = turned ? image.naturalHeight : image.naturalWidth;
  const height = turned ? image.naturalWidth : image.naturalHeight;

  const rotated = document.createElement("canvas");
  rotated.width = width;
  rotated.height = height;
  const rotatedContext = rotated.getContext("2d");
  if (!rotatedContext) return document.createElement("canvas");

  rotatedContext.save();
  rotatedContext.translate(width / 2, height / 2);
  rotatedContext.rotate((options.rotation * Math.PI) / 180);
  rotatedContext.scale(options.flipH ? -1 : 1, options.flipV ? -1 : 1);
  rotatedContext.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
  rotatedContext.restore();

  const targetRatio = RATIO_VALUES[options.ratio] ?? width / height;
  let cropWidth = width / options.zoom;
  let cropHeight = height / options.zoom;
  if (cropWidth / cropHeight > targetRatio) cropWidth = cropHeight * targetRatio;
  else cropHeight = cropWidth / targetRatio;
  cropWidth = Math.min(cropWidth, width);
  cropHeight = Math.min(cropHeight, height);

  let outputWidth = Math.round(cropWidth);
  let outputHeight = Math.round(cropHeight);
  const maxSize = SIZE_VALUES[options.maxSize];
  if (maxSize) {
    const scale = maxSize / Math.max(outputWidth, outputHeight);
    outputWidth = Math.max(1, Math.round(outputWidth * scale));
    outputHeight = Math.max(1, Math.round(outputHeight * scale));
  }

  const output = document.createElement("canvas");
  output.width = outputWidth;
  output.height = outputHeight;
  const outputContext = output.getContext("2d");
  if (!outputContext) return output;

  outputContext.filter = `brightness(${options.brightness}%) contrast(${options.contrast}%) grayscale(${options.grayscale ? 1 : 0})`;
  outputContext.drawImage(
    rotated,
    (width - cropWidth) / 2,
    (height - cropHeight) / 2,
    cropWidth,
    cropHeight,
    0,
    0,
    outputWidth,
    outputHeight,
  );
  return output;
}

export default function ImageEditorModal({
  file,
  previewGrayscale = false,
  onCancel,
  onApply,
}: {
  file: File;
  previewGrayscale?: boolean;
  onCancel: () => void;
  onApply: (file: File) => void;
}) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [preview, setPreview] = useState("");
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [ratio, setRatio] = useState<RatioId>("free");
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [grayscale, setGrayscale] = useState(false);
  const [maxSize, setMaxSize] = useState<SizeId>("original");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const nextImage = new Image();
    nextImage.onload = () => setImage(nextImage);
    nextImage.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!image) return;
    const canvas = buildEditedCanvas(image, {
      rotation,
      flipH,
      flipV,
      zoom,
      ratio,
      brightness,
      contrast,
      grayscale,
      maxSize: "original",
    });
    setPreview(canvas.toDataURL("image/jpeg", 0.86));
  }, [image, rotation, flipH, flipV, zoom, ratio, brightness, contrast, grayscale]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  function reset() {
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setZoom(1);
    setRatio("free");
    setBrightness(100);
    setContrast(100);
    setGrayscale(false);
    setMaxSize("original");
  }

  async function apply() {
    if (!image || saving) return;
    setSaving(true);
    try {
      const canvas = buildEditedCanvas(image, {
        rotation,
        flipH,
        flipV,
        zoom,
        ratio,
        brightness,
        contrast,
        grayscale,
        maxSize,
      });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (!blob) throw new Error("Could not save this photo.");
      const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
      onApply(new File([blob], name, { type: "image/jpeg", lastModified: Date.now() }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="editor-overlay" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div className="editor-modal" role="dialog" aria-modal="true" aria-label="Edit photo">
        <div className="editor-head">
          <div>
            <h2 className="card-title">Edit photo</h2>
            <p className="card-sub">{file.name}</p>
          </div>
          <button type="button" className="editor-close" aria-label="Close editor" onClick={onCancel}>
            <X size={18} />
          </button>
        </div>

        <div className="editor-body">
          <div className="editor-preview">
            {preview ? (
              <img src={preview} alt="Edited preview" className={previewGrayscale ? "preview-bw" : undefined} />
            ) : (
              <div className="empty">Loading photo…</div>
            )}
          </div>

          <div className="editor-controls">
            <div className="editor-group">
              <span className="editor-label">Rotate and flip</span>
              <div className="editor-button-row">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRotation((value) => (value + 270) % 360)}>
                  <RotateCcw size={15} /> Left
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRotation((value) => (value + 90) % 360)}>
                  <RotateCw size={15} /> Right
                </button>
                <button type="button" className="btn btn-secondary btn-sm" aria-pressed={flipH} onClick={() => setFlipH((value) => !value)}>
                  <FlipHorizontal size={15} /> Flip H
                </button>
                <button type="button" className="btn btn-secondary btn-sm" aria-pressed={flipV} onClick={() => setFlipV((value) => !value)}>
                  <FlipVertical size={15} /> Flip V
                </button>
              </div>
            </div>

            <div className="field">
              <label htmlFor="edit-ratio">Crop shape</label>
              <select id="edit-ratio" className="select" value={ratio} onChange={(event) => setRatio(event.target.value as RatioId)}>
                <option value="free">Original</option>
                <option value="square">Square · 1 : 1</option>
                <option value="landscape">Landscape · 4 : 3</option>
                <option value="portrait">Portrait · 3 : 4</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="edit-zoom">Zoom · {Math.round(zoom * 100)}%</label>
              <input id="edit-zoom" className="range" type="range" min="1" max="2" step="0.05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
            </div>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="edit-brightness">Brightness · {brightness}%</label>
                <input id="edit-brightness" className="range" type="range" min="50" max="150" step="5" value={brightness} onChange={(event) => setBrightness(Number(event.target.value))} />
              </div>
              <div className="field">
                <label htmlFor="edit-contrast">Contrast · {contrast}%</label>
                <input id="edit-contrast" className="range" type="range" min="50" max="150" step="5" value={contrast} onChange={(event) => setContrast(Number(event.target.value))} />
              </div>
            </div>

            <div className="field">
              <label htmlFor="edit-size">Output size</label>
              <select id="edit-size" className="select" value={maxSize} onChange={(event) => setMaxSize(event.target.value as SizeId)}>
                <option value="original">Original size</option>
                <option value="1200">Long side 1200 px</option>
                <option value="1600">Long side 1600 px</option>
                <option value="2000">Long side 2000 px</option>
              </select>
            </div>

            <label className="checkbox">
              <input type="checkbox" checked={grayscale} onChange={(event) => setGrayscale(event.target.checked)} />
              Convert to black and white
            </label>
          </div>
        </div>

        <div className="editor-footer">
          <button type="button" className="btn btn-ghost" onClick={reset}>
            <RotateCcw size={16} /> Reset
          </button>
          <div className="editor-footer-actions">
            <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={!image || saving} onClick={apply}>
              {saving ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
              {saving ? "Saving…" : "Apply changes"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
