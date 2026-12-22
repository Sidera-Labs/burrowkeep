import { HttpError, badRequest } from './http.ts';
import { assertWellFormedJson } from './text.ts';

/**
 * The largest JSON body the server will parse. A family app's biggest honest
 * request is a note or a story, far inside this; the cap exists so a stranger
 * cannot make the process buffer an arbitrary payload before authentication.
 */
const JSON_BODY_MAX = 256 * 1024;

/** The largest multipart upload the server will buffer (photos and voice notes). */
const UPLOAD_BODY_MAX = 64 * 1024 * 1024;

/**
 * A request body read as text with a ceiling. `req.text()` buffers whatever arrives
 * before anything can check it; this refuses the moment the body passes the cap.
 */
async function readTextWithin(req: Request, maxBytes: number): Promise<string> {
  const bytes = await readBytesWithin(req, maxBytes);
  return new TextDecoder().decode(bytes);
}

async function readBytesWithin(req: Request, maxBytes: number): Promise<Uint8Array> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      received += next.value.byteLength;
      if (received > maxBytes) throw badRequest('that request is too large');
      chunks.push(next.value);
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const body = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) { body.set(chunk, at); at += chunk.byteLength; }
  return body;
}

/**
 * `req.formData()` with a ceiling. The declared length is checked by the caller;
 * this measures what a chunked body actually delivers, so a sender who omits
 * Content-Length cannot stream past the cap either.
 */
async function readFormWithin(req: Request, maxBytes: number): Promise<FormData> {
  const body = await readBytesWithin(req, maxBytes);
  // Bun serves a Uint8Array as a body perfectly well; the DOM's BodyInit does not know
  // that, so the view is widened rather than copied.
  return new Response(body as unknown as BodyInit, {
    headers: { 'content-type': req.headers.get('content-type') ?? '' },
  }).formData();
}

export type JsonBodyOptions = { optional?: boolean; invalidMessage?: string };
export type BinaryBodyOptions = { format: 'binary'; bytes: number };
export type BoundedBinaryBodyOptions = { format: 'binary'; maxBytes: number };

/** Byte-only ingress: never decode video bytes, and never buffer a whole chunk.
 * The caller must consume to completion before committing its write. Breaking
 * early cancels the transport; short, overlong and aborted bodies are errors.
 */
async function* binaryChunks(req: Request, bytes: number, exact = true): AsyncGenerator<Uint8Array> {
  if (!req.body) {
    if ((exact && bytes) || req.signal.aborted) throw badRequest('The chunk did not arrive whole. Try it again.');
    return;
  }
  const reader = req.body.getReader();
  let received = 0;
  const abort = () => { void reader.cancel().catch(() => {}); };
  req.signal.addEventListener('abort', abort, { once: true });
  try {
    while (true) {
      if (req.signal.aborted) throw badRequest('The chunk did not arrive whole. Try it again.');
      const next = await reader.read();
      if (req.signal.aborted) throw badRequest('The chunk did not arrive whole. Try it again.');
      if (next.done) break;
      if (next.value.byteLength > bytes - received) throw badRequest('The chunk was larger than promised. Try it again.');
      received += next.value.byteLength;
      yield next.value;
    }
    if (exact && received !== bytes) throw badRequest('The chunk did not arrive whole. Try it again.');
  } finally {
    req.signal.removeEventListener('abort', abort);
    // Cancellation is advisory; a broken sender must not hold the upload lock.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** All inbound body decoding lives here, before any route can write its strings. */
export function readRequestBody(req: Request, options: BinaryBodyOptions): Promise<AsyncGenerator<Uint8Array>>;
export function readRequestBody(req: Request, options: BoundedBinaryBodyOptions): Promise<AsyncGenerator<Uint8Array>>;
export function readRequestBody(req: Request, options: { format: 'multipart' }): Promise<FormData>;
export function readRequestBody<T>(req: Request, options?: JsonBodyOptions): Promise<T>;
export async function readRequestBody(req: Request, options: JsonBodyOptions | BinaryBodyOptions | BoundedBinaryBodyOptions | { format: 'multipart' } = {}): Promise<unknown> {
  if ('format' in options) {
    if (options.format === 'binary') {
      const bytes = 'bytes' in options ? options.bytes : options.maxBytes;
      if (!Number.isSafeInteger(bytes) || bytes < 0) throw badRequest('A whole, nonnegative byte cap is required.');
      return binaryChunks(req, bytes, 'bytes' in options);
    }
    // The multipart branch buffered whatever arrived, with no application cap at all.
    // A declared length over the limit is refused before the body is read; a chunked
    // body is measured as it is consumed and refused the moment it passes.
    const declared = Number(req.headers.get('content-length') ?? Number.NaN);
    if (Number.isFinite(declared) && declared > UPLOAD_BODY_MAX) {
      throw badRequest('that upload is too large');
    }
    let form: FormData;
    try { form = await readFormWithin(req, UPLOAD_BODY_MAX); }
    catch (error) {
      if (error instanceof HttpError) throw error;
      throw badRequest('expected a multipart upload');
    }
    for (const [key, value] of form) {
      assertWellFormedJson([key, typeof value === 'string' ? value : value.name]);
    }
    return form;
  }
  // Refuse a declared oversize before the body is buffered — and then measure what is
  // actually delivered, because `req.text()` would otherwise read whatever a chunked
  // sender sends. Only an honest Content-Length was bounded before.
  const declared = Number(req.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > JSON_BODY_MAX) {
    throw badRequest('that request is too large');
  }
  let parsed: unknown;
  try {
    const raw = await readTextWithin(req, JSON_BODY_MAX);
    parsed = options.optional && !raw.trim() ? {} : JSON.parse(raw);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw badRequest(options.invalidMessage ?? 'expected a JSON body');
  }
  assertWellFormedJson(parsed);
  return parsed;
}
