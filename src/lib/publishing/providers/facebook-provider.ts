import {
  IPublishingProvider,
  PublishingRequest,
  PublishingResponse,
  PublishingErrorCode,
  PublishingMediaAttachment,
  ProviderConfigurationError,
} from "@/lib/publishing/provider";
import { AccountService } from "@/lib/services/account";
import { createSignedMediaUrl } from "@/lib/storage/media-delivery";
import path from "node:path";

export interface FacebookProviderOptions {
  graphVersion?: string;
  fetchImpl?: typeof fetch;
}

const FB_IMAGE_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);
const FB_VIDEO_MIMES = new Set(["video/mp4", "video/quicktime"]);

function classifyFacebookError(
  httpStatus: number,
  body: any
): {
  errorCode: PublishingErrorCode;
  isRetryable: boolean;
  requiresAttention: boolean;
  message: string;
} {
  const errObj = body?.error ?? {};
  const metaCode = Number(errObj.code ?? 0);
  const message =
    errObj.error_user_msg ||
    errObj.message ||
    `Facebook Graph API error (HTTP ${httpStatus})`;

  if (httpStatus === 401 || metaCode === 190) {
    return {
      errorCode: "AUTH_EXPIRED",
      isRetryable: false,
      requiresAttention: true,
      message,
    };
  }

  if (httpStatus === 403 || metaCode === 10 || metaCode === 200 || metaCode === 230) {
    return {
      errorCode: "PERMISSION_DENIED",
      isRetryable: false,
      requiresAttention: true,
      message,
    };
  }

  if (httpStatus === 429 || [4, 17, 32, 613].includes(metaCode)) {
    return {
      errorCode: "RATE_LIMITED",
      isRetryable: true,
      requiresAttention: false,
      message,
    };
  }

  if (httpStatus === 400 || httpStatus === 422 || metaCode === 100) {
    return {
      errorCode: "INVALID_CONTENT",
      isRetryable: false,
      requiresAttention: true,
      message,
    };
  }

  if (httpStatus >= 500 || httpStatus === 0) {
    return {
      errorCode: "TRANSIENT_NETWORK_ERROR",
      isRetryable: true,
      requiresAttention: false,
      message,
    };
  }

  return {
    errorCode: "UNKNOWN_ERROR",
    isRetryable: false,
    requiresAttention: true,
    message,
  };
}

export class FacebookProvider implements IPublishingProvider {
  readonly platform = "facebook" as const;
  readonly isMock = false;
  private graphVersion: string;
  private fetchImpl: typeof fetch;

