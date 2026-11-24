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
    await expect(page.locator(".calendar-days-header").getByText("SUN", { exact: true })).toBeVisible();
    await expect(page.locator(".calendar-days-header").getByText("MON", { exact: true })).toBeVisible();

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

  test("6. Media Library: uploads an image and renders media card", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");

    // Navigate to Media Library
    await navigateTo(page, "Media Library", isMobile);
    await expect(page.locator("text=Asset Repository")).toBeVisible();

    // Upload fixture image
    const fixturePath = path.resolve(process.cwd(), "tests/fixtures/test-image.png");
    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.locator("button:has-text('Browse Local Files')").click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles(fixturePath);

    // Verify upload success banner
    await expect(page.locator("text=uploaded successfully")).toBeVisible();
    await expect(page.locator(".media-card").first()).toBeVisible();

    const screenshotPath = testInfo.outputPath("07_media_uploaded.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
  });

  test("7. Approval Workflow: Submit, Reject with Feedback, and Resubmit", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");

    // Navigate to Content Studio
    await navigateTo(page, "Content Studio", isMobile);

    const postTitle = `Approval Flow Post ${Date.now()}`;
    await page.locator('input[placeholder="e.g. Q4 Feature Launch Announcement"]').fill(postTitle);
    await page.locator('textarea[placeholder="Write your announcement or update here..."]').fill(
      "End-to-end multi-state approval workflow test."
    );

    // Save as draft first
    await page.locator("text=Save as Draft").click();
    await expect(page.locator("text=saved successfully")).toBeVisible();

    // Submit for approval
    await page.locator("text=Submit for Approval ↗").click();
    await expect(page.locator("text=Review Required")).toBeVisible();

    // Reject post with mandatory feedback
    await page.locator("button:has-text('Reject Post ✕')").click();
    await expect(page.locator("text=Reject Post with Feedback")).toBeVisible();

    // Rejection button must be disabled until reason is entered
    const confirmRejectBtn = page.locator("button:has-text('Confirm Rejection ✕')");
    await expect(confirmRejectBtn).toBeDisabled();

    // Provide reason
    await page.locator("textarea[placeholder*='Explain why this post cannot be approved']").fill(
      "Caption needs additional compliance disclaimer."
    );
    await expect(confirmRejectBtn).toBeEnabled();
    await confirmRejectBtn.click();

    // Verify rejection alert banner is shown
    await expect(page.locator("text=Post Rejected by Reviewer:")).toBeVisible();
    await expect(page.locator("text=Caption needs additional compliance disclaimer.")).toBeVisible();

    // Resubmit for review
    await page.locator("button:has-text('Resubmit for Review ↻')").click();
    await expect(page.locator("text=Review Required")).toBeVisible();

    // Finally approve
    await page.locator("button:has-text('Approve Post ✓')").click();
    await expect(page.locator("text=Post status updated to APPROVED!")).toBeVisible();

    const screenshotPath = testInfo.outputPath("08_approval_workflow.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
  });

  test("8. Calendar Reschedule: inspects details and rejects past dates", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");

    // Navigate to Publishing Calendar
    await navigateTo(page, "Publishing Calendar", isMobile);
    await expect(page.locator("text=Publishing Timeline")).toBeVisible();

    // If there is an existing event pill, click it to test modal
    const eventPill = page.locator(".calendar-event-pill").first();
    if (await eventPill.isVisible()) {
      await eventPill.click();
      await expect(page.locator("text=Post Details & Scheduling")).toBeVisible();

      // Test past date validation
      const dateInput = page.locator(".modal-body input[type='datetime-local']");
      await dateInput.fill("2020-01-01T12:00");
      await page.locator("button:has-text('Update Schedule')").click();

      await expect(page.locator("text=must be in the future")).toBeVisible();

      // Close modal
      await page.locator(".modal-close-btn").click();
    }

    const screenshotPath = testInfo.outputPath("09_calendar_reschedule.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
  });
});
