/** Draws the print on each sheet and slip into a canvas. All words are real: names, saved passages and findings. */
import type { SavedMedicine } from '../core/saved.ts';
import type { SheetCopy } from './paper-copy.ts';

export const INK = '#1d1a16', WRONG = '#d9480a';
/** Canvas pixels of a full sheet and a slip. Same proportions as the meshes. */
export const SHEET = { w: 640, h: 2048 }, SLIP = { w: 512, h: 600 };

const NUM = (px: number, weight = 560) => `${weight} ${px}px Num, Georgia, serif`;
const LEAF = (px: number, weight = 400) => `${weight} ${px}px Leaf, 'Arial Narrow', sans-serif`;

export const fontsReady = () => Promise.all([
  document.fonts.load('560 11px Num', 'Entresto 5,7'), document.fonts.load('400 40px Leaf', 'łéü'), document.fonts.load('620 40px Leaf', 'łéü'),
]).then(() => document.fonts.ready);

/**
 * A canvas ignores font-variation-settings, so big Bodoni would get the hairline cut where 5,7 reads as 5.7.
 * The optical size follows the font size, so we set the type at 11px and enlarge the drawing instead.
 */
function bodoni(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, align: CanvasTextAlign = 'left') {
  const k = px / 11;
  g.save(); g.translate(x, y); g.scale(k, k);
  g.font = NUM(11); g.textAlign = align; g.letterSpacing = '-0.2px'; g.textRendering = 'geometricPrecision';
  g.fillText(text, 0, 0); g.restore();
}
function bodoniWidth(g: CanvasRenderingContext2D, text: string, px: number) {
  g.save(); g.font = NUM(11); g.letterSpacing = '-0.2px'; g.textRendering = 'geometricPrecision';
  const w = g.measureText(text).width * px / 11; g.restore(); return w;
}
function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = []; let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (line && g.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); // plain memory: it is drawn once, then uploaded
  if (!g) throw new Error('no 2d canvas');
  return [c, g];
}
function photo(g: CanvasRenderingContext2D, paper: HTMLImageElement | null, w: number, h: number, alpha: number) {
  if (!paper) return;
  g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = alpha;
  const k = Math.max(w / paper.width, h / paper.height);
  g.drawImage(paper, (w - paper.width * k) / 2, (h - paper.height * k) / 2, paper.width * k, paper.height * k); g.restore();
}

export function drawSheet(m: SavedMedicine, s: SheetCopy, paper: HTMLImageElement | null, scale = 1): HTMLCanvasElement {
  const { w, h } = SHEET, [c, g] = canvas(Math.round(w * scale), Math.round(h * scale));
  g.scale(scale, scale);
  const orange = s.state === 'confirmed';
  g.fillStyle = orange ? WRONG : '#fcfbf8'; g.fillRect(0, 0, w, h);
  photo(g, paper, w, h, orange ? .35 : .5);
  const left = 52, right = w - 52, width = right - left;

  // The leaflet itself: the passages we checked, one language after another, in small print.
  g.fillStyle = INK; g.globalAlpha = orange ? .34 : .3; g.font = LEAF(17); g.textBaseline = 'alphabetic';
  const words = m.passages.flatMap(p => p.passages.map(q => q.text.replace(/\s+/g, ' '))).join('   ');
  const printEnd = s.state === 'clear' ? 1500 : 1980, columnW = width; let y = 232;
  if (words) {
    const lines = wrap(g, words, columnW), step = 21.5;
    for (let i = 0; y < printEnd; i++) {
      if (i % 19 === 18) { y += step; continue; }
      g.fillText(lines[i % lines.length] ?? '', left, y); y += step;
    }
  }
  g.globalAlpha = 1;

  // What the medicine is, near the clip.
  g.fillStyle = orange ? '#000' : INK; g.font = LEAF(54, orange ? 640 : 460);
  wrap(g, s.what, width).slice(0, 2).forEach((line, i) => g.fillText(line, left, 120 + i * 56));

  // The name runs down the sheet like a banner, as large as the sheet allows.
  const room = 1090, size = Math.min(470, 470 * room / bodoniWidth(g, s.name, 470));
  g.save(); g.translate(left + size * .27, 236); g.rotate(Math.PI / 2); bodoni(g, s.name, 0, 0, size); g.restore();

  // The result. A slip covers this area when there is a finding.
  if (s.state === 'clear') {
    g.font = LEAF(66, 430); const lines = wrap(g, s.status, width);
    lines.forEach((line, i) => g.fillText(line, left, 1622 + i * 70));
    g.font = LEAF(54, 640); g.fillText(s.counts, left, 1622 + lines.length * 70 + 22);
    g.font = LEAF(54, 430); g.fillText(s.undecided, left, 1622 + lines.length * 70 + 82);
  } else {
    // Contact shadow of the slip, softer than the real-time shadow can be.
    g.save(); g.translate(w * .53, 1660); g.rotate(-.045); g.shadowColor = orange ? 'rgba(80,20,0,.55)' : 'rgba(40,38,60,.42)';
    g.shadowBlur = 46 * scale; g.shadowOffsetX = -10 * scale; g.shadowOffsetY = 26 * scale; g.fillStyle = orange ? WRONG : '#fcfbf8';
    g.fillRect(-196, -236, 392, 470); g.restore();
    // On orange the counts sit on the white slip instead: small ink on orange is hard to read.
    g.fillStyle = INK; g.font = LEAF(54, 640); if (!orange) g.fillText(s.counts, left, h - (s.undecided ? 62 : 40));
    g.font = LEAF(44, 430); if (!orange) g.fillText(s.undecided, left, h - 18);
  }
  // A worn, slightly brighter cut edge.
  g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 5; g.strokeRect(0, 0, w, h);
  return c;
}

