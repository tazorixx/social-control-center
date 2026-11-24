import { describe, it, expect, beforeEach, afterEach } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { initDatabase, closeDatabase, backupDatabase, restoreDatabase, runIntegrityCheck } from "@/lib/db";
import { PostService } from "@/lib/services/post";

describe("Database Safe Online Backup and Restore Tests", () => {
  let tempBaseDir: string;
  let sourceDbPath: string;
  let backupDbPath: string;
  let targetDbPath: string;

  beforeEach(() => {
    tempBaseDir = path.join(os.tmpdir(), `test_backup_suite_${Date.now()}_${Math.random().toString(36).substring(7)}`);
    fs.mkdirSync(tempBaseDir, { recursive: true });
    sourceDbPath = path.join(tempBaseDir, "source.db");
    backupDbPath = path.join(tempBaseDir, "backup.db");
    targetDbPath = path.join(tempBaseDir, "restored.db");

    initDatabase(sourceDbPath);
  });

  afterEach(() => {
    closeDatabase();
    if (fs.existsSync(tempBaseDir)) {
      try { fs.rmSync(tempBaseDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });

  it("safely creates atomic standalone backup via VACUUM INTO and restores without data loss", () => {
    // 1. Insert seed data in source database
    const post = PostService.createPost({
      title: "Data Integrity Across Backup",
      masterContent: "This record must be present after restore.",
      platforms: ["x", "linkedin"],
      scheduledAt: "2026-12-15T09:00:00.000Z",
      tags: ["backup", "restore"],
    });

    // 2. Perform safe online backup via VACUUM INTO
    const backupResult = backupDatabase(backupDbPath);
    expect(backupResult.ok).toBe(true);
    expect(fs.existsSync(backupDbPath)).toBe(true);
    expect(backupResult.bytes).toBeGreaterThan(0);

    // 3. Mutate source database after backup (delete post to ensure restored copy brings it back)
    PostService.deletePost(post.id);
    expect(PostService.getPostById(post.id)).toBeNull();

    // 4. Restore from backup into target database path
    const restoreResult = restoreDatabase(backupDbPath, targetDbPath);
    expect(restoreResult.ok).toBe(true);

    // 5. Connect to restored database and verify data was recovered
    initDatabase(targetDbPath);
    const restoredPost = PostService.getPostById(post.id);
    expect(restoredPost).not.toBeNull();
    expect(restoredPost?.title).toBe("Data Integrity Across Backup");
    expect(restoredPost?.master_content).toBe("This record must be present after restore.");
    expect(restoredPost?.variants).toHaveLength(2);

    // 6. Verify restored database passes integrity checks
    const integrity = runIntegrityCheck();
    expect(integrity.ok).toBe(true);
  });

  it("rejects restore if backup file is missing or corrupted", () => {
    expect(() => {
      restoreDatabase(path.join(tempBaseDir, "non_existent.db"), targetDbPath);
    }).toThrow("Backup file not found");

    // Write a corrupted file
    const corruptFile = path.join(tempBaseDir, "corrupt.db");
    fs.writeFileSync(corruptFile, "NOT A VALID SQLITE DATABASE FILE HEADER");

    expect(() => {
      restoreDatabase(corruptFile, targetDbPath);
    }).toThrow();
  });
});
