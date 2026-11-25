import { NextResponse } from "next/server";
import { buildFacebookAuthUrl } from "@/lib/oauth/facebook";

export async function GET() {
  try {
    const { url } = buildFacebookAuthUrl();
    return NextResponse.redirect(url);
  } catch (error: any) {
    const message = error instanceof Error ? error.message : "Failed to initiate Facebook OAuth.";
    const appBase = (process.env.APP_BASE_URL?.trim() || "http://127.0.0.1:3000").replace(/\/+$/, "");
    const redirectTarget = new URL(appBase);
    redirectTarget.searchParams.set("section", "accounts");
    redirectTarget.searchParams.set("oauth_error", message);
    return NextResponse.redirect(redirectTarget.toString());
  }
}
