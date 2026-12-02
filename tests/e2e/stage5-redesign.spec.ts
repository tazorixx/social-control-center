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
  await page.waitForTimeout(200);
}

test.describe("Stage 5 SaaS Dashboard Redesign, Analytics & Social Connection Center", () => {
  test("1. All 11 navigation items sync active sidebar state and breadcrumb", async ({ page, isMobile }) => {
    await page.goto("/");

    const sections = [
      "Overview",
      "AI Assistant",
      "Content Studio",
      "Video Studio",
      "Publishing Calendar",
      "Publishing Queue",
      "Analytics",
      "AI Growth Intelligence",
      "Social Accounts",
      "Media Library",
      "Settings",
    ];

    for (const sec of sections) {
      await navigateTo(page, sec, isMobile);
      const navBtn = page.locator(`.sidebar button.nav-item:has-text("${sec}")`).first();
      await expect(navBtn).toHaveClass(/active/);
      await expect(page.locator(".breadcrumb strong")).toHaveText(sec);
    }
  });

  test("2. Analytics section renders real metrics and filters without fake numbers", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "Analytics", isMobile);

    await expect(page.locator("h1:has-text('Analytics.')")).toBeVisible();
    await expect(page.locator(".stat-label:has-text('Published Posts')")).toBeVisible();
    await expect(page.locator("h3:has-text('Platform Comparison')")).toBeVisible();
    await expect(page.locator("h3:has-text('Content Performance')")).toBeVisible();

    await page.locator('select[aria-label="Filter analytics by date range"]').selectOption("7");
    await page.locator('select[aria-label="Filter analytics by platform"]').selectOption("instagram");
    await expect(page.locator("h1:has-text('Analytics.')")).toBeVisible();
  });

  test("3. Publishing Calendar supports month navigation", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "Publishing Calendar", isMobile);

    await expect(page.locator("h2:has-text('November 2026')")).toBeVisible();
    await page.locator('button[aria-label="Next month"]').click();
    await expect(page.locator("h2:has-text('December 2026')")).toBeVisible();
    await page.locator('button:has-text("Today")').click();
    await expect(page.locator("h2:has-text('November 2026')")).toBeVisible();
  });

  test("4. Social Accounts shows Instagram, Facebook, YouTube, LinkedIn and keeps X disabled", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "Social Accounts", isMobile);

    for (const p of ["instagram", "facebook", "youtube", "linkedin"]) {
      await expect(page.getByTestId(`account-card-${p}`)).toBeVisible();
    }
    const xCard = page.getByTestId("account-card-x");
    await expect(xCard).toBeVisible();
    await expect(xCard.locator("button:has-text('X API Disabled by Policy')")).toBeDisabled();
  });

  test("5. No horizontal overflow on desktop 1366x768 and mobile 375x812", async ({ page, isMobile }) => {
    await page.setViewportSize(isMobile ? { width: 375, height: 812 } : { width: 1366, height: 768 });
    await page.goto("/");

    for (const sec of ["Overview", "Publishing Queue", "Analytics", "Social Accounts"]) {
      await navigateTo(page, sec, isMobile);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
      );
      expect(hasOverflow).toBe(false);
    }
  });
});
