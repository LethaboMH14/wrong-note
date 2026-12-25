/**
 * The hanging sheets, drawn over a still photograph of the room.
 * Loaded on demand, so the first screen does not carry three.js.
 *
 * Paper is not cloth: it bends in one direction at a time and never bunches. So each sheet is a finely divided
 * plane bent by a formula in the vertex shader (curl, twist, a soft diagonal fold, a lagging swing), with normals
 * taken from the same formula. Light: open sky from the room, one sun through a paned window, and sun coming
 * through the paper from behind (wrap and back light, after three.js's translucency example).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SavedMedicine } from '../core/saved.ts';
import type { SheetCopy } from './paper-copy.ts';
import { drawBrass, drawFibre, drawSheet, drawSlip, SHEET, SLIP } from './paper-sheet.ts';

const W = 1, H = W * SHEET.h / SHEET.w, SW = .74, SH = SW * SLIP.h / SLIP.w;
const TOP = H + .42, RAIL = TOP + .27, EYE = 1.68, FOV = 35;
const SUN = new THREE.Vector3(.27, .68, .68).normalize();

export type Point = { x: number; y: number };
export type Room = {
  setPos(p: number, now?: boolean): void;
  setHover(i: number): void;
  /** The sheet under a point, and how wide it looks in CSS pixels. */
  at(x: number, y: number): { i: number; width: number } | null;
  /** Corners of a sheet on screen: top left, top right, bottom right, bottom left. */
  quad(i: number): Point[];
  pull(i: number): Promise<void>;
  release(): void;
  resize(): void;
  setRunning(on: boolean): void;
  destroy(): void;
};
export type RoomOptions = {
  canvas: HTMLCanvasElement; medicines: SavedMedicine[]; copies: SheetCopy[]; paper: HTMLImageElement | null;
  still: boolean; onFrame(): void; onLost(): void;
};

const BEND = /* glsl */`
  uniform float uSway, uSide, uTwist, uCurl, uFold, uPhase, uLift;
  vec3 bend(vec2 p) {
    float t = clamp(-p.y / ${H.toFixed(4)}, 0., 1.), x = p.x, z = 0.;
    z += uCurl * (.25 + .75 * t) * x * x;
    float d = dot(p, vec2(.934, .358));
    z += uFold * smoothstep(0., .75, t) * sin(d * 4.2 + uPhase);
    float c = max(0., t * 1.25 - .55 + x * .62); z += uLift * c * c;
    float a = uTwist * t * t, ca = cos(a), sa = sin(a);
    vec3 q = vec3(x * ca + z * sa, p.y, -x * sa + z * ca);
    float lag = pow(t, 1.55);
    q.z += uSway * ${H.toFixed(2)} * lag; q.x += uSide * ${H.toFixed(2)} * lag;
    q.y += .5 * ${H.toFixed(2)} * t * (uSway * uSway + uSide * uSide) + uLift * c * c * .25;
    return q;
  }
  // Few samples on purpose: long vertex shaders are slow to build on Windows.
  const float E = .012;
  #ifdef SLIP
    uniform vec2 uOff; uniform float uRot;
    vec2 onSheet(vec2 p) { float c = cos(uRot), s = sin(uRot); return uOff + vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
    float lift(vec2 p) { float u = clamp((${(SH / 2).toFixed(4)} - p.y) / ${SH.toFixed(4)}, 0., 1.); return .007 + .085 * pow(u, 2.1) + .05 * p.x * p.x; }
    // The slip follows the sheet and curls away from it towards its lower edge.
    void paperAt(vec2 p, out vec3 at, out vec3 nor) {
      vec3 a = bend(onSheet(p)), b = bend(onSheet(p + vec2(E, 0.))), c = bend(onSheet(p + vec2(0., E))), n = normalize(cross(b - a, c - a));
      at = a + n * lift(p); nor = normalize(cross(b + n * lift(p + vec2(E, 0.)) - at, c + n * lift(p + vec2(0., E)) - at));
    }
  #else
    void paperAt(vec2 p, out vec3 at, out vec3 nor) { at = bend(p); nor = normalize(cross(bend(p + vec2(E, 0.)) - at, bend(p + vec2(0., E)) - at)); }
  #endif
`;

