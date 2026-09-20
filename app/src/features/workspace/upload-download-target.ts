import type { UploadDownloadGrant } from "../../api/upload-download";

/** A pending browser tab, owned by the GUI only until attachment handoff. */
export type UploadDownloadTarget = Readonly<{
  submit: (grant: UploadDownloadGrant) => "submitted" | "closed";
  close: () => void;
}>;
export type UploadDownloadOpening =
  | Readonly<{ status: "blocked" }>
  | Readonly<{ status: "opened"; target: UploadDownloadTarget }>;
