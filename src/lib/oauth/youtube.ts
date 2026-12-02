import { OAuthStateManager, validateRedirectUri } from "@/lib/oauth/state-manager";
import { AccountService, PublicSocialAccount } from "@/lib/services/account";

export const YOUTUBE_REQUIRED_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
] as const;

export interface YouTubeOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function getYouTubeOAuthConfig(): YouTubeOAuthConfig {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID)?.trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET)?.trim();
  const appBase = process.env.APP_BASE_URL?.trim() || "http://127.0.0.1:3000";
  const redirectUri =
    process.env.YOUTUBE_REDIRECT_URI?.trim() ||
    `${appBase.replace(/\/+$/, "")}/api/auth/youtube/callback`;

  if (!clientId || !clientSecret) {
    throw new Error(
      "YouTube OAuth is not configured. Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET (or GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) in environment."
    );
  }

  validateRedirectUri(redirectUri);
  return { clientId, clientSecret, redirectUri };
}

export function buildYouTubeAuthUrl(): { url: string; state: string } {
  const config = getYouTubeOAuthConfig();
  const created = OAuthStateManager.createState({
    platform: "youtube",
    redirectUri: config.redirectUri,
    usePkce: true,
  });

  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: YOUTUBE_REQUIRED_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: created.state,
  });

  if (created.codeChallenge) {
    params.set("code_challenge", created.codeChallenge);
    params.set("code_challenge_method", "S256");
  }

  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    state: created.state,
  };
}

export async function handleYouTubeCallback(params: {
  code: string;
  state: string;
  fetchImpl?: typeof fetch;
}): Promise<PublicSocialAccount> {
  const fetchFn = params.fetchImpl ?? fetch;
  const config = getYouTubeOAuthConfig();

  const consumed = OAuthStateManager.consumeState(params.state, "youtube", config.redirectUri);

  const tokenBody = new URLSearchParams({
    code: params.code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: "authorization_code",
  });
  if (consumed.codeVerifier) {
    tokenBody.set("code_verifier", consumed.codeVerifier);
  }

  const tokenRes = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: tokenBody.toString(),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as any;
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData?.error_description || tokenData?.error || "Failed to exchange Google OAuth code.");
  }

  const expiresIn = typeof tokenData.expires_in === "number" ? tokenData.expires_in : 3600;
  const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

  // Fetch authenticated user's YouTube channel
  const channelRes = await fetchFn(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
    { headers: { Authorization: `Bearer ${tokenData.access_token}` } }
  );
  const channelData = (await channelRes.json().catch(() => ({}))) as any;
  if (!channelRes.ok) {
    throw new Error(channelData?.error?.message || "Failed to query YouTube channel identity.");
  }

  const channel = channelData?.items?.[0];
  if (!channel?.id) {
    throw new Error("No YouTube channel found for the authorized Google account.");
  }

  const title = channel.snippet?.title || "YouTube Channel";
  const customUrl = channel.snippet?.customUrl || channel.id;
  const avatarUrl = channel.snippet?.thumbnails?.default?.url ?? null;
  const grantedScopes =
    typeof tokenData.scope === "string"
      ? tokenData.scope.split(/\s+/).filter(Boolean)
      : [...YOUTUBE_REQUIRED_SCOPES];

  return AccountService.upsertConnectedAccount({
    platform: "youtube",
    externalAccountId: channel.id,
    accountName: title,
    accountHandle: customUrl.startsWith("@") ? customUrl : `@${customUrl}`,
    accountType: "YOUTUBE_CHANNEL",
    avatarUrl,
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token ?? null,
    tokenExpiresAt,
    scopes: grantedScopes,
    metadata: {
      channelId: channel.id,
      mediaPublishingSupported: true,
      videoUploadOnly: true,
    },
  });
}

export async function refreshYouTubeToken(
  accountId: string,
  fetchImpl: typeof fetch = fetch
): Promise<PublicSocialAccount> {
  const creds = AccountService.getServerCredentials(accountId);
  if (creds.account.platform !== "youtube") {
    throw new Error("Account is not a YouTube channel.");
  }
  if (!creds.refreshToken) {
    throw new Error("YouTube account has no stored refresh token. Reconnect via Google OAuth.");
  }

  const config = getYouTubeOAuthConfig();
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: creds.refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });

  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || !data.access_token) {
    const msg = data?.error_description || data?.error || `YouTube token refresh failed (HTTP ${res.status})`;
    AccountService.markAccountStatus(accountId, "EXPIRED", msg);
    throw new Error(msg);
  }

  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;
  return AccountService.upsertConnectedAccount({
    platform: "youtube",
    externalAccountId: creds.account.externalAccountId || accountId,
    accountName: creds.account.accountName,
    accountHandle: creds.account.accountHandle,
    accountType: creds.account.accountType,
    avatarUrl: creds.account.avatarUrl,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || creds.refreshToken,
    tokenExpiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
    scopes: creds.account.scopes,
    metadata: creds.account.metadata,
  });
}
