import type {
  ImageHeader,
  PreviewDto,
  WorkingCopyDto,
} from "../../preload/api";
import type { ImageMime } from "../mime";
import type { ImageRefusedError } from "./refused";

/** What the helper process can be asked for, and what each question gives. */
export interface HelperResults {
  probe: ImageHeader;
  copy: WorkingCopyDto;
  preview: PreviewDto;
}

export type HelperQuestion = { filePath: string; mime: ImageMime } & (
  | { kind: "probe" | "copy" }
  | { kind: "preview"; maxPx: number }
);

export type HelperRequest = HelperQuestion & {
  /** Comes back in the answer, so that one for an older request is noticed. */
  id: number;
};

/** Plain data, because an error loses its class and fields in `postMessage`. */
export type HelperResponse =
  | { id: number; ok: true; result: HelperResults[keyof HelperResults] }
  | {
      id: number;
      ok: false;
      code: ImageRefusedError["code"];
      reason: string;
    };

/** The reason when the reader itself failed, whatever the file was. */
export const READER_STOPPED = "the image reader stopped unexpectedly";
