import { SocialPlatform } from "@/lib/services/post";

export interface PlatformRules {
  platform: SocialPlatform;
  displayName: string;
  maxCharacterCount: number;
  mediaRequired: boolean;
  maxImages: number;
  maxVideos: number;
  maxVideoDurationSeconds: number;
  hashtagLimit?: number;
}

export const PLATFORM_RULES: Record<SocialPlatform, PlatformRules> = {
  x: {
    platform: "x",
    displayName: "X (Twitter)",
    maxCharacterCount: 280,
    mediaRequired: false,
    maxImages: 4,
    maxVideos: 1,
    maxVideoDurationSeconds: 140,
  },
  linkedin: {
    platform: "linkedin",
    displayName: "LinkedIn",
    maxCharacterCount: 3000,
    mediaRequired: false,
    maxImages: 9,
    maxVideos: 1,
    maxVideoDurationSeconds: 600,
  },
  instagram: {
    platform: "instagram",
    displayName: "Instagram",
    maxCharacterCount: 2200,
    mediaRequired: true,
    maxImages: 10,
    maxVideos: 1,
    maxVideoDurationSeconds: 900,
    hashtagLimit: 30,
  },
  facebook: {
    platform: "facebook",
    displayName: "Facebook",
    maxCharacterCount: 63206,
    mediaRequired: false,
    maxImages: 10,
    maxVideos: 1,
    maxVideoDurationSeconds: 14400,
  },
  youtube: {
    platform: "youtube",
    displayName: "YouTube",
    maxCharacterCount: 5000,
    mediaRequired: true,
    maxImages: 0,
    maxVideos: 1,
    maxVideoDurationSeconds: 43200,
  },
};

export interface ValidatePostInput {
  title?: string;
  content: string;
  mediaTypes?: Array<"image" | "video">;
  videoDurationSeconds?: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validatePostForPlatform(
  platform: SocialPlatform,
  input: ValidatePostInput
): ValidationResult {
  const rules = PLATFORM_RULES[platform];
  const errors: string[] = [];

  // 1. Character count check
  if (input.content.length > rules.maxCharacterCount) {
    errors.push(
      `Content exceeds ${rules.displayName} character limit (${input.content.length}/${rules.maxCharacterCount}).`
    );
  }

  // 2. Media requirement check
  const mediaCount = input.mediaTypes?.length ?? 0;
  if (rules.mediaRequired && mediaCount === 0) {
    errors.push(`${rules.displayName} requires at least one media attachment.`);
  }

  // 3. YouTube specific checks
  if (platform === "youtube") {
    if (!input.title || input.title.trim().length === 0) {
      errors.push("YouTube requires a video title.");
    } else if (input.title.length > 100) {
      errors.push(`YouTube video title exceeds 100 characters (${input.title.length}/100).`);
    }

    const videoCount = input.mediaTypes?.filter((t) => t === "video").length ?? 0;
    if (videoCount !== 1) {
      errors.push("YouTube requires exactly one attached video file.");
    }
  }

  // 4. Image and video count limits
  if (input.mediaTypes && input.mediaTypes.length > 0) {
    const images = input.mediaTypes.filter((t) => t === "image").length;
    const videos = input.mediaTypes.filter((t) => t === "video").length;

    if (images > rules.maxImages) {
      errors.push(`${rules.displayName} allows a maximum of ${rules.maxImages} images (${images} attached).`);
    }

    if (videos > rules.maxVideos) {
      errors.push(`${rules.displayName} allows a maximum of ${rules.maxVideos} video (${videos} attached).`);
    }

    if (images > 0 && videos > 0 && (platform === "x" || platform === "linkedin" || platform === "youtube")) {
      errors.push(`${rules.displayName} does not allow mixing images and videos in the same post.`);
    }
  }

  // 5. Hashtag limits
  if (rules.hashtagLimit) {
    const hashtags = (input.content.match(/#\w+/g) || []).length;
    if (hashtags > rules.hashtagLimit) {
      errors.push(`${rules.displayName} exceeds hashtag limit of ${rules.hashtagLimit} (${hashtags} found).`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
