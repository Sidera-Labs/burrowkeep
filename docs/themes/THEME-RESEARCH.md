# Theme colour and design research

Why each scheduled theme in `tools/theme-mockup.mjs` uses the colours and
ornament it does. The mockup is the proposal; nothing here is wired into the
app until the mockup is approved (`THEMES-PLAN.md`, gate G1).

All ornament is original shapes and patterns. No characters, logos, lettering
or likenesses from Peanuts, Pickles, any superhero publisher or Coca-Cola are
used. The research below informs palettes and print textures only.

Every new theme still passes the 13 contrast pairs `test/tasks-ui.test.ts`
enforces, plus three more, at 4.5:1 or better (results in
`var/theme-contrast.json` after running the generator).

## Everyday (Harry Potter default)

Unchanged. It is the existing base block in `design/tokens.css`.

## Peanuts (October)

Research:
- The Sunday strips were drawn in black and white and coloured afterwards from
  a numbered colour chart, then printed in four process inks on newsprint
  (Schulz Museum; four-colour plate breakdowns of the Sunday pages). The look
  is flat, soft and slightly pastel, not saturated.
- The 1966 Halloween special's colour design moves "from cheerful
  pumpkin-picking to the moody hues of evening": colour carries the mood
  change from a warm day into a cool night (Justin Hilden's essay, as
  summarised by PBS SoCal). Its backgrounds were painted washes.

Applied:
- Ground: a cool twilight indigo (`#2b3558`) with a warm pumpkin-orange dusk
  glow rising from the bottom of the wall, so the whole wall reads as the
  pumpkin patch at sunset.
- Cards: off-white newsprint (`#fbf3df`) with soft black ink and a thick ink
  outline with an offset shadow, like a strip panel.
- Accents: pumpkin orange, brick red and harvest yellow. Falling autumn
  leaves, a row of pumpkins under the doors, a scalloped harvest-yellow and
  pumpkin trim under the header, faint newsprint dots.
- Deliberately avoided: a black zigzag on yellow. It reads as one character's
  shirt, which is trade dress rather than a generic pattern.

## Christ-centred (every Sunday)

Research:
- Liturgical colour: white and gold mark celebration and the feasts of the
  Lord; gold is an accepted alternate for white. Every Sunday is a small
  Easter, so white and gold lead. Red (fire, the Spirit), green (growth,
  hope) and violet are seasonal accents (Wikipedia, Liturgical colours; LCMS;
  UCC; Catholic Encyclopedia).
- Gothic stained glass: deep cobalt blue (the "Chartres blue") and copper
  ruby red are its signature colours; green, yellow and purple came from iron,
  sulphur and manganese (V&A; World History Encyclopedia; Getty).
- Illuminated manuscripts: ultramarine from lapis lazuli was the most prized
  blue; vermilion red for headings (rubrics); gold leaf laid first and
  burnished; verdigris green (Fitzwilliam Museum; Cambridge University
  Library).

Applied:
- Ground: ultramarine (`#1b2d63`) with a faint cobalt, ruby, gold and
  verdigris stained-glass pattern and slow white-gold light rays.
- Cards: vellum (`#f7f0dc`) with a gold-leaf inner rule and small jewel
  corners. Card headings are in vermilion, the way rubrics were.
- The verse card glows and opens with a gold-framed illuminated capital.
- Title in white and gold leaf; a small cross beside "The Lord's Day".

## USA (July)

Research:
- The official colours are cloth cable numbers (Old Glory Red 70180, White
  70001, Old Glory Blue 70075), not screen values. The most cited screen
  values are Old Glory Red `#B31942` and Old Glory Blue `#0A3161`
  (Flags of the World); `#B22234` / `#3C3B6E` is a common brighter
  approximation.
- Historic "Glorious Fourth" prints set gold on deep blue (House history
  collection); vintage Americana leans on navy, red, cream and gold.

Applied:
- Ground: Old Glory Blue `#0A3161` with a field of stars, faint stripes and
  fireworks beside the title.
- Accent: Old Glory Red `#B31942`. Cards in warm cream with a red, white and
  blue rule across the top. Gold for fireworks and trim. Pennant bunting
  across the top edge.

## Christmas (December)

Research:
- Red and green became the Christmas pair through Victorian holly and later
  advertising; Santa was drawn in other colours before the 1930s (NPR; Coca-Cola
  history pages).
- Mid-century glass baubles (Shiny Brite) came in red, green, gold, pink,
  blue and silver, in solids and stripes (Kovels; Antique Trader; Mental
  Floss).

Applied:
- The existing Christmas colours in `design/tokens.css` are unchanged; only
  ornament is proposed.
- String lights now cycle through the mid-century bauble colours: red, gold,
  green, blue, pink and silver. Snowfall, candy-cane rules on cards, holly
  berries and snow on the doors, and snowdrifts along the bottom.

## Superhero (not scheduled)

