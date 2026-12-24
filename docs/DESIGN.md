# Seam design system: "Centre Court Editorial"

A white page, near-black ink, and one optic-yellow accent used the way a ball is used on a
court: small, bright, and where your eye should go. This document explains the decisions so
new screens stay consistent.

| Before | After (light) | After (dark) |
|---|---|---|
| ![Home before](screens/before/01-home.png) | ![Home after](screens/after/01-home.png) | ![Home dark](screens/after-dark/01-home.png) |
| ![Live before](screens/before/06-live.png) | ![Live after](screens/after/06-live.png) | ![Live dark](screens/after-dark/06-live.png) |

Regenerate every screen with demo data after a visual change, on a Mac so the type is SF Pro:

```bash
npm run build:web
node scripts/screens.mjs after & node scripts/screens.mjs after --dark & wait
```

The players and matches are made up, and the camera picture on the live screen is a drawn court.

## References

The direction came from three short design videos and one component lab:

1. **"10 app navigations that don't feel like AI slop"**: a floating pill tab bar that shrinks on
   scroll, a tab that grows into a menu, collapsing titles, and titles with one accented word
   ("Water *today*"). The video does this with an italic serif; Seam does it with grey SF.
2. **"Soft UI… but liquid"**: tactile depth, progress rings, and a single accent colour on a calm
   surface.
3. **"Did I unslop it?"**: strict 8-pt spacing, big light-weight numbers, dimmed decimals, dark
   pill buttons, and hairline-divided lists instead of boxed cards.
