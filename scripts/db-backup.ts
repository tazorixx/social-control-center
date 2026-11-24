import path from "node:path";
import fs from "node:fs";
import { backupDatabase, getDbPath, runIntegrityCheck } from "../src/lib/db/index";

/**
 * Safe Database Backup Utility for Hermes Social Control Center
 * 
 * CRITICAL WARNING:
 * Never copy 'social_control.db' directly using OS copy commands (cp, xcopy) while the application
 * is running or while 'social_control.db-wal' and 'social_control.db-shm' exist!
 * 
 * In SQLite Write-Ahead Logging (WAL) mode, committed data lives in the '-wal' file until checkpointed.
 * Performing a raw file copy produces an incomplete, corrupted, or stale database snapshot.
 * 
 * This script safely executes SQLite's online atomic 'VACUUM INTO', creating a 100% consistent,
 * self-contained, standalone database snapshot that merges WAL frames without interrupting readers or writers.
 */

async function main() {
  console.log("=== Hermes Social Control Center: Safe Database Backup ===");
  console.log("Active Database:", getDbPath());

  // 1. Run pre-backup integrity check
  console.log("\n[1/3] Verifying source database integrity...");
  const preCheck = runIntegrityCheck();
  if (!preCheck.ok) {
    console.error("FATAL: Source database failed integrity check:", preCheck.results);
    process.exit(1);
  }
  console.log("✓ Source database integrity check PASSED (PRAGMA integrity_check: ok)");

  // 2. Determine target path
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.resolve(process.cwd(), "data", "backups");
  const destPath = process.argv[2] ?? path.join(backupDir, `social_control_backup_${timestamp}.db`);

  console.log(`\n[2/3] Executing atomic online VACUUM INTO -> ${destPath}`);
  const result = backupDatabase(destPath);

  // 3. Verify backup file integrity
  console.log("\n[3/3] Verifying backup file integrity...");
  const { DatabaseSync } = await import("node:sqlite");
  const backupDb = new DatabaseSync(result.path);
  const postCheck = backupDb.prepare("PRAGMA integrity_check;").all() as Array<{ integrity_check: string }>;
  backupDb.close();

  const isOk = postCheck.some((r) => r.integrity_check === "ok");
  if (!isOk) {
    console.error("FATAL: Backup file failed post-verification integrity check:", postCheck);
    process.exit(1);
  }

  console.log("✓ Backup completed and verified successfully!");
  console.log(`- Path: ${result.path}`);
  console.log(`- Size: ${(result.bytes / 1024).toFixed(2)} KB`);
  console.log("- Standalone snapshot created (no WAL/SHM dependencies).");
}

main().catch((err) => {
  console.error("Backup failed with error:", err);
  process.exit(1);
});
