import { isUploadDescription } from "../../api/upload-metadata";

export function uploadDescriptionIssue(value: string): string | undefined {
  return isUploadDescription(value) ? undefined
    : "Upload description is invalid. Use at most 4096 characters, without NUL or incomplete Unicode characters.";
}
