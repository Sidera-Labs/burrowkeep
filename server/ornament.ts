import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * THE HOUSE'S PICTURE, if the house has one.
 *
 * A season may name a background ornament (`--wall-ornament` in design/tokens.css). Most
 * themes name `none`; the strip's names this route, so the drawing is a *file* the keeper
 * can replace rather than a string compiled into a stylesheet. Drop an image at
 * `var/ornament.<ext>` (or point `BURROW_ORNAMENT` at one) and it is what the house wears
 * from the next request — no rebuild, no edit.
 *
 * The fallback is the strip's own line drawing in `client/public/ornament.svg`, so a fresh
 * install still has a picture and the route never 404s once the app is built.
 *
 * Deliberately unauthenticated and deliberately boring: it serves bytes that are already
 * public to anyone who can load the page, from one fixed name, with no path parameter to
 * traverse and no directory listing. Only the extension decides the content type, so a
 * mislabelled file is served as bytes the browser refuses rather than sniffed as HTML.
 */
const TYPES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};

export function ornamentPath(varDir: string): string | null {
  const named = process.env.BURROW_ORNAMENT?.trim();
  if (named && existsSync(named)) return named;
  for (const ext of Object.keys(TYPES)) {
    const candidate = join(varDir, `ornament${ext}`);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export type Ornament = { bytes: Uint8Array; type: string; etag: string; mtime: number };

/** The keeper's image if there is one, else the built-in drawing. `null` if neither exists. */
export function houseOrnament(varDir: string, builtIn: string): Ornament | null {
  for (const path of [ornamentPath(varDir), builtIn]) {
    if (!path || !existsSync(path)) continue;
    const ext = path.slice(path.lastIndexOf('.')).toLowerCase();
    const type = TYPES[ext];
    if (!type) continue;
    const stat = statSync(path);
    const bytes = readFileSync(path);
    // A weak tag from the file's own size and mtime: replacing the picture must show up
    // without a cache bust, and the bytes are not worth hashing on every request.
    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    return { bytes, type, etag, mtime: stat.mtimeMs };
  }
  return null;
}
