import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { houseOrnament, ornamentPath } from '../server/ornament.ts';
import { removeScratch } from './lib/scratch.ts';

/**
 * THE HOUSE'S PICTURE.
 *
 * A season names an ornament token; the strip's names `/api/ornament`, so the drawing is a
 * file the keeper replaces rather than a string compiled into a stylesheet. Drop an image in
 * `var/` and the house wears it from the next request — which is the whole point, and the
 * thing a unit test on tokens cannot prove.
 */
const dirs: string[] = [];
const made = () => {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-ornament-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => { delete process.env.BURROW_ORNAMENT; });
afterAll(() => { for (const dir of dirs.splice(0)) removeScratch(dir); });

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('the house ornament', () => {
  test('nothing anywhere is nothing, not an error', () => {
    const dir = made();
    expect(ornamentPath(dir)).toBeNull();
    expect(houseOrnament(dir, join(dir, 'nope.svg'))).toBeNull();
  });

  test('a file the keeper drops in is what the house wears, typed by its own extension', () => {
    const dir = made();
    writeFileSync(join(dir, 'ornament.png'), PNG);
    const picture = houseOrnament(dir, join(dir, 'nope.svg'))!;
    expect(picture.type).toBe('image/png');
    expect(picture.bytes.length).toBe(PNG.length);
    // The tag moves when the picture does, so replacing it shows up without a cache bust.
    expect(picture.etag).toMatch(/^W\/"[0-9a-f]+-[0-9a-f]+"$/);
  });

  test('the built-in drawing is the fallback, and a real file beats it', () => {
    const dir = made();
    writeFileSync(join(dir, 'built.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect(houseOrnament(dir, join(dir, 'built.svg'))!.type).toBe('image/svg+xml');
    writeFileSync(join(dir, 'ornament.png'), PNG);
    expect(houseOrnament(dir, join(dir, 'built.svg'))!.type).toBe('image/png');
  });

  test('BURROW_ORNAMENT points somewhere else entirely, and only if it exists', () => {
    const dir = made();
    const elsewhere = join(made(), 'snoopy.webp');
    writeFileSync(elsewhere, PNG);
    process.env.BURROW_ORNAMENT = elsewhere;
    expect(ornamentPath(dir)).toBe(elsewhere);
    process.env.BURROW_ORNAMENT = join(dir, 'missing.png');
    expect(ornamentPath(dir)).toBeNull();
  });

  test('the route serves it unauthenticated, never takes a path, and 304s on its own tag', async () => {
    const elsewhere = join(made(), 'snoopy.png');
    writeFileSync(elsewhere, PNG);
    process.env.BURROW_ORNAMENT = elsewhere;
    const dir = made();
    const app = createApp(join(dir, 'ornament.sqlite'));

    const res = await app.fetch(new Request('http://burrow.local/api/ornament'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const again = await app.fetch(new Request('http://burrow.local/api/ornament', {
      headers: { 'if-none-match': res.headers.get('etag')! },
    }));
    expect(again.status).toBe(304);

    // A caller cannot name a file: the path is fixed and the name is never read.
    const traversal = await app.fetch(new Request('http://burrow.local/api/ornament?path=../../etc/passwd'));
    expect(traversal.status).toBe(200);
    expect((await traversal.arrayBuffer()).byteLength).toBe(PNG.length);
  });
});
