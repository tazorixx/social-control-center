import { NextResponse } from "next/server";
import { hermesConfig, hermesFetch, readJson, type HermesStatus } from "@/lib/hermes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { baseUrl, apiKey } = hermesConfig();
  const errors: string[] = [];
  if (!apiKey) {
    const payload: HermesStatus = {
      connected: false, baseUrl, defaultModel: process.env.HERMES_DEFAULT_MODEL || null, health: null, capabilities: null, models: [], skills: [],
      toolsets: [], errors: ["HERMES_API_KEY is missing. Configure .env.local and restart Next.js."],
      checkedAt: new Date().toISOString(),
    };
    return NextResponse.json(payload, { status: 200 });
  }

  const get = async (path: string, label: string) => {
    try {
      const response = await hermesFetch(path, { signal: AbortSignal.timeout(10_000) });
      return await readJson<any>(response);
    } catch (error) {
      errors.push(`${label}: ${error instanceof Error ? error.message : "Request failed"}`);
      return null;
    }
  };

  const [health, capabilities, modelsResult, skillsResult, toolsetsResult] = await Promise.all([
    get("/health", "Health"),
    get("/v1/capabilities", "Capabilities"),
    get("/v1/models", "Models"),
    get("/v1/skills", "Skills"),
    get("/v1/toolsets", "Toolsets"),
  ]);

  const models = Array.isArray(modelsResult?.data) ? modelsResult.data : [];
  const skills = Array.isArray(skillsResult?.data) ? skillsResult.data : [];
  const toolsets = Array.isArray(toolsetsResult?.data) ? toolsetsResult.data : [];
  const connected = health?.status === "ok" && Boolean(capabilities);

  const payload: HermesStatus = {
    connected, baseUrl, defaultModel: process.env.HERMES_DEFAULT_MODEL || null, health, capabilities, models, skills, toolsets, errors,
    checkedAt: new Date().toISOString(),
  };
  return NextResponse.json(payload, { status: 200 });
}
