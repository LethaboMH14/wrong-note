/**
 * Draws the light table: a photograph of a lit table, see-through sheets with real print on it, and a lamp. It knows nothing about medicines, buttons or words.
 * How it works: real light. The photograph is the light source, paper and ink take light away (multiply), lamp and glowing print add light, all in linear light.
 * The print of every sheet sits in one texture layer with smaller copies. Print under another sheet is read from a smaller copy, so blur costs nothing extra.
 * Prior art: reading mip levels through a cubic filter so the blur has no blocks, as in the transmission shader of three.js r150 (MIT, https://github.com/mrdoob/three.js/pull/25483,
 * idea by N8). The two-tap form of the cubic filter is from GPU Gems 2, chapter 20. Written here from the formulas, no code copied.
 */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];
export type LitSheet = {
  /** Sheet pixels (0..w, 0..h) to canvas CSS pixels, same order as CSS matrix(). */
  m: Matrix;
  /** 0 to 1: the sheet itself. */ alpha: number;
  /** 0 to 1: height above the pile. Drives the shadow. */ lift: number;
  /** 0 to 1: how much of this sheet's print shows through sheets lying on it, outside the lamp. 0 hides it, 1 is real vellum. */ through: number;
  /** 0 to 1: the print marked hot turns to orange light. */ glow: number;
  /** 0 to 1: the print that is not marked hot. */ ink: number;
};
export type LightFrame = {
  /** Bottom of the pile first. Same order and length as setSheets. */ sheets: LitSheet[];
  /** Middle of the light in canvas CSS pixels, its radius, and 0 to 1 power. */ lamp: { x: number; y: number; r: number; power: number };
  /** 0 to 1: everything but the glowing print goes dark. */ dim: number;
  /** 0 to 1: the whole table is lit from below, so all print shows. */ all: number;
};
export type SheetArt = { /** From inkOf(). */ ink: HTMLCanvasElement; w: number; h: number };
export type Light = {
  setSheets(sheets: SheetArt[]): void;
  draw(frame: LightFrame): void;
  /** Reads the canvas size again. */ resize(): void;
  destroy(): void;
};

/** Everything that depends on a picture. `size` is how many CSS pixels one tile of paper covers, `gain` how strongly its fibre shows. */
const PAPER = { url: '/img/vellum.webp', size: 620, gain: 1.1, hair: 1 };
/** Up to 7 sheets. At most this many pixels are painted, so an Intel UHD laptop at 125% keeps its speed. */
const MOST = 7, PIXELS = 2_150_000, RATIO = 2;

const VERTEX = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
uniform vec2 uSize, uTex, uMood; uniform float uPx, uTile; uniform vec4 uFit, uLamp; uniform int uCount;
uniform vec4 uTurn[${MOST}], uBox[${MOST}], uLook[${MOST}], uMore[${MOST}];
uniform sampler2D uPhoto, uPaper, uHair; uniform sampler2DArray uInk;
out vec4 color;

