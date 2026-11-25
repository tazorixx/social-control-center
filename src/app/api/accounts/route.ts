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
