import { NextRequest, NextResponse } from "next/server";
import { handleLinkedInCallback } from "@/lib/oauth/linkedin";

export async function GET(req: NextRequest) {
  const appBase = (process.env.APP_BASE_URL?.trim() || "http://127.0.0.1:3000").replace(/\/+$/, "");
  const redirectTarget = new URL(appBase);
  redirectTarget.searchParams.set("section", "accounts");

  try {
    const url = new URL(req.url);
    const errorParam = url.searchParams.get("error");
    const errorDescription = url.searchParams.get("error_description");
    if (errorParam) {
      throw new Error(errorDescription || `LinkedIn authorization declined (${errorParam}).`);
    }

    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state) {
      throw new Error("Missing authorization code or state from LinkedIn callback.");
    }

    const account = await handleLinkedInCallback({ code, state });
    redirectTarget.searchParams.set("oauth_connected", "linkedin");
    redirectTarget.searchParams.set("account_handle", account.accountHandle);
    return NextResponse.redirect(redirectTarget.toString());
  } catch (error: any) {
    const message = error instanceof Error ? error.message : "LinkedIn OAuth callback failed.";
    redirectTarget.searchParams.set("oauth_error", message);
    return NextResponse.redirect(redirectTarget.toString());
  }
}