// Cubic B-spline from four bilinear reads, at one mip level.
vec2 cubic(vec2 uv, float layer, float lod) {
  vec2 size = vec2(textureSize(uInk, int(lod)).xy), x = uv * size - .5, f = fract(x); x -= f;
  vec2 r = 1. - f, w0 = r * r * r / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., g0 = w0 + w1, g1 = 1. - g0;
  vec2 a = (x - .5 + w1 / g0) / size, b = (x + 1.5 + w3 / g1) / size;
  return g0.y * (g0.x * textureLod(uInk, vec3(a, layer), lod).rg + g1.x * textureLod(uInk, vec3(b.x, a.y, layer), lod).rg)
       + g1.y * (g0.x * textureLod(uInk, vec3(a.x, b.y, layer), lod).rg + g1.x * textureLod(uInk, vec3(b, layer), lod).rg);
}
// Print blurred by "sigma" texels.
vec2 soft(vec2 uv, float layer, float sigma) {
  float lod = clamp(log2(max(sigma, .01) / .645), 0., 7.), low = floor(lod);
  return mix(cubic(uv, layer, low), cubic(uv, layer, low + 1.), lod - low);
}
float box(vec2 q, vec2 size, float b) { vec2 s = smoothstep(vec2(-b), vec2(b), q) * smoothstep(vec2(-b), vec2(b), size - q); return s.x * s.y; }
vec3 encode(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float noise(vec2 p) { vec3 a = fract(vec3(p.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uPx - gl_FragCoord.y) / uPx, fromLamp = p - uLamp.xy;
  vec3 back = texture(uPhoto, p * uFit.xy + uFit.zw).rgb;
  float d = length(fromLamp) / max(uLamp.z, 1.), near = max(0., 1. - d * d);
  // White-hot middle, then a wide warm skirt that is gone at the radius. Fitted to the approved photographs.
  float core = exp(-d * d / .05) * near, beam = uLamp.w * (1.7 * core + .46 * near * near);
  vec3 warm = mix(vec3(1., .72, .43), vec3(1., .97, .9), clamp(core * 1.5, 0., 1.));
  float reach = max(uMood.y, uLamp.w * smoothstep(1., .42, d)); // how well this pixel is lit through the whole pile

  vec3 print = vec3(1.), paper = vec3(1.), bloom = vec3(0.); float above = 0., gap = 0., top = 0., hot = 0., shade = 1., veil = 1., edge = 0., grain = 0.;
  for (int i = uCount - 1; i >= 0; i--) {
    vec4 look = uLook[i], more = uMore[i]; if (look.x < .002) continue; // look: alpha, lift, through, glow. more: ink, pixels per sheet pixel, texels per sheet pixel
    mat2 turn = mat2(uTurn[i].xy, uTurn[i].zw); vec2 size = uBox[i].zw, q = turn * p + uBox[i].xy, e = min(q, size - q);
    float inner = min(e.x, e.y), cover = clamp(inner * more.y + .5, 0., 1.) * look.x, hides = min(above, 1.);
    vec2 uv = q * more.z / uTex;
    // Shadow: soft and close in the light of the table, longer and away from the lamp in the light of the lamp.
    float height = 3. + 34. * look.y, fall = box(turn * (p - vec2(-.35, .8) * height * .6) + uBox[i].xy, size, 5. + height * .9);
    shade *= 1. - (1. - cover) * fall * look.x * (.05 + .3 * look.y) * (1. - .6 * hides);
    fall = box(turn * (p - fromLamp * (.012 + .07 * look.y)) + uBox[i].xy, size, 3. + height * .5);
    veil *= 1. - (1. - cover) * fall * look.x * (.3 + .3 * look.y) * (1. - .6 * hides);
    if (look.w > .004) { // glowing print also lights the paper around it
      vec2 wide = smoothstep(vec2(-60.), vec2(30.), q) * smoothstep(vec2(-60.), vec2(30.), size - q);
      float b = (soft(uv, float(i), 9. * more.z).g * .5 + soft(uv, float(i), 30. * more.z).g * .8) * wide.x * wide.y;
      bloom += b * look.w * look.x * mix(1., .4, hides);
    }
    if (cover <= 0.) continue;
    // Print touches the sheet above at its edge and hangs further below it inside, so it starts almost sharp and grows soft.
    float shows = mix(1., mix(look.z, 1., reach), hides), keep = 1. / (1. + mix(.3 * above + .62 * gap, .16 * above + .3 * gap, reach));
    if (shows * keep > .006) {
      float sigma = hides * (.5 + 3.4 * min(gap, 1.) + 1.1 * max(gap - 1., 0.)) * mix(1., .52, reach) * more.z;
      vec2 s = sigma < .4 ? textureLod(uInk, vec3(uv, float(i)), max(0., log2(more.z / more.y) - .3)).rg : soft(uv, float(i), sigma);
      float mine = s.g * look.w, dark = (max(s.r - s.g, 0.) * more.x + s.g - mine) * keep * shows * cover;
      // Paper scatters the light around covered print, so it turns grey and a little blue, never brown.
      print *= pow(1. - dark * mix(vec3(.985, .99, .992), vec3(.93, .925, .905), hides), vec3(2.2));
      top = max(top, dark * (1. - hides)); hot = max(hot, mine * keep * shows * cover);
    }
    vec2 pulp = q / uTile + float(i) * .37; float fine = -log2(more.y); // mip levels by hand: this is inside a branch
    float fibre = (textureLod(uPaper, pulp, max(0., fine + log2(1024. / uTile))).r - textureLod(uPaper, pulp, 5.).r) * ${PAPER.gain.toFixed(2)}
                + (textureLod(uHair, q / 300. + float(i) * .29, max(0., fine + .77)).r - .5) * ${PAPER.hair.toFixed(2)};
    float rim = 1. - smoothstep(0., 1.6, inner);
    vec3 sheet = pow(mix(mix(vec3(.945, .934, .915), vec3(.958, .953, .945), hides), vec3(.985), .6 * uMood.y), vec3(2.2)); // the lower sheets of a pile take less away
    paper *= mix(vec3(1.), sheet * (1. + fibre * .62 * (1. - .6 * hides)) * (1. + .08 * rim), cover);
    grain += fibre * cover * (1. - hides); edge += rim * cover * (1. - hides);
    gap += cover * smoothstep(0., 46., inner); above += cover;
  }

  float glass = smoothstep(.03, .45, back.g); // the frame and the room stay dark under the lamp
  vec3 light = back * paper * shade * (1. + .1 * uMood.y) + beam * warm * veil * mix(.04, .95, glass) * (1. + grain * .5);
  light = mix(light, .74 + .26 * (1. - exp(-(light - .74) / .26)), step(.74, light)); // bright parts round off instead of clipping
  vec3 c = light * print;
  c += top * (vec3(.0074, .0047, .0032) * (1. + grain * 2.) + beam * warm * .05 * (1. + grain * 3.)); // ink is not a hole: it reflects a little of the lamp
  c *= pow(1. - uMood.x, 2.2);
  bloom *= vec3(.78, .15, .01) * (.34 + .5 * uMood.x);
  c = c * (1. - .12 * min(vec3(1.), bloom.r * vec3(0., 1., 2.))) + bloom * (1. - c);
  if (hot > .002) {
    // Three tones of light coming through: shade, orange, and almost white where the lamp hits it.
    float lift = uLamp.w * (1. - smoothstep(0., .66, d)) + grain * .5;
    vec3 fire = mix(vec3(.62, .096, .0037), vec3(.81, .158, .0062), smoothstep(-.12, .1, lift + (dot(back, vec3(.4)) - .8) * .3)); fire = mix(fire, vec3(.95, .4, .045), smoothstep(.18, .62, lift)); fire = mix(fire, vec3(1., .86, .5), smoothstep(.55, .98, lift));
    c = mix(c, fire * (1. + grain * .6), hot);
  }
  c += uLamp.w * core * vec3(.05, .042, .03); // glare
  color = vec4(encode(clamp(c, 0., 1.)) + (noise(gl_FragCoord.xy) + noise(gl_FragCoord.yx + 71.) - 1.) / 255., 1.);
}`;

/** Short curly hairs, as in handmade paper. The same every visit, and it repeats without a seam. */
function hairs(): HTMLCanvasElement {
  const n = 512, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true })!; let seed = 57157;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  g.fillStyle = '#808080'; g.fillRect(0, 0, n, n); g.lineCap = 'round';
  for (let i = 0; i < 3400; i++) {
    const x = r() * n, y = r() * n, a = r() * 6.283, l = 5 + r() * 15, bend = (r() - .5) * 2.6, up = r() > .5 ? 255 : 0; g.strokeStyle = `rgba(${up},${up},${up},${(.05 + r() * .12).toFixed(3)})`; g.lineWidth = .7 + r() * .9;
    for (const ox of x < 24 ? [0, n] : x > n - 24 ? [0, -n] : [0]) for (const oy of y < 24 ? [0, n] : y > n - 24 ? [0, -n] : [0]) {
      const sx = x + ox, sy = y + oy; g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(sx + Math.cos(a) * l * .6, sy + Math.sin(a) * l * .6, sx + Math.cos(a + bend * .5) * l, sy + Math.sin(a + bend * .5) * l); g.stroke();
    }
  }
  return c;
}
async function picture(src: string): Promise<HTMLImageElement | null> {
  const img = new Image(); img.src = src;
  try { await img.decode(); return img; } catch { return null; }
}

/** null when this browser has no WebGL2 on a graphics card. The page then shows its own sheets. `onLost` fires if the graphics card drops the picture. */
export async function createLight(canvas: HTMLCanvasElement, o: { photo: string; onLost(): void }): Promise<Light | null> {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  let gone = false;
  const lost = (e: Event) => { e.preventDefault(); if (!gone) { gone = true; o.onLost(); } };
  canvas.addEventListener('webglcontextlost', lost);
  const quit = () => { gone = true; canvas.removeEventListener('webglcontextlost', lost); return null; };

  const program = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const s = gl.createShader(kind)!; gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s); gl.deleteShader(s); }
  gl.linkProgram(program);
  const [photo, vellum] = await Promise.all([picture(o.photo), picture(PAPER.url)]);
  // Asking for the result too early would freeze the page until the driver is done, so wait for it where the browser can tell.
  const quiet = gl.getExtension('KHR_parallel_shader_compile');
  for (let i = 0; quiet && i < 600 && !gone && !gl.getProgramParameter(program, quiet.COMPLETION_STATUS_KHR); i++) await new Promise(ok => setTimeout(ok, 16));
  if (gone) return quit();
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn('light table:', gl.getProgramInfoLog(program), ...(gl.getAttachedShaders(program) ?? []).map(s => gl.getShaderInfoLog(s))); return quit(); }
  gl.useProgram(program); gl.bindVertexArray(gl.createVertexArray());
  const at = (name: string) => gl.getUniformLocation(program, name), U = { size: at('uSize'), px: at('uPx'), fit: at('uFit'), count: at('uCount'), turn: at('uTurn'), box: at('uBox'), look: at('uLook'), more: at('uMore'), lamp: at('uLamp'), mood: at('uMood'), tex: at('uTex') };
  (['uPhoto', 'uPaper', 'uHair', 'uInk'] as const).forEach((n, i) => gl.uniform1i(at(n), i)); gl.uniform1f(at('uTile'), PAPER.size);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  const plain = (unit: number, inside: number, wrap: number, img: TexImageSource | null, color: number[]) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    if (img) gl.texImage2D(gl.TEXTURE_2D, 0, inside, gl.RGBA, gl.UNSIGNED_BYTE, img); else gl.texImage2D(gl.TEXTURE_2D, 0, inside, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(color));
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  };
  const textures = [plain(0, gl.SRGB8_ALPHA8, gl.CLAMP_TO_EDGE, photo, [236, 229, 217, 255]), plain(1, gl.RGBA8, gl.MIRRORED_REPEAT, vellum, [240, 240, 240, 255]), plain(2, gl.RGBA8, gl.REPEAT, hairs(), [128, 128, 128, 255])];
  let ink: WebGLTexture | null = null, arts: SheetArt[] = [], last: LightFrame | null = null, w = 1, h = 1, px = 1, most = RATIO, before = 0, slow = 0;
  const turn = new Float32Array(MOST * 4), box = new Float32Array(MOST * 4), look = new Float32Array(MOST * 4), more = new Float32Array(MOST * 4);

  function fit() {
    w = Math.max(1, canvas.clientWidth); h = Math.max(1, canvas.clientHeight); px = Math.max(.75, Math.min(devicePixelRatio || 1, most, Math.sqrt(PIXELS / (w * h))));
    const W = Math.round(w * px), H = Math.round(h * px); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl!.viewport(0, 0, W, H);
    const pw = photo?.naturalWidth ?? 1, ph = photo?.naturalHeight ?? 1, k = Math.max(w / pw, h / ph), sy = 1 / (ph * k);
    // Keep the rim outside the type even on short phones and after rotation.
    const sx = Math.min(1 / (pw * k), (w <= 820 || ph > pw ? .78 : .94) / w);
    gl!.uniform4f(U.fit, sx, sy, (1 - w * sx) / 2, 0); gl!.uniform2f(U.size, w, h); gl!.uniform1f(U.px, px);
  }
  function paint(f: LightFrame) {
    const n = Math.min(arts.length, f.sheets.length, MOST);
    for (let i = 0; i < n; i++) {
      const s = f.sheets[i]!, a = arts[i]!, [ma, mb, mc, md, me, mf] = s.m, det = ma * md - mb * mc || 1e-6, ia = md / det, ib = -mb / det, ic = -mc / det, id = ma / det;
      turn.set([ia, ib, ic, id], i * 4); box.set([-(ia * me + ic * mf), -(ib * me + id * mf), a.w, a.h], i * 4);
      look.set([s.alpha, s.lift, s.through, s.glow], i * 4); more.set([s.ink, Math.sqrt(Math.abs(det)) * px, a.ink.width / a.w, 0], i * 4);
    }
    gl!.uniform1i(U.count, n); gl!.uniform4fv(U.turn, turn); gl!.uniform4fv(U.box, box); gl!.uniform4fv(U.look, look); gl!.uniform4fv(U.more, more);
    gl!.uniform4f(U.lamp, f.lamp.x, f.lamp.y, f.lamp.r, f.lamp.power); gl!.uniform2f(U.mood, f.dim, f.all); gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }
  fit();
  return {
    setSheets(sheets) {
      if (gone) return;
      arts = sheets.slice(0, MOST); gl.activeTexture(gl.TEXTURE3); if (ink) gl.deleteTexture(ink); ink = null; if (!arts.length) return;
      const W = Math.max(...arts.map(a => a.ink.width)), H = Math.max(...arts.map(a => a.ink.height));
      ink = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, ink); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(Math.max(W, H))) + 1, gl.RG8, W, H, arts.length);
      arts.forEach((a, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, a.ink.width, a.ink.height, 1, gl.RG, gl.UNSIGNED_BYTE, a.ink));
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.uniform2f(U.tex, W, H);
    },
    draw(frame) {
      if (gone) return;
      // A slow graphics card gets fewer pixels: after 24 slow frames in a row the picture is painted at one device pixel per CSS pixel.
      const now = performance.now(), took = now - before; before = now;
      if (took < 100) { slow = took > 26 ? slow + 1 : Math.max(0, slow - 2); if (slow > 24 && px > 1) { most = Math.max(1, px * .8); slow = 0; fit(); } }
      last = frame; paint(frame);
    },
    resize() { if (gone) return; fit(); if (last) paint(last); },
    destroy() { quit(); textures.forEach(t => gl.deleteTexture(t)); gl.deleteTexture(ink); gl.deleteProgram(program); },
  };
}

/**
 * Draws the text of a laid-out sheet element to a canvas, exactly where the browser put it. Red channel: all print. Green channel: print inside `hot` elements.
 * See-through text (opacity 0, color transparent) is drawn too. `data-ink=".5"` on an element makes its print paler. Load the fonts first.
 */
export function inkOf(sheet: HTMLElement, o: { scale: number; hot?: Element[] }): SheetArt {
  const w = sheet.offsetWidth, h = sheet.offsetHeight, k = Math.min(o.scale, 4000 / Math.max(w, h, 1)), ink = document.createElement('canvas');
  ink.width = Math.max(1, Math.round(w * k)); ink.height = Math.max(1, Math.round(h * k));
  const g = ink.getContext('2d', { willReadFrequently: true }); if (!g || !w || !h) return { ink, w: Math.max(w, 1), h: Math.max(h, 1) };
  g.fillStyle = '#000'; g.fillRect(0, 0, ink.width, ink.height); g.globalCompositeOperation = 'lighter'; g.textBaseline = 'alphabetic';

  // Measure without the turn of the sheet itself. It goes back before the browser paints.
  const own = sheet.getAttribute('style'); for (const p of ['transition', 'animation', 'transform', 'rotate', 'translate', 'scale']) sheet.style.setProperty(p, 'none', 'important');
  const base = sheet.getBoundingClientRect(), zoom = base.width / w || 1, range = document.createRange(), walk = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  type Look = { font: string; size: number; axis: number; gap: number; up: number; shade: string; how: string };
  const looks = new Map<Element, Look | null>(), spaced = 'letterSpacing' in g;
  const lookOf = (e: Element): Look | null => {
    let l = looks.get(e); if (l !== undefined) return l;
    const s = getComputedStyle(e), size = parseFloat(s.fontSize);
    if (s.visibility === 'hidden' || !size) l = null; else {
      // A canvas ignores font-variation-settings. The optical size follows the font size, so set the type at that size and enlarge the drawing.
      const axis = Number(/["']opsz["']\s+([\d.]+)/.exec(s.fontVariationSettings)?.[1] ?? size), pale = Math.max(0, Math.min(1, Number(e.closest<HTMLElement>('[data-ink]')?.dataset.ink ?? 1)));
      const face = (n: number) => `${s.fontStyle} ${s.fontWeight} ${n}px ${s.fontFamily}`; g.font = face(size); const m = g.measureText('x'), v = Math.round(255 * pale), hot = o.hot?.some(x => x.contains(e));
      l = { font: face(axis), size, axis, gap: parseFloat(s.letterSpacing) || 0, up: Math.round(m.fontBoundingBoxAscent) / (Math.round(m.fontBoundingBoxAscent) + Math.round(m.fontBoundingBoxDescent) || 1), shade: `rgb(${v},${hot ? v : 0},0)`, how: s.textTransform };
    }
    looks.set(e, l); return l;
  };
  const put = (text: string, r: DOMRect, l: Look) => {
    const z = l.size / l.axis, t = l.how === 'uppercase' ? text.toUpperCase() : l.how === 'lowercase' ? text.toLowerCase() : text;
    g.setTransform(k * z, 0, 0, k * z, (r.left - base.left) / zoom * k, ((r.top - base.top) + r.height * l.up) / zoom * k);
    g.font = l.font; g.fillStyle = l.shade; g.textRendering = 'geometricPrecision'; if (spaced) g.letterSpacing = `${l.gap / z}px`; g.fillText(t, 0, 0);
  };
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = n.nodeValue ?? '', l = n.parentElement && text.trim() ? lookOf(n.parentElement) : null; if (!l) continue;
    for (const word of text.matchAll(/\S+/g)) {
      const from = word.index, to = from + word[0].length; range.setStart(n, from); range.setEnd(n, to); const rects = range.getClientRects();
      if (rects.length === 1 && (spaced || !l.gap)) { if (rects[0]!.width) put(word[0], rects[0]!, l); continue; }
      let i = from; for (const ch of word[0]) { range.setStart(n, i); range.setEnd(n, i += ch.length); const r = range.getClientRects()[0]; if (r?.width) put(ch, r, l); } // a word broken over two lines
    }
  }
  if (own === null) sheet.removeAttribute('style'); else sheet.setAttribute('style', own);
  return { ink, w, h };
}
