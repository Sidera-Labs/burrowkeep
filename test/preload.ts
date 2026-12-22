import { beforeEach } from 'bun:test';

/**
 * Every test file in a run shares one `process.env`.
 *
 * A wall-fence value left behind by one file silently changes what another file's
 * request means: the Map's panel toggle, the TV remote, the tasks PIN door and the
 * wall's own reads all answer 404 for an address that file never named. That failure
 * passes alone and fails in a full run, so it reads like a product bug — two files were
 * found leaking it independently, and bisecting the suite was no help because a large
 * enough run in either half reproduces it.
 *
 * Start every test from "unset". A file that needs a fence names it in its own
 * `beforeEach` or in its fixture — both run after this hook, so the file gets exactly the
 * value it asked for and the next file inherits nothing.
 */
beforeEach(() => {
  delete process.env.BURROW_WALL_NETS;
});
