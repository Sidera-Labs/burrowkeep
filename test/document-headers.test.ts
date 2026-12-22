import { describe, expect, test } from 'bun:test';
import { createApp } from '../server/app.ts';

/**
 * THE SERVED DOCUMENT'S HEADERS (a security review finding).
 *
 * The page a family's browser draws carried no framing and no sniffing control, which
 * matters most for the kitchen wall: its controls answer without a login, so a page
 * elsewhere on the LAN could frame the wall and steer a tap.
 *
 * These are asserted through the app's own request handler, not on `staticFile()`'s
 * return value — a first version of this test measured the helper directly, so it stayed
 * green even while a stale server (and a stale image) were answering without them. What
 * a browser receives is the only thing that counts.
 */
describe('the served document', () => {
  const app = createApp(':memory:');
  const served = async () => {
    const response = await app.fetch(new Request('http://burrow.local/'));
    expect(response.status).toBe(200);
    return response;
  };

  test('is never framed, never sniffed, and never leaks its referrer', async () => {
    const headers = (await served()).headers;
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('referrer-policy')).toBe('same-origin');
  });

  test('cannot be framed even by a browser that ignores X-Frame-Options', async () => {
    const csp = (await served()).headers.get('content-security-policy') ?? '';
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'self'");
    // One bundled script and one stylesheet: no inline script, so a payload that lands
    // in the page has nothing to run as.
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  test('reaches the wall voice bridge and nothing else on loopback', async () => {
    const csp = (await served()).headers.get('content-security-policy') ?? '';
    // The wall opens exactly one socket — ws://127.0.0.1:6055 (wall/contract.ts). A
    // wildcard here would hand any injected script every service on the machine.
    expect(csp).toContain('ws://127.0.0.1:6055');
    expect(csp).not.toContain('ws://127.0.0.1:*');
    expect(csp).not.toContain('ws://localhost:*');
    expect(csp).not.toContain('http://127.0.0.1:*');
  });

  test('is the document, not a download, and varies by cookie', async () => {
    const response = await served();
    expect(response.headers.get('content-type')).toStartWith('text/html');
    // The house's timezone and season are stamped into the HTML for the viewer, so a
    // cache must not hand one person's first paint to another.
    expect(response.headers.get('vary')).toBe('Cookie');
    expect(await response.text()).toContain('data-tz=');
  });
});

