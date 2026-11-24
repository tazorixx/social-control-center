import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { GET, POST } from "../../src/app/api/posts/route";
import { initDatabase, closeDatabase } from "../../src/lib/db";
import { NextRequest } from "next/server";

describe("Posts API Routes (/api/posts)", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("should start with an empty posts array", async () => {
    const req = new NextRequest("http://127.0.0.1:3000/api/posts");
    const res = await GET(req);
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.posts).toEqual([]);
  });

  it("should create a draft post and persist it to SQLite", async () => {
    const postPayload = {
      title: "Launch Announcement",
      masterContent: "We are live with our new platform!",
      platforms: ["x", "linkedin"],
      tags: ["launch", "product"],
    };

    const req = new NextRequest("http://127.0.0.1:3000/api/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(postPayload),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);

    const data = await res.json();
    expect(data.post).toBeDefined();
    expect(data.post.id).toBeDefined();
    expect(data.post.title).toBe("Launch Announcement");
    expect(data.post.status).toBe("DRAFT");
    expect(data.post.variants.length).toBe(2);

    // Verify GET retrieves the persisted post
    const listReq = new NextRequest("http://127.0.0.1:3000/api/posts");
    const listRes = await GET(listReq);
    const listData = await listRes.json();
    expect(listData.posts.length).toBe(1);
    expect(listData.posts[0].id).toBe(data.post.id);
  });

  it("should schedule a post and create publishing jobs", async () => {
    const scheduledTime = new Date(Date.now() + 3600 * 1000).toISOString();
    const postPayload = {
      title: "Scheduled Release",
      masterContent: "Coming in 1 hour!",
      platforms: ["x"],
      scheduledAt: scheduledTime,
    };

    const req = new NextRequest("http://127.0.0.1:3000/api/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(postPayload),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.post.status).toBe("SCHEDULED");
    expect(data.post.scheduled_at).toBe(scheduledTime);
  });

  it("should reject creation with missing required fields", async () => {
    const req = new NextRequest("http://127.0.0.1:3000/api/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});
