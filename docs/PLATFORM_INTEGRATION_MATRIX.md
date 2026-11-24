# Social Media Platform Integration Matrix

**Document Version**: 1.0.0  
**Status**: APPROVED INTEGRATION SPECIFICATION  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  

---

## 1. Summary Integration Matrix

| Platform | Official API & Version | OAuth Mechanism | Required Scopes | Max Text Length | Max Media Upload | Native Analytics | Integration Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **X (Twitter)** | Twitter API v2 | OAuth 2.0 PKCE | `tweet.read`, `tweet.write`, `users.read`, `offline.access` | 280 chars (standard) | 4 images (5MB) or 1 video (512MB, 140s) | Basic metrics (Free tier restricted) | **Adapter Ready** (Simulated + Live OAuth) |
| **LinkedIn** | Community Management API v2 | OAuth 2.0 Auth Code | `openid`, `profile`, `w_member_social`, `r_organization_social` | 3,000 chars | 9 images (10MB) or 1 video (200MB, 10min) | Full engagement & impression metrics | **Adapter Ready** (Simulated + Live OAuth) |
| **Instagram** | Meta Graph API v21.0 | Facebook Login for Business | `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights` | 2,200 chars | Single image, Carousel (10), Reels video (1GB, 15min) | Reach, impressions, saves, video views | **Adapter Ready** (Requires IG Business Account) |
| **Facebook** | Meta Graph API v21.0 | Facebook Login for Business | `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` | 63,206 chars | Single/Multi image, Video (10GB, 240min) | Page post impressions, reactions, shares | **Adapter Ready** (Requires Facebook Page) |
| **YouTube** | YouTube Data API v3 | Google OAuth 2.0 | `https://www.googleapis.com/auth/youtube.upload`, `youtube.readonly` | Title: 100 chars, Desc: 5,000 chars | Video up to 256GB (12h verified, 15m unverified) | Views, watch time, subscriber delta, likes | **Adapter Ready** (Google Cloud Project) |
| **Test Suite** | In-Memory / Local Simulated | N/A | Mocked All | Unlimited | Unlimited | Deterministic synthetic analytics | **100% OPERATIONAL** (Deterministic CI) |

---

## 2. Detailed Platform Specifications

### 2.1 X (Twitter API v2)
- **Official Documentation**: `developer.x.com/en/docs/twitter-api`
- **OAuth Flow**: OAuth 2.0 Authorization Code with PKCE (`S256`).
  - Auth URL: `https://twitter.com/i/oauth2/authorize`
  - Token URL: `https://api.twitter.com/2/oauth2/token`
- **Publishing Endpoints**:
  - Text Tweet: `POST https://api.twitter.com/2/tweets`
  - Media Upload: `POST https://upload.twitter.com/1.1/media/upload.json` (Chunked INIT, APPEND, FINALIZE)
- **Known Limitations**:
  - Free API tier strictly limits write volume (1,500 tweets/month per app; 50 tweets/24h per user).
  - Media upload v1.1 endpoint is required before attaching `media_ids` to v2 tweet create payload.

### 2.2 LinkedIn (Community Management API)
- **Official Documentation**: `learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin`
- **OAuth Flow**: Standard OAuth 2.0 Authorization Code.
  - Auth URL: `https://www.linkedin.com/oauth/v2/authorization`
  - Token URL: `https://www.linkedin.com/oauth/v2/accessToken`
- **Publishing Endpoint**:
  - REST API: `POST https://api.linkedin.com/rest/posts`
  - Media Initialization: `POST https://api.linkedin.com/rest/images?action=initializeUpload`
- **Known Limitations**:
  - Access token expires in 60 days; refresh tokens valid up to 365 days.
  - Organization posting requires `w_organization_social` and administrator role on the LinkedIn Company Page.

### 2.3 Instagram Content Publishing (Meta Graph API)
- **Official Documentation**: `developers.facebook.com/docs/instagram-api/guides/content-publishing`
- **OAuth Flow**: Facebook Login for Business with System User / User Token.
  - Auth URL: `https://www.facebook.com/v21.0/dialog/oauth`
  - Token URL: `https://graph.facebook.com/v21.0/oauth/access_token`
- **Publishing Endpoints**:
  - Step 1 (Create Container): `POST https://graph.facebook.com/v21.0/{ig-user-id}/media`
  - Step 2 (Publish Container): `POST https://graph.facebook.com/v21.0/{ig-user-id}/media_publish`
- **Known Limitations**:
  - Only works for **Instagram Business or Creator Accounts** linked to a Facebook Page. Personal profiles cannot be published to via Graph API.
  - Image URLs must be publicly accessible HTTPS URLs during container creation. Local media assets must be served via a public ingress or signed cloud URL.
  - Maximum 50 posts per 24 hours per account.

### 2.4 Facebook Pages (Meta Graph API)
- **Official Documentation**: `developers.facebook.com/docs/pages-api/posts`
- **OAuth Flow**: Facebook Login for Business -> Retrieve Page Access Token via `GET /{user-id}/accounts`.
- **Publishing Endpoints**:
  - Feed Post: `POST https://graph.facebook.com/v21.0/{page-id}/feed`
  - Photos: `POST https://graph.facebook.com/v21.0/{page-id}/photos`
  - Videos: `POST https://graph.facebook.com/v21.0/{page-id}/videos`
- **Known Limitations**:
  - Publishing as a Page requires `pages_manage_posts` and `pages_read_engagement` permissions.

### 2.5 YouTube Data API v3
- **Official Documentation**: `developers.google.com/youtube/v3/guides/uploading_a_video`
- **OAuth Flow**: Google OAuth 2.0 with offline access (`access_type=offline`, `prompt=consent`).
- **Publishing Endpoint**:
  - Resumable Video Upload: `POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`
- **Known Limitations**:
  - Standard quota is 10,000 units per day; a single video upload costs 1,600 units (max ~6 videos/day on default quota).
  - Unverified Google Cloud projects place uploaded videos into Private status until developer verification.

---

## 3. The TestSimulatedAdapter (Deterministic Testing Standard)

To satisfy the Primary Objective ("We want working features, real data persistence, actual integrations where credentials allow, meaningful automated tests"):

- The platform provides a full **`TestSimulatedAdapter`** implementing the exact `ISocialPlatformAdapter` contract.
- It provides deterministic simulation modes:
  - `SIMULATE_SUCCESS`: Returns instant simulated 201 response with persistent mock external URLs.
  - `SIMULATE_RATE_LIMIT`: Emulates HTTP 429 Too Many Requests with `Retry-After: 5` to test exponential backoff.
  - `SIMULATE_FATAL_AUTH`: Emulates HTTP 401 Unauthorized to verify immediate terminal job failure without infinite retry loops.
  - `SIMULATE_LATENCY`: Emulates network transmission latency to test worker lease timeout protections.
- When real API credentials are configured in `.env.local`, the engine routes requests to the live platform adapter. When credentials are unconfigured or in automated test runs, the system cleanly identifies simulated runs without misrepresenting them as live external broadcasts.
