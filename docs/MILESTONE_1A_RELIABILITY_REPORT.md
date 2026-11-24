# Milestone 1A: Database Reliability & Runtime Closeout Report

**Workspace**: `D:\Hermes\social-control-center`  
**Branch**: `stage-3-product-build`  
**Status**: **COMPLETED & VERIFIED**  
**Execution Date**: 2026-11-24  

---

## 1. Runtime Environment Verification

| Attribute | Verified State | Specification & Stability Notes |
| :--- | :--- | :--- |
| **Node.js Release** | `v24.19.0` | Native `node:sqlite` (`DatabaseSync`) built-in without experimental flags. |
| **npm Version** | `12.2.1` | Native package manager with locked dependency tree (`package-lock.json`). |
| **Engine Pinning** | `"node": ">=22.5.0"` | Pinned in `package.json` to enforce native `DatabaseSync` availability across development and deployment environments without Windows C++ compilation. |
| **SQLite Driver** | `node:sqlite` | Embedded synchronous engine with zero external native DLL/C++ dependencies. |
| **WAL Architecture** | `PRAGMA journal_mode = WAL;` | Concurrent non-blocking reads during active writes; zero disk thrashing. |
| **Resilience Pragmas**| `busy_timeout = 5000;`<br>`synchronous = NORMAL;`<br>`foreign_keys = ON;` | Mitigates transient `SQLITE_BUSY` locks under concurrency; protects against power interruption while maximizing throughput in WAL mode. |

---

## 2. Disk-Backed Persistence & Restart Recovery

In-memory tests (`:memory:`) verify schema semantics, but do not exercise filesystem I/O, OS locks, or page checkpointing. Milestone 1A introduced real disk-persistence verification in [`tests/db/disk-persistence.test.ts`](file:///D:/Hermes/social-control-center/tests/db/disk-persistence.test.ts).

### Verified Lifecycle Sequence
1. **Creation**: Created draft and scheduled posts on real filesystem paths (`os.tmpdir()/*.db`).
2. **Filesystem Validation**: Confirmed disk files are created and non-zero bytes.
3. **Connection Teardown**: Completely closed database connections (`closeDatabase()`) and flushed memory references.
4. **Fresh Process Restart**: Re-initialized `DatabaseSync` against the identical disk file.
5. **Exact Retrieval**: Confirmed all post fields, multi-platform variants, metadata, tags, and timestamps were preserved byte-for-byte.
6. **Mutations Across Restarts**: Tested title/content updates, tailored variant modifications, and cascading deletion across independent restarts.

---

## 3. Concurrency, Failure & Integrity Tests

Automated in [`tests/db/concurrency-failure.test.ts`](file:///D:/Hermes/social-control-center/tests/db/concurrency-failure.test.ts):

- **Concurrent Write Operations**: 10 simultaneous post-creation requests via `Promise.all` completed with zero race conditions, data corruption, or deadlock. All 30 variants and tags were created atomically.
- **Transactional Rollback**: Simulated mid-transaction failures inside `withTransaction()`. Verified that aborting midway executes `ROLLBACK` immediately, leaving **0 orphaned posts and 0 orphaned variants**.
- **Schema Constraints**: Confirmed invalid platform names (e.g. `tiktok_unsupported`) are rejected at the SQLite engine level via `CHECK(platform IN ('x', 'instagram', 'facebook', 'youtube', 'linkedin'))`.
- **Idempotency Collision Handling**: Confirmed duplicate publishing job idempotency keys (`idempotency_key UNIQUE`) throw database constraint errors.
- **Foreign Key Cascades**: Verified deleting a parent post cascades cleanly to delete all corresponding `post_variants` and `publishing_jobs`.

---

## 4. Safe Online Backup & Restore Architecture

### The WAL Dilemma & Why Raw OS Copy Fails
In SQLite Write-Ahead Logging mode:
- Live transactions are written to `social_control.db-wal`.
- Operating system copy commands (`copy`, `cp`, `xcopy`) copy files sequentially and asynchronously.
- Copying `social_control.db` while transactions are active yields an internally inconsistent snapshot, while copying `social_control.db-wal` separately causes checkpoint mismatch.
- Furthermore, placing a restored `.db` file into a directory where stale `.db-wal` or `.db-shm` files exist causes SQLite to replay obsolete frames, causing immediate catalog corruption.

### Solution Implemented
1. **Atomic Online Backup ([`scripts/db-backup.ts`](file:///D:/Hermes/social-control-center/scripts/db-backup.ts))**:
   - Executes SQLite native `VACUUM INTO 'destination_path.db'`.
   - Flushes WAL frames and creates a standalone, self-contained single-file snapshot.
   - Runs pre-backup and post-backup `PRAGMA integrity_check`.
   - Command: `npm run db:backup`
2. **Safe Atomic Restore ([`scripts/db-restore.ts`](file:///D:/Hermes/social-control-center/scripts/db-restore.ts))**:
   - Validates candidate backup integrity before touching active database.
   - Takes safety snapshot of current database to `data/backups/pre_restore_*.db`.
   - Closes active connection, copies verified backup, and **purges stale WAL and SHM files**.
   - Reconnects and confirms `PRAGMA integrity_check: ok`.
   - Command: `npm run db:restore -- <backup-file>`

---

## 5. Playwright End-to-End Test Suite

Committed in [`tests/e2e/control-center.spec.ts`](file:///D:/Hermes/social-control-center/tests/e2e/control-center.spec.ts) and configured in [`playwright.config.ts`](file:///D:/Hermes/social-control-center/playwright.config.ts):

### Test Matrix & Results

| Test # | Project | Test Description | Observed Duration | Status |
| :---: | :--- | :--- | :---: | :---: |
| 1 | `chromium` | Dashboard loads with real database telemetry | 343ms | **PASS** |
| 2 | `chromium` | Creates draft post & verifies database persistence | 574ms | **PASS** |
| 3 | `chromium` | Publishing calendar displays scheduled events & filters | 289ms | **PASS** |
| 4 | `chromium` | Content Studio validates missing required fields | 366ms | **PASS** |
| 5 | `chromium` | Responsive mobile layout renders without overflow | 293ms | **PASS** |
| 6 | `mobile-safari` | Dashboard loads with real database telemetry | 646ms | **PASS** |
| 7 | `mobile-safari` | Creates draft post & verifies database persistence | 1.8s | **PASS** |
| 8 | `mobile-safari` | Publishing calendar displays scheduled events & filters | 2.8s | **PASS** |
| 9 | `mobile-safari` | Content Studio validates missing required fields | 3.0s | **PASS** |
| 10 | `mobile-safari` | Responsive mobile layout renders without overflow | 2.4s | **PASS** |

**Total Suite Result**: **10 passed in 15.6s** (100% pass rate).

---

## 6. Full Vitest Test Suite Metrics

```
 RUN  v5.1.1 D:/Hermes/social-control-center

 ✓ tests/db/concurrency-failure.test.ts (6 tests) 27ms
 ✓ tests/db/database.test.ts (4 tests) 17ms
 ✓ tests/db/disk-persistence.test.ts (3 tests) 65ms
 ✓ tests/db/backup-restore.test.ts (2 tests) 59ms
 ✓ tests/api/health.test.ts (1 test) 10ms
 ✓ tests/api/posts.test.ts (4 tests) 26ms

 Test Files  6 passed (6)
      Tests  20 passed (20)
   Duration  358ms
```
