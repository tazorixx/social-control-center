import { randomUUID } from "node:crypto";
import { getDb, withTransaction } from "@/lib/db";
import { SocialPlatform } from "@/lib/services/post";
import {
  encryptToken,
  decryptToken,
  rotateEncryptedToken,
} from "@/lib/security/encryption";

export type SocialAccountStatus = "ACTIVE" | "EXPIRED" | "DISCONNECTED" | "ERROR";
export type TokenHealth = "HEALTHY" | "EXPIRING_SOON" | "EXPIRED" | "DISCONNECTED" | "ERROR";

export interface PublicSocialAccount {
  id: string;
  platform: SocialPlatform;
  externalAccountId: string | null;
  accountName: string;
  accountHandle: string;
  accountType: string | null;
  avatarUrl: string | null;
  scopes: string[];
  status: SocialAccountStatus;
  tokenHealth: TokenHealth;
  tokenExpiresAt: string | null;
  lastVerifiedAt: string | null;
  lastError: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertAccountInput {
  platform: SocialPlatform;
  externalAccountId: string;
  accountName: string;
  accountHandle: string;
  accountType?: string | null;
  avatarUrl?: string | null;
  accessToken: string;
  refreshToken?: string | null;
  tokenExpiresAt?: string | null;
  scopes: string[];
  metadata?: Record<string, unknown>;
}

interface RawSocialAccountRow {
  id: string;
  platform: SocialPlatform;
  external_account_id: string | null;
  account_name: string;
  account_handle: string;
  account_type: string | null;
  avatar_url: string | null;
  encrypted_access_token: string;
  encrypted_refresh_token: string | null;
  token_expires_at: string | null;
  scopes: string;
  status: SocialAccountStatus;
  metadata: string;
  key_version: number;
  last_verified_at: string | null;
  last_error: string | null;
  disconnected_at: string | null;
  created_at: string;
  updated_at: string;
}

function computeTokenHealth(row: RawSocialAccountRow): TokenHealth {
  if (row.status === "DISCONNECTED") return "DISCONNECTED";
  if (row.status === "ERROR") return "ERROR";
  if (row.status === "EXPIRED") return "EXPIRED";

  if (row.token_expires_at) {
    const expiresMs = new Date(row.token_expires_at).getTime();
    const nowMs = Date.now();
    if (expiresMs <= nowMs) return "EXPIRED";
    // Warn if expiring within 7 days
    if (expiresMs - nowMs <= 7 * 24 * 60 * 60 * 1000) {
      return "EXPIRING_SOON";
    }
  }
  return "HEALTHY";
}

function toPublicAccount(row: RawSocialAccountRow): PublicSocialAccount {
  let scopes: string[] = [];
  try {
    scopes = JSON.parse(row.scopes || "[]");
  } catch {
    scopes = [];
  }

  let metadata: Record<string, unknown> = {};
  try {
    metadata = JSON.parse(row.metadata || "{}");
  } catch {
    metadata = {};
  }

  return {
    id: row.id,
    platform: row.platform,
    externalAccountId: row.external_account_id,
    accountName: row.account_name,
    accountHandle: row.account_handle,
    accountType: row.account_type,
    avatarUrl: row.avatar_url,
    scopes,
    status: row.status,
    tokenHealth: computeTokenHealth(row),
    tokenExpiresAt: row.token_expires_at,
    lastVerifiedAt: row.last_verified_at,
    lastError: row.last_error,
    metadata,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class AccountService {
  static upsertConnectedAccount(input: UpsertAccountInput): PublicSocialAccount {
    const db = getDb();
    const now = new Date().toISOString();

    const encAccess = encryptToken(input.accessToken);
    const encRefresh = input.refreshToken ? encryptToken(input.refreshToken) : null;

    return withTransaction(() => {
      const existing = db
        .prepare(
          "SELECT id FROM social_accounts WHERE platform = ? AND external_account_id = ?"
        )
        .get(input.platform, input.externalAccountId) as { id: string } | undefined;

      const accountId = existing?.id ?? randomUUID();

      if (existing) {
        db.prepare(`
          UPDATE social_accounts
          SET account_name = ?,
              account_handle = ?,
              account_type = ?,
              avatar_url = ?,
              encrypted_access_token = ?,
              encrypted_refresh_token = ?,
              token_expires_at = ?,
              scopes = ?,
              status = 'ACTIVE',
              metadata = ?,
              key_version = ?,
              last_verified_at = ?,
              last_error = NULL,
              disconnected_at = NULL,
              updated_at = ?
          WHERE id = ?
        `).run(
          input.accountName,
          input.accountHandle,
          input.accountType ?? null,
          input.avatarUrl ?? null,
          encAccess.ciphertext,
          encRefresh?.ciphertext ?? null,
          input.tokenExpiresAt ?? null,
          JSON.stringify(input.scopes),
          JSON.stringify(input.metadata ?? {}),
          encAccess.keyVersion,
          now,
          now,
          accountId
        );
      } else {
        db.prepare(`
          INSERT INTO social_accounts (
            id, platform, external_account_id, account_name, account_handle, account_type,
            avatar_url, encrypted_access_token, encrypted_refresh_token, token_expires_at,
            scopes, status, metadata, key_version, last_verified_at, last_error, disconnected_at,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, NULL, NULL, ?, ?)
        `).run(
          accountId,
          input.platform,
          input.externalAccountId,
          input.accountName,
          input.accountHandle,
          input.accountType ?? null,
          input.avatarUrl ?? null,
          encAccess.ciphertext,
          encRefresh?.ciphertext ?? null,
          input.tokenExpiresAt ?? null,
          JSON.stringify(input.scopes),
          JSON.stringify(input.metadata ?? {}),
          encAccess.keyVersion,
          now,
          now,
          now
        );
      }

      db.prepare(`
        INSERT INTO audit_logs (id, action, entity_type, entity_id, actor, details, created_at)
        VALUES (?, 'ACCOUNT_CONNECTED', 'account', ?, 'Owner', ?, ?)
      `).run(
        randomUUID(),
        accountId,
        JSON.stringify({
          platform: input.platform,
          handle: input.accountHandle,
          externalAccountId: input.externalAccountId,
          scopes: input.scopes,
        }),
        now
      );

      const saved = db
        .prepare("SELECT * FROM social_accounts WHERE id = ?")
        .get(accountId) as unknown as RawSocialAccountRow;
      return toPublicAccount(saved);
    }, db);
  }

  static listAccounts(platform?: SocialPlatform): PublicSocialAccount[] {
    const db = getDb();
    let rows: RawSocialAccountRow[];
    if (platform) {
      rows = db
        .prepare("SELECT * FROM social_accounts WHERE platform = ? ORDER BY updated_at DESC")
        .all(platform) as unknown as RawSocialAccountRow[];
    } else {
      rows = db
        .prepare("SELECT * FROM social_accounts ORDER BY updated_at DESC")
        .all() as unknown as RawSocialAccountRow[];
    }
    return rows.map(toPublicAccount);
  }

  static getAccountById(id: string): PublicSocialAccount | null {
    const db = getDb();
    const row = db
      .prepare("SELECT * FROM social_accounts WHERE id = ?")
      .get(id) as unknown as RawSocialAccountRow | undefined;
    return row ? toPublicAccount(row) : null;
  }

  /**
   * Server-only token retrieval for publishing providers and token refreshers.
   * Never expose this result to API responses or frontend code.
   */
  static getServerCredentials(accountId: string): {
    account: PublicSocialAccount;
    accessToken: string;
    refreshToken: string | null;
  } {
    const db = getDb();
    const row = db
      .prepare("SELECT * FROM social_accounts WHERE id = ?")
      .get(accountId) as unknown as RawSocialAccountRow | undefined;

    if (!row) {
      throw new Error(`Social account "${accountId}" not found.`);
    }
    if (row.status === "DISCONNECTED" || !row.encrypted_access_token) {
      throw new Error(`Social account "${row.account_handle}" is disconnected.`);
    }

    const accessToken = decryptToken(row.encrypted_access_token);
    const refreshToken = row.encrypted_refresh_token
      ? decryptToken(row.encrypted_refresh_token)
      : null;

    return {
      account: toPublicAccount(row),
      accessToken,
      refreshToken,
    };
  }

  static updateTokens(
    accountId: string,
    accessToken: string,
    tokenExpiresAt: string | null,
    refreshToken?: string | null
  ): PublicSocialAccount {
    const db = getDb();
    const now = new Date().toISOString();
    const encAccess = encryptToken(accessToken);
    const encRefresh = refreshToken ? encryptToken(refreshToken) : undefined;

    db.prepare(`
      UPDATE social_accounts
      SET encrypted_access_token = ?,
          encrypted_refresh_token = COALESCE(?, encrypted_refresh_token),
          token_expires_at = ?,
          status = 'ACTIVE',
          key_version = ?,
          last_verified_at = ?,
          last_error = NULL,
          updated_at = ?
      WHERE id = ?
    `).run(
      encAccess.ciphertext,
      encRefresh?.ciphertext ?? null,
      tokenExpiresAt,
      encAccess.keyVersion,
      now,
      now,
      accountId
    );

    const row = db
      .prepare("SELECT * FROM social_accounts WHERE id = ?")
      .get(accountId) as unknown as RawSocialAccountRow;
    return toPublicAccount(row);
  }

  static markAccountStatus(
    accountId: string,
    status: SocialAccountStatus,
    lastError?: string | null
  ): PublicSocialAccount | null {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE social_accounts
      SET status = ?,
          last_error = ?,
          last_verified_at = CASE WHEN ? = 'ACTIVE' THEN ? ELSE last_verified_at END,
          updated_at = ?
      WHERE id = ?
    `).run(status, lastError ?? null, status, now, now, accountId);

    const row = db
      .prepare("SELECT * FROM social_accounts WHERE id = ?")
      .get(accountId) as unknown as RawSocialAccountRow | undefined;
    return row ? toPublicAccount(row) : null;
  }

  /**
   * Disconnects an account and wipes encrypted token material from SQLite.
   */
  static disconnectAccount(accountId: string): PublicSocialAccount | null {
    const db = getDb();
    const now = new Date().toISOString();

    return withTransaction(() => {
      const existing = db
        .prepare("SELECT id, platform, account_handle FROM social_accounts WHERE id = ?")
        .get(accountId) as { id: string; platform: string; account_handle: string } | undefined;

      if (!existing) return null;

      db.prepare(`
        UPDATE social_accounts
        SET status = 'DISCONNECTED',
            encrypted_access_token = '',
            encrypted_refresh_token = NULL,
            token_expires_at = NULL,
            disconnected_at = ?,
            last_error = NULL,
            updated_at = ?
        WHERE id = ?
      `).run(now, now, accountId);

      db.prepare(`
        INSERT INTO audit_logs (id, action, entity_type, entity_id, actor, details, created_at)
        VALUES (?, 'ACCOUNT_DISCONNECTED', 'account', ?, 'Owner', ?, ?)
      `).run(
        randomUUID(),
        accountId,
        JSON.stringify({ platform: existing.platform, handle: existing.account_handle }),
        now
      );

      const row = db
        .prepare("SELECT * FROM social_accounts WHERE id = ?")
        .get(accountId) as unknown as RawSocialAccountRow;
      return toPublicAccount(row);
    }, db);
  }

  /**
   * Rotates all active encrypted tokens to the current APP_ENCRYPTION_KEY_VERSION.
   */
  static rotateAllTokens(): { rotatedCount: number } {
    const db = getDb();
    const now = new Date().toISOString();

    return withTransaction(() => {
      const rows = db
        .prepare(
          "SELECT id, encrypted_access_token, encrypted_refresh_token FROM social_accounts WHERE status != 'DISCONNECTED' AND encrypted_access_token != ''"
        )
        .all() as Array<{
        id: string;
        encrypted_access_token: string;
        encrypted_refresh_token: string | null;
      }>;

      let rotatedCount = 0;
      for (const row of rows) {
        const accessRot = rotateEncryptedToken(row.encrypted_access_token);
        const refreshRot = row.encrypted_refresh_token
          ? rotateEncryptedToken(row.encrypted_refresh_token)
          : null;

        if (accessRot.rotated || refreshRot?.rotated) {
          db.prepare(`
            UPDATE social_accounts
            SET encrypted_access_token = ?,
                encrypted_refresh_token = ?,
                key_version = ?,
                updated_at = ?
            WHERE id = ?
          `).run(
            accessRot.ciphertext,
            refreshRot ? refreshRot.ciphertext : null,
            accessRot.keyVersion,
            now,
            row.id
          );
          rotatedCount++;
        }
      }

      return { rotatedCount };
    }, db);
  }
}
