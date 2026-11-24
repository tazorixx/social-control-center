import { describe, it, expect } from "vitest";
import { validatePostForPlatform } from "@/lib/validation/platform-rules";

describe("Platform-Specific Character and Media Validation Rules", () => {
  it("enforces X 280-character limit and media limits", () => {
    // Valid X post
    const valid = validatePostForPlatform("x", {
      content: "Short, punchy update for X.",
      mediaTypes: ["image"],
    });
    expect(valid.valid).toBe(true);
    expect(valid.errors).toHaveLength(0);

    // Over 280 chars
    const overLimit = validatePostForPlatform("x", {
      content: "A".repeat(281),
    });
    expect(overLimit.valid).toBe(false);
    expect(overLimit.errors[0]).toContain("exceeds X (Twitter) character limit");

    // More than 4 images
    const tooManyImages = validatePostForPlatform("x", {
      content: "Check photos",
      mediaTypes: ["image", "image", "image", "image", "image"],
    });
    expect(tooManyImages.valid).toBe(false);
    expect(tooManyImages.errors[0]).toContain("allows a maximum of 4 images");

    // Mixing image and video
    const mixedMedia = validatePostForPlatform("x", {
      content: "Mixed",
      mediaTypes: ["image", "video"],
    });
    expect(mixedMedia.valid).toBe(false);
    expect(mixedMedia.errors[0]).toContain("does not allow mixing images and videos");
  });

  it("enforces Instagram media requirement and hashtag limits", () => {
    // Instagram post with no media must fail
    const noMedia = validatePostForPlatform("instagram", {
      content: "Text only post",
    });
    expect(noMedia.valid).toBe(false);
    expect(noMedia.errors[0]).toContain("Instagram requires at least one media attachment");

    // Over 30 hashtags
    const hashtags = Array.from({ length: 31 }, (_, i) => `#tag${i}`).join(" ");
    const tooManyTags = validatePostForPlatform("instagram", {
      content: `Visual post ${hashtags}`,
      mediaTypes: ["image"],
    });
    expect(tooManyTags.valid).toBe(false);
    expect(tooManyTags.errors[0]).toContain("exceeds hashtag limit of 30");
  });

  it("enforces YouTube title and video requirement", () => {
    // YouTube with no video must fail
    const noVideo = validatePostForPlatform("youtube", {
      title: "My Video Title",
      content: "Video description",
      mediaTypes: ["image"],
    });
    expect(noVideo.valid).toBe(false);
    expect(noVideo.errors).toContain("YouTube requires exactly one attached video file.");

    // YouTube with no title must fail
    const noTitle = validatePostForPlatform("youtube", {
      title: "",
      content: "Video description",
      mediaTypes: ["video"],
    });
    expect(noTitle.valid).toBe(false);
    expect(noTitle.errors).toContain("YouTube requires a video title.");
  });

  it("enforces LinkedIn 3000 character limit", () => {
    const valid = validatePostForPlatform("linkedin", {
      content: "Professional update ".repeat(50),
    });
    expect(valid.valid).toBe(true);

    const tooLong = validatePostForPlatform("linkedin", {
      content: "A".repeat(3001),
    });
    expect(tooLong.valid).toBe(false);
    expect(tooLong.errors[0]).toContain("exceeds LinkedIn character limit");
  });
});