  constructor(options?: FacebookProviderOptions) {
    this.graphVersion =
      options?.graphVersion ??
      process.env.META_GRAPH_API_VERSION?.trim() ??
      "v21.0";
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  private resolvePageCredentials(accountId: string | null) {
    let targetAccountId = accountId;
    if (!targetAccountId) {
      const activePages = AccountService.listAccounts("facebook").filter(
        (a) => a.status === "ACTIVE" && a.accountType === "PAGE"
      );
      if (activePages.length === 1) {
        targetAccountId = activePages[0].id;
      } else if (activePages.length === 0) {
        throw new ProviderConfigurationError(
          "No active connected Facebook Page found. Connect a Facebook Page first.",
          "AUTH_EXPIRED"
        );
      } else {
        throw new ProviderConfigurationError(
          "Multiple Facebook Pages connected; please select a specific Page for this post.",
          "PERMISSION_DENIED"
        );
      }
    }

    const creds = AccountService.getServerCredentials(targetAccountId);
    if (creds.account.platform !== "facebook" || creds.account.accountType !== "PAGE") {
      throw new ProviderConfigurationError(
        `Account "${creds.account.accountName}" is not a connected Facebook Page.`,
        "PERMISSION_DENIED"
      );
    }

    if (!creds.account.scopes.includes("pages_manage_posts")) {
      throw new ProviderConfigurationError(
        `Facebook Page "${creds.account.accountName}" is missing pages_manage_posts permission.`,
        "PERMISSION_DENIED"
      );
    }

    const pageId = creds.account.externalAccountId;
    if (!pageId) {
      throw new ProviderConfigurationError(
        `Facebook Page "${creds.account.accountName}" is missing its Page ID.`,
        "PERMISSION_DENIED"
      );
    }

    return { ...creds, pageId };
  }

  private getSignedUrl(media: PublishingMediaAttachment): string {
    const key = media.storageKey || path.basename(media.filePath);
    return createSignedMediaUrl(key, 900);
  }

  async publish(request: PublishingRequest): Promise<PublishingResponse> {
    const startMs = Date.now();
    const creds = this.resolvePageCredentials(request.accountId);
    const accessToken = creds.accessToken;

    if (!request.content?.trim() && (!request.media || request.media.length === 0)) {
      return {
        success: false,
        httpStatus: 422,
        errorCode: "INVALID_CONTENT",
        errorMessage: "Facebook Page post requires either text content or media.",
        rawResponse: { validation: "empty_post" },
        durationMs: Date.now() - startMs,
        isRetryable: false,
        requiresAttention: true,
      };
    }

    const media = request.media ?? [];
    if (media.length > 1) {
      return {
        success: false,
        httpStatus: 422,
        errorCode: "MEDIA_UNSUPPORTED",
        errorMessage: "Facebook Page provider currently supports text, single photo, or single video posts.",
        rawResponse: { validation: "multi_media_not_supported" },
        durationMs: Date.now() - startMs,
        isRetryable: false,
        requiresAttention: true,
      };
    }

    let endpoint = `https://graph.facebook.com/${this.graphVersion}/${creds.pageId}/feed`;
    const params: Record<string, string> = {
      access_token: accessToken,
    };

    if (media.length === 1) {
      const item = media[0];
      const mime = item.mimeType.toLowerCase();
      if (FB_IMAGE_MIMES.has(mime)) {
        endpoint = `https://graph.facebook.com/${this.graphVersion}/${creds.pageId}/photos`;
        params.url = this.getSignedUrl(item);
        if (request.content) params.caption = request.content;
      } else if (FB_VIDEO_MIMES.has(mime)) {
        endpoint = `https://graph-video.facebook.com/${this.graphVersion}/${creds.pageId}/videos`;
        params.file_url = this.getSignedUrl(item);
        if (request.content) params.description = request.content;
      } else {
        return {
          success: false,
          httpStatus: 422,
          errorCode: "MEDIA_UNSUPPORTED",
          errorMessage: `Unsupported Facebook media MIME type "${item.mimeType}".`,
          rawResponse: { validation: "unsupported_mime", mime: item.mimeType },
          durationMs: Date.now() - startMs,
          isRetryable: false,
          requiresAttention: true,
        };
      }
    } else {
      params.message = request.content;
    }

    try {
      const res = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(params).toString(),
      });
      const data = (await res.json().catch(() => ({}))) as any;

      if (!res.ok || (!data.id && !data.post_id)) {
        const classified = classifyFacebookError(res.status, data);
        if (classified.errorCode === "AUTH_EXPIRED") {
          AccountService.markAccountStatus(creds.account.id, "EXPIRED", classified.message);
        }
        return {
          success: false,
          httpStatus: res.status,
          errorCode: classified.errorCode,
          errorMessage: classified.message,
          rawResponse: data,
          durationMs: Date.now() - startMs,
          isRetryable: classified.isRetryable,
          requiresAttention: classified.requiresAttention,
        };
      }

      const externalPostId = String(data.post_id || data.id);
      let permalink: string | undefined;

      try {
        const metaUrl = `https://graph.facebook.com/${this.graphVersion}/${externalPostId}?fields=permalink_url&access_token=${encodeURIComponent(accessToken)}`;
        const metaRes = await this.fetchImpl(metaUrl, { method: "GET" });
        const metaData = (await metaRes.json().catch(() => ({}))) as any;
        if (metaRes.ok && metaData?.permalink_url) {
          permalink = String(metaData.permalink_url);
        }
      } catch {
        /* optional permalink */
      }

      return {
        success: true,
        externalPostId,
        externalUrl: permalink,
        httpStatus: res.status,
        rawResponse: {
          id: externalPostId,
          pageId: creds.pageId,
          permalink: permalink ?? null,
        },
        durationMs: Date.now() - startMs,
        isRetryable: false,
      };
    } catch (err: any) {
      return {
        success: false,
        httpStatus: 0,
        errorCode: "OUTCOME_UNKNOWN",
        errorMessage:
          err?.message ||
          "Network connection interrupted during Facebook Page publish. Verify Page feed before retrying.",
        rawResponse: { phase: "facebook_publish", error: err?.message },
        durationMs: Date.now() - startMs,
        isRetryable: false,
        outcomeUnknown: true,
      };
    }
  }

  async reconcile(
    _idempotencyKey: string,
    accountId?: string | null
  ): Promise<PublishingResponse> {
    const startMs = Date.now();
    const creds = this.resolvePageCredentials(accountId ?? null);
    const url = `https://graph.facebook.com/${this.graphVersion}/${creds.pageId}/posts?fields=id,message,permalink_url,created_time&limit=10&access_token=${encodeURIComponent(creds.accessToken)}`;
    const res = await this.fetchImpl(url, { method: "GET" });
    const data = (await res.json().catch(() => ({}))) as any;

    if (!res.ok) {
      const classified = classifyFacebookError(res.status, data);
      return {
        success: false,
        httpStatus: res.status,
        errorCode: classified.errorCode,
        errorMessage: classified.message,
        rawResponse: data,
        durationMs: Date.now() - startMs,
        isRetryable: false,
        requiresAttention: classified.requiresAttention,
      };
    }

    return {
      success: true,
      httpStatus: 200,
      rawResponse: { recentPosts: data?.data ?? [] },
      durationMs: Date.now() - startMs,
      isRetryable: false,
    };
  }
}