4. **[dqnamo's lab](https://www.dqnamo.com/lab)**: Tactile Button, Hold to Confirm, Ticket, Stamp,
   Scramble Text and Receipt Printer, rebuilt natively for React Native (they are web/Tailwind).

[Kitchen](https://github.com/LitenApe/Kitchen) was evaluated and not used. It is an unstyled,
web-only (DOM) React library, and its README says it is abandoned because props get lost
between nested contexts.

## Principles

- **White does the work.** Backgrounds and cards are white; depth comes from hairlines and one
  soft, low shadow. Nothing glows.
- **Ink for action, yellow for the ball.** Primary buttons are near-black pills. Optic yellow
  appears once or twice per screen: the ＋ button, the game-score tile, the serving ball, a stamp.
  Red only means *live* or *recording*.
- **Apple's own type.** One family: the system font (SF Pro on iPhone, iPad and Apple browsers;
  the platform's own sans elsewhere, since SF Pro may only ship on Apple devices). Hierarchy comes
  from weight and size: bold titles that tighten as they grow, semibold headings, regular body.
  Titles are two-tone, the last words in grey ("Every point, kept."), as on Apple's product
  pages. Big numbers use SF Light with the decimals and units dimmed (`<Numeral>`). Nothing to
  download, so the first frame is never held back for fonts.
- **Physical feedback.** Buttons sink onto a lip on touch-down (not release). Irreversible actions
  fill while held. Springs everywhere, interruptible, and honouring Reduce Motion.
- **Calm transitions.** Screens push and pop natively, and you can swipe back from anywhere on the
  screen, not just the edge. Tabs cross-fade in 180 ms. Each screen's content settles in with a
  short fade and a 10 pt rise. Lists that change in place (match filters, deleted points, a
  point's edit row) fade rows in and out while the rest glide to their new places. With Reduce
  Motion on, tabs switch instantly and pushes become a plain fade.
- **Tennis, not "sports app".** The details are true to the game (below), never clip-art.

## Tokens (`src/theme/tokens.ts`)

| Token | Light | Use |
|---|---|---|
| `bg`, `surface` | `#FFFFFF` | Page and cards |
| `surfaceAlt` | `#F5F5F2` | Inputs, chips, quiet panels |
| `border` / `hairline` | `#ECECE7` / `#E2E2DC` | Card edges / dividers |
| `text` | `#0E0F12` | Ink (19:1 on white) |
| `textMuted` | `#626771` | Secondary text, dimmed decimals (5.6:1) |
| `textFaint` | `#A3A7AE` | Decorative only (fails AA, so never readable text) |
| `primary` | ink | Primary buttons, active tab pill |
| `ball` | `#E1F53E` | The accent; always under ink text |
| `ink` | `#123B2C` | The scoreboard (grass-court green) |
| `recording` | `#E8382A` | Live / REC only |
| `courts.*` | clay `#C4622D`, grass `#3E7B3A`, hard `#2E5EAA`, indoor `#5A5F69` | Surfaces and stamps |

Spacing is an 8-pt grid (`4, 8, 12, 16, 24, 32, 48`). Radii: `12, 18, 24, 30, pill`. Dark and
high-contrast (AAA) palettes redefine every token.

## Components

| Component | File | Notes |
|---|---|---|
| `Screen` | `ui/Screen.tsx` | Collapsing large title; a compact translucent header fades in with the same words. Reports scroll direction to the tab bar. |
| `FloatingTabBar` | `ui/FloatingTabBar.tsx` | Floating pill; the active tab shows its label on a sliding ink pill. Shrinks on scroll-down. The ＋ grows into *Start a match · Practice session · Quick score*. Real `tablist`/`tab` roles with `aria-selected`. |
| `Button` | `ui/Button.tsx` | Tactile: the face sinks 3 pt onto its lip on touch-down. Variants: primary (ink), secondary, ghost, danger, ball. |
| `HoldButton` | `ui/HoldButton.tsx` | Hold to confirm (end match, delete). Screen readers confirm with the default action, because they can't hold. |
| `Headline`, `Em`, `Eyebrow`, `Numeral` | `ui/Type.tsx` | Editorial type helpers. |
| `Ring` | `ui/Ring.tsx` | Progress ring with a spring-in arc and a progressbar role. |
| `ScrambleText` | `ui/Motion.tsx` | Characters flicker and lock left to right when a value changes; announces only the final value. |
| `Ticket`, `Barcode` | `tennis/Ticket.tsx` | Match card with a perforated stub. **The barcode is the match**: one bar per point, tall for points you won. |
| `Stamp` | `tennis/Stamp.tsx` | Perforated postage stamp for achievements, pressed slightly askew; unearned ones are a dashed outline. |
| `Scorecard` | `tennis/Scorecard.tsx` | The umpire's scorecard, printed like a receipt with a torn edge; lines feed in. |
| `Sparkline` | `tennis/Sparkline.tsx` | Rating history; the latest point is a ball. |
| `Scoreboard` | `match/Scoreboard.tsx` | After the hand-turned green boards at grass-court events: every number on its own tile with a hinge line; the game score on a yellow tile. |

## Tennis details (all in `src/domain/lore.ts`)

- **"New balls, please."** Called after the 7th game and then every 9th (ITF; the warm-up counts
  as two games), never at the start of a tiebreak. It's announced on court and counted on the scorecard.
- **"Quiet, please."** Shown before the first point; the empty-state headline too.
- **Stamps.** Bagel (6–0), Breadstick (6–1), Double bagel, Golden set (a set without losing a
  point; Shvedova did it at Wimbledon 2012), Love hold, Breaker (won a tiebreak), Comeback,
  Escape artist (saved a match point), Ace parade, the surfaces (*Terre battue*, *Lawn*, *Hard
  court*, *Under the roof*), and the **Career Slam** for winning on clay, grass and hard.
- **Surfaces** have their colours and a one-line character note ("Slow, high bounce. Points are
  earned, not given.").
- **From the chair:** one true piece of tennis history per day on Home.
- **Order of play**, **the basket**, **the logbook**, **Game, set and match**: the words players use.

## Accessibility checks

- axe (WCAG 2 A/AA) runs on Home, Matches, New match, Quick score, Practice, You and Settings
  after entrance animations settle.
- Every new control has a role, a label and a state; decorative graphics (barcodes, sparklines)
  are hidden from screen readers and their meaning is in the parent's label.
- Reduce Motion turns springs into jumps and the scramble into an instant change.