export function drawSlip(s: SheetCopy, paper: HTMLImageElement | null): HTMLCanvasElement {
  const { w, h } = SLIP, [c, g] = canvas(w, h), f = s.lead;
  g.fillStyle = s.state === 'confirmed' ? '#fcfbf8' : '#e9dfc6'; g.fillRect(0, 0, w, h);
  photo(g, paper, w, h, .5);
  if (!f) return c;
  const left = 40, width = w - 80;
  g.fillStyle = INK; g.font = LEAF(45, 620); g.fillText(s.state === 'confirmed' ? 'Confirmed by a person' : 'Found by our check', left, 112);
  const size = Math.min(210, 210 * width / bodoniWidth(g, f.printed, 210));
  g.fillStyle = s.state === 'confirmed' ? WRONG : INK;
  bodoni(g, f.printed, left - 4, 188 + Math.max(size * .56, 70), size);
  g.fillStyle = INK; g.font = LEAF(47, 430);
  const lines = wrap(g, s.short, width); lines.forEach((l, i) => g.fillText(l, left, 372 + i * 49));
  g.font = LEAF(45, 620);
  const foot = [s.more, ...(s.state === 'waiting' ? ['Waiting for a person'] : [s.counts, s.undecided])].filter(Boolean);
  foot.forEach((l, i) => g.fillText(l, left, h - 32 - (foot.length - 1 - i) * 47));
  return c;
}

/** Paper fibre, used as height for the raking light. Repeatable: the same sheet every visit. */
export function drawFibre(): HTMLCanvasElement {
  const n = 512, [c, g] = canvas(n, n); let seed = 20261225;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  g.fillStyle = '#808080'; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 260; i++) { // soft pulp clouds
    const x = r() * n, y = r() * n, d = 14 + r() * 46, up = r() > .5 ? 255 : 0;
    for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) {
      const f = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, d); f.addColorStop(0, `rgba(${up},${up},${up},.09)`); f.addColorStop(1, `rgba(${up},${up},${up},0)`);
      g.fillStyle = f; g.fillRect(x + ox - d, y + oy - d, d * 2, d * 2);
    }
  }
  for (let i = 0; i < 2600; i++) { // fibres
    const x = r() * n, y = r() * n, a = r() * Math.PI * 2, l = 5 + r() * 16, up = r() > .45 ? 255 : 0;
    g.strokeStyle = `rgba(${up},${up},${up},${.05 + r() * .13})`; g.lineWidth = .6 + r() * .8;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * .5 + r() * 5, y + Math.sin(a) * l * .5 + r() * 5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  return c;
}

/** A brushed brass ball in a bright white hall, looked up by direction. Cheaper to start than a full reflection map. */
export function drawBrass(): HTMLCanvasElement {
  const n = 256, [c, g] = canvas(n, n), v = g.createLinearGradient(0, 0, 0, n);
  ([[0, '#e9d3a2'], [.2, '#cfad6d'], [.4, '#a8854b'], [.56, '#6f5530'], [.68, '#7d6138'], [.84, '#b0915c'], [1, '#8c6f43']] as const).forEach(([at, col]) => v.addColorStop(at, col));
  g.fillStyle = v; g.fillRect(0, 0, n, n);
  const spot = (x: number, y: number, r: number, col: string) => { const f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, col); f.addColorStop(1, col.replace(/[\d.]+\)$/, '0)')); g.fillStyle = f; g.fillRect(0, 0, n, n); };
  spot(152, 62, 62, 'rgba(255,248,228,.95)'); spot(70, 84, 46, 'rgba(255,240,205,.45)'); spot(40, 200, 80, 'rgba(60,42,20,.45)'); spot(196, 206, 50, 'rgba(236,206,150,.4)');
  return c;
}
