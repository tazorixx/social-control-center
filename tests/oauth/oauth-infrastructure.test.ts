import { describe, it, expect, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import { initDatabase, closeDatabase } from "@/lib/db";
import {
  encryptToken,
  decryptToken,
  rotateEncryptedToken,
  redactToken,
} from "@/lib/security/encryption";
import {
  OAuthStateManager,
  OAuthStateError,
  validateRedirectUri,
} from "@/lib/oauth/state-manager";
import { AccountService } from "@/lib/services/account";

const KEY_V1 = crypto.randomBytes(32).toString("hex");
const KEY_V2 = crypto.randomBytes(32).toString("hex");

describe("Phase 2 — OAuth Infrastructure & AES-256-GCM Token Security", () => {
  const originalKey = process.env.APP_ENCRYPTION_KEY;
  const originalKeyV1 = process.env.APP_ENCRYPTION_KEY_V1;
  const originalKeyV2 = process.env.APP_ENCRYPTION_KEY_V2;
  const originalVersion = process.env.APP_ENCRYPTION_KEY_VERSION;

  beforeEach(() => {
    initDatabase(":memory:");
    process.env.APP_ENCRYPTION_KEY = KEY_V1;
    process.env.APP_ENCRYPTION_KEY_V1 = KEY_V1;
    process.env.APP_ENCRYPTION_KEY_V2 = KEY_V2;
    process.env.APP_ENCRYPTION_KEY_VERSION = "1";
  });

  afterEach(() => {
    closeDatabase();
    if (originalKey === undefined) delete process.env.APP_ENCRYPTION_KEY;
    else process.env.APP_ENCRYPTION_KEY = originalKey;
    if (originalKeyV1 === undefined) delete process.env.APP_ENCRYPTION_KEY_V1;
    else process.env.APP_ENCRYPTION_KEY_V1 = originalKeyV1;
    if (originalKeyV2 === undefined) delete process.env.APP_ENCRYPTION_KEY_V2;
    else process.env.APP_ENCRYPTION_KEY_V2 = originalKeyV2;
    if (originalVersion === undefined) delete process.env.APP_ENCRYPTION_KEY_VERSION;
    else process.env.APP_ENCRYPTION_KEY_VERSION = originalVersion;
  });

  it("encrypts with unique 12-byte nonce per call and decrypts accurately", () => {
    const token = "EAABsbCS1iHgBA_super_secret_token_value";
    const enc1 = encryptToken(token);
    const enc2 = encryptToken(token);

    expect(enc1.keyVersion).toBe(1);
    expect(enc1.ciphertext).not.toBe(enc2.ciphertext);
    expect(enc1.ciphertext).not.toContain(token);
    expect(decryptToken(enc1.ciphertext)).toBe(token);
    expect(decryptToken(enc2.ciphertext)).toBe(token);
  });

  it("rejects tampered ciphertext or authentication tags", () => {
    const enc = encryptToken("secret-token-123");
    const parts = enc.ciphertext.split(":");
    // Corrupt first character of ciphertext (guarantees byte mutation in base64url)
    const first = parts[3];
    parts[3] = (first.startsWith("A") ? "B" : "A") + first.slice(1);
    const tampered = parts.join(":");

    expect(() => decryptToken(tampered)).toThrow();
  });

  it("supports key versioning and safe token rotation V1 -> V2", () => {
    const encV1 = encryptToken("rotatable-secret-token");
    expect(encV1.ciphertext.startsWith("v1:")).toBe(true);

    process.env.APP_ENCRYPTION_KEY_VERSION = "2";
    // Can still decrypt V1
    expect(decryptToken(encV1.ciphertext)).toBe("rotatable-secret-token");

    // Rotate to V2
    const rotated = rotateEncryptedToken(encV1.ciphertext);
    expect(rotated.rotated).toBe(true);
    expect(rotated.keyVersion).toBe(2);
    expect(rotated.ciphertext.startsWith("v2:")).toBe(true);
    expect(decryptToken(rotated.ciphertext)).toBe("rotatable-secret-token");
  });

  it("redacts sensitive tokens safely for logging", () => {
    expect(redactToken("EAABsbCS1iHgBA1234567890")).toBe("EAAB...7890");
    expect(redactToken("short")).toBe("***");
    expect(redactToken(null)).toBe("[empty]");
  });

  it("enforces single-use, platform match, and PKCE on OAuthStateManager", () => {
    const created = OAuthStateManager.createState({
      platform: "instagram",
      redirectUri: "http://127.0.0.1:3000/api/auth/instagram/callback",
      usePkce: true,
    });

    expect(created.state.length).toBeGreaterThan(20);
    expect(created.codeChallenge).toBeDefined();
    expect(created.codeChallengeMethod).toBe("S256");

    // Platform mismatch fails without consuming
    expect(() =>
      OAuthStateManager.consumeState(created.state, "facebook")
    ).toThrow(OAuthStateError);

    // Valid consume succeeds
    const consumed = OAuthStateManager.consumeState(
      created.state,
      "instagram",
      "http://127.0.0.1:3000/api/auth/instagram/callback"
    );
    expect(consumed.platform).toBe("instagram");
    expect(consumed.codeVerifier).toBeTruthy();

    // Second consume MUST fail (single-use)
    expect(() =>
      OAuthStateManager.consumeState(created.state, "instagram")
    ).toThrow(/already been used/);
  });

  it("rejects expired OAuth states and insecure redirect URIs", () => {
    const created = OAuthStateManager.createState({
      platform: "facebook",
      redirectUri: "http://127.0.0.1:3000/api/auth/facebook/callback",
      ttlSeconds: -10, // Already expired
    });

    expect(() =>
      OAuthStateManager.consumeState(created.state, "facebook")
    ).toThrow(/expired/);

    expect(() => validateRedirectUri("http://evil.example.com/callback")).toThrow(
      OAuthStateError
    );
    expect(() => validateRedirectUri("javascript:alert(1)")).toThrow(
      OAuthStateError
    );
    expect(() =>
      validateRedirectUri("https://app.example.com/api/auth/instagram/callback")
    ).not.toThrow();
  });

  it("stores encrypted tokens in AccountService without exposing them in public DTOs and wipes on disconnect", () => {
    const secret = "IGQVJ_live_access_token_abcdef";
    const account = AccountService.upsertConnectedAccount({
      platform: "instagram",
      externalAccountId: "17841400001234",
      accountName: "Hermes Studio",
      accountHandle: "@hermes.studio",
      accountType: "BUSINESS",
      accessToken: secret,
      tokenExpiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
      scopes: ["instagram_business_basic", "instagram_business_content_publish"],
    });

    expect(account.status).toBe("ACTIVE");
    expect(account.tokenHealth).toBe("HEALTHY");
    // Public DTO must never contain token material
    const json = JSON.stringify(account);
    expect(json).not.toContain(secret);
    expect((account as any).encrypted_access_token).toBeUndefined();

    // Server-side retrieval decrypts properly
    const creds = AccountService.getServerCredentials(account.id);
    expect(creds.accessToken).toBe(secret);

    // Key rotation updates active accounts
    process.env.APP_ENCRYPTION_KEY_VERSION = "2";
    const rotResult = AccountService.rotateAllTokens();
    expect(rotResult.rotatedCount).toBe(1);
    expect(AccountService.getServerCredentials(account.id).accessToken).toBe(secret);

    // Disconnect wipes encrypted tokens and blocks credential retrieval
    const disconnected = AccountService.disconnectAccount(account.id);
    expect(disconnected?.status).toBe("DISCONNECTED");
    expect(disconnected?.tokenHealth).toBe("DISCONNECTED");
    expect(() => AccountService.getServerCredentials(account.id)).toThrow(/disconnected/);
  });
});
