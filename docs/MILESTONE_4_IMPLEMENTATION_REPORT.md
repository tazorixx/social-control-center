# Milestone 4 Implementation Report — Real Social Media Integration & Live Publishing

**Document Version**: 1.0.0  
**Status**: CODE & AUTOMATED TESTS COMPLETE (LIVE ACCOUNT VERIFICATION PENDING EXTERNAL CREDENTIALS)  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  
**Branch**: `stage-3-live-publishing`  
**Date**: November 25, 2026

---

## 1. Executive Summary

Milestone 4 transforms the Milestone 3 publishing engine into a real, OAuth-backed social media publishing platform with strict safety boundaries, versioned AES-256-GCM token encryption, signed HTTPS media delivery, and live adapters for **Instagram Professional Accounts** and **Facebook Pages**.

### Status Separation (Evidence-First)
| Track | Status | Details |
| :--- | :---: | :--- |
| **Code Implemented** | **DONE** | Mode enforcement, AES-256-GCM + key rotation, OAuth state/PKCE, Instagram Login + Provider, Facebook Page OAuth + Provider, Signed HTTPS Media Delivery, Connected Accounts UI. |
| **Automated Tests Passed** | **DONE** | 104 / 104 Vitest unit & integration tests; Playwright E2E suite across Desktop Chromium & Mobile Safari. |
| **OAuth Flow Tested** | **DONE (Automated)** | Tested via mocked Meta Graph API responses (`tests/publishing/instagram-provider.test.ts`, `tests/publishing/facebook-provider.test.ts`). |
| **Real Account Connected** | **BLOCKED (External)** | Requires live Meta App ID/Secret (`INSTAGRAM_APP_ID`, `FACEBOOK_APP_ID`) and authorized test account login. |
| **Real Posts Confirmed** | **BLOCKED (External)** | Requires connected Meta test account + public `https://` `PUBLIC_BASE_URL` (e.g. Cloudflare Tunnel / reverse proxy) for Meta media ingestion. |
| **Security Review** | **DONE** | Independent `code-reviewer` audit of encryption, OAuth state, callback validation, media signing, and live-mode safety. |

---

## 2. Key Deliverables Implemented

