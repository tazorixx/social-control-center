import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { buildOmniContinuationPlan, validateContinuousVideoQa } from "@/lib/gemini/omni-continuous";
import { TopicManagerService } from "@/lib/studio/topic-manager";
import fs from "node:fs";
import path from "node:path";

describe("Gemini Omni Continuous Video Workflow (No Credit Spend)", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("plans initial 8s + native 4s extensions accurately against target duration", () => {
    const planDefault = buildOmniContinuationPlan({
      topic: "Your digital address",
    });
    expect(planDefault.targetExportDurationSec).toBe(30);
    expect(planDefault.extensionCount).toBe(6);
    expect(planDefault.plannedTotalDurationSec).toBe(32); // 8 + 6*4 = 32 -> trimmed to 30
    expect(planDefault.narrativeParts).toHaveLength(4);
    expect(planDefault.steps).toHaveLength(7);

    const plan20 = buildOmniContinuationPlan({
      topic: "Your digital address",
      targetDurationSec: 20,
      scenePrompts: ["Hook", "Dev", "Sol", "CTA"],
    });
    expect(plan20.modelName).toBe("Omni 1.2 Flash");
    expect(plan20.extensionCount).toBe(3);
    expect(plan20.plannedTotalDurationSec).toBe(20); // 8 + 3*4 = 20, never assumed 30
    expect(plan20.steps[0].mode).toBe("INITIAL");
    expect(plan20.steps[0].role).toBe("HOOK");
    expect(plan20.steps[3].mode).toBe("EXTEND");
    expect(plan20.steps[3].role).toBe("CTA");

    const plan28 = buildOmniContinuationPlan({
      topic: "Your digital address",
      targetDurationSec: 28,
    });
    expect(plan28.extensionCount).toBe(5);
    expect(plan28.plannedTotalDurationSec).toBe(28); // 8 + 5*4 = 28

    const plan32 = buildOmniContinuationPlan({
      topic: "Your digital address",
      targetDurationSec: 30,
    });
    expect(plan32.extensionCount).toBe(6);
    expect(plan32.plannedTotalDurationSec).toBe(32); // ceil((30-8)/4) = 6 -> 32s
  });

  it("persists Migration 26 Omni checkpoint fields and skips WAITING_FOR_CREDITS in scheduler selection", () => {
    const db = getDb();
    const brand = BrandProfileService.upsertProfile({
      name: "TAZORIXX",
      description: "Website development and digital marketing for Indian local businesses",
      industry: "Digital Marketing",
      targetAudience: "Indian local business owners",
      brandVoice: "Calm, clear, practical",
    });
    const bizId = brand.id;

    const topic = TopicManagerService.addIndividualTopic({
      businessProfileId: bizId,
      topic: "Omni Test Topic",
      contentType: "REEL",
      scene1Prompt: "Hook prompt",
      scene2Prompt: "Dev prompt",
      scene3Prompt: "Sol prompt",
      scene4Prompt: "CTA prompt",
    });

    expect(topic.reelWorkflowMode).toBe("OMNI_CONTINUOUS");
    expect(topic.flowProjectUrl).toBeNull();

    // Simulate partial checkpoint + credit exhaustion
    db.prepare(
      `UPDATE topic_queue
       SET flow_project_url = 'https://flow.google.com/project/test-123',
           extension_statuses_json = '["COMPLETED","COMPLETED","PENDING","PENDING"]',
           status = 'WAITING_FOR_CREDITS',
           action_required_reason = 'Credits exhausted'
       WHERE id = ?`
    ).run(topic.id);

    const reloaded = TopicManagerService.listTopics(bizId)[0];
    expect(reloaded.flowProjectUrl).toBe("https://flow.google.com/project/test-123");
    expect(reloaded.extensionStatuses).toEqual(["COMPLETED", "COMPLETED", "PENDING", "PENDING"]);

    // Scheduler must NOT auto-pick WAITING_FOR_CREDITS topics
    const selected = TopicManagerService.selectEligibleTopicForReel(bizId);
    expect(selected).toBeNull();
  });

  // A real 1080x1920 Omni render from the production PC; skipped when absent.
  const OMNI_SAMPLE =
    process.env.TEST_OMNI_VIDEO?.trim() ||
    path.resolve(process.cwd(), "data", "uploads", "474cdefc-a58d-4428-8703-1ed77c298a50_taz-m60-d001---your-digital-address.mp4");

  it.skipIf(!fs.existsSync(OMNI_SAMPLE))("validates 9:16 continuous video QA metrics via FFmpeg without modifying files", async () => {
    const samplePath = OMNI_SAMPLE;

    const qa = await validateContinuousVideoQa(samplePath);
    expect(qa.isVertical916).toBe(true);
    expect(qa.durationSeconds).toBeGreaterThan(0);
    expect(qa.width).toBe(1080);
    expect(qa.height).toBe(1920);
    expect(qa.blackFrameSegments).toBe(0);
  }, 30_000);
});
