import { NextRequest, NextResponse } from "next/server";
import { AccountService } from "@/lib/services/account";
import { SocialPlatform } from "@/lib/services/post";
import { getPublishingMode } from "@/lib/publishing/provider";

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const platformParam = url.searchParams.get("platform") as SocialPlatform | null;
    const accounts = AccountService.listAccounts(platformParam ?? undefined);

    return NextResponse.json({
      ok: true,
      publishingMode: getPublishingMode(),
      oauthConfigured: {
        instagram: Boolean(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET),
        facebook: Boolean(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET),
        youtube: Boolean(
          (process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID) &&
            (process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET)
        ),
        linkedin: Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET),
      },
      missingEnvVars: {
        instagram: [
          !process.env.INSTAGRAM_APP_ID ? "INSTAGRAM_APP_ID" : null,
          !process.env.INSTAGRAM_APP_SECRET ? "INSTAGRAM_APP_SECRET" : null,
        ].filter(Boolean),
        facebook: [
          !process.env.FACEBOOK_APP_ID ? "FACEBOOK_APP_ID" : null,
          !process.env.FACEBOOK_APP_SECRET ? "FACEBOOK_APP_SECRET" : null,
        ].filter(Boolean),
        youtube: [
          !(process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID) ? "YOUTUBE_CLIENT_ID" : null,
          !(process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET) ? "YOUTUBE_CLIENT_SECRET" : null,
        ].filter(Boolean),
        linkedin: [
          !process.env.LINKEDIN_CLIENT_ID ? "LINKEDIN_CLIENT_ID" : null,
          !process.env.LINKEDIN_CLIENT_SECRET ? "LINKEDIN_CLIENT_SECRET" : null,
        ].filter(Boolean),
      },
      accounts,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to load social accounts." },
      { status: 500 }
    );
  }
}
