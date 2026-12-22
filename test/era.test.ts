import { describe, expect, test } from 'bun:test';
import { ERA_CHIPS, parseEra, eraAnswersOnThisDay } from '../shared/era.ts';

// The parser is pure, so every case below is an absolute claim: no clock, no
// locale, no "roughly this year". Anchors are the decade's start plus the
// qualifier's offset (early +1, mid +5, late +8), fixed by design.

describe('exact years', () => {
  test('a plain four-digit year is exact', () => {
    expect(parseEra('1985')).toEqual({ label: '1985', year: 1985, exact: true });
  });

  test('surrounding whitespace and leading noise are tolerated', () => {
    expect(parseEra('  1912 ')).toEqual({ label: '1912', year: 1912, exact: true });
    expect(parseEra('circa 1912')).toEqual({ label: '1912', year: 1912, exact: true });
  });

  test('years outside 1800..2099 are refused, not clamped', () => {
    expect(parseEra('1650')).toBeNull();
    expect(parseEra('2100')).toBeNull();
  });

  test('a qualifier needs a decade, so "early 1985" is refused', () => {
    expect(parseEra('early 1985')).toBeNull();
  });
});

describe('decades', () => {
  test('four-digit decades anchor at their middle', () => {
    expect(parseEra('1980s')).toEqual({ label: '1980s', year: 1985, exact: false });
  });

  test('an apostrophe after the digits is accepted', () => {
    expect(parseEra("1980's")).toEqual({ label: '1980s', year: 1985, exact: false });
  });

  test('two-digit decades resolve 30 and up to the 1900s', () => {
    expect(parseEra('70s')).toEqual({ label: '1970s', year: 1975, exact: false });
    expect(parseEra("'70s")).toEqual({ label: '1970s', year: 1975, exact: false });
    expect(parseEra('late 60s')).toEqual({ label: 'Late 1960s', year: 1968, exact: false });
  });

  test('two-digit decades below 30 resolve to the 2000s, for ever', () => {
    expect(parseEra("'20s")).toEqual({ label: '2020s', year: 2025, exact: false });
  });

  test('early, mid and late take that word as a label', () => {
    expect(parseEra('early 1960s')).toEqual({ label: 'Early 1960s', year: 1961, exact: false });
    expect(parseEra('Mid-1970s')).toEqual({ label: 'Mid 1970s', year: 1975, exact: false });
    expect(parseEra('mid-70s')).toEqual({ label: 'Mid 1970s', year: 1975, exact: false });
    expect(parseEra('the late 60s')).toEqual({ label: 'Late 1960s', year: 1968, exact: false });
    expect(parseEra('middle 1800s')).toEqual({ label: 'Mid 1800s', year: 1805, exact: false });
  });
});

describe('refusals', () => {
  test('empty and junk return null rather than guessing', () => {
    for (const input of ['', '   ', 'sometime', 'a while back', '1980s-ish', 'n/a', '40', 'nineteen-eighties']) {
      expect(parseEra(input)).toBeNull();
    }
  });

  test('a non-string is refused', () => {
    // @ts-expect-error the composer may hand anything to the parser
    expect(parseEra(1985)).toBeNull();
    // @ts-expect-error the composer may hand anything to the parser
    expect(parseEra(null)).toBeNull();
  });

  test('a two-digit form that is not a decade is refused, not rounded to one', () => {
    // Found in a phase 1-4 audit: "45s" parsed as the label '1945s' on a 1950
    // anchor, and "19s" as '2019s'. A decade ends in a zero; anything else is
    // not a decade and must be asked again.
    for (const input of ['45s', '19s', '99s', 'early 45s', 'mid-19s']) {
      expect(parseEra(input), input).toBeNull();
    }
    // The real forms still parse.
    expect(parseEra('90s')).toEqual({ label: '1990s', year: 1995, exact: false });
    expect(parseEra("'10s")).toEqual({ label: '2010s', year: 2015, exact: false });
  });
});

describe('the chips round-trip', () => {
  test('every offered chip parses, and parses to itself', () => {
    for (const chip of ERA_CHIPS) {
      const era = parseEra(chip);
      expect(era).not.toBeNull();
      expect(era!.label).toBe(chip);
    }
  });
});

describe('on-this-day', () => {
  test('only a real year may answer "N years ago today"', () => {
    expect(eraAnswersOnThisDay(parseEra('1985'))).toBe(true);
    expect(eraAnswersOnThisDay(parseEra('1980s'))).toBe(false);
    expect(eraAnswersOnThisDay(parseEra('early 1960s'))).toBe(false);
    expect(eraAnswersOnThisDay(null)).toBe(false);
    expect(eraAnswersOnThisDay(undefined)).toBe(false);
  });
});
