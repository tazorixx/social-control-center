"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GeminiWatermarkImportCard } from "@/components/GeminiWatermarkImportCard";

interface MediaItem {
  id: string;
  file_name: string;
  file_path: string;
  storage_key?: string | null;
  mime_type: string;
  file_size_bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  tags: string;
  usage_count: number;
  is_brand_asset?: number;
  deleted_at?: string | null;
  created_at: string;
  url: string;
}

interface StorageStats {
  activeCount: number;
  trashCount: number;
  totalBytes: number;
  imageCount: number;
  videoCount: number;
  brandAssetCount: number;
}

type CategoryFilter =
  | "all"
  | "image"
  | "video"
  | "clips"
  | "references"
  | "generated"
  | "brand"
  | "unused"
  | "trash";

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let val = bytes;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function MediaLibraryView({ onHealthRefresh }: { onHealthRefresh?: () => void }) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [sort, setSort] = useState<"newest" | "oldest" | "largest" | "name">("newest");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [previewItem, setPreviewItem] = useState<MediaItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadMedia = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ category, sort });
      if (search.trim()) qs.set("search", search.trim());
      const res = await fetch(`/api/media?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok) {
        setItems(data.media || []);
        setStats(data.storageStats || null);
      }
    } finally {
      setLoading(false);
    }
  }, [category, sort, search]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  async function handleUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setNotice("");
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const form = new FormData();
      form.append("file", file);
      form.append("tags", JSON.stringify([file.type.startsWith("image/") ? "image" : "video"]));
      try {
        const res = await fetch("/api/media", { method: "POST", body: form });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Upload failed");
        setNotice(`✓ Uploaded "${file.name}".`);
      } catch (err) {
        setNotice(err instanceof Error ? `Error: ${err.message}` : "Upload failed.");
        break;
      }
    }
    setUploading(false);
    void loadMedia();
    onHealthRefresh?.();
  }

  async function handleMoveToTrash(item: MediaItem) {
    const usageRes = await fetch(`/api/media/${item.id}`);
    const usageData = await usageRes.json().catch(() => null);
    const deps = usageData?.usage?.usageCount ?? item.usage_count;
    if (deps > 0) {
      if (!confirm(`"${item.file_name}" is referenced by ${deps} post(s)/item(s). Move to Trash safely (you can restore it anytime)?`)) {
        return;
      }
    }
    const res = await fetch(`/api/media/${item.id}?mode=trash`, { method: "DELETE" });
    const data = await res.json();
    if (res.ok) {
      setNotice(`✓ "${item.file_name}" moved to Trash.${data.warning ? ` ${data.warning}` : ""}`);
      void loadMedia();
      onHealthRefresh?.();
    } else {
      setNotice(`Error: ${data.error || "Failed to move to Trash."}`);
    }
  }

  async function handleRestore(item: MediaItem) {
    const res = await fetch(`/api/media/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore" }),
    });
    if (res.ok) {
      setNotice(`✓ Restored "${item.file_name}".`);
      void loadMedia();
      onHealthRefresh?.();
    }
  }

  async function handlePermanentDelete(item: MediaItem) {
    if (!confirm(`Permanently delete "${item.file_name}" from disk and database? This cannot be undone.`)) return;
    const res = await fetch(`/api/media/${item.id}`, { method: "DELETE" });
    const data = await res.json();
    if (res.ok) {
      setNotice(`✓ Permanently deleted "${item.file_name}".`);
      void loadMedia();
      onHealthRefresh?.();
    } else {
      setNotice(`Error: ${data.error || "Cannot permanently delete referenced asset."}`);
    }
  }

  async function handleBulk(action: "trash" | "restore" | "delete") {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (action === "delete" && !confirm(`Permanently delete ${ids.length} selected asset(s)? Referenced assets will be protected.`)) {
      return;
    }
    const res = await fetch("/api/media/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, action }),
    });
    const data = await res.json();
    setNotice(
      data.failed?.length
        ? `Updated ${data.succeeded?.length || 0} item(s); ${data.failed.length} skipped (${data.failed[0].error}).`
        : `✓ Bulk ${action} completed for ${data.succeeded?.length || 0} item(s).`
    );
    setSelectedIds(new Set());
    void loadMedia();
    onHealthRefresh?.();
  }

  async function handleSaveRename(id: string) {
    if (!renameText.trim()) return;
    const res = await fetch(`/api/media/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: renameText.trim() }),
    });
    if (res.ok) {
      setRenamingId(null);
      setNotice("✓ Asset renamed.");
      void loadMedia();
    }
  }

  const filterChips: Array<[CategoryFilter, string]> = [
    ["all", "All"],
    ["image", "Images"],
    ["video", "Videos"],
    ["clips", "Clips"],
    ["references", "References"],
    ["generated", "Generated"],
    ["brand", "Brand Assets"],
    ["unused", "Unused"],
    ["trash", `Trash (${stats?.trashCount ?? 0})`],
  ];

  return (
    <div style={{ display: "grid", gap: "18px" }}>
      {/* Storage Summary */}
      <div className="card" style={{ padding: "14px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div style={{ fontSize: "12px", display: "flex", gap: "16px", flexWrap: "wrap" }}>
          <span><strong>Active Assets:</strong> {stats?.activeCount ?? items.length}</span>
          <span><strong>Storage Used:</strong> {formatBytes(stats?.totalBytes ?? 0)}</span>
          <span><strong>Images:</strong> {stats?.imageCount ?? 0}</span>
          <span><strong>Videos:</strong> {stats?.videoCount ?? 0}</span>
          <span><strong>Brand Logos:</strong> {stats?.brandAssetCount ?? 0}</span>
        </div>
        <button type="button" className="btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
          {uploading ? "Uploading…" : "+ Upload Media"}
        </button>
      </div>

      {notice && <div className="post-notice">{notice}</div>}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        style={{ display: "none" }}
        accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml,video/mp4,video/quicktime"
        onChange={(e) => void handleUpload(e.target.files)}
      />

      {/* Drag & Drop Upload Zone */}
      <div
        className="dropzone-area"
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer.files) void handleUpload(e.dataTransfer.files);
        }}
      >
        <div style={{ fontSize: "30px", marginBottom: "6px" }}>📁</div>
        <h3 style={{ margin: "0 0 4px", fontSize: "14px", fontWeight: 700 }}>
          Drag and drop media files here, or browse
        </h3>
        <p style={{ fontSize: "11px", color: "#64748b", margin: 0 }}>
          Supports JPG, PNG, WebP, GIF, SVG (sanitized), MP4, and MOV.
        </p>
      </div>

      <GeminiWatermarkImportCard
        onSaved={(msg) => {
          setNotice(msg);
          void loadMedia();
          onHealthRefresh?.();
        }}
      />

      {/* Filter, Search, Sort & Bulk Bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {filterChips.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`btn-secondary ${category === key ? "active" : ""}`}
              style={{ padding: "5px 10px", fontSize: "11px" }}
              onClick={() => { setCategory(key); setSelectedIds(new Set()); }}
            >
              {label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="text"
            className="form-input"
            placeholder="Search by name or tag…"
            style={{ width: "200px", padding: "6px 10px" }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="filter-select" value={sort} onChange={(e) => setSort(e.target.value as any)}>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="largest">Largest</option>
            <option value="name">Name (A-Z)</option>
          </select>
        </div>
      </div>

      {selectedIds.size > 0 && (
        <div className="card" style={{ padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
          <span style={{ fontSize: "12px", fontWeight: 600 }}>{selectedIds.size} selected</span>
          <div style={{ display: "flex", gap: "8px" }}>
            {category === "trash" ? (
              <>
                <button type="button" className="btn-secondary" onClick={() => void handleBulk("restore")}>Restore Selected</button>
                <button type="button" className="btn-secondary" style={{ color: "var(--red)" }} onClick={() => void handleBulk("delete")}>Delete Permanently</button>
              </>
            ) : (
              <button type="button" className="btn-secondary" onClick={() => void handleBulk("trash")}>Move Selected to Trash</button>
            )}
            <button type="button" className="btn-secondary" onClick={() => setSelectedIds(new Set())}>Clear</button>
          </div>
        </div>
      )}

      {/* Media Grid */}
      <div className="media-grid">
        {loading ? (
          <div style={{ gridColumn: "1 / -1", textAlign: "center", padding: "36px", color: "var(--muted)" }}>Loading media…</div>
        ) : items.length === 0 ? (
          <div style={{ gridColumn: "1 / -1", textAlign: "center", padding: "36px", color: "var(--muted)" }}>
            {category === "trash" ? "Trash is empty." : "No media assets match this filter."}
          </div>
        ) : (
          items.map((item) => {
            const mediaUrl = item.url || (item.storage_key ? `/api/media/serve/${encodeURIComponent(item.storage_key)}` : `/api/media/serve/${encodeURIComponent(item.file_name)}`);
            const checked = selectedIds.has(item.id);
            return (
              <div key={item.id} className="media-card" style={{ border: checked ? "2px solid var(--accent)" : undefined }}>
                <div className="media-thumb-wrap" style={{ position: "relative" }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    aria-label={`Select ${item.file_name}`}
                    onChange={(e) => {
                      const next = new Set(selectedIds);
                      if (e.target.checked) next.add(item.id);
                      else next.delete(item.id);
                      setSelectedIds(next);
                    }}
                    style={{ position: "absolute", top: "8px", left: "8px", zIndex: 2 }}
                  />
                  {item.mime_type.startsWith("image/") ? (
                    <img
                      src={mediaUrl}
                      alt={item.file_name}
                      className="media-thumb"
                      onClick={() => setPreviewItem(item)}
                      style={{ cursor: "pointer" }}
                    />
                  ) : (
                    <video
                      src={mediaUrl}
                      muted
                      preload="metadata"
                      className="media-thumb"
                      onClick={() => setPreviewItem(item)}
                      style={{ cursor: "pointer", objectFit: "cover" }}
                    />
                  )}
                </div>
                <div className="media-info">
                  {renamingId === item.id ? (
                    <div style={{ display: "flex", gap: "4px", marginBottom: "4px" }}>
                      <input
                        className="form-input"
                        style={{ padding: "3px 6px", fontSize: "11px" }}
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                      />
                      <button type="button" className="btn-secondary" style={{ padding: "3px 6px", fontSize: "10px" }} onClick={() => void handleSaveRename(item.id)}>Save</button>
                    </div>
                  ) : (
                    <div className="media-title" title={item.file_name}>{item.file_name}</div>
                  )}
                  <div className="media-meta-row">
                    <span>{formatBytes(item.file_size_bytes)}</span>
                    {item.width && item.height && <span>{item.width}×{item.height}</span>}
                    {item.duration_seconds ? <span>{item.duration_seconds}s</span> : null}
                  </div>
                  <div className="media-meta-row" style={{ marginTop: "6px", flexWrap: "wrap", gap: "4px" }}>
                    <span className={`badge ${item.usage_count > 0 ? "scheduled" : "draft"}`}>
                      {item.usage_count} in use
                    </span>
                    <a className="btn-secondary" style={{ padding: "2px 6px", fontSize: "10px" }} href={mediaUrl} download={item.file_name} title="Download">⬇</a>
                    {category !== "trash" ? (
                      <>
                        <button type="button" className="btn-secondary" style={{ padding: "2px 6px", fontSize: "10px" }} onClick={() => { setRenamingId(item.id); setRenameText(item.file_name); }} title="Rename">✎</button>
                        <button type="button" className="btn-secondary" style={{ padding: "2px 6px", fontSize: "10px", color: "var(--red)" }} onClick={() => void handleMoveToTrash(item)} title="Move to Trash">🗑</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn-secondary" style={{ padding: "2px 6px", fontSize: "10px" }} onClick={() => void handleRestore(item)}>Restore</button>
                        <button type="button" className="btn-secondary" style={{ padding: "2px 6px", fontSize: "10px", color: "var(--red)" }} onClick={() => void handlePermanentDelete(item)}>Delete</button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Preview Modal */}
      {previewItem && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.7)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}
          onClick={() => setPreviewItem(null)}
        >
          <div className="card" style={{ maxWidth: "680px", width: "100%", padding: "18px" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <strong>{previewItem.file_name}</strong>
              <button type="button" className="btn-secondary" onClick={() => setPreviewItem(null)}>Close</button>
            </div>
            {previewItem.mime_type.startsWith("image/") ? (
              <img src={previewItem.url} alt={previewItem.file_name} style={{ maxWidth: "100%", maxHeight: "70vh", display: "block", margin: "0 auto" }} />
            ) : (
              <video src={previewItem.url} controls style={{ maxWidth: "100%", maxHeight: "70vh", display: "block", margin: "0 auto" }} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
