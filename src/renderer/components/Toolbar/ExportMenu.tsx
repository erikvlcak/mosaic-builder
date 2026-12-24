import { useEffect, useRef, useState } from "react";
import type { ExportFormat } from "../../../preload/api";
import {
  pixelLabel,
  type ExportOptions,
  type ExportSettings,
} from "../../export/export-options";
import type { ExportStatus } from "../../hooks/useFigureExport";
import { PDF_DPI, TIFF_DPI } from "../../model/export-size";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";

interface Props {
  options: ExportOptions;
  status: ExportStatus;
  settings: ExportSettings;
  onSettingsChange: (settings: ExportSettings) => void;
  onExport: (format: ExportFormat) => void | Promise<void>;
  onCancel: () => void;
}

const CM_PER_INCH = 2.54;

export function ExportMenu({
  options,
  status,
  settings,
  onSettingsChange,
  onExport,
  onCancel,
}: Props): JSX.Element {
  const [open, setOpen] = useState(false);
  const [jpegOpen, setJpegOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const documentActive = useDocumentActive();

  const { limited } = options;
  const pxLabel = pixelLabel(limited);
  // PDF pages are sized to physical dimensions at PDF_DPI — the researcher's
  // real question is "how big on the page", answered in cm.
  const cmW = ((limited.width / PDF_DPI) * CM_PER_INCH).toFixed(1);
  const cmH = ((limited.height / PDF_DPI) * CM_PER_INCH).toFixed(1);
  const pdfLabel = `${cmW} × ${cmH} cm`;

  const exporting = status.kind === "exporting";

  useEffect(() => {
    if (!open || !documentActive) return;
    function onDoc(e: PointerEvent): void {
      if (wrapRef.current === null) return;
      if (!wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setJpegOpen(false);
      }
    }
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") {
        setOpen(false);
        setJpegOpen(false);
      }
    }
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, documentActive]);

  // Close the menu after a run is dispatched so the toast (success/error) is
  // the single feedback surface.
  function start(format: ExportFormat): void {
    void onExport(format);
    setOpen(false);
    setJpegOpen(false);
  }

  return (
    <span
      ref={wrapRef}
      data-testid="export-menu"
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
      }}
    >
      <button
        type="button"
        className="btn btn-primary"
        data-testid="export-menu-toggle"
        onClick={() => setOpen((v) => !v)}
        disabled={exporting}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {exporting ? exportingLabel(status) : "Export ▾"}
      </button>
      {exporting && status.share !== null && (
        <button
          type="button"
          className="btn"
          data-testid="export-cancel"
          onClick={onCancel}
        >
          Cancel
        </button>
      )}
      {open && (
        <div
          className="menu"
          role="menu"
          style={{
            top: "calc(100% + 4px)",
            right: 0,
            maxHeight: "calc(100vh - 80px)",
            overflowY: "auto",
          }}
        >
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            data-testid="export-png-btn"
            onClick={() => start("png")}
            disabled={exporting}
          >
            PNG
            <span className="export-meta">{pxLabel} · keeps transparency</span>
          </button>
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            data-testid="export-jpeg-btn"
            onClick={() => setJpegOpen((v) => !v)}
            disabled={exporting}
            aria-expanded={jpegOpen}
          >
            JPEG…
            <span className="export-meta">{pxLabel}</span>
          </button>
          {jpegOpen && (
            <div className="menu-section">
              <label className="field" style={{ gap: 4 }}>
                <span className="field-label">
                  Quality: {settings.jpegQuality.toFixed(2)}
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={1}
                  step={0.01}
                  value={settings.jpegQuality}
                  onChange={(e) =>
                    onSettingsChange({
                      ...settings,
                      jpegQuality: Number(e.target.value),
                    })
                  }
                  data-testid="export-jpeg-quality"
                  style={{ accentColor: "var(--c-accent)" }}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                data-testid="export-jpeg-confirm"
                onClick={() => start("jpeg")}
                disabled={exporting}
              >
                Export JPEG
              </button>
            </div>
          )}
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            data-testid="export-tiff-btn"
            onClick={() => start("tiff")}
            disabled={exporting}
          >
            TIFF
            <span className="export-meta">
              {pxLabel} · {TIFF_DPI} dpi
            </span>
          </button>
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            data-testid="export-pdf-btn"
            onClick={() => start("pdf")}
            disabled={exporting}
          >
            PDF
            <span className="export-meta">{pdfLabel}</span>
          </button>
        </div>
      )}
    </span>
  );
}

function exportingLabel({
  format,
  share,
}: ExportStatus & { kind: "exporting" }): string {
  const percent = share === null ? "" : ` ${Math.floor(share * 100)}%`;
  return `Exporting ${format}…${percent}`;
}
