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
import { refreshInstagramToken } from "@/lib/oauth/instagram";
import path from "node:path";

export interface InstagramProviderOptions {
  graphVersion?: string;
  fetchImpl?: typeof fetch;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
}

const IG_IMAGE_MIMES = new Set(["image/jpeg", "image/jpg", "image/png"]);
const IG_VIDEO_MIMES = new Set(["video/mp4", "video/quicktime"]);

function classifyMetaError(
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
    `Instagram API error (HTTP ${httpStatus})`;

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

  if (
    metaCode === 9004 ||
    metaCode === 9007 ||
    (metaCode >= 36000 && metaCode <= 36005)
  ) {
    return {
      errorCode: "MEDIA_UNSUPPORTED",
      isRetryable: false,
      requiresAttention: true,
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

export class InstagramProvider implements IPublishingProvider {
  readonly platform = "instagram" as const;
  readonly isMock = false;
  private graphVersion: string;
  private fetchImpl: typeof fetch;
  private pollIntervalMs: number;
  private maxPollAttempts: number;

  constructor(options?: InstagramProviderOptions) {
    this.graphVersion =
      options?.graphVersion ??
      process.env.META_GRAPH_API_VERSION?.trim() ??
      "v21.0";
    this.fetchImpl = options?.fetchImpl ?? fetch;
    this.pollIntervalMs = options?.pollIntervalMs ?? 3000;
    this.maxPollAttempts = options?.maxPollAttempts ?? 20;
  }

  private resolveAccountCredentials(accountId: string | null) {
    let targetAccountId = accountId;
    if (!targetAccountId) {
      const activeAccounts = AccountService.listAccounts("instagram").filter(
        (a) => a.status === "ACTIVE"
      );
      if (activeAccounts.length === 1) {
        targetAccountId = activeAccounts[0].id;
      } else if (activeAccounts.length === 0) {
        throw new ProviderConfigurationError(
          "No active connected Instagram account found. Connect an Instagram Professional account first.",
          "AUTH_EXPIRED"
        );
      } else {
        throw new ProviderConfigurationError(
          "Multiple Instagram accounts connected; please select a specific account for this post.",
          "PERMISSION_DENIED"
        );
      }
    }

    const creds = AccountService.getServerCredentials(targetAccountId);
    if (creds.account.platform !== "instagram") {
      throw new ProviderConfigurationError(
        `Account "${creds.account.accountHandle}" is not an Instagram account.`,
        "PERMISSION_DENIED"
      );
    }

    if (!creds.account.scopes.includes("instagram_business_content_publish")) {
      throw new ProviderConfigurationError(
        `Instagram account "${creds.account.accountHandle}" is missing instagram_business_content_publish permission.`,
        "PERMISSION_DENIED"
      );
    }

    const igUserId = creds.account.externalAccountId;
    if (!igUserId) {
      throw new ProviderConfigurationError(
        `Instagram account "${creds.account.accountHandle}" is missing its external IG User ID.`,
        "PERMISSION_DENIED"
      );
    }

    return { ...creds, igUserId };
  }

  private getSignedUrlForAttachment(media: PublishingMediaAttachment): string {
    const key = media.storageKey || path.basename(media.filePath);
    return createSignedMediaUrl(key, 900);
  }

  private validateMediaList(media: PublishingMediaAttachment[]): {
    kind: "IMAGE" | "REELS" | "CAROUSEL";
    error?: PublishingResponse;
  } {
    if (!media || media.length === 0) {
      return {
        kind: "IMAGE",
        error: {
          success: false,
          httpStatus: 422,
          errorCode: "INVALID_CONTENT",
          errorMessage: "Instagram requires at least 1 image or video attachment.",
          rawResponse: { validation: "missing_media" },
          durationMs: 0,
          isRetryable: false,
          requiresAttention: true,
        },
      };
    }

    if (media.length > 10) {
      return {
        kind: "CAROUSEL",
        error: {
          success: false,
          httpStatus: 422,
          errorCode: "MEDIA_UNSUPPORTED",
          errorMessage: "Instagram Carousels support at most 10 media items.",
          rawResponse: { validation: "too_many_media_items", count: media.length },
          durationMs: 0,
          isRetryable: false,
          requiresAttention: true,
        },
      };
    }

    for (const item of media) {
      const mime = item.mimeType.toLowerCase();
      if (!IG_IMAGE_MIMES.has(mime) && !IG_VIDEO_MIMES.has(mime)) {
        return {
          kind: "IMAGE",
          error: {
            success: false,
            httpStatus: 422,
            errorCode: "MEDIA_UNSUPPORTED",
            errorMessage: `Unsupported Instagram media format "${item.mimeType}". Use JPEG, PNG, MP4, or MOV.`,
            rawResponse: { validation: "unsupported_mime", mime: item.mimeType },
            durationMs: 0,
            isRetryable: false,
            requiresAttention: true,
          },
        };
      }
    }

    if (media.length === 1) {
      const mime = media[0].mimeType.toLowerCase();
      return { kind: IG_VIDEO_MIMES.has(mime) ? "REELS" : "IMAGE" };
    }

    return { kind: "CAROUSEL" };
  }

  private async graphPost(
    pathUrl: string,
    accessToken: string,
    params: Record<string, string>
  ): Promise<{ ok: boolean; status: number; data: any }> {
    const url = `https://graph.instagram.com/${this.graphVersion}/${pathUrl}`;
    const body = new URLSearchParams({ ...params, access_token: accessToken });

    const res = await this.fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  private async graphGet(
    pathUrl: string,
    accessToken: string,
    params: Record<string, string>
  ): Promise<{ ok: boolean; status: number; data: any }> {
    const qs = new URLSearchParams({ ...params, access_token: accessToken });
    const url = `https://graph.instagram.com/${this.graphVersion}/${pathUrl}?${qs.toString()}`;
    const res = await this.fetchImpl(url, { method: "GET" });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  private async waitForContainerReady(
    containerId: string,
    accessToken: string
  ): Promise<{ ready: boolean; errorResponse?: Partial<PublishingResponse> }> {
    for (let attempt = 0; attempt < this.maxPollAttempts; attempt++) {
      const statusRes = await this.graphGet(containerId, accessToken, {
        fields: "status_code,status",
      });

      if (!statusRes.ok) {
        const classified = classifyMetaError(statusRes.status, statusRes.data);
        return {
          ready: false,
          errorResponse: {
            httpStatus: statusRes.status,
            errorCode: classified.errorCode,
            errorMessage: classified.message,
            isRetryable: classified.isRetryable,
            requiresAttention: classified.requiresAttention,
            rawResponse: statusRes.data,
          },
        };
      }

      const code = statusRes.data?.status_code;
      if (code === "FINISHED" || code === "PUBLISHED") {
        return { ready: true };
      }
      if (code === "ERROR" || code === "EXPIRED") {
        return {
          ready: false,
          errorResponse: {
            httpStatus: 422,
            errorCode: "MEDIA_UNSUPPORTED",
            errorMessage: `Instagram media processing failed (${code}): ${statusRes.data?.status || "unknown error"}`,
            isRetryable: false,
            requiresAttention: true,
            rawResponse: statusRes.data,
          },
        };
      }

      if (this.pollIntervalMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
      }
    }

    return {
      ready: false,
      errorResponse: {
        httpStatus: 504,
        errorCode: "TIMEOUT",
        errorMessage: "Timed out waiting for Instagram media container processing.",
        isRetryable: true,
        requiresAttention: false,
        rawResponse: { containerId, timedOut: true },
      },
    };
  }

  async publish(request: PublishingRequest): Promise<PublishingResponse> {
    const startMs = Date.now();
    const creds = this.resolveAccountCredentials(request.accountId);
    let accessToken = creds.accessToken;

    // Auto-refresh if expiring within 24 hours
    if (creds.account.tokenExpiresAt) {
      const msLeft = new Date(creds.account.tokenExpiresAt).getTime() - Date.now();
      if (msLeft > 0 && msLeft < 24 * 60 * 60 * 1000) {
        try {
          await refreshInstagramToken(creds.account.id, this.fetchImpl);
          accessToken = AccountService.getServerCredentials(creds.account.id).accessToken;
        } catch {
          /* proceed with current token if still valid */
        }
      }
    }

    // Validate caption length
    if (request.content && request.content.length > 2200) {
      return {
        success: false,
        httpStatus: 422,
        errorCode: "INVALID_CONTENT",
        errorMessage: `Instagram caption length (${request.content.length}) exceeds 2,200 characters.`,
        rawResponse: { validation: "caption_too_long" },
        durationMs: Date.now() - startMs,
        isRetryable: false,
        requiresAttention: true,
      };
    }

    const mediaCheck = this.validateMediaList(request.media);
    if (mediaCheck.error) {
      return { ...mediaCheck.error, durationMs: Date.now() - startMs };
    }

    let creationId: string;

    try {
      if (mediaCheck.kind === "IMAGE") {
        const imageUrl = this.getSignedUrlForAttachment(request.media[0]);
        const containerRes = await this.graphPost(`${creds.igUserId}/media`, accessToken, {
          image_url: imageUrl,
          caption: request.content || "",
        });
        if (!containerRes.ok || !containerRes.data?.id) {
          const classified = classifyMetaError(containerRes.status, containerRes.data);
          if (classified.errorCode === "AUTH_EXPIRED") {
            AccountService.markAccountStatus(creds.account.id, "EXPIRED", classified.message);
          }
          return {
            success: false,
            httpStatus: containerRes.status,
            errorCode: classified.errorCode,
            errorMessage: classified.message,
            rawResponse: containerRes.data,
            durationMs: Date.now() - startMs,
            isRetryable: classified.isRetryable,
            requiresAttention: classified.requiresAttention,
          };
        }
        creationId = String(containerRes.data.id);
      } else if (mediaCheck.kind === "REELS") {
        const videoUrl = this.getSignedUrlForAttachment(request.media[0]);
        const containerRes = await this.graphPost(`${creds.igUserId}/media`, accessToken, {
          media_type: "REELS",
          video_url: videoUrl,
          caption: request.content || "",
        });
        if (!containerRes.ok || !containerRes.data?.id) {
          const classified = classifyMetaError(containerRes.status, containerRes.data);
          if (classified.errorCode === "AUTH_EXPIRED") {
            AccountService.markAccountStatus(creds.account.id, "EXPIRED", classified.message);
          }
          return {
            success: false,
            httpStatus: containerRes.status,
            errorCode: classified.errorCode,
            errorMessage: classified.message,
            rawResponse: containerRes.data,
            durationMs: Date.now() - startMs,
            isRetryable: classified.isRetryable,
            requiresAttention: classified.requiresAttention,
          };
        }
        creationId = String(containerRes.data.id);

        const poll = await this.waitForContainerReady(creationId, accessToken);
        if (!poll.ready) {
          return {
            success: false,
            httpStatus: poll.errorResponse?.httpStatus ?? 500,
            errorCode: poll.errorResponse?.errorCode ?? "MEDIA_UNSUPPORTED",
            errorMessage: poll.errorResponse?.errorMessage ?? "Reel container failed.",
            rawResponse: poll.errorResponse?.rawResponse ?? {},
            durationMs: Date.now() - startMs,
            isRetryable: Boolean(poll.errorResponse?.isRetryable),
            requiresAttention: Boolean(poll.errorResponse?.requiresAttention),
          };
        }
      } else {
        // CAROUSEL
        const childIds: string[] = [];
        for (const item of request.media) {
          const signedUrl = this.getSignedUrlForAttachment(item);
          const isVideo = IG_VIDEO_MIMES.has(item.mimeType.toLowerCase());
          const childParams: Record<string, string> = isVideo
            ? { media_type: "VIDEO", video_url: signedUrl, is_carousel_item: "true" }
            : { image_url: signedUrl, is_carousel_item: "true" };

          const childRes = await this.graphPost(`${creds.igUserId}/media`, accessToken, childParams);
          if (!childRes.ok || !childRes.data?.id) {
            const classified = classifyMetaError(childRes.status, childRes.data);
            return {
              success: false,
              httpStatus: childRes.status,
              errorCode: classified.errorCode,
              errorMessage: classified.message,
              rawResponse: childRes.data,
              durationMs: Date.now() - startMs,
              isRetryable: classified.isRetryable,
              requiresAttention: classified.requiresAttention,
            };
          }
          const childId = String(childRes.data.id);
          if (isVideo) {
            const childPoll = await this.waitForContainerReady(childId, accessToken);
            if (!childPoll.ready) {
              return {
                success: false,
                httpStatus: childPoll.errorResponse?.httpStatus ?? 500,
                errorCode: childPoll.errorResponse?.errorCode ?? "MEDIA_UNSUPPORTED",
                errorMessage: childPoll.errorResponse?.errorMessage ?? "Carousel item failed.",
                rawResponse: childPoll.errorResponse?.rawResponse ?? {},
                durationMs: Date.now() - startMs,
                isRetryable: Boolean(childPoll.errorResponse?.isRetryable),
                requiresAttention: Boolean(childPoll.errorResponse?.requiresAttention),
              };
            }
          }
          childIds.push(childId);
        }

        const parentRes = await this.graphPost(`${creds.igUserId}/media`, accessToken, {
          media_type: "CAROUSEL",
          children: childIds.join(","),
          caption: request.content || "",
        });
        if (!parentRes.ok || !parentRes.data?.id) {
          const classified = classifyMetaError(parentRes.status, parentRes.data);
          return {
            success: false,
            httpStatus: parentRes.status,
            errorCode: classified.errorCode,
            errorMessage: classified.message,
            rawResponse: parentRes.data,
            durationMs: Date.now() - startMs,
            isRetryable: classified.isRetryable,
            requiresAttention: classified.requiresAttention,
          };
        }
        creationId = String(parentRes.data.id);

        const parentPoll = await this.waitForContainerReady(creationId, accessToken);
        if (!parentPoll.ready) {
          return {
            success: false,
            httpStatus: parentPoll.errorResponse?.httpStatus ?? 500,
            errorCode: parentPoll.errorResponse?.errorCode ?? "MEDIA_UNSUPPORTED",
            errorMessage: parentPoll.errorResponse?.errorMessage ?? "Carousel container failed.",
            rawResponse: parentPoll.errorResponse?.rawResponse ?? {},
            durationMs: Date.now() - startMs,
            isRetryable: Boolean(parentPoll.errorResponse?.isRetryable),
            requiresAttention: Boolean(parentPoll.errorResponse?.requiresAttention),
          };
        }
      }
    } catch (err: any) {
      if (err instanceof ProviderConfigurationError) {
        throw err;
      }
      return {
        success: false,
        httpStatus: 0,
        errorCode: "TRANSIENT_NETWORK_ERROR",
        errorMessage: err?.message || "Network error during Instagram container creation.",
        rawResponse: { phase: "container_creation", error: err?.message },
        durationMs: Date.now() - startMs,
        isRetryable: true,
      };
    }

    // Step 2: Publish container (network failure here is OUTCOME_UNKNOWN!)
    try {
      const publishRes = await this.graphPost(`${creds.igUserId}/media_publish`, accessToken, {
        creation_id: creationId,
      });

      if (!publishRes.ok || !publishRes.data?.id) {
        const classified = classifyMetaError(publishRes.status, publishRes.data);
        if (classified.errorCode === "AUTH_EXPIRED") {
          AccountService.markAccountStatus(creds.account.id, "EXPIRED", classified.message);
        }
        return {
          success: false,
          httpStatus: publishRes.status,
          errorCode: classified.errorCode,
          errorMessage: classified.message,
          rawResponse: publishRes.data,
          durationMs: Date.now() - startMs,
          isRetryable: classified.isRetryable,
          requiresAttention: classified.requiresAttention,
        };
      }

      const publishedId = String(publishRes.data.id);
      let permalink: string | undefined;

      // Best-effort permalink lookup
      try {
        const metaRes = await this.graphGet(publishedId, accessToken, {
          fields: "id,permalink",
        });
        if (metaRes.ok && metaRes.data?.permalink) {
          permalink = String(metaRes.data.permalink);
        }
      } catch {
        /* permalink optional if lookup momentarily fails */
      }

      return {
        success: true,
        externalPostId: publishedId,
        externalUrl: permalink,
        httpStatus: publishRes.status,
        rawResponse: {
          id: publishedId,
          creationId,
          permalink: permalink ?? null,
          mediaKind: mediaCheck.kind,
        },
        durationMs: Date.now() - startMs,
        isRetryable: false,
      };
    } catch (err: any) {
      // Connection dropped during media_publish: post may have succeeded on Instagram
      return {
        success: false,
        httpStatus: 0,
        errorCode: "OUTCOME_UNKNOWN",
        errorMessage:
          err?.message ||
          "Network connection interrupted during Instagram media_publish. Verify account feed before retrying.",
        rawResponse: { phase: "media_publish", creationId, error: err?.message },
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
    const creds = this.resolveAccountCredentials(accountId ?? null);
    const res = await this.graphGet(`${creds.igUserId}/media`, creds.accessToken, {
      fields: "id,caption,permalink,timestamp",
      limit: "10",
    });

    if (!res.ok) {
      const classified = classifyMetaError(res.status, res.data);
      return {
        success: false,
        httpStatus: res.status,
        errorCode: classified.errorCode,
        errorMessage: classified.message,
        rawResponse: res.data,
        durationMs: Date.now() - startMs,
        isRetryable: false,
        requiresAttention: classified.requiresAttention,
      };
    }

    return {
      success: true,
      httpStatus: 200,
      rawResponse: { recentMedia: res.data?.data ?? [] },
      durationMs: Date.now() - startMs,
      isRetryable: false,
    };
  }
}
