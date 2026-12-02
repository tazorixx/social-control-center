import { NextRequest, NextResponse } from "next/server";

const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Localhost + CSRF + Fetch-Metadata guard for browser-control and research routes.
 * Host/Origin alone are not treated as full auth: also rejects cross-site Sec-Fetch-Site
 * and requires same-origin browser context or explicit local API token header when configured.
 */
export function assertLocalBrowserRequest(req: NextRequest): NextResponse | null {
  const hostHeader = (req.headers.get("host") || "").split(":")[0].toLowerCase();
  if (hostHeader && !ALLOWED_HOSTS.has(hostHeader)) {
    return NextResponse.json(
      { ok: false, error: "Forbidden: Browser control is restricted to localhost." },
      { status: 403 }
    );
  }

  const fetchSite = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "same-site" && fetchSite !== "none") {
    return NextResponse.json(
      { ok: false, error: "Forbidden: Cross-site request blocked by CSRF guard." },
      { status: 403 }
    );
  }

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).hostname.toLowerCase();
      if (!ALLOWED_HOSTS.has(originHost)) {
        return NextResponse.json(
          { ok: false, error: "Forbidden: Cross-origin browser control request rejected." },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid Origin header." }, { status: 400 });
    }
  }

  const configuredToken = process.env.LOCAL_CONTROL_TOKEN?.trim();
  if (configuredToken) {
    const provided = req.headers.get("x-control-token")?.trim();
    if (provided !== configuredToken) {
      return NextResponse.json({ ok: false, error: "Unauthorized: Invalid local control token." }, { status: 401 });
    }
  }

  return null;
}
