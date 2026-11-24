import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { hermesFetch, readJson } from "@/lib/hermes";

export const runtime = "nodejs";
export const maxDuration = 150;

const allowedRoles = new Set(["user", "assistant"]);

export async function POST(request: NextRequest) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (!Array.isArray(body?.messages) || body.messages.length === 0 || body.messages.length > 40) {
    return NextResponse.json({ error: "Provide between 1 and 40 chat messages." }, { status: 400 });
  }

  let messages: { role: "user" | "assistant"; content: string }[];
  try {
    messages = body.messages.map((message: any) => {
      if (!message || !allowedRoles.has(message.role) || typeof message.content !== "string") {
        throw new Error("Each message must have role 'user' or 'assistant' and string content.");
      }
      if (message.content.length > 20_000) throw new Error("A message exceeds the 20,000-character limit.");
      return { role: message.role as "user" | "assistant", content: message.content };
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid messages." }, { status: 400 });
  }

  try {
    const upstream = await hermesFetch("/v1/chat/completions", {
      method: "POST",
      headers: { "Idempotency-Key": randomUUID() },
      body: JSON.stringify({ model: "hermes-agent", messages, stream: false, temperature: 0.3 }),
      signal: AbortSignal.timeout(135_000),
    });
    const payload = await readJson<any>(upstream);
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      return NextResponse.json({ error: "Hermes returned no assistant text.", details: payload }, { status: 502 });
    }
    return NextResponse.json({ content, model: payload.model ?? "hermes-agent", usage: payload.usage ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Hermes request failed.";
    const status = message.toLowerCase().includes("timeout") || message.toLowerCase().includes("aborted") ? 504 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
