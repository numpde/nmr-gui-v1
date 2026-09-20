// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { openUploadDownload } from "../../../src/features/workspace/browser-upload-download";
import type { UploadDownloadGrant } from "../../../src/api/upload-download";

afterEach(() => vi.restoreAllMocks());
function fixture() {
  const document = window.document.implementation.createHTMLDocument();
  const tab = { document, closed: false, close: vi.fn(), opener: window };
  vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  const submit = vi.spyOn(window.HTMLFormElement.prototype, "submit").mockImplementation(() => {});
  return { tab, submit, document };
}
const grant = { attachmentUrl: "https://api.test/upload/v1/uploads/upload:sha256:abc/attachment", capability: "private-grant" } as UploadDownloadGrant;

it("isolates its opener and submits credentials only in a removable POST form", () => {
  const f = fixture();
  const opening = openUploadDownload();
  expect(opening.status).toBe("opened");
  if (opening.status !== "opened") throw new Error("Expected pending tab");
  expect(f.tab.opener).toBeNull();
  f.submit.mockImplementation(function(this: HTMLFormElement) {
    expect(this.method).toBe("post");
    expect(this.action).toBe(grant.attachmentUrl);
    expect(this.target).toBe("_self");
    expect(this.querySelector("input")?.value).toBe("private-grant");
  });
  expect(opening.target.submit(grant)).toBe("submitted");
  expect(f.submit).toHaveBeenCalledOnce();
  expect(f.document.body.innerHTML).not.toContain("private-grant");
  expect(f.document.body.textContent).toContain("Download requested");
});

it.each(["closed", "navigated", "cross-origin"])("relinquishes a %s tab before submission or cleanup", state => {
  const f = fixture();
  const opening = openUploadDownload();
  if (opening.status !== "opened") throw new Error("Expected pending tab");
  if (state === "closed") f.tab.closed = true;
  if (state === "navigated") f.tab.document = window.document.implementation.createHTMLDocument();
  if (state === "cross-origin") Object.defineProperty(f.tab, "document", { get() { throw new DOMException("Blocked", "SecurityError"); } });
  expect(opening.target.submit(grant)).toBe("closed");
  opening.target.close();
  expect(f.submit).not.toHaveBeenCalled();
  expect(f.tab.close).not.toHaveBeenCalled();
});

it("reports popup refusal without a partial target", () => {
  vi.spyOn(window, "open").mockReturnValue(null);
  expect(openUploadDownload()).toEqual({ status: "blocked" });
});
