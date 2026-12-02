import { OAuthStateManager, validateRedirectUri } from "@/lib/oauth/state-manager";
import { AccountService, PublicSocialAccount } from "@/lib/services/account";

export const LINKEDIN_REQUIRED_SCOPES = [
  "openid",
  "profile",
  "w_member_social",
] as const;

export interface LinkedInOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function getLinkedInOAuthConfig(): LinkedInOAuthConfig {
  const clientId = process.env.LINKEDIN_CLIENT_ID?.trim();
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET?.trim();
  const appBase = process.env.APP_BASE_URL?.trim() || "http://127.0.0.1:3000";
  const redirectUri =
    process.env.LINKEDIN_REDIRECT_URI?.trim() ||
    `${appBase.replace(/\/+$/, "")}/api/auth/linkedin/callback`;

  if (!clientId || !clientSecret) {
    throw new Error(
      "LinkedIn OAuth is not configured. Set LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in environment."
    );
  }

  validateRedirectUri(redirectUri);
  return { clientId, clientSecret, redirectUri };
}

export function buildLinkedInAuthUrl(): { url: string; state: string } {
  const config = getLinkedInOAuthConfig();
  const created = OAuthStateManager.createState({
    platform: "linkedin",
    redirectUri: config.redirectUri,
    usePkce: false,
  });

  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: LINKEDIN_REQUIRED_SCOPES.join(" "),
    state: created.state,
  });

  return {
    url: `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}`,
    state: created.state,
  };
}

export async function handleLinkedInCallback(params: {
  code: string;
  state: string;
  fetchImpl?: typeof fetch;
}): Promise<PublicSocialAccount> {
  const fetchFn = params.fetchImpl ?? fetch;
  const config = getLinkedInOAuthConfig();

  OAuthStateManager.consumeState(params.state, "linkedin", config.redirectUri);

  const tokenRes = await fetchFn("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: params.code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
    }).toString(),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as any;
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData?.error_description || tokenData?.error || "Failed to exchange LinkedIn OAuth code.");
  }

  const expiresIn = typeof tokenData.expires_in === "number" ? tokenData.expires_in : 60 * 24 * 3600;
  const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

  // Fetch member identity via OpenID Connect /v2/userinfo
  const profileRes = await fetchFn("https://api.linkedin.com/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const profile = (await profileRes.json().catch(() => ({}))) as any;
  if (!profileRes.ok || !profile.sub) {
    throw new Error(profile?.message || "Failed to fetch LinkedIn member profile.");
  }

  const displayName = profile.name || [profile.given_name, profile.family_name].filter(Boolean).join(" ") || "LinkedIn Member";
  const authorUrn = `urn:li:person:${profile.sub}`;
  const grantedScopes =
    typeof tokenData.scope === "string"
      ? tokenData.scope.split(/[\s,]+/).filter(Boolean)
      : [...LINKEDIN_REQUIRED_SCOPES];

  return AccountService.upsertConnectedAccount({
    platform: "linkedin",
    externalAccountId: profile.sub,
    accountName: displayName,
    accountHandle: profile.email || authorUrn,
    accountType: "PERSONAL_PROFILE",
    avatarUrl: profile.picture ?? null,
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token ?? null,
    tokenExpiresAt,
    scopes: grantedScopes,
    metadata: {
      personId: profile.sub,
      authorUrn,
      mediaPublishingSupported: true,
    },
  });
}
