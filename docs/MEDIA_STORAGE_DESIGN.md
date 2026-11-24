# Media Storage & Asset Management Architecture

## Executive Summary
This document specifies the architecture, security guarantees, file validation pipelines, and cloud migration path for the Media Library within the Hermes Social Media Control Center.

---

## 1. Storage Architecture Overview

```
+-----------------------+       +-------------------------+       +------------------------+
| Client / Frontend UI  | ----> | POST /api/media         | ----> | LocalStorageAdapter    |
| (Dropzone / File Pick)|       | (Multipart Form Parser) |       | (data/uploads/)        |
+-----------------------+       +-------------------------+       +------------------------+
                                             |                                 |
                                             v                                 v
                                +-------------------------+       +------------------------+
                                | Magic Byte Verification |       | Safe Binary Serving    |
                                | & SHA-256 Deduplication |       | /api/media/serve/[fn]  |
                                +-------------------------+       +------------------------+
                                             |
                                             v
                                +-------------------------+
                                | SQLite "media_assets"   |
                                | Relational Metadata     |
                                +-------------------------+
```

---

## 2. Storage Adapter Interface (IStorageAdapter)

To maintain clean modularity and ensure cloud-readiness, media persistence is decoupled behind the `IStorageAdapter` interface in `src/lib/storage/adapter.ts`:

```typescript
export interface SaveFileResult {
  fileName: string;
  filePath: string;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
}

export interface IStorageAdapter {
  saveFile(buffer: Buffer, originalFileName: string, declaredMimeType: string): Promise<SaveFileResult>;
  getFile(storageKeyOrPath: string): Promise<Buffer | null>;
  deleteFile(storageKeyOrPath: string): Promise<boolean>;
  getPublicUrl(fileName: string): string;
}
```

---

## 3. Local Filesystem Implementation Details

- **Default Root**: `data/uploads/` resolved relative to project root.
- **Naming Convention**: `{type}_{timestamp}_{randomHex}.{ext}` (e.g. `image_1732468800_abcd1234.png`). This prevents filename collisions, obfuscates original filesystem paths, and prevents user-controlled filenames from entering the host filesystem.
- **Public URL**: `/api/media/serve/{fileName}`.
- **Response Headers**:
  - `Cache-Control: public, max-age=31536000, immutable`
  - Explicit `Content-Type` derived from verified MIME type.
  - `X-Content-Type-Options: nosniff`

---

## 4. Multi-Layer Security Architecture

### 4.1 Magic Byte & MIME Type Whitelist
MIME spoofing is strictly prevented. Before writing to disk, file buffers are inspected against binary signatures:

| Format | Magic Byte Signature | Max Size Limit |
|---|---|---|
| PNG | `89 50 4E 47 0D 0A 1A 0A` | 50 MB |
| JPEG / JPG | `FF D8 FF` | 50 MB |
| WebP | `52 49 46 46 ... 57 45 42 50` | 50 MB |
| GIF | `47 49 46 38 (7a / 9a)` | 50 MB |
| MP4 / MOV | `ftyp` at offset 4 | 512 MB |

### 4.2 Path Traversal Defense
Filename inputs to both storage and serving endpoints undergo rigorous containment verification:
```typescript
const safeBase = path.basename(filename);
const resolved = path.resolve(storageRoot, safeBase);
if (!resolved.startsWith(path.resolve(storageRoot))) {
  throw new Error("Access denied: path traversal attempt detected.");
}
```

### 4.3 Deduplication & Hash Integrity
Every file uploaded calculates a SHA-256 cryptographic digest. The digest is indexed in SQLite (`idx_media_assets_hash`), enabling instantaneous content deduplication, tamper detection, and integrity audits.

---

## 5. Usage Tracking & Deletion Safety

Media assets are relationally referenced by post variants (`post_variants.media_ids`). 
To prevent dangling media references in scheduled or published posts:
1. `MediaService.getMediaUsage(id)` inspects active post variants.
2. `DELETE /api/media/[id]` checks `usage_count`. If `usage_count > 0`, deletion is blocked with HTTP 409 Conflict.
3. Media cards in the UI visually render usage badges (`{count} in use`).

---

## 6. Cloud Migration Path (S3 / GCS / R2)

The system is architected for zero-downtime migration to cloud object storage:
- Implement `S3StorageAdapter` or `GCSStorageAdapter` satisfying `IStorageAdapter`.
- Store the cloud object key in `media_assets.storage_key`.
- Set `STORAGE_PROVIDER=s3` in environment variables.
- Serve via CDN (Cloudflare / CloudFront) using signed URLs or public distribution.
