/**
 * Native path → the '/' form every expectation in this suite is written in.
 *
 * `Bun.Glob.scanSync()` yields whatever separator the platform uses, so on
 * Windows a scan hands back `server\auth.ts` while every assertion here — and
 * every path in the export layout and the docs — is written `server/auth.ts`.
 * A dozen source-scanning tests were red for that reason alone, and their
 * failures read exactly like a real contract breach. Normalise at the scan.
 */
export function posix(path: string): string {
  return path.split('\\').join('/');
}

/** The same normalisation for a list of scanned paths. */
export function posixAll(paths: Iterable<string>): string[] {
  return [...paths].map(posix);
}
