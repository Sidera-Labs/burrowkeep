import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ERA_CHIPS, parseEra } from '../shared/era.ts';

// The composer and the shelf (merge plan phase 2). This file is the surface
// contract the rest of the repo holds every screen to: exact copy, the rules a
// person is told, the affordances that must exist, and the house's touch and
// colour rules. A phase 1-4 audit found this screen had no test at all — the
// one user-facing surface of the phase with no evidence behind it.
const ROOT = join(import.meta.dir, '..');
const source = (path: string) => readFileSync(join(ROOT, path), 'utf8');

const screen = source('client/src/screens/Stories.tsx');
const css = source('client/src/screens/stories.css');

describe('stories · the three questions', () => {
  test('it asks what, about when and what is remembered — in the house words', () => {
    expect(screen).toContain('Tell the story');
    expect(screen).toContain('What is it about');
    expect(screen).toContain('About when');
    expect(screen).toContain('What do you remember');
    expect(screen).toContain('Nothing leaves this house.');
  });

  test('an era is a chip, never a typed date', () => {
    // No date input anywhere: a label and an anchor year stay apart.
    expect(screen).not.toMatch(/type="date"/);
    expect(screen).toContain('ERA_CHIPS.map');
    // The chips are the shared list, so a chip can never be offered that the
    // parser would refuse (they had already drifted once).
    expect(screen).toContain("from '../../../shared/era.ts'");
    expect(ERA_CHIPS.length).toBeGreaterThan(10);
    for (const chip of ERA_CHIPS) expect(parseEra(chip), chip).not.toBeNull();
  });

  test('an empty telling is refused with a sentence, not a silent no-op', () => {
    expect(screen).toContain('A story needs a title and something remembered.');
  });

  test('a story with no era says so, on the shelf and on the wall', () => {
    expect(screen).toContain("story.era_label ?? 'no date written down'");
  });
});

describe('stories · what the composer will not do', () => {
  test('it will not file a story while a voice note is in flight', () => {
    // A phase 1-4 audit reproduced the loss: tap Stop, tap Keep, and the story
    // was saved without its voice while the take was discarded underneath it.
    expect(screen).toContain('voice.state === \'saving\'');
    expect(screen).toContain('voice.requesting');
    expect(screen).toContain('voice.uploading');
    expect(screen).toContain('disabled={saving || takeInFlight}');
    expect(screen).toContain('Wait for the recording…');
  });

  test('the record button only exists where a microphone does, and the wait is said', () => {
    expect(screen).toContain('!voice.supported');
    expect(screen).toContain('This browser cannot record a voice note');
    expect(screen).toContain('Asking for the microphone…');
  });

  test('a countdown is drawn, not announced once a second', () => {
    // The live region speaks once — at ten seconds left — instead of on every
    // tick of a 300-second take.
    expect(screen).toContain('Ten seconds left');
    expect(screen).toMatch(/voice\.seconds >= MAX_SECONDS - 10/);
    const liveRegions = screen.match(/role="status"/g) ?? [];
    // The ticking line is not one of them.
    expect(screen).not.toMatch(/className="stories-recording" role="status">\s*<span className="stories-record-dot live"/);
    expect(liveRegions.length).toBeGreaterThan(0);
  });

  test('a recording is a named player, not a bare one', () => {
    expect(screen).toContain('aria-label={`Play ${story.teller_name}');
    expect(screen).toContain('preload="none"');
  });

  test('a double tap on the card cannot send two requests', () => {
    expect(screen).toContain('disabled={pending.includes(story.id)}');
    expect(screen).toContain('setPending');
  });
});

describe('stories · the house rules', () => {
  test('no colour literal, no hardcoded face, and only opacity or transform animates', () => {
    expect(css.length).toBeGreaterThan(2000);
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    const transitions = [...css.matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1]!.trim());
    for (const rule of transitions) {
      expect(rule).toMatch(/^(opacity|transform|none)\b/);
      expect(rule).not.toContain('background');
      expect(rule).not.toContain('color');
    }
  });

  test('the record and keep controls take the house tap target (44px or more)', () => {
    const tokens = source('design/tokens.css');
    const target = Number(/--tap-target:\s*(\d+)px/.exec(tokens)![1]);
    expect(target).toBeGreaterThanOrEqual(44);
    for (const selector of ['.stories-record', '.stories-keep', '.stories-heard-btn']) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Either the house token, or a number at least as large.
      const rule = new RegExp(`${escaped}[^{]*\\{[^}]*min-height:\\s*(var\\(--tap-target\\)|\\d+px)`, 's').exec(css);
      expect(rule, selector).not.toBeNull();
      if (rule![1] !== 'var(--tap-target)') {
        expect(Number.parseInt(rule![1]!, 10), selector).toBeGreaterThanOrEqual(44);
      }
    }
    // The erase control shares the heard-button rule's line.
    expect(css).toMatch(/\.stories-heard-btn,\s*\n\.stories-erase\s*\{[^}]*min-height:\s*var\(--tap-target\)/s);
  });
});
