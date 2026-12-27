import { useCallback, useEffect, useRef, useState } from "react";
import type { ExportFormat } from "../../../preload/api";
import {
  pixelLabel,
  type ExportOptions,
  type ExportSettings,
} from "../../export/export-options";
import type { ExportStatus } from "../../hooks/useFigureExport";
import { PDF_DPI, PIXEL_DPI } from "../../model/export-size";
import { gigabytesRoundedUp } from "../../model/file-size";
import { useEscape } from "../../hooks/useEscape";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";
import { isMenuKey } from "../ContextMenu/menu-keys";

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
  const [expanded, setExpanded] = useState<ExportFormat | null>(null);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const documentActive = useDocumentActive();
  const close = useCallback((): void => {
    setOpen(false);
    setExpanded(null);
  }, []);

  const { limited } = options;
  const pxLabel = pixelLabel(limited);
  // PDF pages are sized to physical dimensions at PDF_DPI — the researcher's
  // real question is "how big on the page", answered in cm.
  const cmW = ((limited.width / PDF_DPI) * CM_PER_INCH).toFixed(1);
  const cmH = ((limited.height / PDF_DPI) * CM_PER_INCH).toFixed(1);
  const pdfLabel = `${cmW} × ${cmH} cm`;

  const exporting = status.kind === "exporting";

  useEscape(open, close);
  useEffect(() => {
    if (!open || !documentActive) return;
    function onDoc(e: PointerEvent): void {
      if (wrapRef.current === null) return;
      if (!wrapRef.current.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent): void {
      if (isMenuKey(e)) close();
    }
    // In the capture phase, or a press whose propagation is stopped leaves the
    // menu open.
    document.addEventListener("pointerdown", onDoc, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDoc, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, documentActive, close]);

  // Close the menu after a run is dispatched so the toast (success/error) is
  // the single feedback surface.
  function start(format: ExportFormat): void {
    void onExport(format);
    close();
  }

  const item = {
    expanded,
    onToggle: (format: ExportFormat) =>
      setExpanded((now) => (now === format ? null : format)),
  };
  const depthChoice = (
    <Choice
      label="Depth"
      name="depth"
      value={options.depth}
      onChange={(depth) => onSettingsChange({ ...settings, depth })}
      choices={[
        { value: 8, label: "8-bit" },
        { value: 16, label: "16-bit", disabled: !options.can16Bit },
      ]}
    />
  );

  return (
    <span ref={wrapRef} data-testid="export-menu" className="export-menu">
      {exporting ? (
        <ExportProgress {...status} />
      ) : (
        <button
          type="button"
          className="btn btn-primary"
          data-testid="export-menu-toggle"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={open}
        >
          Export ▾
        </button>
      )}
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
          <MenuItem format="png" label="PNG ▾" meta={pxLabel} {...item} />
          {expanded === "png" && (
            <div className="menu-section">
              {depthChoice}
              <StartButton label="PNG" onClick={() => start("png")} />
            </div>
          )}
          <MenuItem format="jpeg" label="JPEG ▾" meta={pxLabel} {...item} />
          {expanded === "jpeg" && (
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
              <StartButton label="JPEG" onClick={() => start("jpeg")} />
            </div>
          )}
          <MenuItem
            format="tiff"
            label="TIFF ▾"
            meta={`${pixelLabel(options.tiff)} · ${PIXEL_DPI} dpi`}
            {...item}
          />
          {expanded === "tiff" && (
            <div className="menu-section">
              {depthChoice}
              {options.isLimited && (
                <TiffSizeChoice
                  options={options}
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />
              )}
              <StartButton label="TIFF" onClick={() => start("tiff")} />
            </div>
          )}
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            data-testid="export-pdf-btn"
            onClick={() => start("pdf")}
          >
            PDF…
            <span className="export-meta">{pdfLabel}</span>
          </button>
        </div>
      )}
    </span>
  );
}

function MenuItem({
  format,
  label,
  meta,
  expanded,
  onToggle,
}: {
  format: ExportFormat;
  label: string;
  meta: string;
  expanded: ExportFormat | null;
  onToggle: (format: ExportFormat) => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="menu-item"
      role="menuitem"
      data-testid={`export-${format}-btn`}
      onClick={() => onToggle(format)}
      aria-expanded={expanded === format}
    >
      {label}
      <span className="export-meta">{meta}</span>
    </button>
  );
}

function StartButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="btn btn-primary"
      data-testid={`export-${label.toLowerCase()}-confirm`}
      onClick={onClick}
    >
      Export {label}…
    </button>
  );
}

function TiffSizeChoice({
  options,
  settings,
  onSettingsChange,
}: Pick<Props, "options" | "settings" | "onSettingsChange">): JSX.Element {
  const { full, limited, fullTiffBytes, canFullTiff } = options;
  return (
    <Choice
      label="Size"
      name="size"
      value={options.tiff === full}
      onChange={(fullTiff) => onSettingsChange({ ...settings, fullTiff })}
      choices={[
        { value: false, label: pixelLabel(limited) },
        {
          value: true,
          label: "Full resolution",
          meta: canFullTiff
            ? `${pixelLabel(full)}, about ${(fullTiffBytes / 1e9).toFixed(1)} GB`
            : `Full resolution would be ${gigabytesRoundedUp(fullTiffBytes)} GB. The limit is 4 GB.`,
          disabled: !canFullTiff,
        },
      ]}
    />
  );
}

function Choice<T extends number | boolean>({
  label,
  name,
  value,
  onChange,
  choices,
}: {
  label: string;
  name: string;
  value: T;
  onChange: (value: T) => void;
  choices: { value: T; label: string; meta?: string; disabled?: boolean }[];
}): JSX.Element {
  return (
    <fieldset className="field export-choice">
      <legend className="field-label">{label}</legend>
      {choices.map((choice) => (
        <label key={choice.label} className="field-row">
          <input
            type="radio"
            name={`export-${name}`}
            checked={choice.value === value}
            disabled={choice.disabled}
            onChange={() => onChange(choice.value)}
          />
          <span>
            {choice.label}
            {choice.meta !== undefined && (
              <span className="export-meta">{choice.meta}</span>
            )}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function ExportProgress({
  format,
  share,
}: ExportStatus & { kind: "exporting" }): JSX.Element {
  const name = `Exporting ${format}`;
  return (
    <span className="export-progress" data-testid="export-progress">
      <span className="export-progress-name">{name}</span>…
      {share !== null && ` ${Math.floor(share * 100)}%`}
    </span>
  );
}
