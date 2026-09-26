/** Presentation constraints come from the Upload API contract for both create and download. */
import { schema as uploadFilenameSchema } from "../generated/nmr-api/schema-UploadFilename";
import { validateUploadFilename } from "../generated/nmr-api/validator-validateUploadFilename.js";
import { validateUploadMediaType } from "../generated/nmr-api/validator-validateUploadMediaType.js";

export const isUploadFilename = validateUploadFilename;
export const isUploadMediaType = validateUploadMediaType;

export function uploadPresentationIssue(name: string, type: string): string | undefined {
  if (!isUploadFilename(name)) return `The prepared archive needs a filename of at most ${uploadFilenameSchema.maxLength} characters without path separators, control characters, or surrounding whitespace. Rename the source and select it again.`;
  if (!isUploadMediaType(type)) return "The prepared archive has no valid media type. Select the file or folder again to prepare a new archive.";
  return undefined;
}
