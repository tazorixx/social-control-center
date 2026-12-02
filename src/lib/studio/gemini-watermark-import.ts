export type GeminiMediaKind = "image" | "video";

export type GeminiImportStatus =
  | "IDLE"
  | "ORIGINAL_SELECTED"
  | "REMOVAL_REQUIRED"
  | "CLEANED_SELECTED"
  | "SAVING"
  | "SAVED";

export const GEMINI_WATERMARK_TOOL_URLS: Record<GeminiMediaKind, string> = {
  image: "https://geminiwatermarkremover.io/",
  video: "https://geminiwatermarkremover.io/video",
};

export const ALLOWED_GEMINI_MIMES: Record<GeminiMediaKind, string[]> = {
  image: ["image/jpeg", "image/png", "image/webp", "image/gif"],
  video: ["video/mp4", "video/quicktime"],
};

export const MAX_GEMINI_FILE_BYTES: Record<GeminiMediaKind, number> = {
  image: 15 * 1024 * 1024,
  video: 100 * 1024 * 1024,
};

export interface FileLikeMetadata {
  name: string;
  size: number;
  type: string;
  lastModified?: number;
}

export function inferMimeFromFileName(fileName: string, kind: GeminiMediaKind): string {
  const lower = fileName.toLowerCase();
  if (kind === "image") {
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".gif")) return "image/gif";
  } else {
    if (lower.endsWith(".mp4")) return "video/mp4";
    if (lower.endsWith(".mov")) return "video/quicktime";
  }
  return "";
}

export function validateSelectedGeminiFile(
  file: FileLikeMetadata | null | undefined,
  kind: GeminiMediaKind
): { ok: true; mimeType: string } | { ok: false; error: string } {
  if (!file) {
    return { ok: false, error: "No file selected." };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: `Selected file "${file.name}" is empty or invalid (0 bytes).` };
  }
  const effectiveMime = (file.type || inferMimeFromFileName(file.name, kind)).toLowerCase();
  const allowed = ALLOWED_GEMINI_MIMES[kind];
  if (!allowed.includes(effectiveMime)) {
    const expected = kind === "image" ? "JPG, PNG, WebP, or GIF" : "MP4 or MOV";
    return {
      ok: false,
      error: `Unsupported ${kind} format "${file.type || file.name}". Please select ${expected}.`,
    };
  }
  const maxBytes = MAX_GEMINI_FILE_BYTES[kind];
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      error: `File "${file.name}" exceeds the ${maxMb} MB limit for ${kind} uploads.`,
    };
  }
  return { ok: true, mimeType: effectiveMime };
}

export function isSameOriginalFile(
  original: FileLikeMetadata | null | undefined,
  cleaned: FileLikeMetadata | null | undefined
): boolean {
  if (!original || !cleaned) return false;
  return (
    original.name === cleaned.name &&
    original.size === cleaned.size &&
    (original.lastModified === undefined ||
      cleaned.lastModified === undefined ||
      original.lastModified === cleaned.lastModified)
  );
}

export function getGeminiImportStatusLabel(status: GeminiImportStatus): string {
  switch (status) {
    case "ORIGINAL_SELECTED":
      return "Original Selected";
    case "REMOVAL_REQUIRED":
      return "Removal Required";
    case "CLEANED_SELECTED":
      return "Cleaned File Selected";
    case "SAVING":
      return "Saving to Media Library";
    case "SAVED":
      return "Saved to Media Library";
    default:
      return "Ready";
  }
}
