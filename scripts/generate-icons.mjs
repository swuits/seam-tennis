/**
 * Generates every app icon / splash / favicon PNG from the Seam mark geometry.
 * Run: node scripts/generate-icons.mjs
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const INK = '#0F1115';
const BALL = '#E1F53E';
const DOT = '#D12A1B';
const WHITE = '#FFFFFF';
const SEAM = 'M20 -2 C 64 24, 36 76, 80 102';

/** The mark inside a 100x100 box, positioned at (x, y) with scale s. */
const mark = (x, y, s, { ball = BALL, ink = INK, dot = DOT } = {}) => `
  <g transform="translate(${x} ${y}) scale(${s})">
    <clipPath id="b"><circle cx="50" cy="50" r="46"/></clipPath><circle cx="50" cy="50" r="46" fill="${ball}"/>
    <path clip-path="url(#b)" d="${SEAM}" stroke="${ink}" stroke-width="7.5" stroke-linecap="round" fill="none"/>
    <circle cx="74" cy="31" r="9" fill="${dot}"/>
  </g>`;

const svg = (w, h, body, bg) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    ${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${body}</svg>`);

const out = (name, buf) => sharp(buf).png().toFile(`assets/${name}`);

mkdirSync('assets', { recursive: true });

await Promise.all([
  // iOS / generic icon: white tile, ball at ~62% of the tile.
  out('icon.png', svg(1024, 1024, mark(195, 195, 6.34), WHITE)),
  // Android adaptive icon: foreground lives in the central 66% safe zone.
  out('android-icon-foreground.png', svg(1024, 1024, mark(262, 262, 5.0))),
  out('android-icon-background.png', svg(1024, 1024, '', WHITE)),
  out('android-icon-monochrome.png', svg(1024, 1024, mark(262, 262, 5.0, { ball: '#FFFFFF', ink: '#000000', dot: '#000000' }))),
  out('splash-icon.png', svg(512, 512, mark(16, 16, 4.8))),
  out('favicon.png', svg(64, 64, mark(2, 2, 0.6))),
  // Social preview card for the web deployment.
  out(
    'og-image.png',
    svg(
      1200,
      630,
      `${mark(110, 165, 3.0)}
       <text x="450" y="300" font-family="Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="120" fill="#0F1115" letter-spacing="-3">Seam</text>
       <text x="455" y="380" font-family="Helvetica Neue, Arial, sans-serif" font-size="38" fill="#5C626C">Record. Score. Replay every point.</text>
       <rect x="455" y="410" width="120" height="10" rx="5" fill="#D12A1B"/>`,
      WHITE,
    ),
  ),
]);
console.log('icons written to assets/');
