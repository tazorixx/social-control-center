import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { GET } from "../../src/app/api/health/route";
import { initDatabase, closeDatabase } from "../../src/lib/db";

describe("Health API Route (GET /api/health)", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("should return HTTP 200 with database status and metrics", async () => {
    const response = await GET();
    expect(response.status).toBe(200);

    const data = await response.json();
    expect(data.status).toBe("ok");
    expect(data.database).toBe("connected");
    expect(data.engine).toContain("SQLite");
    expect(data.metrics).toBeDefined();
    expect(data.metrics.postsCount).toBe(0);
    expect(data.metrics.accountsCount).toBe(0);
    expect(typeof data.uptimeSeconds).toBe("number");
    expect(data.timestamp).toBeDefined();
  });
});
