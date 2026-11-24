export type HermesSkill = {
  name: string;
  description?: string;
  category?: string;
};

export type HermesToolset = {
  name: string;
  label?: string;
  description?: string;
  enabled: boolean;
  configured: boolean;
  tools?: string[];
};

export type HermesStatus = {
  connected: boolean;
  baseUrl: string;
  defaultModel: string | null;
  health: unknown | null;
  capabilities: any | null;
  models: any[];
  skills: HermesSkill[];
  toolsets: HermesToolset[];
  errors: string[];
  checkedAt: string;
};

export function hermesConfig() {
  const baseUrl = (process.env.HERMES_API_BASE_URL || "http://127.0.0.1:8642").replace(/\/$/, "");
  const apiKey = process.env.HERMES_API_KEY;
  return { baseUrl, apiKey };
}

export async function hermesFetch(path: string, init: RequestInit = {}) {
  const { baseUrl, apiKey } = hermesConfig();
  if (!apiKey) {
    throw new Error("HERMES_API_KEY is missing. Add it to .env.local and restart the dashboard.");
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${apiKey}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    signal: init.signal ?? AbortSignal.timeout(15_000),
  });
}

export async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  let payload: any = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = { message: text }; }
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || payload?.detail || `Hermes returned HTTP ${response.status}`;
    throw new Error(String(message));
  }
  return payload as T;
}
