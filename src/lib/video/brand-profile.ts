import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { BrandProfileRecord, VideoFingerprint } from "@/lib/video/types";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toBrandRecord(row: any): BrandProfileRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    website: row.website ?? null,
    industry: row.industry,
    targetAudience: row.target_audience,
    brandVoice: row.brand_voice,
    primaryColor: row.primary_color,
    secondaryColor: row.secondary_color,
    accentColor: row.accent_color,
    logoUrl: row.logo_url ?? null,
    typography: row.typography,
    preferredDirection: (row.preferred_direction || "kinetic-camera-world") as VideoFingerprint,
    forbiddenClaims: parseJson<string[]>(row.forbidden_claims, []),
    ctaPreferences: row.cta_preferences,
    socialProfiles: parseJson<Record<string, string>>(row.social_profiles, {}),
    approvedMediaIds: parseJson<string[]>(row.approved_media_ids, []),
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class BrandProfileService {
  static listProfiles(): BrandProfileRecord[] {
    const db = getDb();
    const rows = db
      .prepare("SELECT * FROM brand_profiles ORDER BY is_default DESC, updated_at DESC")
      .all() as any[];
    return rows.map(toBrandRecord);
  }

  static getProfileById(id: string): BrandProfileRecord | null {
    const db = getDb();
    const row = db.prepare("SELECT * FROM brand_profiles WHERE id = ?").get(id) as any;
    return row ? toBrandRecord(row) : null;
  }

  static getDefaultProfile(): BrandProfileRecord | null {
    const db = getDb();
    const row = db
      .prepare("SELECT * FROM brand_profiles ORDER BY is_default DESC, updated_at DESC LIMIT 1")
      .get() as any;
    return row ? toBrandRecord(row) : null;
  }

  static upsertProfile(input: {
    id?: string;
    name: string;
    description: string;
    website?: string | null;
    industry: string;
    targetAudience: string;
    brandVoice: string;
    primaryColor?: string;
    secondaryColor?: string;
    accentColor?: string;
    logoUrl?: string | null;
    typography?: string;
    preferredDirection?: VideoFingerprint;
    forbiddenClaims?: string[];
    ctaPreferences?: string;
    socialProfiles?: Record<string, string>;
    approvedMediaIds?: string[];
    isDefault?: boolean;
  }): BrandProfileRecord {
    const db = getDb();
    const now = new Date().toISOString();
    const id = input.id || randomUUID();

    if (input.isDefault) {
      db.prepare("UPDATE brand_profiles SET is_default = 0").run();
    }

    const existing = input.id ? this.getProfileById(input.id) : null;
    if (existing) {
      db.prepare(`
        UPDATE brand_profiles
        SET name = ?, description = ?, website = ?, industry = ?, target_audience = ?,
            brand_voice = ?, primary_color = ?, secondary_color = ?, accent_color = ?,
            logo_url = ?, typography = ?, preferred_direction = ?, forbidden_claims = ?,
            cta_preferences = ?, social_profiles = ?, approved_media_ids = ?, is_default = ?,
            updated_at = ?
        WHERE id = ?
      `).run(
        input.name.trim(),
        input.description.trim(),
        input.website ?? null,
        input.industry.trim(),
        input.targetAudience.trim(),
        input.brandVoice.trim(),
        input.primaryColor || "#0f172a",
        input.secondaryColor || "#38bdf8",
        input.accentColor || "#f59e0b",
        input.logoUrl ?? null,
        input.typography || "Inter, system-ui, sans-serif",
        input.preferredDirection || "kinetic-camera-world",
        JSON.stringify(input.forbiddenClaims ?? []),
        input.ctaPreferences || "Learn more via the link in bio.",
        JSON.stringify(input.socialProfiles ?? {}),
        JSON.stringify(input.approvedMediaIds ?? []),
        input.isDefault ? 1 : 0,
        now,
        id
      );
    } else {
      db.prepare(`
        INSERT INTO brand_profiles (
          id, name, description, website, industry, target_audience, brand_voice,
          primary_color, secondary_color, accent_color, logo_url, typography,
          preferred_direction, forbidden_claims, cta_preferences, social_profiles,
          approved_media_ids, is_default, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.name.trim(),
        input.description.trim(),
        input.website ?? null,
        input.industry.trim(),
        input.targetAudience.trim(),
        input.brandVoice.trim(),
        input.primaryColor || "#0f172a",
        input.secondaryColor || "#38bdf8",
        input.accentColor || "#f59e0b",
        input.logoUrl ?? null,
        input.typography || "Inter, system-ui, sans-serif",
        input.preferredDirection || "kinetic-camera-world",
        JSON.stringify(input.forbiddenClaims ?? []),
        input.ctaPreferences || "Learn more via the link in bio.",
        JSON.stringify(input.socialProfiles ?? {}),
        JSON.stringify(input.approvedMediaIds ?? []),
        input.isDefault ? 1 : 0,
        now,
        now
      );
    }

    return this.getProfileById(id)!;
  }
}
