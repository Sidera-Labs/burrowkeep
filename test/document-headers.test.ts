import { describe, expect, test } from 'bun:test';
import { staticFile } from '../server/app.ts';

/**
 * THE SERVED DOCUMENT'S HEADERS (a security review finding).
 *
 * The page a family's browser draws carried no framing and no sniffing control, which
 * matters most for the kitchen wall: its controls answer without a login, so a page
 * elsewhere on the LAN could frame the wall and steer a tap. These are header facts, so
 * they are asserted on the response the server actually returns — not grepped out of
 * the source.
 */
describe('the served document', () => {
  const served = () => staticFile('/');

  test('is never framed, never sniffed, and never leaks its referrer', () => {
    const headers = served().headers;
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('referrer-policy')).toBe('same-origin');
  });

  test('cannot be framed even by a browser that ignores X-Frame-Options', () => {
    const csp = served().headers.get('content-security-policy') ?? '';
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'self'");
    // One bundled script and one stylesheet: no inline script, so a payload that lands
    // in the page has nothing to run as.
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  test('reaches the wall voice bridge and nothing else on loopback', () => {
    const csp = served().headers.get('content-security-policy') ?? '';
    // The wall opens exactly one socket — ws://127.0.0.1:6055 (wall/contract.ts). A
    // wildcard here would hand any injected script every service on the machine.
    expect(csp).toContain('ws://127.0.0.1:6055');
    expect(csp).not.toContain('ws://127.0.0.1:*');
    expect(csp).not.toContain('ws://localhost:*');
    expect(csp).not.toContain('http://127.0.0.1:*');
  });

  test('is the document, not a download, and the theme stamp survives the headers', () => {
    const response = served();
    expect(response.headers.get('content-type')).toStartWith('text/html');
    // The house's timezone word is stamped into <html data-tz>, so the served document
    // must vary by cookie or a cache could hand one viewer another's first paint.
    expect(response.headers.get('vary')).toBe('Cookie');
  });
});
