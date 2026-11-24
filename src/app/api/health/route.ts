import { NextResponse } from "next/server";
import { getDatabaseMetrics } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const metrics = getDatabaseMetrics();
    return NextResponse.json({
      status: "ok",
      database: "connected",
      engine: "SQLite (WAL Mode)",
      metrics,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      version: "0.1.0",
    }, { status: 200 });
  } catch (error) {
    return NextResponse.json({
      status: "degraded",
      database: "error",
      error: error instanceof Error ? error.message : "Database check failed",
      timestamp: new Date().toISOString(),
    }, { status: 500 });
  }
}