const VERT = /* glsl */`
  #include <common>
  #include <shadowmap_pars_vertex>
  ${BEND}
  varying vec2 vUv; varying vec3 vPos, vNor; varying float vDepth;
  #ifdef PIN
    const vec2 PINAT = vec2(.0, ${(SH / 2 - .05).toFixed(4)});
  #endif
  void main() {
    vUv = uv;
    #ifdef PIN
      vec3 p0, n0; paperAt(PINAT, p0, n0); vec3 t0 = normalize(cross(vec3(0., 1., 0.), n0)), b0 = cross(n0, t0); mat3 f = mat3(t0, b0, n0);
      vec3 transformed = p0 + f * position, objectNormal = f * normal;
    #else
      vec3 transformed, objectNormal; paperAt(position.xy, transformed, objectNormal);
    #endif
    vec3 transformedNormal = normalMatrix * objectNormal;
    vec4 worldPosition = modelMatrix * vec4(transformed, 1.), mvPosition = viewMatrix * worldPosition;
    vPos = worldPosition.xyz; vNor = mat3(modelMatrix) * objectNormal; vDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    #include <shadowmap_vertex>
  }`;

/** A tall paned window, seen from the point being lit. Its edges soften with distance, as real window light does. */
const WINDOW = /* glsl */`
  uniform vec3 uSunDir, uU, uV; uniform float uSlide;
  float bars(float x, float size, float bar, float soft) { float f = abs(fract(x / size) - .5) * size; return 1. - smoothstep(size * .5 - bar - soft, size * .5 - bar + soft, f); }
  float windowLight(vec3 p) {
    float a = dot(p, uU) + uSlide, b = dot(p, uV);
    float soft = .1; float panes = bars(a, 1.9, .09, soft) * bars(b, 1.55, .07, soft);
    float opening = smoothstep(-.25, .25, sin(a * .62 + .9) + .55);
    return panes * opening;
  }`;

const FRAG = /* glsl */`
  #include <common>
  #include <packing>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  ${WINDOW}
  uniform sampler2D uMap, uFibre; uniform float uGlow, uFade, uNear; uniform vec3 uHaze, uFar, uPin;
  varying vec2 vUv; varying vec3 vPos, vNor; varying float vDepth;
  void main() {
    vec3 N = normalize(vNor); if (!gl_FrontFacing) N = -N;
    float sh = 1.;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      sh = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
    #endif
    float sun = max(mix(windowLight(vPos), 1., uGlow * .85), 0.) * sh;
    #ifdef PIN
      vec3 V = normalize(cameraPosition - vPos), R = reflect(-V, N);
      vec3 col = uPin * (.35 + .75 * smoothstep(-.2, .9, R.y)) + vec3(1., .93, .78) * pow(max(dot(R, uSunDir), 0.), 24.) * 1.6 * sun;
    #else
      vec4 tex = texture2D(uMap, vUv); vec3 paper = tex.rgb;
      if (!gl_FrontFacing) paper = mix(paper, vec3(.93), .8);
      // Paper fibre catches the raking sun.
      float h = texture2D(uFibre, vPos.xy * 1.35 + vPos.zz * .37).r;
      vec3 dx = dFdx(vPos), dy = dFdy(vPos), r1 = cross(dy, N), r2 = cross(N, dx); float det = dot(dx, r1);
      vec3 M = normalize(abs(det) * N - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * .0045);
      float ndl = dot(M, uSunDir), front = max(ndl, 0.), back = max(-ndl * .8 + .2, 0.);
      vec3 sky = vec3(.625, .63, .655), floorLight = vec3(.53, .515, .495);
      vec3 room = mix(floorLight, sky, smoothstep(-.6, .7, M.y + .15));
      room *= 1. + .2 * dot(M, normalize(vec3(-.75, .15, .5)));
      float e = abs(vUv.x * 2. - 1.); room *= 1. - .07 * smoothstep(.7, 1., e) * (1. - uGlow);
      vec3 through = pow(max(paper, vec3(.02)), vec3(1.25));
      vec3 col = paper * (room + vec3(1., .955, .87) * sun * front * .74) + through * vec3(1., .94, .84) * sun * back * .42;
      col = mix(col, 1. - exp(-col * 2.6), smoothstep(.8, 1.3, max(col.r, max(col.g, col.b))) * .55);
    #endif
    float far = 1. - exp(-max(vDepth - uNear, 0.) * .032);
    col = mix(col, uFar, far * (1. - uGlow * .5));
    col = mix(col, uHaze * .97, (1. - uFade) * .8);
    gl_FragColor = vec4(col, 1.);
    #include <colorspace_fragment>
  }`;

