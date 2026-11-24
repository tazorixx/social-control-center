import { test, expect, Page } from "@playwright/test";
import { initDatabase, closeDatabase } from "../../src/lib/db";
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

test.describe("Publishing Queue & Worker Telemetry E2E Flows", () => {
  const dbPath = path.resolve(process.cwd(), "data", "social_control.db");

  test.beforeAll(async () => {
    const db = initDatabase(dbPath);
    const now = new Date().toISOString();
    const pastTime = new Date(Date.now() - 3600000).toISOString();

    // Ensure test post exists
    db.prepare(`
      INSERT OR IGNORE INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES ('post-e2e-queue', 'E2E Queue Test Post', 'Testing publishing queue UI', 'SCHEDULED', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT OR IGNORE INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-e2e-x', 'post-e2e-queue', 'x', 'Custom X Content', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT OR IGNORE INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-e2e-li', 'post-e2e-queue', 'linkedin', 'Custom LinkedIn Content', ?, ?)
    `).run(now, now);

    // 1. Queued job
    db.prepare(`
      INSERT OR REPLACE INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, payload, created_at, updated_at
      ) VALUES ('job-e2e-queued', 'post-e2e-queue', 'var-e2e-x', 'x', 'QUEUED', 'e2e-key-q', ?, '{}', ?, ?)
    `).run(now, now, now);

    // 2. Succeeded job with attempt history
    db.prepare(`
      INSERT OR REPLACE INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, external_post_id, attempts_count, payload, created_at, updated_at
      ) VALUES ('job-e2e-succeeded', 'post-e2e-queue', 'var-e2e-li', 'linkedin', 'SUCCEEDED', 'e2e-key-s', ?, 'ext-li-999', 1, '{}', ?, ?)
    `).run(pastTime, now, now);

    db.prepare(`
      INSERT OR REPLACE INTO publishing_attempts (
        id, job_id, attempt_number, status, http_status, response_payload, executed_at, duration_ms
      ) VALUES ('att-e2e-1', 'job-e2e-succeeded', 1, 'SUCCESS', 200, '{"id":"ext-li-999","mode":"deterministic"}', ?, 45)
    `).run(pastTime);

    // 3. OUTCOME_UNKNOWN job for reconciliation
    db.prepare(`
      INSERT OR REPLACE INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, last_error_code, last_error_message, payload, created_at, updated_at
      ) VALUES ('job-e2e-unknown', 'post-e2e-queue', 'var-e2e-x', 'x', 'OUTCOME_UNKNOWN', 'e2e-key-u', ?, 'OUTCOME_UNKNOWN', 'Connection reset during provider call', '{}', ?, ?)
    `).run(pastTime, now, now);

    // Register active worker heartbeat
    db.prepare(`
      INSERT OR REPLACE INTO worker_heartbeats (worker_id, hostname, pid, status, active_jobs_count, started_at, last_heartbeat_at, metadata)
      VALUES ('worker-e2e-runner', 'e2e-host', 99999, 'HEALTHY', 0, ?, ?, '{}')
    `).run(now, now);

    closeDatabase();
  });

  test("1. Renders Publishing Queue section, Mock Engine Banner, and Worker Health", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");

    // Navigate to Publishing Queue
    await navigateTo(page, "Publishing Queue", isMobile);

    // Verify view header and mock engine banner
    await expect(page.locator("h1:has-text('Publishing Queue.')")).toBeVisible();
    await expect(page.locator("text=MOCK MODE ACTIVE")).toBeVisible();
    await expect(page.locator("text=Deterministic MockPublishingProvider")).toBeVisible();

    // Verify worker status indicator
    await expect(page.locator(".worker-pill").first()).toBeVisible();
    await expect(page.locator(".worker-pill").first()).toContainText(/Worker Active|Offline/);

    // Verify telemetry cards
    await expect(page.locator("text=QUEUED JOBS")).toBeVisible();
    await expect(page.locator("text=IN-FLIGHT LEASES")).toBeVisible();
    await expect(page.locator("text=ATTENTION / FAILED")).toBeVisible();

    const screenshotPath = testInfo.outputPath("05_publishing_queue_loaded.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
  });

  test("2. Displays jobs table with status pills and allows platform filtering", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "Publishing Queue", isMobile);

    // Verify table headers
    await expect(page.locator("th:has-text('Platform')")).toBeVisible();
    await expect(page.locator("th:has-text('Status')")).toBeVisible();
    await expect(page.locator("th:has-text('Actions')")).toBeVisible();

    // Verify seeded row exists
    await expect(page.locator("tr", { hasText: "ext-li-999" })).toBeVisible();

    // Filter by platform 'linkedin'
    const platformSelect = page.locator("select").filter({ hasText: /All Platforms/ });
    if (await platformSelect.isVisible()) {
      await platformSelect.selectOption("linkedin");
      await page.waitForTimeout(300);
      await expect(page.locator("tr", { hasText: "ext-li-999" })).toBeVisible();

      // Reset to All Platforms
      await platformSelect.selectOption("ALL");
      await page.waitForTimeout(300);
      await expect(page.locator("tr", { hasText: "ext-li-999" })).toBeVisible();
    }
  });

  test("3. Opens Execution Attempts modal and displays detailed logs", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");
    await navigateTo(page, "Publishing Queue", isMobile);

    // Find row for job-e2e-succeeded and click Attempts button
    const row = page.locator("tr", { hasText: "ext-li-999" });
    await expect(row).toBeVisible();

    const attemptsBtn = row.locator("button:has-text('Attempts')");
    await attemptsBtn.click();

    // Modal should be visible
    await expect(page.locator("text=Execution Attempts")).toBeVisible();
    await expect(page.locator("text=Attempt #1")).toBeVisible();
    await expect(page.locator("text=HTTP 200")).toBeVisible();
    await expect(page.locator("text=45ms")).toBeVisible();

    const screenshotPath = testInfo.outputPath("06_attempts_modal.png");
    await page.screenshot({ path: screenshotPath });

    // Close modal
    await page.locator(".modal-close-btn").click();
    await expect(page.locator("text=Execution Attempts")).not.toBeVisible();
  });

  test("4. Opens Reconcile modal for OUTCOME_UNKNOWN job and allows resolution", async ({ page, isMobile }, testInfo) => {
    await page.goto("/");
    await navigateTo(page, "Publishing Queue", isMobile);

    // Find row with OUTCOME_UNKNOWN status
    const row = page.locator("tr", { hasText: "OUTCOME_UNKNOWN" }).first();
    await expect(row).toBeVisible();

    const reconcileBtn = row.locator("button:has-text('Reconcile')");
    await expect(reconcileBtn).toBeVisible();
    await reconcileBtn.click();

    // Modal should be visible
    await expect(page.locator("text=Reconcile Ambiguous Outcome")).toBeVisible();
    await expect(page.locator("text=Confirm Succeeded")).toBeVisible();
    await expect(page.locator("text=Force Re-enqueue")).toBeVisible();

    const screenshotPath = testInfo.outputPath("07_reconcile_modal.png");
    await page.screenshot({ path: screenshotPath });

    // Close modal
    await page.locator(".modal-close-btn").click();
    await expect(page.locator("text=Reconcile Ambiguous Outcome")).not.toBeVisible();
  });

  test("5. Allows cancelling a queued job interactively", async ({ page, isMobile }) => {
    await page.goto("/");
    await navigateTo(page, "Publishing Queue", isMobile);

    const queuedRow = page.locator("tr", { hasText: "QUEUED" }).first();
    await expect(queuedRow).toBeVisible();

    // Auto-accept confirm dialog
    page.once("dialog", (dialog) => dialog.accept());

    const cancelBtn = queuedRow.locator("button:has-text('Cancel')");
    await expect(cancelBtn).toBeVisible();
    await cancelBtn.click();

    // Verify confirmation notice banner or CANCELLED status pill appears
    await expect(page.locator(".status-pill.pill-cancelled").first()).toBeVisible({ timeout: 5000 });
  });
});
