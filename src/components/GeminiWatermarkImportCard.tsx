"use client";

import { useEffect, useRef, useState } from "react";
import {
  GEMINI_WATERMARK_TOOL_URLS,
  GeminiImportStatus,
  GeminiMediaKind,
  getGeminiImportStatusLabel,
  isSameOriginalFile,
  validateSelectedGeminiFile,
} from "@/lib/studio/gemini-watermark-import";

interface GeminiWatermarkImportCardProps {
  onSaved: (message: string) => void;
}

export function GeminiWatermarkImportCard({ onSaved }: GeminiWatermarkImportCardProps) {
  const [kind, setKind] = useState<GeminiMediaKind>("image");
  const [status, setStatus] = useState<GeminiImportStatus>("IDLE");
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [originalPreviewUrl, setOriginalPreviewUrl] = useState<string | null>(null);
  const [cleanedFile, setCleanedFile] = useState<File | null>(null);
  const [cleanedPreviewUrl, setCleanedPreviewUrl] = useState<string | null>(null);
  const [cleanedMeta, setCleanedMeta] = useState<{
    width?: number;
    height?: number;
    durationSeconds?: number;
  }>({});
  const [toolOpened, setToolOpened] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const originalInputRef = useRef<HTMLInputElement>(null);
  const cleanedInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (originalPreviewUrl) URL.revokeObjectURL(originalPreviewUrl);
    };
  }, [originalPreviewUrl]);

  useEffect(() => {
    return () => {
      if (cleanedPreviewUrl) URL.revokeObjectURL(cleanedPreviewUrl);
    };
  }, [cleanedPreviewUrl]);

  function resetAll(nextKind?: GeminiMediaKind) {
    if (originalPreviewUrl) URL.revokeObjectURL(originalPreviewUrl);
    if (cleanedPreviewUrl) URL.revokeObjectURL(cleanedPreviewUrl);
    if (nextKind) setKind(nextKind);
    setOriginalFile(null);
    setOriginalPreviewUrl(null);
    setCleanedFile(null);
    setCleanedPreviewUrl(null);
    setCleanedMeta({});
    setToolOpened(false);
    setPreviewError(null);
    setError(null);
    setStatus("IDLE");
    if (originalInputRef.current) originalInputRef.current.value = "";
    if (cleanedInputRef.current) cleanedInputRef.current.value = "";
  }

  function handleSelectOriginal(files: FileList | null, selectedKind: GeminiMediaKind) {
    if (!files || files.length === 0) {
      // User cancelled file dialog — preserve current state or show gentle notice if idle
      return;
    }
    const file = files[0];
    const check = validateSelectedGeminiFile(file, selectedKind);
    if (!check.ok) {
      setError(check.error);
      return;
    }

    if (originalPreviewUrl) URL.revokeObjectURL(originalPreviewUrl);
    if (cleanedPreviewUrl) URL.revokeObjectURL(cleanedPreviewUrl);

    setKind(selectedKind);
    setOriginalFile(file);
    setOriginalPreviewUrl(URL.createObjectURL(file));
    setCleanedFile(null);
    setCleanedPreviewUrl(null);
    setCleanedMeta({});
    setToolOpened(false);
    setPreviewError(null);
    setError(null);
    setStatus("ORIGINAL_SELECTED");
  }

  function handleOpenWatermarkRemover() {
    if (!originalFile) {
      setError("Please select the original Gemini file first.");
      return;
    }
    setError(null);
    setToolOpened(true);
    setStatus("REMOVAL_REQUIRED");
    const targetUrl = GEMINI_WATERMARK_TOOL_URLS[kind];
    window.open(targetUrl, "_blank", "noopener,noreferrer");
  }

  function handleSelectCleaned(files: FileList | null) {
    if (!files || files.length === 0) {
      // User cancelled file dialog
      return;
    }
    const file = files[0];
    const check = validateSelectedGeminiFile(file, kind);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    if (isSameOriginalFile(originalFile, file)) {
      setError(
        `You selected the original file ("${file.name}"). Please select the cleaned file downloaded from Gemini Watermark Remover.`
      );
      if (cleanedInputRef.current) cleanedInputRef.current.value = "";
      return;
    }

    if (cleanedPreviewUrl) URL.revokeObjectURL(cleanedPreviewUrl);
    setCleanedFile(file);
    setCleanedPreviewUrl(URL.createObjectURL(file));
    setCleanedMeta({});
    setPreviewError(null);
    setError(null);
    setStatus("CLEANED_SELECTED");
  }

  async function handleConfirmSave() {
    if (!cleanedFile) {
      setError("Missing cleaned file. Please select the cleaned file downloaded from the watermark remover.");
      return;
    }
    if (isSameOriginalFile(originalFile, cleanedFile)) {
      setError("Cannot save the original watermarked file. Please select the cleaned file instead.");
      return;
    }
    if (previewError) {
      setError("Cleaned media preview failed to load. Please select a valid cleaned file and retry.");
      return;
    }

    setStatus("SAVING");
    setError(null);

    try {
      const formData = new FormData();
      formData.append("file", cleanedFile);
      formData.append("tags", JSON.stringify(["gemini-cleaned", kind]));
      if (cleanedMeta.width) formData.append("width", String(cleanedMeta.width));
      if (cleanedMeta.height) formData.append("height", String(cleanedMeta.height));
      if (cleanedMeta.durationSeconds !== undefined) {
        formData.append("durationSeconds", String(cleanedMeta.durationSeconds));
      }

      const res = await fetch("/api/media", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save cleaned media to Media Library.");
      }

      setStatus("SAVED");
      onSaved(
        `✓ Cleaned Gemini ${kind} "${cleanedFile.name}" saved to Media Library (original file left untouched).`
      );
    } catch (err) {
      setStatus("CLEANED_SELECTED");
      setError(err instanceof Error ? err.message : "Upload/storage failed. Please retry.");
    }
  }

  const acceptAttr =
    kind === "image"
      ? "image/jpeg,image/png,image/webp,image/gif"
      : "video/mp4,video/quicktime";

  return (
    <div
      className="card"
      style={{
        marginTop: "18px",
        padding: "16px",
        border: "1px solid #cbd5e1",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          marginBottom: "10px",
        }}
      >
        <div>
          <div className="eyebrow">OPTIONAL PRE-IMPORT STEP · GEMINI WATERMARK REMOVAL</div>
          <h3 style={{ margin: "2px 0", fontSize: "15px", fontWeight: 700 }}>
            Clean Gemini Watermark Before Saving to Media Library
          </h3>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <span className="badge draft">{getGeminiImportStatusLabel(status)}</span>
          {status !== "IDLE" && (
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: "4px 10px", fontSize: "11px" }}
              onClick={() => resetAll()}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <p style={{ fontSize: "12px", color: "#64748b", margin: "0 0 12px" }}>
        Select a Gemini-generated image or video, remove its watermark in a new browser tab, then select the cleaned download to preview and store it. Your original file is never modified or overwritten.
      </p>

      {/* Two clearly identified entry options */}
      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "12px" }}>
        <button
          type="button"
          className={kind === "image" && originalFile ? "primary-button" : "btn-secondary"}
          onClick={() => {
            setKind("image");
            setError(null);
            setTimeout(() => originalInputRef.current?.click(), 0);
          }}
        >
          Import Gemini Image
        </button>
        <button
          type="button"
          className={kind === "video" && originalFile ? "primary-button" : "btn-secondary"}
          onClick={() => {
            setKind("video");
            setError(null);
            setTimeout(() => originalInputRef.current?.click(), 0);
          }}
        >
          Import Gemini Video
        </button>
      </div>

      <input
        ref={originalInputRef}
        type="file"
        accept={acceptAttr}
        style={{ display: "none" }}
        onChange={(e) => handleSelectOriginal(e.target.files, kind)}
      />
      <input
        ref={cleanedInputRef}
        type="file"
        accept={acceptAttr}
        style={{ display: "none" }}
        onChange={(e) => handleSelectCleaned(e.target.files)}
      />

      {error && (
        <div
          style={{
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            padding: "10px 12px",
            borderRadius: "8px",
            fontSize: "12px",
            marginBottom: "12px",
          }}
        >
          {error}
        </div>
      )}

      {originalFile && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: "12px",
            marginTop: "8px",
          }}
        >
          {/* Step 1-2: Original Preview & External Tool Launch */}
          <div
            style={{
              padding: "12px",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              background: "#f8fafc",
            }}
          >
            <div style={{ fontSize: "12px", fontWeight: 700, marginBottom: "6px" }}>
              1. Original Gemini {kind === "image" ? "Image" : "Video"} (Untouched)
            </div>
            <div style={{ fontSize: "11px", color: "#475569", marginBottom: "8px", wordBreak: "break-all" }}>
              {originalFile.name} · {(originalFile.size / 1024).toFixed(1)} KB
            </div>

            {originalPreviewUrl &&
              (kind === "image" ? (
                <img
                  src={originalPreviewUrl}
                  alt="Original Gemini preview"
                  style={{ maxWidth: "100%", maxHeight: "180px", borderRadius: "6px", objectFit: "contain" }}
                  onError={() => setPreviewError("Could not preview the selected original image.")}
                />
              ) : (
                <video
                  src={originalPreviewUrl}
                  controls
                  style={{ maxWidth: "100%", maxHeight: "180px", borderRadius: "6px" }}
                  onError={() => setPreviewError("Could not preview the selected original video.")}
                />
              ))}

            <div style={{ marginTop: "10px" }}>
              <button
                type="button"
                className="primary-button"
                onClick={handleOpenWatermarkRemover}
              >
                Remove Gemini Watermark ↗
              </button>
              <div style={{ fontSize: "11px", color: "#475569", marginTop: "6px", lineHeight: 1.4 }}>
                {kind === "image" ? (
                  <>
                    Opens <code>geminiwatermarkremover.io</code> in a new tab. Upload{" "}
                    <strong>{originalFile.name}</strong>, process it, download the cleaned image, then return here and select it in Step 2.
                  </>
                ) : (
                  <>
                    Opens <code>geminiwatermarkremover.io/video</code> in a new tab. Upload{" "}
                    <strong>{originalFile.name}</strong>, process it, download the cleaned video, then return here and select it in Step 2.
                  </>
                )}
              </div>
              {toolOpened && (
                <div style={{ fontSize: "11px", color: "#0f766e", marginTop: "4px", fontWeight: 600 }}>
                  ✓ Removal tool opened in a new tab. Waiting for you to select the cleaned download.
                </div>
              )}
            </div>
          </div>

          {/* Step 3-4: Cleaned File Selection, Preview & Save */}
          <div
            style={{
              padding: "12px",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              background: "#f8fafc",
            }}
          >
            <div style={{ fontSize: "12px", fontWeight: 700, marginBottom: "6px" }}>
              2. Cleaned {kind === "image" ? "Image" : "Video"} Preview &amp; Save
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => cleanedInputRef.current?.click()}
            >
              {cleanedFile
                ? `Change Cleaned ${kind === "image" ? "Image" : "Video"}`
                : `Select Cleaned ${kind === "image" ? "Image" : "Video"}`}
            </button>

            {cleanedFile && cleanedPreviewUrl && (
              <div style={{ marginTop: "10px" }}>
                <div style={{ fontSize: "11px", color: "#475569", marginBottom: "6px", wordBreak: "break-all" }}>
                  {cleanedFile.name} · {(cleanedFile.size / 1024).toFixed(1)} KB
                  {cleanedMeta.width && cleanedMeta.height
                    ? ` · ${cleanedMeta.width}×${cleanedMeta.height}`
                    : ""}
                  {cleanedMeta.durationSeconds
                    ? ` · ${cleanedMeta.durationSeconds.toFixed(1)}s`
                    : ""}
                </div>

                {kind === "image" ? (
                  <img
                    src={cleanedPreviewUrl}
                    alt="Cleaned Gemini preview"
                    style={{ maxWidth: "100%", maxHeight: "180px", borderRadius: "6px", objectFit: "contain" }}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      setPreviewError(null);
                      setCleanedMeta({ width: img.naturalWidth, height: img.naturalHeight });
                    }}
                    onError={() => setPreviewError("Cleaned image preview failed to load.")}
                  />
                ) : (
                  <video
                    src={cleanedPreviewUrl}
                    controls
                    style={{ maxWidth: "100%", maxHeight: "180px", borderRadius: "6px" }}
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      setPreviewError(null);
                      setCleanedMeta({
                        width: v.videoWidth,
                        height: v.videoHeight,
                        durationSeconds: Number.isFinite(v.duration) ? Number(v.duration.toFixed(2)) : undefined,
                      });
                    }}
                    onError={() => setPreviewError("Cleaned video preview failed to load.")}
                  />
                )}

                {previewError && (
                  <div style={{ fontSize: "11px", color: "#dc2626", marginTop: "6px" }}>
                    {previewError}
                  </div>
                )}

                <div style={{ display: "flex", gap: "8px", marginTop: "10px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={status === "SAVING" || status === "SAVED" || Boolean(previewError)}
                    onClick={() => void handleConfirmSave()}
                  >
                    {status === "SAVING"
                      ? "Saving…"
                      : status === "SAVED"
                      ? "Saved to Media Library ✓"
                      : "Confirm & Save to Media Library"}
                  </button>
                  {status === "SAVED" && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => resetAll(kind)}
                    >
                      Import Another
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
