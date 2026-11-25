import { OAuthStateManager, validateRedirectUri } from "@/lib/oauth/state-manager";
import { AccountService, PublicSocialAccount } from "@/lib/services/account";

export const FACEBOOK_REQUIRED_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
] as const;

export interface FacebookOAuthConfig {
  appId: string;
  appSecret: string;
  redirectUri: string;
  graphVersion: string;
}

export function getFacebookOAuthConfig(): FacebookOAuthConfig {
  const appId = process.env.FACEBOOK_APP_ID?.trim();
  const appSecret = process.env.FACEBOOK_APP_SECRET?.trim();
  const appBase = process.env.APP_BASE_URL?.trim() || "http://127.0.0.1:3000";
  const redirectUri =
    process.env.FACEBOOK_REDIRECT_URI?.trim() ||
    `${appBase.replace(/\/+$/, "")}/api/auth/facebook/callback`;
  const graphVersion = process.env.META_GRAPH_API_VERSION?.trim() || "v21.0";

  if (!appId || !appSecret) {
    throw new Error(
      "Facebook OAuth is not configured. Set FACEBOOK_APP_ID and FACEBOOK_APP_SECRET in environment."
    );
  }

  validateRedirectUri(redirectUri);
  return { appId, appSecret, redirectUri, graphVersion };
}

export function buildFacebookAuthUrl(): { url: string; state: string } {
  const config = getFacebookOAuthConfig();
  const created = OAuthStateManager.createState({
    platform: "facebook",
    redirectUri: config.redirectUri,
    usePkce: false,
  });

  const params = new URLSearchParams({
    client_id: config.appId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: FACEBOOK_REQUIRED_SCOPES.join(","),
    state: created.state,
  });

  return {
    url: `https://www.facebook.com/${config.graphVersion}/dialog/oauth?${params.toString()}`,
    state: created.state,
  };
}

interface FacebookPageEntry {
  id: string;
  name: string;
  category?: string;
  tasks?: string[];
  access_token: string;
  picture?: { data?: { url?: string } };
}

export async function handleFacebookCallback(params: {
  code: string;
  state: string;
  fetchImpl?: typeof fetch;
}): Promise<PublicSocialAccount[]> {
  const fetchFn = params.fetchImpl ?? fetch;
  const config = getFacebookOAuthConfig();

  // 1. Verify & consume single-use state
  OAuthStateManager.consumeState(params.state, "facebook", config.redirectUri);

  // 2. Exchange authorization code for short-lived User token
  const shortParams = new URLSearchParams({
    client_id: config.appId,
    redirect_uri: config.redirectUri,
    client_secret: config.appSecret,
    code: params.code,
  });

  const shortRes = await fetchFn(
    `https://graph.facebook.com/${config.graphVersion}/oauth/access_token?${shortParams.toString()}`
  );
  const shortData = (await shortRes.json()) as any;
  if (!shortRes.ok || !shortData.access_token) {
    throw new Error(
      shortData?.error?.message || "Failed to exchange Facebook authorization code."
    );
  }

  // 3. Exchange short-lived User token for long-lived User token (~60 days)
  const longParams = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: config.appId,
    client_secret: config.appSecret,
    fb_exchange_token: shortData.access_token,
  });
  const longRes = await fetchFn(
    `https://graph.facebook.com/${config.graphVersion}/oauth/access_token?${longParams.toString()}`
  );
  const longData = (await longRes.json()) as any;
  if (!longRes.ok || !longData.access_token) {
    throw new Error(
      longData?.error?.message ||
        "Failed to exchange short-lived Facebook token for long-lived user token."
    );
  }
  const longUserToken: string = longData.access_token;

  // 3b. Verify actually granted permissions via /me/permissions
  let grantedScopes: string[] = [...FACEBOOK_REQUIRED_SCOPES];
  try {
    const permRes = await fetchFn(
      `https://graph.facebook.com/${config.graphVersion}/me/permissions?access_token=${encodeURIComponent(longUserToken)}`
    );
    if (permRes.ok) {
      const permData = (await permRes.json()) as {
        data?: Array<{ permission: string; status: string }>;
      };
      if (Array.isArray(permData.data)) {
        grantedScopes = permData.data
          .filter((p) => p.status === "granted")
          .map((p) => p.permission);
      }
    }
  } catch {
    /* keep required scopes fallback only if permissions endpoint unavailable */
  }

  // 4. Discover user identity (for audit metadata only; NEVER used as Page ID)
  let fbUserId: string | null = null;
  try {
    const meRes = await fetchFn(
      `https://graph.facebook.com/${config.graphVersion}/me?fields=id,name&access_token=${encodeURIComponent(longUserToken)}`
    );
    const meData = (await meRes.json()) as any;
    if (meRes.ok && meData?.id) fbUserId = String(meData.id);
  } catch {
    /* optional */
  }

  // 5. Discover Facebook Pages via /me/accounts (returns long-lived Page Access Tokens)
  const pagesParams = new URLSearchParams({
    fields: "id,name,category,tasks,access_token,picture{url}",
    access_token: longUserToken,
  });
  const pagesRes = await fetchFn(
    `https://graph.facebook.com/${config.graphVersion}/me/accounts?${pagesParams.toString()}`
  );
  const pagesData = (await pagesRes.json()) as {
    data?: FacebookPageEntry[];
    error?: { message: string };
  };

  if (!pagesRes.ok || pagesData.error) {
    throw new Error(
      pagesData.error?.message || "Failed to discover Facebook Pages via /me/accounts."
    );
  }

  const pages = pagesData.data ?? [];
  const eligiblePages = pages.filter((page) => {
    if (!page.access_token || !page.id) return false;
    if (!page.tasks || page.tasks.length === 0) return true;
    return page.tasks.includes("CREATE_CONTENT") || page.tasks.includes("MANAGE");
  });

  if (eligiblePages.length === 0) {
    throw new Error(
      "No eligible Facebook Pages with publishing permissions (CREATE_CONTENT or MANAGE) were found."
    );
  }

  const connectedAccounts: PublicSocialAccount[] = [];
  for (const page of eligiblePages) {
    const slug = page.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ".")
      .replace(/^\.+|\.+$/g, "");

    const saved = AccountService.upsertConnectedAccount({
      platform: "facebook",
      externalAccountId: String(page.id),
      accountName: page.name,
      accountHandle: slug ? `@${slug}` : `page:${page.id}`,
      accountType: "PAGE",
      avatarUrl: page.picture?.data?.url ?? null,
      accessToken: page.access_token,
      tokenExpiresAt: null, // Page tokens derived from long-lived user tokens do not expire on a fixed timer
      scopes: grantedScopes,
      metadata: {
        pageId: String(page.id),
        category: page.category ?? null,
        tasks: page.tasks ?? [],
        fbUserId,
        graphVersion: config.graphVersion,
      },
    });
    connectedAccounts.push(saved);
  }

  return connectedAccounts;
}
