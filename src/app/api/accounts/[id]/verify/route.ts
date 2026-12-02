import { NextRequest, NextResponse } from "next/server";
import { AccountService } from "@/lib/services/account";
import { refreshInstagramToken } from "@/lib/oauth/instagram";
import { refreshYouTubeToken } from "@/lib/oauth/youtube";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const creds = AccountService.getServerCredentials(id);
    const graphVersion = process.env.META_GRAPH_API_VERSION?.trim() || "v21.0";

    if (creds.account.platform === "instagram") {
      // Refresh if expiring within 14 days, or verify /me
      const expMs = creds.account.tokenExpiresAt
        ? new Date(creds.account.tokenExpiresAt).getTime() - Date.now()
        : Infinity;

      if (expMs < 14 * 24 * 60 * 60 * 1000) {
        const refreshed = await refreshInstagramToken(id);
        return NextResponse.json({ ok: true, refreshed: true, account: refreshed });
      }

      const res = await fetch(
        `https://graph.instagram.com/${graphVersion}/me?fields=id,username,account_type&access_token=${encodeURIComponent(creds.accessToken)}`
      );
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as any;
        const msg = errData?.error?.message || `Verification failed (HTTP ${res.status})`;
        const updated = AccountService.markAccountStatus(
          id,
          res.status === 401 || errData?.error?.code === 190 ? "EXPIRED" : "ERROR",
          msg
        );
        return NextResponse.json({ ok: false, error: msg, account: updated }, { status: 400 });
      }

      const updated = AccountService.markAccountStatus(id, "ACTIVE", null);
      return NextResponse.json({ ok: true, refreshed: false, account: updated });
    }

    if (creds.account.platform === "facebook") {
      const pageId = creds.account.externalAccountId;
      if (!pageId) {
        return NextResponse.json(
          { ok: false, error: "Facebook Page account is missing its external Page ID." },
          { status: 400 }
        );
      }
      const res = await fetch(
        `https://graph.facebook.com/${graphVersion}/${pageId}?fields=id,name&access_token=${encodeURIComponent(creds.accessToken)}`
      );
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as any;
        const msg = errData?.error?.message || `Verification failed (HTTP ${res.status})`;
        const updated = AccountService.markAccountStatus(
          id,
          res.status === 401 || errData?.error?.code === 190 ? "EXPIRED" : "ERROR",
          msg
        );
        return NextResponse.json({ ok: false, error: msg, account: updated }, { status: 400 });
      }

      const updated = AccountService.markAccountStatus(id, "ACTIVE", null);
      return NextResponse.json({ ok: true, refreshed: false, account: updated });
    }

    if (creds.account.platform === "youtube") {
      const expMs = creds.account.tokenExpiresAt
        ? new Date(creds.account.tokenExpiresAt).getTime() - Date.now()
        : Infinity;

      if (expMs < 10 * 60 * 1000 && creds.refreshToken) {
        const refreshed = await refreshYouTubeToken(id);
        return NextResponse.json({ ok: true, refreshed: true, account: refreshed });
      }

      const res = await fetch(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers: { Authorization: `Bearer ${creds.accessToken}` } }
      );
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as any;
        const msg = errData?.error?.message || `YouTube verification failed (HTTP ${res.status})`;
        const updated = AccountService.markAccountStatus(
          id,
          res.status === 401 ? "EXPIRED" : "ERROR",
          msg
        );
        return NextResponse.json({ ok: false, error: msg, account: updated }, { status: 400 });
      }

      const updated = AccountService.markAccountStatus(id, "ACTIVE", null);
      return NextResponse.json({ ok: true, refreshed: false, account: updated });
    }

    if (creds.account.platform === "linkedin") {
      const res = await fetch("https://api.linkedin.com/v2/userinfo", {
        headers: { Authorization: `Bearer ${creds.accessToken}` },
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as any;
        const msg = errData?.message || `LinkedIn verification failed (HTTP ${res.status})`;
        const updated = AccountService.markAccountStatus(
          id,
          res.status === 401 ? "EXPIRED" : "ERROR",
          msg
        );
        return NextResponse.json({ ok: false, error: msg, account: updated }, { status: 400 });
      }

      const updated = AccountService.markAccountStatus(id, "ACTIVE", null);
      return NextResponse.json({ ok: true, refreshed: false, account: updated });
    }

    const updated = AccountService.markAccountStatus(id, "ACTIVE", null);
    return NextResponse.json({ ok: true, account: updated });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to verify account." },
      { status: 400 }
    );
  }
}
