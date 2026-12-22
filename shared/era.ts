/**
 * Approximate eras: "Early 1960s", "mid-70s", "the late 60s", "1985".
 *
 * Why this exists (merge plan §3–4, `docs/keepsake/MERGE-PLAN.md`): an old
 * photograph rarely has a date, and a family will not invent one. A story teller
 * says "it was the early sixties". Keepsake stored that as `YYYY-01-01` inside
 * the real capture date, so every undated scan came back as "N years ago today"
 * on the first of January. Here a label and a sortable anchor year are kept
 * apart, and the caller decides what an anchor is allowed to mean: on-this-day
 * must ignore `exact === false` rows entirely.
 *
 * The parser is **pure and deterministic**: it never reads the clock, so the
 * same input gives the same anchor in a test, in a seed and in an export three
 * years from now. Two-digit decades resolve by a fixed rule (see `resolveTwoDigit`)
 * rather than by assuming the current century.
 *
 * It is deliberately strict. Anything it does not recognise returns `null`, so
 * the composer can ask again instead of guessing a century from a typo.
 */

export type Era = {
  /** What the family reads: "Early 1960s", "1970s", "1985". */
  label: string;
  /** Sortable anchor inside the era: the year a shelf sorts on. */
  year: number;
  /** True only for a real four-digit year. Era anchors are approximate. */
  exact: boolean;
};

/** Years this parser will accept, so a typo cannot become a dynasty. */
export const ERA_MIN_YEAR = 1800;
export const ERA_MAX_YEAR = 2099;

const QUALIFIERS = new Map<string, { label: string; offset: number }>([
  ['early', { label: 'Early', offset: 1 }],
  ['mid', { label: 'Mid', offset: 5 }],
  ['middle', { label: 'Mid', offset: 5 }],
  ['late', { label: 'Late', offset: 8 }],
]);

/** Filler that may precede an era without changing it. Stripped, not required. */
const LEADING_NOISE = /^(?:the\s+|in\s+|about\s+|around\s+|circa\s+|ca\.?\s+|c\.?\s+|approx(?:imately)?\.?\s+|abt\.?\s+)+/;

/**
 * A two-digit decade resolves the same way for ever: 30 and up is the 1900s,
 * below 30 is the 2000s. "'70s" is the 1970s and "'20s" is the 2020s, which is
 * the reading a family means when they say either.
 */
function resolveTwoDigit(digits: number): number {
  return digits >= 30 ? 1900 + digits : 2000 + digits;
}

/**
 * Read one person's era. Returns `null` for anything unrecognised — including a
 * bare number that is not a year, and a decade with a stray suffix.
 *
 * Accepted: `1985`, `1980s`, `1980's`, `'70s`, `70s`, `early 1980s`, `mid-70s`,
 * `the late 60s`, `circa 1912`, `around 1950`, `Early 1960s`.
 */
export function parseEra(input: string): Era | null {
  if (typeof input !== 'string') return null;
  let text = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!text) return null;
  text = text.replace(LEADING_NOISE, '').trim();
  if (!text) return null;

  // An optional qualifier, then the year or decade.
  let qualifier: { label: string; offset: number } | null = null;
  const qualified = /^(early|middle|mid|late)[\s-]+(.+)$/.exec(text);
  if (qualified) {
    qualifier = QUALIFIERS.get(qualified[1]!) ?? null;
    if (!qualifier) return null;
    text = qualified[2]!.trim();
  }

  // A four-digit year, exact and unqualified: "1985".
  const exactYear = /^(\d{4})$/.exec(text);
  if (exactYear) {
    const year = Number(exactYear[1]);
    if (year < ERA_MIN_YEAR || year > ERA_MAX_YEAR) return null;
    // "Early 1985" is not an era; a qualifier needs a decade to qualify.
    if (qualifier) return null;
    return { label: String(year), year, exact: true };
  }

  // A four-digit decade: "1980s", "1980's".
  const longDecade = /^(\d{3})0'?s$/.exec(text);
  if (longDecade) {
    const decade = Number(longDecade[1]) * 10;
    if (decade < ERA_MIN_YEAR || decade > ERA_MAX_YEAR) return null;
    return decadeEra(decade, qualifier);
  }

  // A two-digit decade: "'70s", "70s", "70's". The seconds digit is always 0 —
  // "45s" is not a decade, and guessing one for it writes a label nobody said.
  const shortDecade = /^'?([1-9]0)'?s$/.exec(text);
  if (shortDecade) {
    const decade = resolveTwoDigit(Number(shortDecade[1]));
    if (decade < ERA_MIN_YEAR || decade > ERA_MAX_YEAR) return null;
    return decadeEra(decade, qualifier);
  }

  return null;
}

function decadeEra(decade: number, qualifier: { label: string; offset: number } | null): Era {
  if (!qualifier) return { label: `${decade}s`, year: decade + 5, exact: false };
  return { label: `${qualifier.label} ${decade}s`, year: decade + qualifier.offset, exact: false };
}

/**
 * The chips the composer offers, in the order a shelf reads them. These are
 * labels only: every one of them round-trips through `parseEra`, which
 * `test/era.test.ts` holds. This is the ONLY list — the composer imports it, so
 * a chip can never be offered that the parser would refuse.
 */
export const ERA_CHIPS: readonly string[] = [
  'Early 1900s', '1910s', '1920s', '1930s', '1940s', '1950s',
  'Early 1960s', '1960s', 'Late 1960s', '1970s', '1980s', '1990s', '2000s', '2010s',
] as const;

/**
 * May this row answer "N years ago today"? Only a real date may. An era is a
 * span, so `1950s` would otherwise resurface on one invented day every year —
 * Keepsake's bug. Callers pass the era columns straight from the row.
 */
export function eraAnswersOnThisDay(era: Era | { exact?: boolean } | null | undefined): boolean {
  return era?.exact === true;
}
