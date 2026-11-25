import { OAuthStateManager, validateRedirectUri } from "@/lib/oauth/state-manager";
import { AccountService, PublicSocialAccount } from "@/lib/services/account";

export const INSTAGRAM_REQUIRED_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
] as const;

export interface InstagramOAuthConfig {
  appId: string;
  appSecret: string;
  redirectUri: string;
  graphVersion: string;
}

export function getInstagramOAuthConfig(): InstagramOAuthConfig {
  const appId = process.env.INSTAGRAM_APP_ID?.trim();
  const appSecret = process.env.INSTAGRAM_APP_SECRET?.trim();
  const appBase = process.env.APP_BASE_URL?.trim() || "http://127.0.0.1:3000";
  const redirectUri =
    process.env.INSTAGRAM_REDIRECT_URI?.trim() ||
    `${appBase.replace(/\/+$/, "")}/api/auth/instagram/callback`;
  const graphVersion = process.env.META_GRAPH_API_VERSION?.trim() || "v21.0";

  if (!appId || !appSecret) {
    throw new Error(
      "Instagram OAuth is not configured. Set INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET in environment."
    );
  }

  validateRedirectUri(redirectUri);

  return { appId, appSecret, redirectUri, graphVersion };
}

export function buildInstagramAuthUrl(): { url: string; state: string } {
  const config = getInstagramOAuthConfig();
  const created = OAuthStateManager.createState({
    platform: "instagram",
    redirectUri: config.redirectUri,
    usePkce: false,
  });

  const params = new URLSearchParams({
    client_id: config.appId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: INSTAGRAM_REQUIRED_SCOPES.join(","),
    state: created.state,
  });

  return {
    url: `https://api.instagram.com/oauth/authorize?${params.toString()}`,
    state: created.state,
  };
}

export interface InstagramProfile {
  id: string;
  user_id?: string;
  username: string;
  name?: string;
  account_type?: string;
  profile_picture_url?: string;
}

export async function handleInstagramCallback(params: {
  code: string;
  state: string;
  fetchImpl?: typeof fetch;
}): Promise<PublicSocialAccount> {
  const fetchFn = params.fetchImpl ?? fetch;
  const config = getInstagramOAuthConfig();

  // 1. Verify & consume single-use state
  OAuthStateManager.consumeState(params.state, "instagram", config.redirectUri);

  // 2. Exchange authorization code for short-lived token
  const formBody = new URLSearchParams({
    client_id: config.appId,
    client_secret: config.appSecret,
    grant_type: "authorization_code",
    redirect_uri: config.redirectUri,
    code: params.code,
  });

  const shortRes = await fetchFn("https://api.instagram.com/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody.toString(),
  });
  const shortData = (await shortRes.json()) as any;
  if (!shortRes.ok || !shortData.access_token) {
    throw new Error(
      shortData?.error_message ||
        shortData?.error?.message ||
        "Failed to exchange Instagram authorization code."
    );
  }

  // 3. Exchange short-lived token for 60-day long-lived Instagram User token
  const longParams = new URLSearchParams({
    grant_type: "ig_exchange_token",
    client_secret: config.appSecret,
    access_token: shortData.access_token,
  });

  const longRes = await fetchFn(
    `https://graph.instagram.com/access_token?${longParams.toString()}`
  );
  const longData = (await longRes.json()) as any;
  if (!longRes.ok || !longData.access_token) {
    throw new Error(
      longData?.error?.message ||
        "Failed to exchange short-lived Instagram token for 60-day long-lived token."
    );
  }

  const finalToken: string = longData.access_token;
  const expiresInSec: number = Number(longData.expires_in || 5184000); // ~60 days
  const tokenExpiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();

  // 4. Discover Instagram Professional account profile
  const profileParams = new URLSearchParams({
    fields: "id,user_id,username,name,account_type,profile_picture_url",
    access_token: finalToken,
  });
  const profileRes = await fetchFn(
    `https://graph.instagram.com/${config.graphVersion}/me?${profileParams.toString()}`
  );
  const profile = (await profileRes.json()) as InstagramProfile & { error?: { message: string } };
  if (!profileRes.ok || profile.error || !profile.username) {
    throw new Error(
      profile.error?.message || "Failed to fetch Instagram account profile."
    );
  }

  const accountType = (profile.account_type || "BUSINESS").toUpperCase();
  if (accountType === "PERSONAL") {
    throw new Error(
      "Instagram Personal accounts cannot publish via API. Please switch to an Instagram Professional (Business or Creator) account."
    );
  }

  const externalId = String(profile.user_id || profile.id);
  const grantedScopes: string[] = Array.isArray(shortData.permissions)
    ? shortData.permissions
    : [...INSTAGRAM_REQUIRED_SCOPES];

  return AccountService.upsertConnectedAccount({
    platform: "instagram",
    externalAccountId: externalId,
    accountName: profile.name || profile.username,
    accountHandle: `@${profile.username}`,
    accountType,
    avatarUrl: profile.profile_picture_url ?? null,
    accessToken: finalToken,
    tokenExpiresAt,
    scopes: grantedScopes,
    metadata: {
      igScopedId: profile.id,
      igUserId: externalId,
      username: profile.username,
      graphVersion: config.graphVersion,
    },
  });
}

export async function refreshInstagramToken(
  accountId: string,
  fetchImpl: typeof fetch = fetch
): Promise<PublicSocialAccount> {
  const creds = AccountService.getServerCredentials(accountId);
  const params = new URLSearchParams({
    grant_type: "ig_refresh_token",
    access_token: creds.accessToken,
  });

  const res = await fetchImpl(
    `https://graph.instagram.com/refresh_access_token?${params.toString()}`
  );
  const data = (await res.json()) as any;
  if (!res.ok || !data.access_token) {
    const errMsg = data?.error?.message || "Failed to refresh Instagram token.";
    AccountService.markAccountStatus(accountId, "EXPIRED", errMsg);
    throw new Error(errMsg);
  }

  const expiresInSec = Number(data.expires_in || 5184000);
  const expiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();
  return AccountService.updateTokens(accountId, data.access_token, expiresAt);
}
