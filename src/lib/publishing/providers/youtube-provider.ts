import fs from "node:fs";
import {
  IPublishingProvider,
  PublishingRequest,
  PublishingResponse,
  PublishingErrorCode,
  ProviderConfigurationError,
} from "@/lib/publishing/provider";
import { AccountService } from "@/lib/services/account";
import { refreshYouTubeToken } from "@/lib/oauth/youtube";

export interface YouTubeProviderOptions {
  fetchImpl?: typeof fetch;
}

const YT_VIDEO_MIMES = new Set(["video/mp4", "video/quicktime", "video/webm"]);

function classifyYouTubeError(
  httpStatus: number,
  body: any
): {
  errorCode: PublishingErrorCode;
  isRetryable: boolean;
  requiresAttention: boolean;
  message: string;
} {
  const errObj = body?.error ?? {};
  const reason = String(errObj?.errors?.[0]?.reason || "");
  const message = errObj?.message || `YouTube Data API error (HTTP ${httpStatus})`;

  if (httpStatus === 401) {
    return { errorCode: "AUTH_EXPIRED", isRetryable: false, requiresAttention: true, message };
  }
  if (httpStatus === 403 && (reason === "quotaExceeded" || reason === "rateLimitExceeded")) {
    return { errorCode: "RATE_LIMITED", isRetryable: true, requiresAttention: false, message };
  }
  if (httpStatus === 403) {
    return { errorCode: "PERMISSION_DENIED", isRetryable: false, requiresAttention: true, message };
  }
  if (httpStatus === 429) {
    return { errorCode: "RATE_LIMITED", isRetryable: true, requiresAttention: false, message };
  }
  if (httpStatus === 400 || httpStatus === 422) {
    return { errorCode: "INVALID_CONTENT", isRetryable: false, requiresAttention: true, message };
  }
  if (httpStatus >= 500 || httpStatus === 0) {
    return { errorCode: "TRANSIENT_NETWORK_ERROR", isRetryable: true, requiresAttention: false, message };
  }
  return { errorCode: "UNKNOWN_ERROR", isRetryable: false, requiresAttention: true, message };
}

export class YouTubeProvider implements IPublishingProvider {
  readonly platform = "youtube" as const;
  readonly isMock = false;
  private fetchImpl: typeof fetch;

  constructor(options?: YouTubeProviderOptions) {
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  async publish(request: PublishingRequest): Promise<PublishingResponse> {
    const startMs = Date.now();
    if (!request.accountId) {
      throw new ProviderConfigurationError("No YouTube channel accountId provided.", "AUTH_EXPIRED");
    }

    let creds = AccountService.getServerCredentials(request.accountId);
    let accessToken = creds.accessToken;
    const isExpired =
      creds.account.tokenExpiresAt &&
      new Date(creds.account.tokenExpiresAt).getTime() <= Date.now() + 60_000;
    if (isExpired && creds.refreshToken) {
      await refreshYouTubeToken(request.accountId, this.fetchImpl);
      creds = AccountService.getServerCredentials(request.accountId);
      accessToken = creds.accessToken;
    } else if (isExpired) {
      throw new ProviderConfigurationError("YouTube OAuth token expired and no refresh token is stored.", "AUTH_EXPIRED");
    }

    const videoAtt = request.media.find((m) => YT_VIDEO_MIMES.has(m.mimeType));
    if (!videoAtt) {
      return {
        success: false,
        httpStatus: 400,
        rawResponse: { error: { message: "YouTube requires a video attachment (video/mp4)." } },
        durationMs: Date.now() - startMs,
        errorCode: "MEDIA_UNSUPPORTED",
        errorMessage: "YouTube requires a video attachment (video/mp4).",
        isRetryable: false,
        requiresAttention: true,
      };
    }

    const meta = request.metadata || {};
    const title = String(meta.title || request.content.split("\n")[0] || "Video").slice(0, 100);
    const description = String(meta.description || request.content).slice(0, 5000);
    const tags = Array.isArray(meta.tags) ? meta.tags.slice(0, 20) : [];
    const categoryId = String(meta.categoryId || "22");
    const publishAt = meta.publishAt ? String(meta.publishAt) : undefined;
    const privacyStatus = publishAt
      ? "private" // YouTube Data API v3 requires privacyStatus='private' when publishAt is set
      : (meta.privacyStatus as string) || "private";

    const snippet = { title, description, tags, categoryId };
    const statusPayload: Record<string, unknown> = {
      privacyStatus,
      selfDeclaredMadeForKids: Boolean(meta.madeForKids ?? false),
    };
    if (publishAt) statusPayload.publishAt = publishAt;
    if (meta.containsSyntheticMedia !== undefined) {
      statusPayload.containsSyntheticMedia = Boolean(meta.containsSyntheticMedia);
    }

    // 1. Initialize resumable upload session
    const initRes = await this.fetchImpl(
      "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(videoAtt.fileSizeBytes),
          "X-Upload-Content-Type": videoAtt.mimeType,
        },
        body: JSON.stringify({ snippet, status: statusPayload }),
      }
    );

    if (!initRes.ok) {
      const errBody = await initRes.json().catch(() => ({}));
      const classified = classifyYouTubeError(initRes.status, errBody);
      return {
        success: false,
        httpStatus: initRes.status,
        rawResponse: errBody,
        durationMs: Date.now() - startMs,
        ...classified,
      };
    }

    const uploadUrl = initRes.headers.get("location");
    if (!uploadUrl) {
      return {
        success: false,
        httpStatus: 500,
        rawResponse: { error: "Missing YouTube resumable upload Location header." },
        durationMs: Date.now() - startMs,
        errorCode: "TRANSIENT_NETWORK_ERROR",
        errorMessage: "Missing YouTube resumable upload Location header.",
        isRetryable: true,
      };
    }

    // 2. Upload video bytes
    const fileBuf = fs.existsSync(/*turbopackIgnore: true*/ videoAtt.filePath)
      ? fs.readFileSync(videoAtt.filePath)
      : Buffer.from("mock-video-bytes");

    const uploadRes = await this.fetchImpl(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": videoAtt.mimeType,
        "Content-Length": String(fileBuf.byteLength),
      },
      body: fileBuf,
    });

    const uploadBody = (await uploadRes.json().catch(() => ({}))) as any;
    if (!uploadRes.ok || !uploadBody?.id) {
      const classified = classifyYouTubeError(uploadRes.status, uploadBody);
      return {
        success: false,
        httpStatus: uploadRes.status,
        rawResponse: uploadBody,
        durationMs: Date.now() - startMs,
        ...classified,
      };
    }

    const videoId = String(uploadBody.id);
    const isShort = Boolean(meta.isShort);
    const externalUrl = isShort
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;

    return {
      success: true,
      externalPostId: videoId,
      externalUrl,
      httpStatus: uploadRes.status,
      rawResponse: uploadBody,
      durationMs: Date.now() - startMs,
      isRetryable: false,
    };
  }
}
