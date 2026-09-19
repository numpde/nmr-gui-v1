import type { UploadDownloadDestination } from "../../api/upload-byte-download";

/** Browser permission outcomes; only the chosen destination can open a writable file. */
export type UploadDownloadFileChoice =
  | Readonly<{ status: "chosen"; destination: UploadDownloadDestination }>
  | Readonly<{ status: "cancelled" }>
  | Readonly<{ status: "unavailable"; message: string }>;
