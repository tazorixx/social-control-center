import { test, expect, Page } from "@playwright/test";
import { initDatabase, closeDatabase } from "../../src/lib/db";
import { AccountService } from "../../src/lib/services/account";
import crypto from "node:crypto";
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
  await page.waitForTimeout(200);
}

test.describe("Social Accounts Dashboard & OAuth UI E2E Flows", () => {
  const dbPath = path.resolve(process.cwd(), "data", "social_control.db");
  const secretToken = "E2E_SECRET_TOKEN_MUST_NOT_APPEAR_IN_DOM";

  test.beforeEach(() => {
    if (!process.env.APP_ENCRYPTION_KEY) {
      process.env.APP_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
    }
    initDatabase(dbPath);
    AccountService.upsertConnectedAccount({
      platform: "instagram",
      externalAccountId: "1784140000888",
      accountName: "Hermes E2E Studio",
      accountHandle: "@hermes.e2e",
      accountType: "BUSINESS",
      accessToken: secretToken,
      tokenExpiresAt: new Date(Date.now() + 45 * 24 * 3600 * 1000).toISOString(),
      scopes: ["instagram_business_basic", "instagram_business_content_publish"],
    });
    closeDatabase();
  });

  test("1. Renders Social Accounts page, mode banner, connected Instagram card without token leakage", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "Social Accounts", isMobile);

    await expect(page.locator("h1:has-text('Social Accounts.')")).toBeVisible();
    await expect(page.locator("text=MOCK MODE ACTIVE")).toBeVisible();

    const igCard = page.getByTestId("account-card-instagram");
    await expect(igCard).toBeVisible();
    await expect(igCard).toContainText("Hermes E2E Studio");
    await expect(igCard).toContainText("@hermes.e2e");
    await expect(igCard).toContainText("1784140000888");
    await expect(igCard).toContainText("HEALTHY");
    await expect(igCard).toContainText("instagram_business_content_publish");

    // Ensure secret token is NEVER rendered in DOM
    const html = await page.content();
    expect(html).not.toContain(secretToken);

    // Facebook card shows Connect link
    const fbCard = page.getByTestId("account-card-facebook");
    await expect(fbCard).toBeVisible();
    await expect(fbCard.locator("a:has-text('Connect Facebook Account')")).toBeVisible();
  });

  test("2. Displays OAuth error banner when redirected with oauth_error", async ({ page }) => {
    await page.goto("/?section=accounts&oauth_error=User+cancelled+Instagram+authorization");
    await expect(page.locator("h1:has-text('Social Accounts.')")).toBeVisible();
    await expect(page.locator("text=Error: User cancelled Instagram authorization")).toBeVisible();
  });

  test("3. Allows disconnecting a connected account", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "Social Accounts", isMobile);

    const igCard = page.getByTestId("account-card-instagram");
    await expect(igCard.locator("button:has-text('Disconnect')")).toBeVisible();

    page.once("dialog", (dialog) => dialog.accept());
    await igCard.locator("button:has-text('Disconnect')").click();

    await expect(page.locator("text=Disconnected @hermes.e2e")).toBeVisible({ timeout: 5000 });
    await expect(igCard.locator("a:has-text('Connect Instagram Account')")).toBeVisible({ timeout: 5000 });
  });
});
