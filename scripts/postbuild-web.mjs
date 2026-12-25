/**
 * Turns the Expo web export into an installable iPhone home-screen app.
 *
 * - writes apple-touch-icon + PWA icons from assets/icon.png
 * - writes a web app manifest (standalone, white theme)
 * - rewrites <head>: viewport-fit=cover for the notch, iOS standalone meta tags,
 *   theme colour, social preview tags
 *
 * Run after `expo export -p web` (see the `build:web` script).
 */
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const DIST = 'dist';
const SITE = process.env.EXPO_PUBLIC_WEB_URL ?? 'https://seam-tennis.vercel.app';
const TITLE = 'Seam — record, score & replay every tennis point';
const DESCRIPTION = 'Record your tennis matches and practice, keep score hands-free, and replay every point without the dead time.';

await Promise.all([
  sharp('assets/icon.png').resize(180, 180).png().toFile(`${DIST}/apple-touch-icon.png`),
  sharp('assets/icon.png').resize(192, 192).png().toFile(`${DIST}/icon-192.png`),
  sharp('assets/icon.png').resize(512, 512).png().toFile(`${DIST}/icon-512.png`),
]);
copyFileSync('assets/og-image.png', `${DIST}/og-image.png`);

writeFileSync(
  `${DIST}/manifest.webmanifest`,
  `${JSON.stringify(
    {
      name: 'Seam',
      short_name: 'Seam',
      description: DESCRIPTION,
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      background_color: '#FFFFFF',
      theme_color: '#FFFFFF',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
    },
    null,
    2,
  )}\n`,
);

const head = [
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
  '<meta name="apple-mobile-web-app-title" content="Seam">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  '<link rel="manifest" href="/manifest.webmanifest">',
  `<meta name="description" content="${DESCRIPTION}">`,
  `<meta property="og:title" content="${TITLE}">`,
  `<meta property="og:description" content="${DESCRIPTION}">`,
  `<meta property="og:image" content="${SITE}/og-image.png">`,
  '<meta name="twitter:card" content="summary_large_image">',
].join('\n    ');

// The logo is on screen from the first paint, exactly where the opening's ball starts.
const boot = `<div id="boot" aria-hidden="true" style="position:fixed;inset:0;z-index:1;display:flex;align-items:center;justify-content:center;background:#fff;pointer-events:none"><svg width="150" height="150" viewBox="0 0 100 100"><clipPath id="boot-ball"><circle cx="50" cy="50" r="46"/></clipPath><circle cx="50" cy="50" r="46" fill="#E1F53E"/><path clip-path="url(#boot-ball)" d="M20 -2 C 64 24, 36 76, 80 102" stroke="#0F1115" stroke-width="7.5" fill="none"/><circle cx="74" cy="31" r="9" fill="#D12A1B"/></svg></div>`;

let html = readFileSync(`${DIST}/index.html`, 'utf8');
html = html
  .replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">')
  .replace(/<meta name="theme-color"[^>]*>/, '<meta name="theme-color" content="#FFFFFF">')
  .replace(/<title>[^<]*<\/title>/, `<title>${TITLE}</title>`)
  .replace('</head>', `    ${head}\n  </head>`)
  .replace(/<body([^>]*)>/, `<body$1>\n    ${boot}`);
if (!html.includes('id="boot"')) throw new Error('postbuild: failed to inject the boot logo');
if (!html.includes('apple-mobile-web-app-capable')) throw new Error('postbuild: failed to inject iOS meta tags');
writeFileSync(`${DIST}/index.html`, html);
console.log('postbuild-web: iOS home-screen app files written');

// `npx serve dist` (e2e tests, local preview) sends the same security headers as production, so a
// blocked connection or script fails a test instead of surprising users.
const { headers } = JSON.parse(readFileSync('vercel.json', 'utf8'));
const siteWide = headers.find((h) => h.source === '/(.*)').headers.filter((h) => h.key !== 'Strict-Transport-Security');
writeFileSync(`${DIST}/serve.json`, `${JSON.stringify({ headers: [{ source: '**', headers: siteWide }] }, null, 2)}\n`);
