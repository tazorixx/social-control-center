import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export interface SaveFileResult {
  storageKey: string;
  filePath: string;
  url: string;
  fileSizeBytes: number;
  sha256Hash: string;
  mimeType: string;
}

export interface StorageAdapter {
  saveFile(buffer: Buffer, originalFilename: string, declaredMimeType: string): Promise<SaveFileResult>;
  deleteFile(storageKey: string): Promise<boolean>;
  getFilePath(storageKey: string): string | null;
  getUrl(storageKey: string): string;
}

export const ALLOWED_MIME_TYPES = new Map<string, { ext: string; type: "image" | "video"; maxBytes: number }>([
  ["image/jpeg", { ext: ".jpg", type: "image", maxBytes: 15 * 1024 * 1024 }], // 15MB
  ["image/png", { ext: ".png", type: "image", maxBytes: 15 * 1024 * 1024 }],  // 15MB
  ["image/webp", { ext: ".webp", type: "image", maxBytes: 15 * 1024 * 1024 }], // 15MB
  ["image/gif", { ext: ".gif", type: "image", maxBytes: 15 * 1024 * 1024 }],  // 15MB
  ["video/mp4", { ext: ".mp4", type: "video", maxBytes: 100 * 1024 * 1024 }], // 100MB
  ["video/quicktime", { ext: ".mov", type: "video", maxBytes: 100 * 1024 * 1024 }], // 100MB
  ["image/svg+xml", { ext: ".svg", type: "image", maxBytes: 5 * 1024 * 1024 }], // 5MB sanitized SVG
]);

export function sanitizeSvgBuffer(buffer: Buffer): Buffer {
  const raw = buffer.toString("utf8");
  if (!/<svg[\s>]/i.test(raw)) {
    throw new Error("Invalid SVG file: missing <svg> root element.");
  }
  const cleaned = raw
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");
  return Buffer.from(cleaned, "utf8");
}

export class LocalStorageAdapter implements StorageAdapter {
  private baseDir: string;

  constructor(customBaseDir?: string) {
    this.baseDir = customBaseDir ?? path.resolve(process.cwd(), "data", "uploads");
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
  }

  async saveFile(buffer: Buffer, originalFilename: string, declaredMimeType: string): Promise<SaveFileResult> {
    const mimeConfig = ALLOWED_MIME_TYPES.get(declaredMimeType.toLowerCase());
    if (!mimeConfig) {
      throw new Error(`Unsupported MIME type "${declaredMimeType}". Allowed types: JPEG, PNG, WebP, GIF, MP4, MOV.`);
    }

    if (buffer.length > mimeConfig.maxBytes) {
      const maxMb = (mimeConfig.maxBytes / (1024 * 1024)).toFixed(0);
      throw new Error(`File size ${(buffer.length / (1024 * 1024)).toFixed(2)} MB exceeds maximum allowed ${maxMb} MB for ${mimeConfig.type}.`);
    }

    // Magic number verification & SVG sanitization for security
    let finalBuffer = buffer;
    if (declaredMimeType.toLowerCase() === "image/svg+xml") {
      finalBuffer = sanitizeSvgBuffer(buffer);
    } else {
      this.verifyMagicBytes(buffer, declaredMimeType);
    }

    // Compute SHA-256 hash of final buffer
    const sha256 = crypto.createHash("sha256").update(finalBuffer).digest("hex");

    // Secure randomized filename preventing collisions and path traversal
    const safeBaseName = path.basename(originalFilename).replace(/[^a-zA-Z0-9._-]/g, "_");
    const uniqueId = crypto.randomUUID();
    const storageKey = `${uniqueId}_${safeBaseName}`;
    const targetPath = path.join(this.baseDir, storageKey);

    // Strict path traversal containment check
    const resolvedTarget = path.resolve(targetPath);
    if (!resolvedTarget.startsWith(path.resolve(this.baseDir))) {
      throw new Error("Path traversal security violation detected.");
    }

    // Write file to disk
    await fs.promises.writeFile(resolvedTarget, finalBuffer);

    return {
      storageKey,
      filePath: resolvedTarget,
      url: `/api/media/serve/${encodeURIComponent(storageKey)}`,
      fileSizeBytes: finalBuffer.length,
      sha256Hash: sha256,
      mimeType: declaredMimeType,
    };
  }

  async deleteFile(storageKey: string): Promise<boolean> {
    const safeKey = path.basename(storageKey);
    const targetPath = path.join(this.baseDir, safeKey);
    const resolvedTarget = path.resolve(targetPath);

    if (!resolvedTarget.startsWith(path.resolve(this.baseDir))) {
      throw new Error("Invalid storage key path.");
    }

    if (fs.existsSync(resolvedTarget)) {
      await fs.promises.unlink(resolvedTarget);
      return true;
    }
    return false;
  }

  getFilePath(storageKey: string): string | null {
    const safeKey = path.basename(storageKey);
    const targetPath = path.join(this.baseDir, safeKey);
    const resolvedTarget = path.resolve(targetPath);

    if (!resolvedTarget.startsWith(path.resolve(this.baseDir))) {
      return null;
    }
    if (fs.existsSync(resolvedTarget)) {
      return resolvedTarget;
    }
    return null;
  }

  getUrl(storageKey: string): string {
    return `/api/media/serve/${encodeURIComponent(path.basename(storageKey))}`;
  }

  private verifyMagicBytes(buffer: Buffer, mime: string) {
    if (buffer.length < 8) {
      throw new Error("File payload too small to verify signature.");
    }

    // Check headers
    if (mime === "image/jpeg") {
      if (buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
        throw new Error("Invalid JPEG file signature.");
      }
    } else if (mime === "image/png") {
      if (
        buffer[0] !== 0x89 ||
        buffer[1] !== 0x4e || // N in PNG (0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
        buffer[2] !== 0x47 ||
        buffer[3] !== 0x0d
      ) {
        // More standard byte check
        if (!(buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47)) {
          throw new Error("Invalid PNG file signature.");
        }
      }
    } else if (mime === "image/gif") {
      const header = buffer.subarray(0, 6).toString("ascii");
      if (header !== "GIF87a" && header !== "GIF89a") {
        throw new Error("Invalid GIF file signature.");
      }
    } else if (mime === "image/webp") {
      const riff = buffer.subarray(0, 4).toString("ascii");
      const webp = buffer.subarray(8, 12).toString("ascii");
      if (riff !== "RIFF" || webp !== "WEBP") {
        throw new Error("Invalid WebP file signature.");
      }
    } else if (mime === "video/mp4" || mime === "video/quicktime") {
      const boxType = buffer.subarray(4, 8).toString("ascii");
      if (boxType !== "ftyp" && boxType !== "moov") {
        throw new Error("Invalid MP4/MOV container signature.");
      }
    }
  }
}

let defaultStorageAdapter: StorageAdapter | null = null;

export function getStorageAdapter(): StorageAdapter {
  if (!defaultStorageAdapter) {
    defaultStorageAdapter = new LocalStorageAdapter();
  }
  return defaultStorageAdapter;
}

export function setStorageAdapter(adapter: StorageAdapter | null): void {
  defaultStorageAdapter = adapter;
}
