import { test, expect, Page } from "@playwright/test";
import { initDatabase, closeDatabase } from "../../src/lib/db";
import { randomUUID } from "node:crypto";
import path from "node:path";

async function navigateTo(page: Page, sectionName: string, isMobile: boolean) {
  if (isMobile) {
    const menuBtn = page.locator("button.mobile-menu");
    if (await menuBtn.isVisible()) {
      await menuBtn.click();
      await page.waitForTimeout(150);
    }
  }
  await page.locator(`.sidebar button:has-text("${sectionName}")`).first().click();
  await page.waitForTimeout(250);
}

test.describe("AI Growth Intelligence Dashboard E2E Flows", () => {
  const dbPath = path.resolve(process.cwd(), "data", "social_control.db");

  test.beforeAll(() => {
    const db = initDatabase(dbPath);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO growth_trends (
        id, trend_name, platform, industry, niche, content_format, evidence_url, source_name,
        discovered_at, published_or_period, growth_evidence, competition_level, saturation_status,
        brand_relevance, suggested_opportunity, confidence_score, verified_observations, ai_interpretation, created_at
      ) VALUES (?, 'E2E Short-Form Workflow Trend', 'instagram', 'Tech', 'Creator Tools', 'Reel / Carousel',
        'https://trends.google.com/trending/rss?geo=US', 'Google Trends', ?, ?, '{"approxSearchTraffic":"20K+"}',
        'LOW', 'EMERGING', 'High relevance', 'Create an original 30s Reel breakdown.', 0.88,
        '["Source: Google Trends"]', 'Early curiosity signal.', ?)
    `).run(`trend-e2e-${randomUUID().slice(0, 6)}`, now, now, now);
    closeDatabase();
  });

  test("1. Renders AI Growth Intelligence tabs, zero-cost badge, and trend card", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "AI Growth Intelligence", isMobile);

    await expect(page.locator("h1:has-text('AI Growth Intelligence.')")).toBeVisible();
    await expect(page.locator("text=Spend: ₹0.00")).toBeVisible();
    await expect(page.locator("button:has-text('Hook Library')")).toBeVisible();
    await expect(page.locator("button:has-text('Weekly Growth Report')")).toBeVisible();
    await expect(page.locator("button:has-text('Research History')")).toBeVisible();
    await expect(page.locator("text=E2E Short-Form Workflow Trend").first()).toBeVisible();
  });

  test("2. Converts a trend into a Content Studio DRAFT via Create Content From This", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "AI Growth Intelligence", isMobile);

    const convertBtn = page.locator("button:has-text('Create Content From This')").first();
    await expect(convertBtn).toBeVisible();
    await convertBtn.click();

    // Should navigate into Content Studio with the generated DRAFT title
    await expect(page.locator("text=Content Composer")).toBeVisible({ timeout: 5000 });
    await expect(page.locator('input[placeholder="e.g. Q4 Feature Launch Announcement"]')).toHaveValue(
      /\[Research Draft\]/
    );
  });
});
