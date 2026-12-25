# Seam design system: "Center court and the poster"

The app **is a tennis court**: pick hard blue, clay or grass on Home and every screen is painted in
it, accents included. On it lie the things you keep: each match is **a poster**, printed in flat
loud colours. This document explains the decisions so new screens stay consistent.

| Before | After (light) | After (dark) |
|---|---|---|
| ![Home before](screens/before/01-home.png) | ![Home after](screens/after/01-home.png) | ![Home dark](screens/after-dark/01-home.png) |
| ![Live before](screens/before/06-live.png) | ![Live after](screens/after/06-live.png) | ![Live dark](screens/after-dark/06-live.png) |

Regenerate every screen with demo data after a visual change:

```bash
npm run build:web
node scripts/screens.mjs after & node scripts/screens.mjs after --dark & wait
```

The players and matches are made up, and the camera picture on the live screen is a drawn court.
The five directions this one was picked from are in `design/directions`.

## Principles

- **The court is the interface.** Home's boxes are the real service boxes, to scale
  (`domain/courtPlan.ts`). In a match you tap the half of the player who won the point. You are
  always the near side.
- **Every match prints its own poster.** The surface picks the inks and the picture, the match picks
  the rest, and the same match always gives the same poster (`domain/posterArt.ts`).
- **Flat and loud.** Solid colours, thick rules, nearly square corners (4 to 12 pt). No soft card
  shadows, no hairline boxes. Colour comes in whole blocks: `<InkTheme ink="sun">` prints a
  component on a poster ink and fixes its text colours with it.
- **One big thing per screen.** The score, the poster or your record. No small caps labels above
  headings; a heading says it by itself.
- **Motion explains.** The ball flies to whoever serves next. Lines draw themselves. Posters swing
  onto the wall. All springs, `transform` and `opacity`, and nothing ever blocks a tap.
- **Tennis, not "sports app".** The details are true to the game (below).

## The court

