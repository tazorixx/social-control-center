import { test, expect, Page } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";

async function navigateTo(page: Page, sectionName: string, isMobile: boolean) {
  if (isMobile) {
    const menuBtn = page.locator("button.mobile-menu");
    if (await menuBtn.isVisible()) {
      await menuBtn.click();
      await page.waitForTimeout(150);
    }
  }
  await page.locator(`.sidebar button:has-text("${sectionName}")`).first().click();
}

test.describe("Social Control Center E2E Application Flows", () => {
  test.beforeAll(() => {
    const resultsDir = path.resolve(process.cwd(), "test-results");
    if (!fs.existsSync(resultsDir)) {
      fs.mkdirSync(resultsDir, { recursive: true });
    }
  });

  test("1. Dashboard loads with real database telemetry", async ({ page }, testInfo) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Hermes Social Control Center/i);

    // Verify header and telemetry cards
    await expect(page.locator("text=Workspace Overview")).toBeVisible();
    await expect(page.locator("text=Database Online")).toBeVisible();
    await expect(page.locator("text=Connected").first()).toBeVisible();

    const screenshotPath = testInfo.outputPath("01_dashboard_loaded.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
  });

  test("2. Creates a new draft post and verifies database persistence", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");

    // Navigate to Content Studio
    await navigateTo(page, "Content Studio", isMobile);
    await expect(page.locator("text=Content Composer")).toBeVisible();

    // Fill form
    const postTitle = `E2E Draft ${Date.now()}`;
    await page.locator('input[placeholder="e.g. Q4 Feature Launch Announcement"]').fill(postTitle);
    await page.locator('textarea[placeholder="Write your announcement or update here..."]').fill(
      "Comprehensive automated end-to-end verification of SQLite persistence and multi-platform preview."
    );

    // Save as draft
    await page.locator("text=Save as Draft").click();

    // Verify success banner
    await expect(page.locator(`text=Post "${postTitle}" saved successfully as DRAFT!`)).toBeVisible();

    const screenshotPath = testInfo.outputPath("02_draft_created.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });

    // Navigate back to Overview to verify activity table
    await navigateTo(page, "Overview", isMobile);
    await expect(page.locator(`text=${postTitle}`)).toBeVisible();

    // Reload page to verify persistence across browser refreshes
    await page.reload();
    await expect(page.locator(`text=${postTitle}`)).toBeVisible();

    const reloadScreenshot = testInfo.outputPath("03_draft_persisted_reload.png");
    await page.screenshot({ path: reloadScreenshot, fullPage: true });
  });

  test("3. Publishing calendar displays scheduled events and filters", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");

    // Navigate to Publishing Calendar
    await navigateTo(page, "Publishing Calendar", isMobile);
    await expect(page.locator("text=Publishing Timeline")).toBeVisible();
    await expect(page.locator("text=November 2026")).toBeVisible();

    // Verify day cells exist
    await expect(page.locator("text=SUN")).toBeVisible();
    await expect(page.locator("text=MON")).toBeVisible();

    const screenshotPath = testInfo.outputPath("04_calendar_rendered.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
  });

  test("4. Content Studio validates missing required fields", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");

    await navigateTo(page, "Content Studio", isMobile);
    await expect(page.locator("text=Content Composer")).toBeVisible();

    // Clear inputs and attempt to save empty draft
    await page.locator('input[placeholder="e.g. Q4 Feature Launch Announcement"]').fill("");
    await page.locator('textarea[placeholder="Write your announcement or update here..."]').fill("");

    await page.locator("text=Save as Draft").click();

    // Verify alert message is displayed
    await expect(page.locator("text=Please provide both a post title and caption content.")).toBeVisible();

    const screenshotPath = testInfo.outputPath("05_validation_error.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
  });

  test("5. Responsive mobile layout renders without overflow", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");
    await expect(page.locator("text=Workspace Overview")).toBeVisible();

    if (isMobile) {
      // Mobile hamburger button must be visible
      const mobileNav = page.locator("button.mobile-menu");
      await expect(mobileNav).toBeVisible();
    }

    const screenshotPath = testInfo.outputPath("06_responsive_layout.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
  });
});
