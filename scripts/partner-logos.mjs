// Prepares the partner logos and writes the logo grid into site/partners.html.
// Dev-only, run by hand when the logos change (needs ImageMagick 7: `brew install imagemagick`).
//
//   node scripts/partner-logos.mjs "<folder with the source logo files>"
//
// For each partner below, in this order: trims the empty space around the logo, scales it to fit
// MAX_SIZE (2–3× the largest size it's shown at), and saves it as site/partners/<id>.png with its
// transparency. The grid gives every logo about the same area, so long wordmarks and compact marks
// look equally weighted; `scale` nudges one logo up or down if it still looks too heavy or light,
// and `width` (% of the cell's width) sets a logo's size outright, ignoring the caps.
//
// Options per partner:
//   whiteToAlpha  the source has a solid white background (e.g. a greyscale TIF): white becomes transparent
//   darkVariant   'knockout': also make <id>-dark.png for the site's dark mode, where the logo's white
//                 parts become see-through and the rest white. Use it when the logo has white lettering
//                 that would be lost if the whole logo were turned white. Every other logo is turned
//                 white in dark mode by CSS (styles.css, .partners).

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PARTNERS = [
  { id: 'ppf-foundation', name: 'PPF Foundation', source: '1_PPF Foundation RGB black for screens.png', width: 60 },
  { id: 'grohe', name: 'GROHE', source: '2_ZZH_LOGO_STRAPL2LB_RGB_000_02.png', darkVariant: 'knockout', width: 40 },
  { id: 'brno', name: 'Brno', source: '3_Brno_logo_BLACK_RGB_OZ.png' },
  { id: 'vitra', name: 'Vitra', source: '4_vitra logo\\78680_Vitra Logo black_master.tif', whiteToAlpha: true },
  { id: 'mmcite', name: 'mmcité', source: '5_mmcite.png' },
  { id: 'czech-centre-berlin', name: 'Czech Centre Berlin', source: '6_czech centre berling PNG_fullhd.png' },
  { id: 'czechtourism', name: 'CzechTourism', source: '7_Czech Tourism.png' },
  { id: 'enprag', name: 'Enprag', source: '8_enprag_horiz_color.png' },
  { id: 'master-and-master', name: 'Master & Master', source: '9_Master & Master_logotyp.png' },
  { id: 'punkt', name: 'PUNKT', source: '10_punkt1.png' },
  { id: 'vinohradsky-pivovar', name: 'Vinohradský pivovar', source: '11_VP_Logo_1C_sRGB.png' },
  { id: 'qubus', name: 'Qubus', source: '12_QubusAsset 1.png' },
];

const MAX_SIZE = '800x400';   // fit within, never enlarge
// Layout (keep in step with .partners in styles.css): cells are CELL_RATIO wide:high. Each logo gets
// AREA of its cell, but never more than MAX_W of the cell's width or MAX_H of its height.
const CELL_RATIO = 3 / 2;
const AREA = 0.18;
const MAX_W = 0.86;
const MAX_H = 0.6;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'site', 'partners');
const PAGE = join(ROOT, 'site', 'partners.html');
const START = '<!-- partners:start -->';
const END = '<!-- partners:end -->';

const src = process.argv[2];
if (!src || !existsSync(src)) {
  console.error('Usage: node scripts/partner-logos.mjs "<folder with the source logo files>"');
  process.exit(1);
}
const missing = PARTNERS.filter((p) => !existsSync(join(src, p.source)));
if (missing.length) {
  console.error(`Not found in ${src}:\n  ${missing.map((p) => p.source).join('\n  ')}`);
  process.exit(1);
}

const magick = (...args) => execFileSync('magick', args.flat(), { encoding: 'utf8' });
const PNG_OUT = ['-strip', '-define', 'png:compression-level=9'];

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Logo width as a share of its cell's width: equal area, within the caps.
function widthShare(w, h, scale = 1) {
  const r = w / h;
  let share = Math.sqrt((AREA / CELL_RATIO) * r) * scale;   // area = share² / r × CELL_RATIO
  share = Math.min(share, MAX_W, (MAX_H * r) / CELL_RATIO);
  return Math.round(share * 1000) / 10;
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const items = [];
for (const p of PARTNERS) {
  const file = join(OUT, `${p.id}.png`);
  const prepare = p.whiteToAlpha
    // Greyscale ink on white: darkness becomes opacity, the ink pure black.
    ? ['-colorspace', 'Gray', '(', '+clone', '-negate', ')', '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', '-fill', 'black', '-colorize', '100%']
    : ['-colorspace', 'sRGB'];
  // -fuzz ignores the almost invisible stray pixels some exports leave around the logo.
  magick(join(src, p.source), prepare, '-fuzz', '2%', '-trim', '+repage', '-resize', `${MAX_SIZE}>`, PNG_OUT, file);
  const [w, h] = magick(file, '-format', '%w %h', 'info:').trim().split(' ').map(Number);

  let dark = null;
  if (p.darkVariant === 'knockout') {
    dark = join(OUT, `${p.id}-dark.png`);
    // White parts fade to transparent, everything else becomes solid white (anything darker than 40% grey).
    magick(file, '-channel', 'A', '-fx', 'a*clamp((1-intensity)/0.6)', '+channel', '-fill', 'white', '-colorize', '100%', PNG_OUT, dark);
  }
  items.push({ ...p, w, h, share: p.width ?? widthShare(w, h, p.scale), dark });
  console.log(`✓ ${p.id}.png  ${w}×${h}${dark ? `  + ${p.id}-dark.png` : ''}`);
}

const img = (file, alt, w, h, share, cls) =>
  `<img src="partners/${file}" alt="${escape(alt)}" width="${w}" height="${h}" style="--w: ${share}%"${cls ? ` class="${cls}"` : ''}>`;
const grid = [
  START,
  '<ul class="partners" aria-label="Exhibition partners">',
  ...items.map((p) => p.dark
    ? `  <li>${img(`${p.id}.png`, p.name, p.w, p.h, p.share, 'light-only')}${img(`${p.id}-dark.png`, p.name, p.w, p.h, p.share, 'dark-only')}</li>`
    : `  <li>${img(`${p.id}.png`, p.name, p.w, p.h, p.share)}</li>`),
  '</ul>',
  END,
].join('\n    ');

const page = await readFile(PAGE, 'utf8');
const from = page.indexOf(START);
const to = page.indexOf(END);
if (from < 0 || to < from) throw new Error(`partner-logos: markers ${START} … ${END} not found in site/partners.html`);
await writeFile(PAGE, page.slice(0, from) + grid + page.slice(to + END.length));
console.log(`✓ Wrote ${items.length} logos into site/partners.html`);
