import { describe, it, expect, beforeEach, afterEach } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { initDatabase, closeDatabase, runIntegrityCheck } from "@/lib/db";
import { PostService } from "@/lib/services/post";

describe("Real Disk-Persistence & Restart Recovery Tests", () => {
  let tempDbPath: string;

  beforeEach(() => {
    // Generate isolated temporary file path in OS temp
    tempDbPath = path.join(os.tmpdir(), `test_persist_${Date.now()}_${Math.random().toString(36).substring(7)}.db`);
    initDatabase(tempDbPath);
  });

  afterEach(() => {
    closeDatabase();
    // Clean up temporary database, wal, and shm files
    for (const ext of ["", "-wal", "-shm"]) {
      const file = `${tempDbPath}${ext}`;
      if (fs.existsSync(file)) {
        try { fs.unlinkSync(file); } catch { /* ignore */ }
      }
    }
  });

  it("retains all post fields, platform variants, and tags across connection restarts", () => {
    // 1. Create post with variants on disk-backed database
    const scheduledTime = "2026-12-01T14:00:00.000Z";
    const created = PostService.createPost({
      title: "Disk Persistence Test Post",
      masterContent: "Content that must survive process teardown and restart.",
      platforms: ["x", "linkedin"],
      scheduledAt: scheduledTime,
      tags: ["persistence", "sqlite", "wal"],
      createdBy: "Automated Test Suite",
    });

    expect(created.id).toBeDefined();
    expect(created.status).toBe("SCHEDULED");
    expect(created.variants).toHaveLength(2);

    // 2. Confirm the physical database file exists on disk and is non-empty
    expect(fs.existsSync(tempDbPath)).toBe(true);
    const initialStats = fs.statSync(tempDbPath);
    expect(initialStats.size).toBeGreaterThan(0);

    // 3. Complete database and connection shutdown
    closeDatabase();

    // 4. Start fresh connection / process using the EXACT SAME disk file
    initDatabase(tempDbPath);

    // 5. Retrieve post from fresh connection
    const retrieved = PostService.getPostById(created.id);
    expect(retrieved).not.toBeNull();
    expect(retrieved?.id).toBe(created.id);
    expect(retrieved?.title).toBe("Disk Persistence Test Post");
    expect(retrieved?.master_content).toBe("Content that must survive process teardown and restart.");
    expect(retrieved?.status).toBe("SCHEDULED");
    expect(retrieved?.scheduled_at).toBe(scheduledTime);
    expect(retrieved?.created_by).toBe("Automated Test Suite");

    // Verify variants survived restart
    expect(retrieved?.variants).toHaveLength(2);
    const platforms = retrieved?.variants?.map((v) => v.platform);
    expect(platforms).toContain("x");
    expect(platforms).toContain("linkedin");

    // Verify tags survived restart
    const parsedTags = JSON.parse(retrieved?.tags ?? "[]");
    expect(parsedTags).toEqual(["persistence", "sqlite", "wal"]);

    // Verify disk integrity
    const integrity = runIntegrityCheck();
    expect(integrity.ok).toBe(true);
  });

  it("persists updates and edits across database restarts", () => {
    // Create initial post
    const post = PostService.createPost({
      title: "Draft to Edit",
      masterContent: "Original content before edit",
      platforms: ["x"],
    });

    // Edit post on disk
    PostService.updatePost(post.id, {
      title: "Edited Draft Title",
      masterContent: "Updated content successfully edited on disk.",
      platformVariants: [
        { platform: "x", customizedContent: "Tailored X content" },
      ],
    });

    // Teardown connection
    closeDatabase();

    // Restart fresh connection
    initDatabase(tempDbPath);

    // Verify edits persisted
    const reloaded = PostService.getPostById(post.id);
    expect(reloaded).not.toBeNull();
    expect(reloaded?.title).toBe("Edited Draft Title");
    expect(reloaded?.master_content).toBe("Updated content successfully edited on disk.");
    expect(reloaded?.variants?.[0].customized_content).toBe("Tailored X content");
  });

  it("persists post deletion and cascades to variants across restarts", () => {
    // Create post
    const post = PostService.createPost({
      title: "Post to Delete",
      masterContent: "This will be deleted.",
      platforms: ["x", "facebook"],
    });

    expect(PostService.getPostById(post.id)).not.toBeNull();

    // Delete post
    const deleted = PostService.deletePost(post.id);
    expect(deleted).toBe(true);

    // Teardown connection
    closeDatabase();

    // Restart fresh connection
    initDatabase(tempDbPath);

    // Confirm post and variants are gone
    expect(PostService.getPostById(post.id)).toBeNull();
    const allPosts = PostService.listPosts();
    expect(allPosts.find((p) => p.id === post.id)).toBeUndefined();
  });
});
