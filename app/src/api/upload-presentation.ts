/** Presentation constraints come from the Upload API contract for both create and download. */
import { requirePublicStringSchemaContract } from "./public-contract-source";

const filename = requirePublicStringSchemaContract("UploadFilename");
const mediaType = requirePublicStringSchemaContract("UploadMediaType");
export const isUploadFilename = filename.matches;
export const isUploadMediaType = mediaType.matches;

export function uploadPresentationIssue(name: string, type: string): string | undefined {
  if (!isUploadFilename(name)) return `The prepared archive needs a filename of at most ${filename.maxLength} characters without path separators, control characters, or surrounding whitespace. Rename the source and select it again.`;
  if (!isUploadMediaType(type)) return "The prepared archive has no valid media type. Select the file or folder again to prepare a new archive.";
  return undefined;
}
