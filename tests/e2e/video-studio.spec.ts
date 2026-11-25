import { test, expect, Page } from "@playwright/test";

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

test.describe("Video Studio Dashboard E2E Flows", () => {
  test("1. Configures Brand Profile, produces Bang Motion video brief, and renders preview", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "Video Studio", isMobile);

    await expect(page.locator("h1:has-text('Video Studio.')")).toBeVisible();
    await expect(page.locator("text=AI Spend: ₹0.00")).toBeVisible();

    // Configure Brand Profile
    await page.locator("button:has-text('Brand Presets')").click();
    await page.locator('input[placeholder="Brand Name"]').fill("Hermes Control");
    await page.locator('input[placeholder*="Industry"]').fill("Social SaaS");
    await page.locator('input[placeholder="Target Audience"]').fill("Creators");
    await page.locator('input[placeholder="Business Description"]').fill("Local-first social media studio.");
    await page.locator("button:has-text('Save Brand Profile')").click();
    await expect(page.locator("text=Brand Profile \"Hermes Control\" saved.")).toBeVisible({ timeout: 5000 });

    // Produce Video Brief
    await page.locator("button:has-text('Create New Video')").click();
    await page.locator('input[placeholder*="How teams schedule"]').fill("Automated Local Video Production");
    await page.locator("button:has-text('Produce Video Brief & Bang Motion Composition')").click();

    await expect(page.locator("text=Created Bang Motion video project")).toBeVisible({ timeout: 5000 });
    await expect(page.locator('iframe[title="Bang Motion Live Preview"]')).toBeVisible();
    await expect(page.locator("button:has-text('Render Local MP4')")).toBeVisible();
    await expect(page.locator("button:has-text('Send to Content Studio (Draft)')")).toBeVisible();
  });
});