/**
 * The rail, like a curtain rail bent twice: it leaves the front, runs away from the visitor, then turns level again,
 * so far sheets face us and their names stay wide enough to read. Past the front it bends back out of the way.
 * Length along it is in metres, angles in degrees.
 */
type Bend = { front: number; level: number; past: number; from: number; to: number };
class Rail extends THREE.Curve<THREE.Vector3> {
  pts: THREE.Vector3[]; ang: number[]; from: number; to: number;
  constructor(from: number, to: number, x: number, d: number, b: Bend) {
    super(); this.arcLengthDivisions = 400; this.from = from; this.to = to;
    const step = .05, { smoothstep, degToRad } = THREE.MathUtils;
    const angle = (s: number) => degToRad(b.front + (b.level - b.front) * smoothstep(s, b.from, b.to) + (b.past - b.front) * smoothstep(-s, -1.2, 2.4));
    const go = (dir: 1 | -1, end: number) => { const out: [THREE.Vector3, number][] = []; let px = x, pz = -d;
      for (let s = 0; s < end; s += step) { const a = angle(dir * s); px -= dir * Math.cos(a) * step; pz -= dir * Math.sin(a) * step; out.push([new THREE.Vector3(px, RAIL, pz), a]); } return out; };
    const all = [...go(-1, -from).reverse(), [new THREE.Vector3(x, RAIL, -d), angle(0)] as [THREE.Vector3, number], ...go(1, to)];
    this.pts = all.map(a => a[0]); this.ang = all.map(a => a[1]);
  }
  /** Position and angle at s metres from the front. */
  frame(s: number, out: THREE.Vector3): number {
    const f = THREE.MathUtils.clamp((s - this.from) / (this.to - this.from), 0, 1) * (this.pts.length - 1), i = Math.min(Math.floor(f), this.pts.length - 2), k = f - i;
    out.lerpVectors(this.pts[i]!, this.pts[i + 1]!, k); return THREE.MathUtils.lerp(this.ang[i]!, this.ang[i + 1]!, k);
  }
  override getPoint(t: number, target = new THREE.Vector3()) { this.frame(this.from + t * (this.to - this.from), target); return target; }
}

type Uniform = { value: unknown };
type Sheet = {
  node: THREE.Group; u: Record<string, Uniform>; swing: { x: number; v: number }; side: { x: number; v: number };
  hover: number; pulled: number; fade: number; seed: number;
};

function clipGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const p = g.index ? g.toNonIndexed() : g; p.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    for (const k of Object.keys(p.attributes)) if (k !== 'position' && k !== 'normal') p.deleteAttribute(k);
    parts.push(p);
  };
  // Origin is the top edge of the paper.
  add(new RoundedBoxGeometry(.088, .092, .014, 4, .006), 0, .002, .013, -.16);
  add(new RoundedBoxGeometry(.088, .092, .014, 4, .006), 0, .002, -.013, .16);
  add(new THREE.CylinderGeometry(.012, .012, .1, 20), 0, .05, 0, 0, 0, Math.PI / 2);
  add(new THREE.TorusGeometry(.021, .0045, 10, 28), 0, .083, 0, 0, Math.PI / 2);
  const hook = new THREE.CatmullRomCurve3([[0, .1, 0], [0, .15, 0], [.003, .19, 0], [.026, .225, 0], [.033, .262, 0], [.018, .293, 0], [-.012, .297, 0], [-.031, .274, 0], [-.032, .25, 0]].map(p => new THREE.Vector3(...p as [number, number, number])));
  add(new THREE.TubeGeometry(hook, 48, .0062, 10), 0, 0, 0, 0, Math.PI / 2);
  const g = mergeGeometries(parts); parts.forEach(p => p.dispose()); return g;
}