Research:
- Comics were printed in four process inks (cyan, magenta, yellow, black).
  Flat colour and tint dots (popularly "Ben-Day dots") made the secondary
  colours (Legion of Andy series on Ben-Day dots; Wikipedia, Four Color).
- Superhero colour convention: heroes in primaries (red, blue, yellow or
  gold), villains in secondaries (green, purple, orange) (ComicsAlliance,
  Superhero Color Theory).

Applied:
- Primaries lead: process blue ground (`#1c4ea6`), hero red, bright yellow,
  ink black and newsprint cards. No purple anywhere; green appears only as the
  functional "done" colour (`--on-ok`) and the family calendar colour. The
  doors stay solid blue with a red and yellow corner stripe, instead of a
  translucent red overlay that turned the blue purple.
- Cyan tint dots, action lines radiating from the centre, a generic "POW!"
  burst, yellow heading labels, comic-panel shadows and a night skyline with
  lit windows under the doors.

## Pickles (not scheduled)

Research:
- A daily and Sunday slice-of-life strip about a retired couple, drawn by hand
  by Brian Crane and coloured by his daughter (Wikipedia; Pickles website;
  Andrews McMeel). No published palette was found, so this theme follows the
  strip's gentle, domestic Sunday-funnies feel rather than specific colours.

Applied:
- Porch sage ground with a very faint gingham, a picket fence under the doors
  and a garden vine with flowers across the top.
- Warm cream cards held on with tape, tomato red, butter yellow and a soft sky
  blue. Kept quieter than the other themes on purpose.

## Sources

- [Wikipedia: Peanuts](https://en.wikipedia.org/wiki/Peanuts)
- [Smithsonian: How Peanuts defined the modern comic strip](https://www.smithsonianmag.com/arts-culture/beloved-peanuts-found-way-define-modern-comic-strip-180986809/)
- [PBS SoCal: The Color of the Great Pumpkin](https://www.pbssocal.org/commentary/the-color-of-the-great-pumpkin)
- [Wikipedia: Liturgical colours](https://en.wikipedia.org/wiki/Liturgical_colours)
- [LCMS Worship: liturgical colours](https://www.lcms.org/page.aspx?pid=452)
- [UCC: Liturgical colors and the seasons of the church year](https://www.ucc.org/?p=134544)
- [Catholic Encyclopedia: Liturgical colours](https://www.newadvent.org/cathen/04134a.htm)
- [V&A: Stained glass, an introduction](https://www.vam.ac.uk/articles/stained-glass-an-introduction)
- [World History Encyclopedia: The stained glass windows of Chartres Cathedral](https://www.worldhistory.org/article/1277/the-stained-glass-windows-of-chartres-cathedral/)
- [Wikipedia: Medieval stained glass](https://en.wikipedia.org/wiki/Medieval_stained_glass)
- [Fitzwilliam Museum: The illuminator's palette](https://colour-illuminated.fitzmuseum.cam.ac.uk/explore/illuminators-palette)
- [Cambridge University Library: The medieval palette](https://exhibitions.lib.cam.ac.uk/moving-word/?p=1648)
- [Flags of the World: United States](https://crwflags.com/fotw/flags/us.html)
- [us-flag-colors (npm)](https://www.npmjs.com/package/%40newswrench%2Fus-flag-colors)
- [NPR: How red and green became the colors of Christmas](https://www.npr.org/2016/12/20/506215632/how-red-and-green-became-the-colors-of-christmas)
- [Coca-Cola: Haddon Sundblom and the Coca-Cola Santas](https://www.coca-colacompany.com/about-us/history/haddon-sundblom-and-the-coca-cola-santas)
- [Kovels: Shiny Brite Christmas ornaments](https://kovels.com/hotlines/shiny-brite-christmas-ornaments.html)
- [Antique Trader: The history of Shiny Brite ornaments](https://antiquetrader.com/articles/shiny-brite-ornaments-have-lasting-appeal-with-collectors)
- [Mental Floss: Christmas decorations that defined the 1950s](https://www.mentalfloss.com/holidays/christmas/christmas-decorations-defined-1950s)
- [Legion of Andy: Ben Day dots and Silver Age comics](https://legionofandy.com/2021/04/06/ben-day-dots-part-9-1950s-to-1980s/)
- [Wikipedia: Ben Day process](https://en.wikipedia.org/wiki/Ben_Day_process)
- [ComicsAlliance: Superhero color theory, primary heroes](https://comicsalliance.com/superhero-color-theory-primary-heroes/)
- [ComicsAlliance: Superhero color theory, secondary characters](https://comicsalliance.com/superhero-color-theory-part-ii-secondary-characters/)
- [Wikipedia: Pickles (comic strip)](https://en.wikipedia.org/wiki/Pickles_(comic_strip))
- [Wikipedia: Brian Crane](https://en.wikipedia.org/wiki/Brian_Crane)
