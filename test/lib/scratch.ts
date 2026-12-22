import { rmSync } from 'node:fs';

/**
 * `rm -rf` that waits for the operating system to let go of the file.
 *
 * Every suite here creates a scratch folder, opens a `bun:sqlite` database in
 * it, and deletes the folder in `afterAll`. On Windows the database's handle
 * outlives `close()` by a tick, so the unlink fails with EBUSY and bun reports
 * the *hook* as a failing test — a suite whose every assertion passed still
 * shows red, and a real handle leak looks exactly the same.
 *
 * This retries the handful of codes Windows raises while a handle drains, and
 * gives up quietly on the last attempt (a stray folder in the temp directory is
 * not worth failing a green suite). Anything else — a permission error on a
 * file the test did not create — is still thrown.
 */
export function removeScratch(dir: string, attempts = 8, waitMs = 25): void {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') throw error;
      if (attempt === attempts - 1) return;
      // Synchronous on purpose: a hook that awaits would let the next file start
      // before this folder is gone, which is the race we are here to avoid.
      Bun.sleepSync(waitMs);
    }
  }
}