export async function createRoom(o: RoomOptions): Promise<Room> {
  const renderer = new THREE.WebGLRenderer({ canvas: o.canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0, 0); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping;
  let broken = false; renderer.debug.onShaderError = (gl, program) => { console.error('Paper shader failed', gl.getProgramInfoLog(program)); if (!broken) { broken = true; queueMicrotask(() => { if (!dead) o.onLost(); }); } };
  const small = () => o.canvas.clientWidth < 700;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 1, .1, 80); camera.position.set(0, EYE, 0);
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(t: T) => { trash.push(t); return t; };

  const sun = new THREE.DirectionalLight(0xfff1dc, 1.7); sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small() ? 1024 : 2048); sun.shadow.radius = 5; sun.shadow.bias = -.0012; sun.shadow.normalBias = .03;
  scene.add(sun, sun.target);
  keep(sun.shadow);

  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(60, 60)), keep(new THREE.ShadowMaterial({ color: 0x24222c, opacity: .2 })));
  floor.rotation.x = -Math.PI / 2; floor.position.z = -14; floor.receiveShadow = true; scene.add(floor);

  const U = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN).normalize(), V = new THREE.Vector3().crossVectors(SUN, U);
  const texture = (c: HTMLCanvasElement) => { const t = keep(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy()); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.onUpdate = () => { c.width = c.height = 1; }; // the graphics card has its copy now, so give the memory back
    return t; };
  const fibre = keep(new THREE.CanvasTexture(drawFibre())); fibre.wrapS = fibre.wrapT = THREE.RepeatWrapping;
  const shared: Record<string, Uniform> = { uSunDir: { value: SUN }, uU: { value: U }, uV: { value: V }, uSlide: { value: .4 }, uFibre: { value: fibre }, uHaze: { value: new THREE.Color('#e3e2e0') }, uFar: { value: new THREE.Color('#e3e2e0') }, uPin: { value: new THREE.Color('#c39a4a') }, uNear: { value: 7 } };

  const sheetGeo = keep(new THREE.PlaneGeometry(W, H, 36, 110)); sheetGeo.translate(0, -H / 2, 0);
  const slipGeo = keep(new THREE.PlaneGeometry(SW, SH, 20, 24)), pinGeo = keep(new THREE.SphereGeometry(.024, 24, 16)); pinGeo.scale(1, 1, .7);
  // Grey haze turns far orange into coral, so an orange sheet fades towards a paler orange.
  const farOrange: Uniform = { value: new THREE.Color('#de6a35') };
  const material = (u: Record<string, Uniform>, map: THREE.Texture | null, defines: Record<string, string>, far: Uniform = shared.uFar!) => {
    const m = keep(new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, lights: true, side: THREE.DoubleSide, defines,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), receiveShadow: { value: true } },
    }));
    Object.assign(m.uniforms, shared, u, { uMap: { value: map }, uFar: far }); return m;
  };
  const depth = (u: Record<string, Uniform>, slip: boolean) => {
    const m = keep(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })); if (slip) m.defines = { SLIP: '' };
    m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${BEND}`).replace('#include <begin_vertex>', 'vec3 transformed, bentNormal; paperAt(position.xy, transformed, bentNormal);'); };
    m.customProgramCacheKey = () => 'wn-paper-depth' + slip; return m;
  };

  const n = o.medicines.length;
  const sheets: Sheet[] = [];
  for (const [i, m] of o.medicines.entries()) {
    await new Promise(r => setTimeout(r)); // drawing a sheet takes a moment: let the page breathe between them
    const s = o.copies[i]!, seed = (Math.sin((i + 1) * 78.233) * 43758.5453) % 1, r = Math.abs(seed), r2 = Math.abs((Math.sin((i + 1) * 12.9898) * 24634.6345) % 1);
    const u: Record<string, Uniform> = {
      uSway: { value: 0 }, uSide: { value: 0 }, uTwist: { value: (r - .5) * .5 }, uCurl: { value: (r2 > .5 ? 1 : -1) * (.16 + r * .22) }, uFold: { value: .028 + r2 * .03 }, uPhase: { value: r * 6.28 }, uLift: { value: 0 },
      uGlow: { value: 0 }, uFade: { value: 1 }, uOff: { value: new THREE.Vector2(.03 + (r - .5) * .05, -H * .802 + (r2 - .5) * .03) }, uRot: { value: -.045 + (r2 - .5) * .05 },
    };
    const node = new THREE.Group(), body = new THREE.Mesh(sheetGeo, material(u, texture(drawSheet(m, s, o.paper, small() ? .75 : 1)), {}, s.state === 'confirmed' ? farOrange : undefined));
    body.castShadow = body.receiveShadow = true; body.customDepthMaterial = depth(u, false); body.frustumCulled = false; node.add(body);
    if (s.state !== 'clear') {
      const slip = new THREE.Mesh(slipGeo, material(u, texture(drawSlip(s, o.paper)), { SLIP: '' })); slip.castShadow = slip.receiveShadow = true; slip.customDepthMaterial = depth(u, true); slip.frustumCulled = false; slip.renderOrder = 1; node.add(slip);
      const pin = new THREE.Mesh(pinGeo, material(u, null, { SLIP: '', PIN: '' })); pin.receiveShadow = true; pin.frustumCulled = false; pin.renderOrder = 2; node.add(pin);
    }
    scene.add(node);
    sheets.push({ node, u, swing: { x: 0, v: 0 }, side: { x: 0, v: 0 }, hover: 0, pulled: 0, fade: 1, seed: r * 40 });
  }

  const shine = keep(new THREE.CanvasTexture(drawBrass())); shine.colorSpace = THREE.SRGBColorSpace;
  const brass = keep(new THREE.MeshMatcapMaterial({ matcap: shine }));
  const clips = new THREE.InstancedMesh(keep(clipGeometry()), brass, n); clips.castShadow = true; clips.frustumCulled = false; scene.add(clips); trash.push(clips);
  const wire = keep(new THREE.MeshBasicMaterial({ color: '#8d8a86', transparent: true, opacity: .55 })), wireGeo = keep(new THREE.CylinderGeometry(.0045, .0045, 6, 8)); wireGeo.translate(0, 3, 0);
  const wires = [0, 1].map(() => { const m = new THREE.Mesh(wireGeo, wire); scene.add(m); return m; });
  let rail = new Rail(-7, 24, 1.6, 6, { front: 50, level: 5, past: -60, from: 3, to: 9 }), tube: THREE.Mesh | null = null;
  const knob = new THREE.Mesh(keep(new THREE.SphereGeometry(.055, 32, 20)), brass); scene.add(knob);

  let width = 1, height = 1, focal = 1, horizon = .6, gap = 1.2, pos = 0, target = 0, vel = 0, hover = -1, pulledAt = -1, running = false, raf = 0, last = 0, time = 0, dead = false, dirty = true, awake = 0, pace = .016, drawn = 0, lean = false, calm = false;
  let done: (() => void) | null = null;
  const P = new THREE.Vector3();

  function resize() {
    width = Math.max(1, o.canvas.clientWidth); height = Math.max(1, o.canvas.clientHeight);
    renderer.setPixelRatio(lean ? 1 : Math.min(devicePixelRatio || 1, small() ? 2 : 1.75)); renderer.setSize(width, height, false);
    const tall = width / height < .85, mid = !tall && width / height < 1.35;
    focal = height / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const size = tall ? .475 : mid ? .6 : .82, bottom = tall ? .765 : mid ? .84 : .925, d = H * focal / (size * height);
    shared.uNear!.value = d + 1.5; horizon = bottom - (EYE - (TOP - H)) * focal / d / height; gap = 1.2;
    const x = ((tall ? .71 : mid ? .7 : .735) - .5) * width * d / focal;
    rail = new Rail(-9, (n - 1) * gap + 2.6, x, d, tall ? { front: 50, level: 10, past: -44, from: 1.2, to: 7 } : mid ? { front: 50, level: 8, past: -40, from: 2, to: 8 } : { front: 50, level: 4, past: -34, from: 3.2, to: 9.2 });
    camera.aspect = width / height; camera.setViewOffset(width, height, 0, (.5 - horizon) * height, width, height);
    if (tube) { scene.remove(tube); tube.geometry.dispose(); }
    tube = new THREE.Mesh(new THREE.TubeGeometry(rail, 320, .024, 20), brass); scene.add(tube);
    knob.position.copy(rail.getPoint(1));
    [.55, 3.1].forEach((s, i) => { rail.frame(s, wires[i]!.position); wires[i]!.visible = !tall && !mid; });
    rail.frame(5, P); sun.target.position.set(P.x + .5, 1.5, P.z + 1); sun.position.copy(sun.target.position).addScaledVector(SUN, 16);
    const c = sun.shadow.camera, half = tall ? 9 : 10.5; c.left = -half; c.right = half; c.top = 9; c.bottom = -9; c.near = 1; c.far = 34; c.updateProjectionMatrix();
    dirty = true;
  }

  const spring = (s: { x: number; v: number }, to: number, k: number, c: number, dt: number) => { s.v += ((to - s.x) * k - s.v * c) * dt; s.x += s.v * dt; };
  const Q = new THREE.Vector3(), M = new THREE.Matrix4(), E = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
  const ease = (t: number) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

  function pose(dt: number, wall: number) {
    const before = pos; pos = o.still || dt === 0 ? target : pos + (target - pos) * (1 - Math.exp(-dt * 11));
    vel = dt > 0 ? THREE.MathUtils.lerp(vel, (pos - before) / dt, .35) : 0;
    const lit = hover >= 0 ? hover : Math.round(pos);
    sheets.forEach((s, i) => {
      const arc = (i - pos) * gap;
      const a = rail.frame(arc, P), gone = arc < rail.from + .2;
      const near = o.still ? (n: number, to: number) => to : (n: number, to: number) => n + (to - n) * (1 - Math.exp(-dt * 7));
      const isPulled = i === pulledAt;
      s.hover = near(s.hover, i === hover ? 1 : 0);
      if (o.still) s.pulled = 0; else s.pulled = THREE.MathUtils.clamp(s.pulled + (isPulled ? wall / .85 : -wall / .7), 0, 1);
      s.fade = near(s.fade, pulledAt >= 0 && !isPulled ? .25 : 1);
      const k = ease(s.pulled), breeze = o.still ? 0 : (Math.sin(time * .62 + s.seed) * .6 + Math.sin(time * 1.13 + s.seed * 1.7) * .4);
      if (dt > 0) { spring(s.side, THREE.MathUtils.clamp(-vel * .045, -.16, .16), 26, 3.4, dt); spring(s.swing, THREE.MathUtils.clamp(Math.abs(vel) * .012, 0, .06), 18, 2.6, dt); }
      s.u.uSway!.value = (.012 * breeze + s.swing.x + s.hover * .045) * (1 - k) + Math.sin(k * Math.PI) * .12;
      s.u.uSide!.value = (s.side.x + .004 * breeze) * (1 - k);
      const r = (s.seed / 40 - .5) * .42; s.u.uTwist!.value = (r + breeze * .05 - vel * .03) * (1 - s.hover * .5) * (1 - k * .85);
      s.u.uLift!.value = s.hover * .34 * (1 - k) + k * .16 + Math.max(0, breeze) * .03;
      const glow = i === hover ? .8 : i === lit ? .5 : 0; s.u.uGlow!.value = near(s.u.uGlow!.value as number, isPulled ? .45 : glow);
      s.u.uFade!.value = s.fade;
      // The clip turns on its hook. Paper turns with it.
      const yaw = -a + s.hover * .2; clips.setMatrixAt(i, M.compose(Q.set(P.x, TOP, P.z), E.setFromAxisAngle(UP, yaw), ONE));
      const d = H * focal / height, // pulled out, a sheet fills the height of the room
         px = width / height < .85 ? .5 : .6, tx = (px - .5) * width * d / focal, ty = EYE + horizon * height * d / focal;
      s.node.position.set(THREE.MathUtils.lerp(P.x, tx, k), THREE.MathUtils.lerp(TOP, ty, k), THREE.MathUtils.lerp(P.z, -d, k));
      s.node.rotation.y = THREE.MathUtils.lerp(yaw, -Math.atan2(-tx, d) * .5, k); s.node.visible = !gone;
      if (gone) clips.setMatrixAt(i, M.makeScale(0, 0, 0));
      if (isPulled && s.pulled >= 1 && done) { const f = done; done = null; f(); }
    });
    // Nearest sheets draw last, so soft edges blend over what is behind them.
    sheets.forEach((s, i) => s.node.children.forEach((c, j) => { c.renderOrder = (i === pulledAt || s.pulled > 0 ? 1000 : 100 - i * 4) + j; }));
    clips.instanceMatrix.needsUpdate = true;
  }
  function draw(dt: number, wall: number) { pose(dt, wall); renderer.render(scene, camera); dirty = false; o.onFrame(); }
  function loop(now: number) {
    if (!running || dead) return; raf = requestAnimationFrame(loop);
    const wall = THREE.MathUtils.clamp((now - last) / 1000, 0, .4), dt = Math.min(wall, .05); last = now;
    if (dirty) awake = now + 1600;
    if (o.still) { if (dirty) draw(0, 0); return; }
    // Slow graphics: first fewer pixels, then no idle sway, so the room only draws while something moves.
    if (calm && now > awake && pulledAt < 0) return;
    if (!calm) time += dt;
    draw(dt, wall); pace = pace * .9 + wall * .1; drawn++;
    if (!lean && drawn > 20 && pace > .05) { lean = true; drawn = 0; renderer.setPixelRatio(1); sun.shadow.radius = 3; dirty = true; }
    else if (lean && !calm && drawn > 20 && pace > .06) calm = true;
  }
  const lost = (e: Event) => { e.preventDefault(); if (!dead) o.onLost(); };
  o.canvas.addEventListener('webglcontextlost', lost);

  const corner = (i: number, x: number, y: number): Point => { sheets[i]!.node.updateMatrixWorld(); Q.set(x, y, 0).applyMatrix4(sheets[i]!.node.matrixWorld).project(camera); return { x: (Q.x + 1) / 2 * width, y: (1 - Q.y) / 2 * height }; };
  const quad = (i: number) => [corner(i, -W / 2, 0), corner(i, W / 2, 0), corner(i, W / 2, -H), corner(i, -W / 2, -H)];
  const room: Room = {
    setPos(p, now) { target = THREE.MathUtils.clamp(p, 0, n - 1); if (now) pos = target; dirty = true; },
    setHover(i) { if (hover !== i) { hover = i; dirty = true; } },
    at(x, y) {
      for (let i = 0; i < n; i++) { // index order is near to far
        if (!sheets[i]!.node.visible) continue; const q = quad(i); let inside = true;
        for (let k = 0; k < 4; k++) { const a = q[k]!, b = q[(k + 1) % 4]!; if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) { inside = false; break; } }
        if (inside) return { i, width: q[1]!.x - q[0]!.x };
      }
      return null;
    },
    quad,
    pull(i) { hover = -1; pulledAt = i; dirty = true; return o.still ? Promise.resolve() : new Promise(r => { done?.(); done = r; }); },
    release() { pulledAt = -1; done = null; dirty = true; },
    resize,
    setRunning(on) { if (on === running || dead) return; running = on; if (on) { last = performance.now(); raf = requestAnimationFrame(loop); } else cancelAnimationFrame(raf); },
    destroy() {
      if (dead) return; dead = true; running = false; cancelAnimationFrame(raf); o.canvas.removeEventListener('webglcontextlost', lost);
      tube?.geometry.dispose(); trash.forEach(t => t.dispose()); scene.clear(); renderer.dispose(); renderer.forceContextLoss();
    },
  };
  resize(); await renderer.compileAsync(scene, camera); if (broken) throw new Error('shader'); return room;
}