- `ThemeProvider` paints the whole app in the surface you picked (or your last match's). That colour
  is also the accent: white fills carry it as their lettering, and headlines use a pale tint of it,
  because clay lettering on a clay court can't be read.
- `PaperTheme` is white paper on the court (the tab bar and its menu), with the court's colour as a
  solid accent. `CourtTheme surface="clay"` is for a match on another surface, such as live scoring.
- Picking a surface on Home eases the paint over 0.7 s, and your next match starts on it.
- The tramlines are progress bars: minutes this week on the left, first serves on the right.
- Dark mode is a night session: the same paint, 42% darker. High contrast is white lines on black.
- One service box is **keep-ups** (`court/KeepUps.tsx`, rules in `domain/keepUps.ts`): tap as the ball
  drops to keep it up. Each hit makes the next one quicker, swinging early misses, and your best stays.
- On screens 960 pt and wider, your latest posters hang beside the court.

## The poster

- One SVG, lettering included, so what you see is exactly what gets shared (1280 × 1808 PNG).
- Names are sized before drawing from the font's own letter widths (`domain/letters.ts`).
- Under it, **every point is a tile**, in order: circles are yours, squares are theirs. The white one
  is the point that moved your chance of winning the most (`domain/winChance.ts`). That is a simple
  model, not a forecast: it assumes both players win 62% of the points they serve and that sets
  still to come are a coin toss.

## The opening and the welcome

**Opening (`brand/Launch.tsx`, about 1.1 s).** The splash logo hops, makes one full turn and
bounces while the screen turns the colour of your court. The ball then flies down to your baseline
and becomes the "Start a match" ball, and the lines draw themselves around it. The seam is a real
curve on a sphere (`domain/ballGeometry.ts`), so any whole turn is exactly the flat logo and there
is no cut at either end. The rules it follows:

- It never blocks input: touches pass through it from the first frame.
- It starts on the splash's own colour, so there is no flash.
- It is a 220 ms fade with Reduce Motion, when a match is in progress, and on a browser reload.

**Welcome (`app/welcome.tsx`).** Shown once, to someone with no name, matches or sessions, and
again from Settings. Four steps: hello, your name, where the phone goes, and one match point on
the real scoreboard and buttons. The ball rolls along a baseline as the progress bar. It can be
skipped, and it asks for no permissions; those wait until you start a match.

The placement step is a true perspective view (`domain/courtView.ts`), not a drawing: raising the
phone shows what a 70° camera 9 m behind the baseline would see. "Good" starts where the far
baseline clears the top of the net, at about 2.5 m.

## Moving between pages

| From, to | What moves |
|---|---|
| The wall, a match | The poster you tapped flies into its match page, and back to its place on the wall |
| One level deeper, and back | The page slides in from the right over the old one, which sinks back; the reverse on Back |
| New match, Import, Account | Comes up like a sheet, drops away again |
| Tab to tab | Both shift the way you are heading; the tab bar stays still |
| Onto the court to score | The court comes towards you |
| Any of these with Reduce Motion | A 160 ms fade |

In a browser this is `lib/pageMotion.web.ts`: the View Transitions API keeps a picture of the old
page while the next one is built, then both move on the compositor. It covers `router`, the header's
back button and the browser's own Back and Forward; screens need no code for it. On iOS and Android
the native stack moves pages and only the tabs are ours (`tabScene`). What keeps it smooth:

- **The page is complete before it moves.** All page code is in the first download (`asyncRoutes` is
  off in app.json), since a page fetched on first visit slid in empty.
- **Nothing out of view is built first.** Put long sections in `<Later>`; they are added on landing.
- **No blurred shadow on a moving page.** It cost Firefox two frames in three.
- **No `exiting` animation on long lists in a browser.** Each row plays it when the page goes: 200
  points froze the app for 1.7 s.
- **Nobody waits.** Browsers make a moving page untouchable, so a touch finishes the transition at
  once and the tap goes to what is under the finger.

## Sound (`lib/sounds.ts`, `domain/sounds.ts`)

Seam doesn't talk. It plays short, warm tones from Google's Material set ([credits](../assets/sounds/CREDITS.md)).
Up means you, down means them: a short note for a point, a longer one for a game. Your sets and
matches get a small flourish. A prompt asks "who won?", and faults, lets, undo and new balls have
their own. Navigation stays silent. Sounds mix with your music and follow the silent switch, except
while the camera records (iOS ignores the switch then). They are ignored by the strike detector while they ring. Screen readers still get the score in words.

## Type

Two open-source typefaces (SIL Open Font License), cut into five files:

| File | From | Use |
|---|---|---|
| `SeamPoster`, `SeamPosterNarrow` | Anybody, wide and narrow black | Poster lettering, screen titles |
| `SeamScore` | Archivo, narrow heavy | Scores, big numbers, headings |
| `SeamText`, `SeamTextBold` | Archivo | Everything you read |

Each cut is its own family, so never set `fontWeight`. `scripts/make-fonts.py` rebuilds the files
and `domain/letterWidths.json`.

## Tokens (`src/theme/tokens.ts`)

| Token | Value | Use |
|---|---|---|
| `bg` | the court's run-off: hard `#23509F`, clay `#A8441E`, grass `#366E2E` | Every page |
| `surface`, `surfaceAlt`, `ink` | the court's darkest shade | Inputs, panels, switches that are off |
| `text` / `textMuted` | white / white with 12% of the court | |
| `accent` | the court mixed 66% with white | The second half of a two-tone title |
| `primary` / `onPrimary` | white / the court | Primary buttons, switches that are on |
| `ball` | `#FFCF33` | The one big action on a screen, always under ink text |
| `me` / `opp` | `#E1F53E` / white | Charts and markers, always with a label |
| `poster.*` | red `#EE4B2B`, blue `#2343C9`, sky `#A5D4F2`, pink `#F7B7CB`, sun `#FFCF33`, green `#1F7A4D` | Posters, colour blocks |
| court paint | hard `#2F66C4`, clay `#C2552A`, grass `#468339`, indoor `#6A4FB3`, carpet `#1D7F86` | Inside the lines |

`src/theme/__tests__/tokens.test.ts` checks every text and background pair: 4.5:1 in all palettes
and on every court, 7:1 in high contrast.

## Components

| Component | File | Notes |
|---|---|---|
| `HomeCourt` | `court/HomeCourt.tsx` | Home. Every box is a real button; scrolls only on very short screens. |
| `CourtBackdrop`, `Net` | `court/CourtBackdrop.tsx` | The painted court. Lines draw in once; colours ease. |
| `ScoringPad` | `match/ScoringPad.tsx` | Two halves to tap, two big numbers, and the net saying what the next point means. |
| `BigNumber` | `court/BigNumber.tsx` | Outlined in the court's paint, so the lines stop short of it. |
| `RallyBall` | `court/RallyBall.tsx` | Flies with a shadow and a bounce, then waits with the next server. |
| `MatchPoster`, `PointMosaic`, `MatchHero` | `poster/` | The poster, its points, and both together at the top of a match. |
| `Enter`, `Rise` | `ui/Enter.tsx`, `ui/Motion.tsx` | How things arrive. Use these, not Reanimated's `entering` with custom starting values: on the web it is pinned out of the page a few seconds later. |
| `Screen`, `Section` | `ui/Screen.tsx` | Collapsing title, thick-ruled sections. |
| `FloatingTabBar` | `ui/FloatingTabBar.tsx` | Shrinks as you scroll down; the ＋ grows into a menu. Real `tablist` roles. |
| `Button`, `HoldButton` | `ui/` | The face sinks onto its lip on touch-down; ending a match takes a hold. |
| `Odometer`, `FlipTile` | `ui/Type.tsx`, `ui/Motion.tsx` | Rolling digits; split-flap set scores. |
| `SeamBall` | `brand/SeamBall.tsx` | The logo as a ball that can turn in 3D. |
| `Stamp`, `Ticket`, `Scorecard`, `Sparkline` | `tennis/` | Achievements, tickets whose barcode is the match, the umpire's slip, a number over time. |

## Tennis details (all in `src/domain/lore.ts`)

- **"New balls, please."** Called after the 7th game and then every 9th (ITF; the warm-up counts
  as two games), never at the start of a tiebreak. It's announced on court and counted on the scorecard.
- **"Quiet, please."** Shown before the first point.
- **Stamps.** Bagel (6–0), Breadstick (6–1), Double bagel, Golden set (a set without losing a
  point; Shvedova did it at Wimbledon 2012), Love hold, Breaker (won a tiebreak), Comeback,
  Escape artist (saved a match point), Ace parade, the surfaces (*Terre battue*, *Lawn*, *Hard
  court*, *Under the roof*), and the **Career Slam** for winning on clay, grass and hard.
- **Surfaces** have their colours and a one-line character note ("Slow, high bounce. Points are
  earned, not given.").
- **From the chair:** one true piece of tennis history per day, on an empty wall.
- **Order of play**, **the basket**, **the logbook**, **Game, set and match**: the words players use.

## Accessibility checks

- axe (WCAG 2 A/AA) runs on every main screen, on clay, grass, night and high-contrast courts, on
  live scoring and on a match summary (`e2e/`).
- The court's halves are full-size buttons ("Point to Alex"), and the whole score is one spoken
  sentence on the net. Posters and tiles are described in words.
- `e2e/court.spec.ts` checks that no text leaves its box at 320, 390, 768 and 1440 px.
- The welcome is checked at every step. The phone-height view is a slider: arrow keys and
  VoiceOver's swipe up/down move it, and its value is spoken in metres with the advice.
- Reduce Motion keeps short fades and drops all travel.
