import { test, expect, Page } from "@playwright/test";

const ARTIFACT_DIR =
  "C:/Users/ASUS/.gemini/antigravity/brain/b523f0bc-208e-4906-9b8e-da340f7d4e6e";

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

test.describe("Instagram Account Manager & Intelligence Workspace E2E", () => {
  test("1. Renders Instagram Research Browser card and Connect popup without password fields", async ({ page, isMobile }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await navigateTo(page, "Social Accounts", isMobile);

    const card = page.getByTestId("instagram-research-browser-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("rameshgaytonde7");

    await card.locator("button:has-text('Connect Instagram'), button:has-text('Reconnect')").first().click();
    const modal = page.getByRole("dialog");
    await expect(modal).toBeVisible();
    await expect(modal.locator("#ig-expected-username")).toHaveValue("rameshgaytonde7");
    await expect(modal.locator('input[type="password"]')).toHaveCount(0);
    await expect(modal.locator("button:has-text('Connect with Chromium')")).toBeVisible();
    await modal.locator("button:has-text('Cancel')").click();
    await expect(modal).toBeHidden();

    expect(errors).toEqual([]);
  });

  test("2. Automatic Instagram Research Engine, 12 tabs, Reel import, Comments & Schedules", async ({ page, isMobile }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await navigateTo(page, "AI Growth Intelligence", isMobile);
    await page.locator('button.tab-btn:has-text("Instagram Intelligence")').click();

    // Automatic Research Engine form
    await expect(page.locator("h3:has-text('Automatic Instagram Research Engine')")).toBeVisible();
    await page.getByLabel("Research Topic").fill("Salon marketing India");
    await page.getByLabel("Research Mode").selectOption("QUICK");
    await page.locator("button:has-text('Start Research')").click();
    await expect(page.locator(".post-notice")).toContainText("Research job started");

    if (!isMobile) {
      await page.screenshot({ path: `${ARTIFACT_DIR}/ig_intelligence_overview.png`, fullPage: true });
    }

    // Verify all 12 tabs render cleanly
    const tabLabels = [
      "Overview",
      "Reels",
      "Trends",
      "Competitors",
      "Comments",
      "Hashtags",
      "Audio",
      "Hooks",
      "Content Opportunities",
      "Video Analysis",
      "Saved Research",
      "Research History",
    ];
    const resultTabs = page.getByTestId("ig-result-tabs");
    for (const label of tabLabels) {
      await resultTabs.locator(`button:text-is("${label}")`).click();
    }

    // Reels tab: manual import
    await resultTabs.locator('button:text-is("Reels")').click();
    await expect(page.locator("h3:has-text('Import Permitted Reel / Post / Explore Reference')")).toBeVisible();
    const uniqueCode = `E2E${Date.now()}`;
    await page.locator('input[placeholder="https://www.instagram.com/reel/..."]').fill(`https://www.instagram.com/reel/${uniqueCode}/`);
    await page.locator('textarea[placeholder="Paste caption & #hashtags…"]').fill("Salon marketing India #salonindia");
    await page.locator("button:has-text('Import & Score Record')").click();
    await expect(page.locator(".post-notice")).toContainText("Imported");

    // Comments tab: multilingual analysis
    await resultTabs.locator('button:text-is("Comments")').click();
    await page.locator('textarea[placeholder*="Paste permitted comments"]').fill("Salon ke liye Reel hook kaise banaye?");
    await page.locator("button:has-text('Analyze Comments')").click();
    await expect(page.locator(".post-notice")).toContainText("Analyzed 1 comment(s)");

    // Research History tab: schedule creation (disabled by default)
    await resultTabs.locator('button:text-is("Research History")').click();
    await page.locator("button:has-text('Create Schedule for Topic')").click();
    await expect(page.locator(".post-notice")).toContainText("disabled by default");

    if (!isMobile) {
      await page.screenshot({ path: `${ARTIFACT_DIR}/ig_intelligence_history.png`, fullPage: true });
    }

    expect(errors).toEqual([]);
  });
});