### 2.1 Live-Mode Safety & Explicit Publishing Modes (`e4eb9ef`)
- [`src/lib/publishing/provider.ts`](file:///D:/Hermes/social-control-center/src/lib/publishing/provider.ts): Added `getPublishingMode()` (`"mock" | "live"`) and `ProviderConfigurationError`. Invalid `PUBLISHING_MODE` values throw immediately.
- [`src/lib/publishing/provider-registry.ts`](file:///D:/Hermes/social-control-center/src/lib/publishing/provider-registry.ts): Enforces strict live-mode isolation — refuses registering or returning `MockPublishingProvider` or `defaultMockProvider` when `PUBLISHING_MODE=live`.
- [`src/worker/runner.ts`](file:///D:/Hermes/social-control-center/src/worker/runner.ts): Catches `ProviderConfigurationError` and transitions jobs directly to `NEEDS_ATTENTION` without retry loops.
- [`src/worker/index.ts`](file:///D:/Hermes/social-control-center/src/worker/index.ts): Registers `InstagramProvider` and `FacebookProvider` in live mode; `MockPublishingProvider` is strictly disabled in live mode.

### 2.2 Reusable OAuth & AES-256-GCM Token Infrastructure (`2e4cce9`)
- **Database Migration 5** ([`src/lib/db/index.ts`](file:///D:/Hermes/social-control-center/src/lib/db/index.ts)): Extended `social_accounts` (`external_account_id`, `account_type`, `metadata`, `key_version`, `last_verified_at`, `last_error`, `disconnected_at`) and added `oauth_states` table.
- **Versioned Encryption** ([`src/lib/security/encryption.ts`](file:///D:/Hermes/social-control-center/src/lib/security/encryption.ts)): Server-only AES-256-GCM encryption with unique random 12-byte nonces, AAD version binding (`v{N}`), auth-tag verification, key rotation (`rotateEncryptedToken`), and `redactToken`.
- **OAuth State & PKCE** ([`src/lib/oauth/state-manager.ts`](file:///D:/Hermes/social-control-center/src/lib/oauth/state-manager.ts)): Single-use atomic state consumption, TTL expiry, platform verification, PKCE S256 support, and redirect URI allowlist validation.
- **Account Service** ([`src/lib/services/account.ts`](file:///D:/Hermes/social-control-center/src/lib/services/account.ts)): Sanitized `PublicSocialAccount` DTOs (never exposing encrypted or plaintext tokens), server-only `getServerCredentials()`, token wiping on `disconnectAccount()`, and `rotateAllTokens()`.
- **Environment Template**: [`.env.example`](file:///D:/Hermes/social-control-center/.env.example) with variable names and safe placeholders only.

### 2.3 Signed HTTPS Media Delivery & Instagram Integration (`e4aab0d`)
- **Signed Media Delivery** ([`src/lib/storage/media-delivery.ts`](file:///D:/Hermes/social-control-center/src/lib/storage/media-delivery.ts), [`src/app/api/media/serve/[filename]/route.ts`](file:///D:/Hermes/social-control-center/src/app/api/media/serve/[filename]/route.ts)):
  - Fails closed if `PUBLIC_BASE_URL` is missing or non-HTTPS.
  - Generates 15-minute HMAC-SHA256 signed URLs (`?exp=...&sig=...`) verified in constant time.
  - Supports `HEAD` and `Range` (`206 Partial Content`) requests for Meta image/video crawlers.
- **Instagram Login OAuth** ([`src/lib/oauth/instagram.ts`](file:///D:/Hermes/social-control-center/src/lib/oauth/instagram.ts), `/api/auth/instagram/connect`, `/api/auth/instagram/callback`):
  - Scopes: `instagram_business_basic`, `instagram_business_content_publish`.
  - Exchanges short-lived token for 60-day long-lived token, discovers Professional account profile, rejects `PERSONAL` accounts, and supports `ig_refresh_token`.
- **Instagram Provider** ([`src/lib/publishing/providers/instagram-provider.ts`](file:///D:/Hermes/social-control-center/src/lib/publishing/providers/instagram-provider.ts)):
  - Supports Single Image (`JPEG`/`PNG`), Single Video/Reel (`REELS` + `status_code` polling), and Carousel (`2–10` items).
  - Persists external media ID and permalink.
  - Classifies Meta errors (`AUTH_EXPIRED`, `PERMISSION_DENIED`, `RATE_LIMITED`, `MEDIA_UNSUPPORTED`, `INVALID_CONTENT`, `OUTCOME_UNKNOWN`) and includes `reconcile()`.

### 2.4 Facebook Page Integration (`9d0116e`)
- **Facebook Page OAuth** ([`src/lib/oauth/facebook.ts`](file:///D:/Hermes/social-control-center/src/lib/oauth/facebook.ts), `/api/auth/facebook/connect`, `/api/auth/facebook/callback`):
  - Scopes: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`.
  - Exchanges for long-lived User token, discovers Pages via `/me/accounts`, filters for `CREATE_CONTENT` / `MANAGE` tasks, and stores the Page ID and Page Access Token separately from user identity.
- **Facebook Page Provider** ([`src/lib/publishing/providers/facebook-provider.ts`](file:///D:/Hermes/social-control-center/src/lib/publishing/providers/facebook-provider.ts)):
  - Supports text posts (`/{pageId}/feed`), photo posts (`/{pageId}/photos`), and video posts (`graph-video.facebook.com/{pageId}/videos`) with permalink lookup and `reconcile()`.

### 2.5 Social Accounts Dashboard & APIs (`cb7da8a`)
- APIs: `GET /api/accounts`, `DELETE /api/accounts/[id]`, `POST /api/accounts/[id]/verify`.
- UI ([`src/app/page.tsx`](file:///D:/Hermes/social-control-center/src/app/page.tsx)): Displays `MOCK MODE ACTIVE` vs `LIVE MODE ACTIVE` banner, OAuth connect/reconnect/verify/disconnect actions, account type, external ID, granted scopes, token health, and last verification timestamp without ever exposing tokens.

---

## 3. External Blockers for Live Account Verification

To complete live end-to-end publishing verification against Meta servers, the following external prerequisites are required:
1. **Meta Developer App Credentials**: Configure `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `FACEBOOK_APP_ID`, and `FACEBOOK_APP_SECRET` in `.env.local` with the app in Development Mode (or Advanced Access approved).
2. **Authorized Test Accounts**: An Instagram Professional (Business or Creator) account and a Facebook Page where the developer holds `CREATE_CONTENT` / `MANAGE` permissions.
3. **Public HTTPS Ingress**: Set `PUBLIC_BASE_URL` to a publicly reachable `https://` URL (e.g., via Cloudflare Tunnel or reverse proxy) so Meta's media crawlers can fetch signed URLs from `/api/media/serve/[filename]`.
4. **Mode Switch**: Set `PUBLISHING_MODE=live` in `.env.local`.
