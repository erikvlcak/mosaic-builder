import { useState } from "react";
import type { OpenedImageDto } from "../../../preload/api";
import { basename } from "../../basename";
import { oneMessage, unusedNotices } from "../../image/picked-files";
import { messageOf } from "../../model/message-of";
import type { OriginalFile } from "../../model/original-file";
import { Dialog } from "./Dialog";

export interface MissingEntry {
  imageId: string;
  filename: string;
  attemptedPaths: string[];
  /** The server it is on, which the app has not asked. */
  server?: string;
}

interface Props {
  missing: MissingEntry[];
  /**
   * Comes with every pick, not when the window closes: a file that the row
   * shows is in the figure, whichever way the user leaves. Comes again for an
   * image whose pick is changed.
   */
  onLocated: (imageId: string, file: OriginalFile) => void;
  onClose: () => void;
}

export function RelinkModal({
  missing,
  onLocated,
  onClose,
}: Props): JSX.Element {
  const [located, setLocated] = useState<ReadonlyMap<string, OpenedImageDto>>(
    new Map(),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onLocate({ imageId, filename }: MissingEntry): Promise<void> {
    // Not a disabled button, which would lose the focus.
    if (busy !== null) return;
    setBusy(imageId);
    setError(null);
    try {
      const r = await window.api.openImages(filename);
      if (r.canceled) return;
      const refusal = r.refused[0];
      if (refusal !== undefined) {
        setError(refusal);
        return;
      }
      const file = r.files[0];
      if (file === undefined) {
        setError("No file selected.");
        return;
      }
      setLocated((prev) => new Map(prev).set(imageId, file));
      onLocated(imageId, file);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }

  const notices = unusedNotices([...located.values()]);

  return (
    <Dialog
      title="Locate missing images"
      name="relink"
      className="relink"
      onClose={onClose}
    >
      <p className="dialog-body">
        These images aren&rsquo;t where the project expects them. Click{" "}
        <strong>Locate…</strong> to choose the file. An image you don&rsquo;t
        locate stays missing, and the figure can&rsquo;t be exported until you
        locate it or remove it from its panel.
      </p>
      {missing.some(({ server }) => server !== undefined) && (
        <p className="dialog-body">
          Mosaic Builder doesn&rsquo;t connect to a server just because a
          project names it. If you know the server, locate one image on it, and
          the app finds the others there by itself.
        </p>
      )}
      <div className="relink-list">
        <table>
          <thead>
            <tr>
              <th>Image</th>
              <th>File</th>
              <th aria-label="Action" />
            </tr>
          </thead>
          <tbody>
            {missing.map((entry) => {
              const file = located.get(entry.imageId);
              return (
                <tr key={entry.imageId}>
                  <td title={entry.attemptedPaths[0]}>{entry.filename}</td>
                  {file === undefined ? (
                    <td className="relink-missing">
                      {entry.server === undefined
                        ? "Missing"
                        : `On server ${entry.server}`}
                    </td>
                  ) : (
                    <td className="relink-located" title={file.filePath}>
                      {basename(file.filePath)}
                    </td>
                  )}
                  <td>
                    <button
                      type="button"
                      className="btn"
                      aria-label={`${file === undefined ? "Locate" : "Change"} ${entry.filename}`}
                      onClick={() => {
                        void onLocate(entry);
                      }}
                      data-testid={`relink-locate-${entry.imageId}`}
                    >
                      {busy === entry.imageId
                        ? "Picking…"
                        : file === undefined
                          ? "Locate…"
                          : "Change…"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {notices.length > 0 && (
        <p role="status" className="relink-note">
          {oneMessage(notices)}
        </p>
      )}
      {error !== null && (
        <p role="alert" className="relink-note relink-missing">
          {error}
        </p>
      )}
      <div className="relink-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={onClose}
          data-testid="relink-done"
        >
          Done
        </button>
      </div>
    </Dialog>
  );
}
