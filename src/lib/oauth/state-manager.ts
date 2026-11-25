import crypto from "node:crypto";
import { getDb, withTransaction } from "@/lib/db";
import { SocialPlatform } from "@/lib/services/post";

export class OAuthStateError extends Error {
  readonly code: string;

  constructor(message: string, code: string = "INVALID_OAUTH_STATE") {
    super(message);
    this.name = "OAuthStateError";
    this.code = code;
  }
}

export interface CreateOAuthStateInput {
  platform: SocialPlatform;
  redirectUri: string;
  usePkce?: boolean;
  metadata?: Record<string, unknown>;
  ttlSeconds?: number;
}

export interface CreatedOAuthState {
  state: string;
  codeChallenge?: string;
  codeChallengeMethod?: "S256";
  expiresAt: string;
}

export interface ConsumedOAuthState {
  state: string;
  platform: SocialPlatform;
  codeVerifier: string | null;
  redirectUri: string;
  metadata: Record<string, unknown>;
}

/**
 * Validates that a redirect URI is well-formed and restricted to allowed local/configured origins.
 */
export function validateRedirectUri(redirectUri: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    throw new OAuthStateError("Invalid redirect_uri format.", "INVALID_REDIRECT_URI");
  }

  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  const isHttps = parsed.protocol === "https:";

  if (!isLocalHttp && !isHttps) {
    throw new OAuthStateError(
      "redirect_uri must use HTTPS (or http://localhost / http://127.0.0.1 for local development).",
      "INSECURE_REDIRECT_URI"
    );
  }

  const allowedOriginsEnv = process.env.OAUTH_ALLOWED_REDIRECT_ORIGINS;
  const appBaseUrl = process.env.APP_BASE_URL;
  const publicBaseUrl = process.env.PUBLIC_BASE_URL;

  const allowedOrigins = new Set<string>();
  if (appBaseUrl) {
    try {
      allowedOrigins.add(new URL(appBaseUrl).origin);
    } catch {
      /* ignore invalid optional env */
    }
  }
  if (publicBaseUrl) {
    try {
      allowedOrigins.add(new URL(publicBaseUrl).origin);
    } catch {
      /* ignore invalid optional env */
    }
  }
  if (allowedOriginsEnv) {
    for (const item of allowedOriginsEnv.split(",")) {
      const trimmed = item.trim();
      if (trimmed) {
        try {
          allowedOrigins.add(new URL(trimmed).origin);
        } catch {
          /* ignore */
        }
      }
    }
  }

  if (allowedOrigins.size > 0 && !allowedOrigins.has(parsed.origin) && !isLocalHttp) {
    throw new OAuthStateError(
      `redirect_uri origin "${parsed.origin}" is not in allowed origins.`,
      "DISALLOWED_REDIRECT_URI"
    );
  }

  return parsed;
}

export class OAuthStateManager {
  static createState(input: CreateOAuthStateInput): CreatedOAuthState {
    validateRedirectUri(input.redirectUri);

    const db = getDb();
    const now = new Date();
    const ttl = input.ttlSeconds ?? 600; // 10 minutes default
    const expiresAt = new Date(now.getTime() + ttl * 1000).toISOString();
    const state = crypto.randomBytes(32).toString("base64url");

    let codeVerifier: string | null = null;
    let codeChallenge: string | undefined;

    if (input.usePkce) {
      codeVerifier = crypto.randomBytes(48).toString("base64url");
      codeChallenge = crypto
        .createHash("sha256")
        .update(codeVerifier)
        .digest("base64url");
    }

    db.prepare(`
      INSERT INTO oauth_states (
        state, platform, code_verifier, redirect_uri, metadata, expires_at, used_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
    `).run(
      state,
      input.platform,
      codeVerifier,
      input.redirectUri,
      JSON.stringify(input.metadata ?? {}),
      expiresAt,
      now.toISOString()
    );

    return {
      state,
      codeChallenge,
      codeChallengeMethod: input.usePkce ? "S256" : undefined,
      expiresAt,
    };
  }

  /**
   * Atomically consumes a single-use OAuth state, verifying platform, expiry, and optional redirect URI.
   */
  static consumeState(
    state: string,
    expectedPlatform: SocialPlatform,
    expectedRedirectUri?: string
  ): ConsumedOAuthState {
    if (!state || typeof state !== "string") {
      throw new OAuthStateError("Missing OAuth state parameter.", "MISSING_STATE");
    }

    const db = getDb();
    const nowIso = new Date().toISOString();

    return withTransaction(() => {
      const row = db
        .prepare("SELECT * FROM oauth_states WHERE state = ?")
        .get(state) as
        | {
            state: string;
            platform: SocialPlatform;
            code_verifier: string | null;
            redirect_uri: string;
            metadata: string;
            expires_at: string;
            used_at: string | null;
          }
        | undefined;

      if (!row) {
        throw new OAuthStateError("Unknown or invalid OAuth state.", "UNKNOWN_STATE");
      }

      if (row.used_at !== null) {
        throw new OAuthStateError("OAuth state has already been used.", "REUSED_STATE");
      }

      if (row.platform !== expectedPlatform) {
        throw new OAuthStateError(
          `OAuth state platform mismatch (expected ${expectedPlatform}, got ${row.platform}).`,
          "PLATFORM_MISMATCH"
        );
      }

      if (row.expires_at <= nowIso) {
        throw new OAuthStateError("OAuth state has expired. Please restart connection.", "EXPIRED_STATE");
      }

      if (expectedRedirectUri && row.redirect_uri !== expectedRedirectUri) {
        throw new OAuthStateError("OAuth redirect_uri mismatch.", "REDIRECT_MISMATCH");
      }

      const updateRes = db
        .prepare("UPDATE oauth_states SET used_at = ? WHERE state = ? AND used_at IS NULL")
        .run(nowIso, state);

      if (Number(updateRes.changes) === 0) {
        throw new OAuthStateError("OAuth state race detected (already consumed).", "REUSED_STATE");
      }

      let parsedMetadata: Record<string, unknown> = {};
      try {
        parsedMetadata = JSON.parse(row.metadata || "{}");
      } catch {
        parsedMetadata = {};
      }

      return {
        state: row.state,
        platform: row.platform,
        codeVerifier: row.code_verifier,
        redirectUri: row.redirect_uri,
        metadata: parsedMetadata,
      };
    }, db);
  }

  static pruneExpiredStates(): number {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const res = db.prepare("DELETE FROM oauth_states WHERE expires_at <= ?").run(nowIso);
    return Number(res.changes);
  }
}
