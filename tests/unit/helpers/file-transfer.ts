import { vi } from "vitest";

/** jsdom has no DataTransfer; real native FileList assignment is covered in browser proof. */
export function stubFileTransfer(): void {
  vi.stubGlobal("DataTransfer", class {
    files: File[] = [];
    items = { add: (file: File) => { this.files.push(file); } };
  });
}
