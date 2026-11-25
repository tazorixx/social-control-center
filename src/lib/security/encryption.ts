import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96-bit recommended nonce for GCM
const AUTH_TAG_LENGTH = 16;

function assertServerOnly(): void {
  if (typeof window !== "undefined") {
    throw new Error("SECURITY VIOLATION: Token encryption/decryption is strictly server-only.");
  }
}

export function getCurrentKeyVersion(): number {
  assertServerOnly();
  const raw = process.env.APP_ENCRYPTION_KEY_VERSION?.trim();
  if (!raw) return 1;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`Invalid APP_ENCRYPTION_KEY_VERSION: "${raw}"`);
  }
  return parsed;
}

function parseKeyMaterial(rawKey: string, label: string): Buffer {
  const trimmed = rawKey.trim();
  // 64 hex characters -> 32 bytes
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  // Base64 -> validate strict base64 format and check if 32 bytes
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    const b64 = Buffer.from(trimmed, "base64");
    if (b64.length === 32) {
      return b64;
    }
  }
  throw new Error(
    `${label} must be a 32-byte key encoded as 64 hex chars or 44-char base64.`
  );
}

export function getEncryptionKeyForVersion(version: number): Buffer {
  assertServerOnly();

  const versionedEnvName = `APP_ENCRYPTION_KEY_V${version}`;
  const versionedRaw = process.env[versionedEnvName];
  if (versionedRaw && versionedRaw.trim().length > 0) {
    return parseKeyMaterial(versionedRaw, versionedEnvName);
  }

  if (version === 1 && process.env.APP_ENCRYPTION_KEY && process.env.APP_ENCRYPTION_KEY.trim().length > 0) {
    return parseKeyMaterial(process.env.APP_ENCRYPTION_KEY, "APP_ENCRYPTION_KEY");
  }

  throw new Error(
    `Encryption key missing for version ${version}. Set ${versionedEnvName}` +
      (version === 1 ? " or APP_ENCRYPTION_KEY" : "") +
      " in your environment."
  );
}

export interface EncryptedTokenResult {
  ciphertext: string;
  keyVersion: number;
}

/**
 * Encrypts a token using AES-256-GCM with a unique random 12-byte nonce
 * and key-versioned AAD binding.
 * Format: v{version}:{iv_b64url}:{tag_b64url}:{cipher_b64url}
 */
export function encryptToken(plaintext: string): EncryptedTokenResult {
  assertServerOnly();
  if (!plaintext || typeof plaintext !== "string") {
    throw new Error("Cannot encrypt an empty token.");
  }

  const keyVersion = getCurrentKeyVersion();
  const key = getEncryptionKeyForVersion(keyVersion);
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  cipher.setAAD(Buffer.from(`v${keyVersion}`, "utf8"));

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  const encoded = [
    `v${keyVersion}`,
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");

  return {
    ciphertext: encoded,
    keyVersion,
  };
}

/**
 * Decrypts a versioned AES-256-GCM token payload and verifies its auth tag.
 */
export function decryptToken(payload: string): string {
  assertServerOnly();
  if (!payload || typeof payload !== "string") {
    throw new Error("Encrypted token payload is missing.");
  }

  const parts = payload.split(":");
  if (parts.length !== 4 || !/^v\d+$/.test(parts[0])) {
    throw new Error("Invalid encrypted token format.");
  }

  const version = Number.parseInt(parts[0].slice(1), 10);
  if (!Number.isInteger(version) || version < 1) {
    throw new Error("Invalid key version in encrypted token.");
  }

  const iv = Buffer.from(parts[1], "base64url");
  const authTag = Buffer.from(parts[2], "base64url");
  const ciphertext = Buffer.from(parts[3], "base64url");

  if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error("Corrupted token nonce or authentication tag.");
  }

  const key = getEncryptionKeyForVersion(version);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAAD(Buffer.from(`v${version}`, "utf8"));
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/**
 * Re-encrypts a token using the current active key version if needed.
 */
export function rotateEncryptedToken(payload: string): EncryptedTokenResult & { rotated: boolean } {
  assertServerOnly();
  const currentVersion = getCurrentKeyVersion();
  const parts = payload.split(":");
  const payloadVersion = parts[0]?.startsWith("v") ? Number.parseInt(parts[0].slice(1), 10) : 0;

  const plaintext = decryptToken(payload);
  if (payloadVersion === currentVersion) {
    return {
      ciphertext: payload,
      keyVersion: currentVersion,
      rotated: false,
    };
  }

  const reEncrypted = encryptToken(plaintext);
  return {
    ...reEncrypted,
    rotated: true,
  };
}

export function redactToken(value: string | null | undefined): string {
  if (!value) return "[empty]";
  if (value.length <= 8) return "***";
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}
