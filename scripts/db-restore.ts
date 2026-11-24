import path from "node:path";
import fs from "node:fs";
import { restoreDatabase, getDbPath, runIntegrityCheck, backupDatabase } from "../src/lib/db/index";

/**
 * Safe Database Restore Utility for Hermes Social Control Center
 * 
 * CRITICAL WARNING:
 * When restoring a SQLite database in Write-Ahead Logging (WAL) mode,
 * any existing 'social_control.db-wal' and 'social_control.db-shm' files MUST be deleted.
 * 
 * If stale WAL/SHM files remain on disk when a new database file is placed, SQLite's engine
 * will attempt to replay the old WAL frames onto the restored database file, causing
 * immediate page corruption and catalog inconsistencies.
 * 
 * This script safely closes active connections, creates a pre-restore backup, validates
 * the target backup file's integrity, removes stale WAL/SHM files, copies the restored database,
 * and confirms post-restore integrity.
 */

async function main() {
  const backupFile = process.argv[2];
  if (!backupFile) {
    console.error("Usage: tsx scripts/db-restore.ts <path-to-backup.db>");
    process.exit(1);
  }

  const resolvedBackup = path.resolve(backupFile);
  if (!fs.existsSync(resolvedBackup)) {
    console.error(`Error: Backup file not found at: ${resolvedBackup}`);
    process.exit(1);
  }

  console.log("=== Hermes Social Control Center: Safe Database Restore ===");
  console.log("Source Backup File:", resolvedBackup);
  console.log("Target Database:", getDbPath());

  // 1. Check backup file integrity first
  console.log("\n[1/4] Verifying backup file integrity...");
  const { DatabaseSync } = await import("node:sqlite");
  const tempDb = new DatabaseSync(resolvedBackup);
  const rows = tempDb.prepare("PRAGMA integrity_check;").all() as Array<{ integrity_check: string }>;
  tempDb.close();

  const isOk = rows.some((r) => r.integrity_check === "ok");
  if (!isOk) {
    console.error("FATAL: Backup file failed integrity check. Aborting restore.", rows);
    process.exit(1);
  }
  console.log("✓ Backup file integrity check PASSED");

  // 2. Create emergency pre-restore snapshot of current database
  const targetDbPath = getDbPath();
  if (fs.existsSync(targetDbPath)) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const preRestoreBackup = path.join(path.dirname(targetDbPath), "backups", `pre_restore_${timestamp}.db`);
    console.log(`\n[2/4] Creating safety snapshot of current database -> ${preRestoreBackup}`);
    try {
      backupDatabase(preRestoreBackup);
      console.log("✓ Current database safety snapshot saved");
    } catch (err) {
      console.warn("Notice: Pre-restore snapshot failed (database may be fresh or uninitialized):", err);
    }
  }

  // 3. Perform atomic restore & purge stale WAL/SHM
  console.log("\n[3/4] Restoring database file and purging stale WAL/SHM files...");
  const result = restoreDatabase(resolvedBackup);

  // 4. Verify restored database
  console.log("\n[4/4] Verifying restored database integrity...");
  const postCheck = runIntegrityCheck();
  if (!postCheck.ok) {
    console.error("FATAL: Restored database failed integrity check!", postCheck.results);
    process.exit(1);
  }

  console.log("✓ Database successfully restored and verified!");
  console.log(`- Active Database: ${result.restoredPath}`);
}

main().catch((err) => {
  console.error("Restore failed with error:", err);
  process.exit(1);
});
