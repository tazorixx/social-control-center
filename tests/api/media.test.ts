import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { GET as getMediaList, POST as uploadMediaRoute } from "@/app/api/media/route";
import { GET as getMediaItem, PATCH as updateMediaItem, DELETE as deleteMediaItem } from "@/app/api/media/[id]/route";
import { GET as serveMediaRoute } from "@/app/api/media/serve/[filename]/route";
import { LocalStorageAdapter, setStorageAdapter } from "@/lib/storage/adapter";
import { NextRequest } from "next/server";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

describe("Media REST API Endpoints", () => {
  let tempUploadsDir: string;

  beforeEach(() => {
    initDatabase(":memory:");
    tempUploadsDir = path.join(os.tmpdir(), `test_api_uploads_${Date.now()}_${Math.random().toString(36).substring(7)}`);
    fs.mkdirSync(tempUploadsDir, { recursive: true });
    setStorageAdapter(new LocalStorageAdapter(tempUploadsDir));
  });

  afterEach(() => {
    closeDatabase();
    setStorageAdapter(null);
    if (fs.existsSync(tempUploadsDir)) {
      try { fs.rmSync(tempUploadsDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });

  function createValidPngBlob(): Blob {
    const bytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);
    return new Blob([bytes], { type: "image/png" });
  }

  it("handles file upload via POST /api/media and lists assets via GET /api/media", async () => {
    const formData = new FormData();
    const blob = createValidPngBlob();
    formData.append("file", blob, "test_asset.png");
    formData.append("altText", "Uploaded via API");
    formData.append("tags", JSON.stringify(["api-test", "png"]));

    const uploadReq = new NextRequest("http://localhost:3000/api/media", {
      method: "POST",
      body: formData,
    });

    const uploadRes = await uploadMediaRoute(uploadReq);
    expect(uploadRes.status).toBe(201);
    const uploadData = await uploadRes.json();
    expect(uploadData.media.id).toBeDefined();
    expect(uploadData.media.file_name).toBe("test_asset.png");
    expect(uploadData.media.alt_text).toBe("Uploaded via API");

    // List media via GET /api/media
    const listReq = new NextRequest("http://localhost:3000/api/media");
    const listRes = await getMediaList(listReq);
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.media).toHaveLength(1);
    expect(listData.media[0].id).toBe(uploadData.media.id);

    // Fetch individual media item
    const itemReq = new NextRequest(`http://localhost:3000/api/media/${uploadData.media.id}`);
    const itemRes = await getMediaItem(itemReq, { params: Promise.resolve({ id: uploadData.media.id }) });
    expect(itemRes.status).toBe(200);
    const itemData = await itemRes.json();
    expect(itemData.media.id).toBe(uploadData.media.id);
    expect(itemData.usage.usageCount).toBe(0);

    // Update metadata via PATCH
    const patchReq = new NextRequest(`http://localhost:3000/api/media/${uploadData.media.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ altText: "Updated Alt Text", tags: ["updated"] }),
    });
    const patchRes = await updateMediaItem(patchReq, { params: Promise.resolve({ id: uploadData.media.id }) });
    expect(patchRes.status).toBe(200);
    const patchData = await patchRes.json();
    expect(patchData.media.alt_text).toBe("Updated Alt Text");

    // Serve binary file via GET /api/media/serve/[filename]
    const filename = uploadData.media.storage_key;
    const serveReq = new NextRequest(`http://localhost:3000/api/media/serve/${filename}`);
    const serveRes = await serveMediaRoute(serveReq, { params: Promise.resolve({ filename }) });
    expect(serveRes.status).toBe(200);
    expect(serveRes.headers.get("Content-Type")).toBe("image/png");
    expect(serveRes.headers.get("Cache-Control")).toContain("immutable");

    // Delete media item
    const deleteReq = new NextRequest(`http://localhost:3000/api/media/${uploadData.media.id}`, {
      method: "DELETE",
    });
    const deleteRes = await deleteMediaItem(deleteReq, { params: Promise.resolve({ id: uploadData.media.id }) });
    expect(deleteRes.status).toBe(200);
  });
});
