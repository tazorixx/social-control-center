import fs from "node:fs";
import { initDatabase, closeDatabase } from "../src/lib/db";
import { BrandProfileService } from "../src/lib/video/brand-profile";
import { SocialVideoProducer } from "../src/lib/video/producer";

async function main() {
  initDatabase();
  const brand = BrandProfileService.upsertProfile({
    name: "Hermes Social Control Center",
    description: "Local-first social operations workspace for creators and small teams.",
    industry: "Social Media Operations",
    targetAudience: "Creators and small business teams",
    brandVoice: "Clear, practical, authentic",
    primaryColor: "#0f172a",
    secondaryColor: "#38bdf8",
    accentColor: "#f59e0b",
    forbiddenClaims: ["guaranteed viral"],
    ctaPreferences: "Try the local workflow today.",
    isDefault: true,
  });

  const proj = await SocialVideoProducer.createProjectFromBrief({
    brandProfileId: brand.id,
    topic: "Automated Local Video Production with Bang Motion",
    presetId: "instagram-reels",
    durationSeconds: 4,
    language: "en",
    fingerprint: "kinetic-camera-world",
  });

  SocialVideoProducer.updateProjectScenes(proj.id, { styleApproved: true });

  const t0 = Date.now();
  const rendered = await SocialVideoProducer.renderProjectLocally(proj.id, {
    skipVoiceover: true,
  });
  const renderDurationMs = Date.now() - t0;

  const studio = await SocialVideoProducer.sendToContentStudio(proj.id);

  console.log(
    JSON.stringify(
      {
        projectId: rendered.project.id,
        mp4Path: rendered.project.mp4Path,
        thumbnailPath: rendered.project.thumbnailPath,
        fileSizeBytes: fs.statSync(rendered.project.mp4Path!).size,
        resolution: `${rendered.project.width}x${rendered.project.height}`,
        fps: rendered.project.fps,
        durationSeconds: rendered.project.durationSeconds,
        renderDurationMs,
        qaPassed: rendered.project.qualityReport.passed,
        aiRequests: rendered.project.aiUsage.requests,
        estimatedCostUsd: rendered.project.aiUsage.estimatedCostUsd,
        contentStudioDraftId: studio.post.id,
        contentStudioStatus: studio.post.status,
      },
      null,
      2
    )
  );
  closeDatabase();
}

main().catch((err) => {
  console.error("Acceptance demo failed:", err);
  process.exit(1);
});
