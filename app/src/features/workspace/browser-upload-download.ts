import type { UploadDownloadOpening } from "./upload-download-target";
import { UPLOAD_LABELS } from "./upload-presentation";

/** Reserve the tab in the click stack; credentials stay in a POST body, never a URL. */
export function openUploadDownload(): UploadDownloadOpening {
  const tab = window.open("about:blank", "_blank");
  if (tab === null) return { status: "blocked" };
  tab.opener = null;
  const document = tab.document;
  document.title = "Preparing download";
  const heading = document.createElement("h1");
  heading.textContent = UPLOAD_LABELS.preparingDownload;
  const status = document.createElement("p");
  status.textContent = "Requesting access to the file. You can keep using the workspace.";
  document.body.replaceChildren(heading, status);
  // Navigation transfers ownership to the user; never submit into or close their replacement document.
  const ownsDocument = () => {
    try { return !tab.closed && tab.document === document; }
    catch (error) {
      if (error instanceof DOMException && error.name === "SecurityError") return false;
      throw error;
    }
  };
  return { status: "opened", target: {
    close: () => { if (ownsDocument()) tab.close(); },
    submit: grant => {
      if (!ownsDocument()) return "closed";
      const form = document.createElement("form");
      form.method = "POST";
      form.action = grant.attachmentUrl;
      form.target = "_self";
      form.enctype = "application/x-www-form-urlencoded";
      const credential = document.createElement("input");
      credential.type = "hidden";
      credential.name = "capability";
      credential.value = grant.capability;
      form.append(credential);
      document.body.append(form);
      document.title = "Download requested";
      heading.textContent = "Download requested";
      status.textContent = "Keep this tab open until the download appears in your browser’s downloads. You can then close this tab.";
      try { form.submit(); } finally { form.remove(); }
      return "submitted";
    }
  } };
}
