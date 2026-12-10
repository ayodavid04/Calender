/**
 * The Brain's canvas: a 3D force layout of dots with a dust cloud around each, ported from the v8 mockup
 * (planner-v8-os.html) with the v9 changes so it follows the planner's light and dark theme.
 * Plain canvas, no libraries. React owns the panel, search box and legend; this owns the picture.
 */
import type { BrainGraph, BrainKind, BrainRel } from "@/lib/brain";

type Shape = "disc" | "ring" | "diamond" | "square";
export interface KindSpec {
  say: string;
  r: number;
  q: number;
  cloud: number;
  parts: number;
  hub: boolean;
  shape: Shape;
}

/** What each kind of dot is, how big it is and how hard it pushes. */
export const KINDS: Record<BrainKind, KindSpec> = {
  core: { say: "You", r: 12.5, q: -900, cloud: 120, parts: 260, hub: true, shape: "disc" },
  area: { say: "Space", r: 9.5, q: -560, cloud: 80, parts: 200, hub: true, shape: "disc" },
  group: { say: "Section", r: 6, q: -220, cloud: 40, parts: 70, hub: true, shape: "disc" },
  client: { say: "Client", r: 7, q: -260, cloud: 40, parts: 80, hub: true, shape: "disc" },
  project: { say: "Project", r: 6.3, q: -240, cloud: 40, parts: 80, hub: true, shape: "disc" },
  market: { say: "Market", r: 4.6, q: -140, cloud: 22, parts: 34, hub: true, shape: "disc" },
  part: { say: "Part of a project", r: 3.5, q: -70, cloud: 14, parts: 16, hub: false, shape: "disc" },
  routine: { say: "Repeating block", r: 3.4, q: -60, cloud: 12, parts: 14, hub: false, shape: "disc" },
  skill: { say: "Claude skill", r: 3.3, q: -50, cloud: 11, parts: 12, hub: false, shape: "square" },
  memory: { say: "Claude's memory", r: 3.2, q: -50, cloud: 11, parts: 12, hub: false, shape: "ring" },
  tag: { say: "Tag", r: 3.8, q: -110, cloud: 12, parts: 12, hub: false, shape: "diamond" },
  note: { say: "Note", r: 2.7, q: -32, cloud: 9, parts: 10, hub: false, shape: "disc" },
  firm: { say: "Firm", r: 2.5, q: -24, cloud: 7, parts: 7, hub: false, shape: "disc" },
  task: { say: "Task", r: 2.1, q: -20, cloud: 6, parts: 6, hub: false, shape: "disc" },
};
const LEN: Record<BrainKind, number> = { core: 150, area: 76, group: 40, client: 40, project: 36, market: 28, part: 18, routine: 20, skill: 24, memory: 22, tag: 36, note: 14, firm: 12, task: 11 };
const KIND_COLOUR: Record<BrainKind, string> = {
  core: "#faf1df",
  area: "#faf1df",
  group: "#faf1df",
  client: "#f7c24b",
  project: "#f7c24b",
  part: "#e8d6a5",
  tag: "#89dc80",
  market: "#4fd5d1",
  firm: "#4fd5d1",
  routine: "#9d9da4",
  task: "#9d9da4",
  note: "#67affd",
  memory: "#f78dbe",
  skill: "#f87962",
};
/** The legend when colouring by kind. */
export const KIND_GROUPS: [string, BrainKind[], string][] = [
  ["Spaces and sections", ["area", "group"], "#faf1df"],
  ["Projects and clients", ["client", "project", "part"], "#f7c24b"],
  ["Tasks and blocks", ["task", "routine"], "#9d9da4"],
  ["Notes", ["note"], "#67affd"],
  ["Claude's memory", ["memory"], "#f78dbe"],
  ["Claude's skills", ["skill"], "#f87962"],
  ["Markets and firms", ["market", "firm"], "#4fd5d1"],
  ["Tags", ["tag"], "#89dc80"],
];

/* ---------- colours, read from the planner's own CSS so light and dark both work ---------- */

const hexRgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: string, b: string, t: number) => {
  const A = hexRgb(a);
  const B = hexRgb(b);
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
};
const toHex = (c: string, or: string) => {
  const s = (c || "").trim();
  if (s[0] !== "#") return or;
  return s.length === 4 ? "#" + [...s.slice(1)].map((x) => x + x).join("") : s.slice(0, 7);
};
const lum = (h: string) => {
  const [r, g, b] = hexRgb(h).map((v) => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export interface Theme {
  bg: string;
  dark: boolean;
  ink: string;
  ink2: string;
  halo: string;
  blend: GlobalCompositeOperation;
  font: string;
}
export function readTheme(): Theme {
  const cs = getComputedStyle(document.documentElement);
  const v = (k: string) => cs.getPropertyValue(k);
  const bg = toHex(v("--canvas"), "#f9fbfd");
  const dark = lum(bg) < 0.4;
  const [r, g, b] = hexRgb(bg);
  return {
    bg,
    dark,
    ink: toHex(v("--ink"), dark ? "#e9eef4" : "#0e1a2b"),
    ink2: toHex(v("--ink-2"), dark ? "#c0c8d2" : "#3b4757"),
    halo: `rgba(${r},${g},${b},.9)`,
    blend: dark ? "lighter" : "multiply",
    font: getComputedStyle(document.body).fontFamily || "system-ui, sans-serif",
  };
}
/** Each space keeps its colour from the sidebar. Dark mode lifts it a little so it reads on the dark ground; light mode darkens pale ones. */
export function tone(th: Theme, c: string): string {
  if (!c || c[0] !== "#") return c;
  const h = toHex(c, c);
  if (th.dark) return lum(h) < 0.3 ? "#e8edf3" : mix(h, "#ffffff", 0.22);
  return lum(h) > 0.62 ? mix(h, "#0e1a2b", 0.4) : h;
}

/* ---------- the engine ---------- */

export type BrainMode = "brain" | "map";
export type BrainLens = "space" | "kind";

/** A dot's colour: its space's, or its kind's, toned for the theme. The panel and legend use it too. */
export function dotColour(th: Theme, lens: BrainLens, kind: BrainKind, areaColor: string | undefined): string {
  return tone(th, lens === "space" ? areaColor ?? "#8b95a1" : KIND_COLOUR[kind] ?? "#8b95a1");
}

interface N {
  id: string;
  label: string;
  kind: BrainKind;
  area: string;
  up?: string;
  done?: boolean;
  body: string;
  K: KindSpec;
  idx: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  deg: number;
  nb: N[];
  light: number;
  lt: number;
  vis: number;
  vt: number;
  la: number;
  show: boolean;
  sx: number;
  sy: number;
  sz: number;
  ss: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
  fixed: boolean;
  ci: number;
  p1: number;
  p2: number;
  p3: number;
  r: number;
  q: number;
  pr: number;
  hub: N | null;
  h3: [number, number, number] | null;
  h2: [number, number] | null;
  z3: number | null;
  short: string;
  lfont: string;
  lpos: number;
}
interface L {
  s: N;
  t: N;
  rel: BrainRel;
  len: number;
  k: number;
  bias: number;
}
interface Pal {
  hex: string;
  shades: string[];
  sp: Sprites;
}
interface Sprites {
  glow: HTMLCanvasElement;
  disc: HTMLCanvasElement;
  ring: HTMLCanvasElement;
  diamond: HTMLCanvasElement;
  square: HTMLCanvasElement;
}
interface Particles {
  M: number;
  a: Uint16Array;
  ox: Float32Array;
  oy: Float32Array;
  oz: Float32Array;
  sz: Float32Array;
  br: Float32Array;
  sh: Uint8Array;
  gid: Int32Array;
  x: Float32Array;
  y: Float32Array;
  s: Float32Array;
  order: Int32Array;
}

export interface BrainEngine {
  start(): void;
  stop(): void;
  destroy(): void;
  /** Open a dot (and its panel), or close it with null. */
  select(id: string | null): void;
  /** Open a dot once the picture has grown in. */
  focus(id: string): void;
  /** Light up what matches, and return the ids, best first. */
  setSearch(q: string): string[];
  setMode(m: BrainMode): void;
  setLens(l: BrainLens): void;
  setDepth(d: 1 | 2): void;
  setHidden(areas: ReadonlySet<string>, kinds: ReadonlySet<string>): void;
  retheme(): void;
  resetView(): void;
  /** For checking the layout: where a dot is on screen. */
  where(id: string): { sx: number; sy: number; vis: number } | null;
  /** For checking the layout: each space's distance from its home and the spread of its cloud. */
  layout(): { area: string; x: number; y: number; z: number; home: number[] | null; off: number; spread: number }[];
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** Long labels are cut at a word, never mid-word or after an open bracket. */
const shorten = (s: string, n: number) => {
  if (s.length <= n) return s;
  let t = s.slice(0, n - 1);
  const sp = t.lastIndexOf(" ");
  if (sp > n * 0.55) t = t.slice(0, sp);
  return t.replace(/[\s,.:;(+-]+$/, "") + "…";
};
/** The six spaces sit like the points of a slightly turned octahedron, the biggest pairs opposite; more go on a cube's corners. */
const DIRS: [number, number, number][] = [
  [1, 0.12, 0.15],
  [-1, -0.1, 0.12],
  [0.12, -0.15, 1],
  [-0.15, 0.1, -1],
  [0.1, -1, -0.12],
  [-0.12, 1, 0.1],
  [0.62, 0.58, -0.52],
  [-0.58, -0.6, -0.55],
  [-0.6, 0.55, 0.58],
  [0.57, -0.6, 0.6],
  [0.6, 0.6, 0.55],
  [-0.55, 0.62, -0.6],
  [0.6, -0.55, -0.62],
  [-0.6, -0.58, 0.6],
];
const FOCAL = 1250;
const PANEL_W = 404;

export function createBrain(cv: HTMLCanvasElement, graph: BrainGraph, cb: { onSelect: (id: string | null) => void; onTouch?: () => void }): BrainEngine {
  const ctx = cv.getContext("2d", { alpha: false })!;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = () => matchMedia("(max-width: 767px)").matches;
  let seedN = 20261209;
  const rnd = () => {
    seedN |= 0;
    seedN = (seedN + 0x6d2b79f5) | 0;
    let t = Math.imul(seedN ^ (seedN >>> 15), 1 | seedN);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 0.9;

  let TH = readTheme();
  let W = 1;
  let H = 1;
  let DPR = 1;
  let running = false;
  let ready = false;
  let destroyed = false;
  let raf = 0;
  let lastT = 0;
  let t0 = 0;
  let grow = 1;
  let fadeIn = 1;
  let pendingFocus: string | null = null;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (f: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!destroyed) f();
    }, ms);
    timers.add(t);
  };

  const areaColour = new Map(graph.areas.map((a) => [a.id, a.color]));
  const nodes: N[] = [];
  const links: L[] = [];
  const byId = new Map<string, N>();
  let act: N[] = [];
  let actDirty = true;
  let hubLinks: L[] = [];

  function makeNode(d: BrainGraph["nodes"][number]): N {
    const K = KINDS[d.kind] ?? KINDS.note;
    const n: N = {
      id: d.id,
      label: d.label,
      kind: d.kind,
      area: d.area,
      up: d.up,
      done: d.done,
      body: d.body ?? "",
      K,
      idx: nodes.length,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      deg: 0,
      nb: [],
      light: 1,
      lt: 1,
      vis: 1,
      vt: 1,
      la: 0,
      show: false,
      sx: 0,
      sy: 0,
      sz: 0,
      ss: 1,
      pz: 1,
      rx: 0,
      ry: 0,
      rz: 0,
      fixed: false,
      ci: 0,
      p1: rnd() * 6.283,
      p2: rnd() * 6.283,
      p3: rnd() * 6.283,
      r: K.r,
      q: K.q,
      pr: -1,
      hub: null,
      h3: null,
      h2: null,
      z3: null,
      short: "",
      lfont: "",
      lpos: 0,
    };
    nodes.push(n);
    byId.set(n.id, n);
    return n;
  }
  function makeLink(a: string, b: string, rel: BrainRel) {
    const s = byId.get(a);
    const t = byId.get(b);
    if (!s || !t || s === t) return;
    links.push({ s, t, rel, len: 30, k: 0.5, bias: 0.5 });
    s.deg++;
    t.deg++;
    s.nb.push(t);
    t.nb.push(s);
  }
  function sizeNode(n: N) {
    const k = n.K;
    n.r = k.r + (k.hub ? Math.min(4.5, Math.sqrt(n.deg) * 0.42) : 0);
    n.q = k.q * (k.hub ? 1 + Math.min(0.8, n.deg / 50) : 1);
  }
  function tuneLink(l: L) {
    const a = l.s;
    const b = l.t;
    const child = a.K.r <= b.K.r ? a : b;
    const par = child === a ? b : a;
    let len = (LEN[child.kind] || 20) + (par.K.r + child.K.r) * 1.1;
    if (child.kind === "area" && par.kind === "core") len = 290;
    let k = 1 / Math.max(1, Math.min(a.deg, b.deg));
    // a section stays with its space, a part with its project
    if (l.rel === "in") k = Math.max(0.35, k);
    else {
      k *= 0.3;
      len *= 1.6;
    }
    l.len = len;
    l.k = k;
    l.bias = a.deg / (a.deg + b.deg);
    // You and each space hold their place; what's inside a space does the moving.
    const anchor = (n: N) => n.kind === "core" || n.kind === "area";
    if (anchor(a) && !anchor(b)) l.bias = 1;
    else if (anchor(b) && !anchor(a)) l.bias = 0;
  }

  /* ---------- colours and sprites ---------- */
  let lens: BrainLens = "space";
  let palette: Pal[] = [];
  const palIdx = new Map<string, number>();
  const spriteCache = new Map<string, Sprites>();
  let linkBuckets: L[][] = [];
  function sprites(hex: string): Sprites {
    const had = spriteCache.get(hex);
    if (had) return had;
    const [r, g, b] = hexRgb(hex);
    const mk = (s: number, f: (x: CanvasRenderingContext2D, s: number) => void) => {
      const c = document.createElement("canvas");
      c.width = c.height = s;
      f(c.getContext("2d")!, s);
      return c;
    };
    const light = mix(hex, "#ffffff", 0.6);
    const set: Sprites = {
      glow: mk(128, (x, s) => {
        const gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        gr.addColorStop(0, `rgba(${r},${g},${b},.55)`);
        gr.addColorStop(0.16, `rgba(${r},${g},${b},.24)`);
        gr.addColorStop(0.45, `rgba(${r},${g},${b},.06)`);
        gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
        x.fillStyle = gr;
        x.fillRect(0, 0, s, s);
      }),
      disc: mk(64, (x, s) => {
        x.fillStyle = hex;
        x.beginPath();
        x.arc(s / 2, s / 2, s * 0.46, 0, 6.2832);
        x.fill();
        x.fillStyle = light;
        x.beginPath();
        x.arc(s / 2, s / 2, s * 0.19, 0, 6.2832);
        x.fill();
      }),
      ring: mk(64, (x, s) => {
        x.strokeStyle = hex;
        x.lineWidth = s * 0.14;
        x.beginPath();
        x.arc(s / 2, s / 2, s * 0.36, 0, 6.2832);
        x.stroke();
        x.fillStyle = light;
        x.beginPath();
        x.arc(s / 2, s / 2, s * 0.1, 0, 6.2832);
        x.fill();
      }),
      diamond: mk(64, (x, s) => {
        x.fillStyle = hex;
        x.beginPath();
        x.moveTo(s / 2, s * 0.05);
        x.lineTo(s * 0.95, s / 2);
        x.lineTo(s / 2, s * 0.95);
        x.lineTo(s * 0.05, s / 2);
        x.closePath();
        x.fill();
      }),
      square: mk(64, (x, s) => {
        x.fillStyle = hex;
        const p = s * 0.13;
        const w = s - 2 * p;
        const rr = s * 0.12;
        x.beginPath();
        x.moveTo(p + rr, p);
        x.arcTo(p + w, p, p + w, p + w, rr);
        x.arcTo(p + w, p + w, p, p + w, rr);
        x.arcTo(p, p + w, p, p, rr);
        x.arcTo(p, p, p + w, p, rr);
        x.fill();
        x.fillStyle = light;
        x.fillRect(s * 0.4, s * 0.4, s * 0.2, s * 0.2);
      }),
    };
    spriteCache.set(hex, set);
    return set;
  }
  const colourOf = (n: N) => dotColour(TH, lens, n.kind, areaColour.get(n.area));
  function applyLens() {
    palette = [];
    palIdx.clear();
    for (const n of nodes) {
      const c = colourOf(n);
      if (!palIdx.has(c)) {
        palIdx.set(c, palette.length);
        palette.push({ hex: c, shades: [c, mix(c, "#ffffff", 0.38), mix(c, "#000000", 0.22)], sp: sprites(c) });
      }
      n.ci = palIdx.get(c)!;
    }
    linkBuckets = Array.from({ length: palette.length * 4 }, () => []);
  }

  /* ---------- particles: the dust cloud around every dot ---------- */
  let P: Particles | null = null;
  let counts = new Int32Array(1);
  let fillPtr = new Int32Array(1);
  const scratch = (M: number) => ({ gid: new Int32Array(M), x: new Float32Array(M), y: new Float32Array(M), s: new Float32Array(M), order: new Int32Array(M) });
  function addParticles(list: N[]) {
    const scale = phone() ? 0.42 : 1;
    let M = 0;
    for (const n of list) M += Math.round(n.K.parts * scale);
    const Q: Particles = { M, a: new Uint16Array(M), ox: new Float32Array(M), oy: new Float32Array(M), oz: new Float32Array(M), sz: new Float32Array(M), br: new Float32Array(M), sh: new Uint8Array(M), ...scratch(M) };
    let j = 0;
    for (const n of list) {
      const c = Math.round(n.K.parts * scale);
      const s = n.K.cloud;
      for (let q = 0; q < c; q++, j++) {
        Q.a[j] = n.idx;
        Q.ox[j] = gauss() * s;
        Q.oy[j] = gauss() * s;
        Q.oz[j] = gauss() * s;
        Q.sz[j] = rnd() < 0.84 ? 1.1 : 1.8;
        Q.br[j] = 0.2 + rnd() * 0.8;
        Q.sh[j] = (rnd() * 3) | 0;
      }
    }
    P = Q;
  }
  // a slow machine keeps every dot but loses some dust, evenly across the graph
  function thinParticles() {
    if (!P) return;
    const keep: number[] = [];
    for (let j = 0; j < P.M; j++) if (j % 5 < 3) keep.push(j);
    const M = keep.length;
    const old = P;
    const Q: Particles = { M, a: new Uint16Array(M), ox: new Float32Array(M), oy: new Float32Array(M), oz: new Float32Array(M), sz: new Float32Array(M), br: new Float32Array(M), sh: new Uint8Array(M), ...scratch(M) };
    for (let i = 0; i < M; i++) {
      const k = keep[i];
      Q.a[i] = old.a[k];
      Q.ox[i] = old.ox[k];
      Q.oy[i] = old.oy[k];
      Q.oz[i] = old.oz[k];
      Q.sz[i] = old.sz[k];
      Q.br[i] = old.br[k];
      Q.sh[i] = old.sh[k];
    }
    P = Q;
  }

  /* ---------- physics: a 3D force layout, smoothed like Obsidian's ---------- */
  let alpha = 1;
  let alphaTarget = 0;
  let flatE = 0;
  let flatT = 0;
  function tick() {
    alpha += (alphaTarget - alpha) * 0.0228;
    const A = alpha;
    const zf = 1 - flatE;
    if (actDirty) {
      act = nodes.filter((n) => n.vis > 0.05 || n.vt > 0);
      actDirty = false;
    }
    for (const l of links) {
      const s = l.s;
      const t = l.t;
      if (s.vis < 0.05 || t.vis < 0.05) continue;
      let dx = t.x + t.vx - s.x - s.vx;
      let dy = t.y + t.vy - s.y - s.vy;
      let dz = (t.z + t.vz - s.z - s.vz) * zf;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
      const f = ((d - l.len) / d) * A * l.k;
      dx *= f;
      dy *= f;
      dz *= f;
      t.vx -= dx * l.bias;
      t.vy -= dy * l.bias;
      t.vz -= dz * l.bias;
      s.vx += dx * (1 - l.bias);
      s.vy += dy * (1 - l.bias);
      s.vz += dz * (1 - l.bias);
    }
    const M = act.length;
    for (let i = 0; i < M; i++) {
      const a = act[i];
      const qa = a.q * A * a.vis;
      for (let j = i + 1; j < M; j++) {
        const b = act[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const dz = (b.z - a.z) * zf;
        let l2 = dx * dx + dy * dy + dz * dz;
        // only near neighbours push each other apart, like d3's distanceMax
        if (l2 > 102400) continue;
        if (l2 < 4) {
          if (l2 === 0) {
            dx = rnd() - 0.5;
            dy = rnd() - 0.5;
          }
          l2 = 4;
        }
        const wa = (b.q * A * b.vis) / l2;
        const wb = qa / l2;
        a.vx += dx * wa;
        a.vy += dy * wa;
        a.vz += dz * wa;
        b.vx -= dx * wb;
        b.vy -= dy * wb;
        b.vz -= dz * wb;
      }
    }
    for (let i = 0; i < M; i++) {
      const n = act[i];
      if (n.fixed) {
        n.vx = n.vy = n.vz = 0;
        continue;
      }
      if (n.h3 && n.h2) {
        // each space has a home around you, spread on a ball in Brain and on a ring in Map. It goes back there
        // whatever pushes it, so each cloud stays round its own label (pushes from its own dots dragged it off before).
        const e = flatE;
        const hx = n.h3[0] + (n.h2[0] - n.h3[0]) * e;
        const hy = n.h3[1] + (n.h2[1] - n.h3[1]) * e;
        const hz = n.h3[2] * (1 - e);
        n.vx = (hx - n.x) * 0.12;
        n.vy = (hy - n.y) * 0.12;
        n.vz = (hz - n.z) * 0.12;
      } else if (n.kind === "core") {
        n.vx = -n.x * 0.12;
        n.vy = -n.y * 0.12;
        n.vz = -n.z * 0.12;
      } else {
        // everything drifts gently toward its own space, so each space reads as one cloud
        const h = n.hub;
        if (h) {
          n.vx += (h.x - n.x) * 0.014 * A;
          n.vy += (h.y - n.y) * 0.014 * A;
          n.vz += (h.z - n.z) * 0.014 * A;
        }
        n.vx -= n.x * 0.002 * A;
        n.vy -= n.y * 0.002 * A;
        n.vz -= n.z * 0.002 * A;
      }
      if (flatT === 1 && flatE > 0.001) n.vz -= n.z * 0.16 * flatE;
      n.vx *= 0.64;
      n.vy *= 0.64;
      n.vz *= 0.64;
      const sp = n.vx * n.vx + n.vy * n.vy + n.vz * n.vz;
      if (sp > 625) {
        const k = 25 / Math.sqrt(sp);
        n.vx *= k;
        n.vy *= k;
        n.vz *= k;
      }
      n.x += n.vx;
      n.y += n.vy;
      n.z += n.vz;
    }
  }
  function seed() {
    const spaces = nodes.filter((n) => n.kind === "area");
    const size = new Map<string, number>();
    for (const n of nodes) size.set(n.area, (size.get(n.area) ?? 0) + 1);
    const ordered = [...spaces].sort((a, b) => (size.get(b.area) ?? 0) - (size.get(a.area) ?? 0) || a.idx - b.idx);
    // One space on its own (a space's Brain) sits in the middle.
    const alone = ordered.length === 1 && !byId.has("me");
    const dirOf = new Map<string, [number, number, number]>();
    ordered.forEach((n, i) => {
      const d0 = DIRS[i] ?? [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
      const l = Math.hypot(d0[0], d0[1], d0[2]) || 1;
      dirOf.set(n.area, [d0[0] / l, (d0[1] / l) * 0.85, d0[2] / l]);
    });
    // On the flat Map the spaces go round a ring, the big ones kept apart.
    const slots = ordered.length;
    const used: number[] = [];
    const angleOf = new Map<string, number>();
    for (const n of ordered) {
      let best = 0;
      let bestD = -1;
      for (let s = 0; s < slots; s++) {
        if (used.includes(s)) continue;
        const d = used.length ? Math.min(...used.map((u) => Math.min(Math.abs(u - s), slots - Math.abs(u - s)))) : slots;
        if (d > bestD) {
          bestD = d;
          best = s;
        }
      }
      used.push(best);
      angleOf.set(n.area, (best / Math.max(1, slots)) * Math.PI * 2);
    }
    for (const n of nodes) {
      if (n.kind === "core") {
        n.x = n.y = n.z = 0;
        continue;
      }
      if (alone) {
        if (n.kind === "area") {
          n.h3 = [0, 0, 0];
          n.h2 = [0, 0];
          n.x = n.y = n.z = 0;
        } else {
          const R = 40 + rnd() * 180;
          const d = [gauss(), gauss(), gauss()];
          const l = Math.hypot(d[0], d[1], d[2]) || 1;
          n.x = (d[0] / l) * R;
          n.y = (d[1] / l) * R * 0.85;
          n.z = (d[2] / l) * R;
        }
        continue;
      }
      const d = dirOf.get(n.area) ?? [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
      if (n.kind === "area") {
        const a = angleOf.get(n.area) ?? 0;
        n.h3 = [d[0] * 300, d[1] * 300, d[2] * 300];
        n.h2 = [Math.cos(a) * 420, Math.sin(a) * 320];
        [n.x, n.y, n.z] = n.h3;
        continue;
      }
      const R = 250 + rnd() * 110;
      n.x = d[0] * R + gauss() * 70;
      n.y = d[1] * R + gauss() * 70;
      n.z = d[2] * R + gauss() * 70;
    }
  }

  /* ---------- camera ---------- */
  const cam = { yaw: 0.62, pitch: -0.24, zoom: 0.8, px: 0, py: 0, tx: 0, ty: 0, tz: 0 };
  const tgt = { ...cam, zoom: 1 };
  const CAMK = Object.keys(cam) as (keyof typeof cam)[];
  const view = { cx: 0, cy: 0 };
  const fit = { s: 1, t: 1 };
  let vyaw = 0;
  let vpitch = 0;
  let idleAt = 0;
  let mode: BrainMode = "brain";
  let panelOpen = false;
  let cyw = 1;
  let syw = 0;
  let cpt = 1;
  let spt = 0;
  const da = (pz: number) => {
    const v = clamp(0.28 + (pz - 0.76) * 1.55, 0.2, 1);
    return v + (1 - v) * flatE;
  };
  const panelW = () => (panelOpen && !phone() ? PANEL_W : 0);
  function refit() {
    const rs: number[] = [];
    for (const n of nodes)
      if (n.vt > 0) {
        const z = n.z * (1 - flatT);
        rs.push(Math.sqrt(n.x * n.x + n.y * n.y + z * z));
      }
    rs.sort((a, b) => a - b);
    const r = rs[Math.floor(rs.length * 0.95)] || 300;
    const aw = W - panelW();
    const ah = phone() ? H * 0.72 : H - 120;
    fit.t = (Math.min(aw, ah) * (mode === "map" ? 0.5 : 0.44)) / Math.max(r, 60);
  }
  function camStep(dt: number, now: number) {
    const dragging = drag && drag.moved && drag.type !== "node";
    if (!dragging) {
      tgt.yaw += vyaw * dt;
      tgt.pitch += vpitch * dt;
      const f = Math.exp(-dt * 2.2);
      vyaw *= f;
      vpitch *= f;
      if (Math.abs(vyaw) < 1e-4) vyaw = 0;
      if (Math.abs(vpitch) < 1e-4) vpitch = 0;
    }
    if (mode === "brain" && !reduce) {
      const intro = Math.max(0, 1 - (now - t0) / 2600);
      if (!drag && !sel && now - idleAt > 2600) tgt.yaw += dt * 0.075;
      tgt.yaw += dt * 1.1 * intro * intro;
    }
    if (mode === "brain") tgt.pitch = clamp(tgt.pitch, -1.3, 1.3);
    if (sel) {
      tgt.tx = sel.x;
      tgt.ty = sel.y;
      tgt.tz = sel.z;
    }
    const k = 1 - Math.exp(-dt * (dragging ? 16 : 6));
    for (const key of CAMK) cam[key] += (tgt[key] - cam[key]) * k;
    view.cx += ((W - panelW()) / 2 - view.cx) * k;
    view.cy += ((phone() && panelOpen ? H * 0.22 : phone() ? H * 0.55 : H / 2 - 10) - view.cy) * k;
    fit.s += (fit.t - fit.s) * (1 - Math.exp(-dt * 3));
  }
  function project(now: number) {
    cyw = Math.cos(cam.yaw);
    syw = Math.sin(cam.yaw);
    cpt = Math.cos(cam.pitch);
    spt = Math.sin(cam.pitch);
    const ox = view.cx + cam.px;
    const oy = view.cy + cam.py;
    const sc = fit.s * cam.zoom * grow;
    const zf = 1 - flatE;
    const tt = now * 0.001;
    const br = reduce ? 0 : 1;
    for (const n of nodes) {
      const amp = br * (1.3 + n.r * 0.2);
      const x = n.x - cam.tx + Math.sin(tt * 0.43 + n.p1) * amp;
      const y = n.y - cam.ty + Math.sin(tt * 0.37 + n.p2) * amp;
      const z = (n.z - cam.tz + Math.sin(tt * 0.31 + n.p3) * amp) * zf;
      const x1 = x * cyw - z * syw;
      const z1 = x * syw + z * cyw;
      const y2 = y * cpt - z1 * spt;
      const z2 = y * spt + z1 * cpt;
      const pz = FOCAL / Math.max(FOCAL * 0.25, FOCAL + z2 * grow);
      n.rx = x1;
      n.ry = y2;
      n.rz = z2;
      n.pz = pz;
      n.ss = pz * sc;
      n.sx = ox + x1 * n.ss;
      n.sy = oy + y2 * n.ss;
      n.sz = z2;
    }
  }

  /* ---------- drawing ---------- */
  function drawParticles() {
    const p = P;
    if (!p || !p.M) return;
    const G = palette.length * 12;
    if (counts.length < G + 1) {
      counts = new Int32Array(G + 1);
      fillPtr = new Int32Array(G);
    }
    counts.fill(0);
    const zf = 1 - flatE;
    const spread = 1 - flatE * 0.3;
    const ox0 = view.cx + cam.px;
    const oy0 = view.cy + cam.py;
    const sc = fit.s * cam.zoom * grow;
    const cloudA = (0.8 - flatE * 0.3) * fadeIn;
    const sizeK = Math.sqrt(Math.max(0.4, cam.zoom));
    for (let j = 0; j < p.M; j++) {
      const n = nodes[p.a[j]];
      const v = n.vis * (0.12 + 0.88 * n.light);
      if (v < 0.04) {
        p.gid[j] = -1;
        continue;
      }
      const ox = p.ox[j] * spread;
      const oy = p.oy[j] * spread;
      const oz = p.oz[j] * spread * zf;
      const x1 = ox * cyw - oz * syw;
      const z1 = ox * syw + oz * cyw;
      const y2 = oy * cpt - z1 * spt;
      const z2 = oy * spt + z1 * cpt;
      const Z = n.rz + z2;
      const pz = FOCAL / Math.max(FOCAL * 0.25, FOCAL + Z * grow);
      const s = pz * sc;
      const sx = ox0 + (n.rx + x1) * s;
      const sy = oy0 + (n.ry + y2) * s;
      if (sx < -4 || sy < -4 || sx > W + 4 || sy > H + 4) {
        p.gid[j] = -1;
        continue;
      }
      const a = p.br[j] * da(pz) * v * cloudA;
      const b = a > 0.5 ? 3 : a > 0.3 ? 2 : a > 0.15 ? 1 : a > 0.05 ? 0 : -1;
      if (b < 0) {
        p.gid[j] = -1;
        continue;
      }
      const g = (n.ci * 3 + p.sh[j]) * 4 + b;
      p.gid[j] = g;
      counts[g + 1]++;
      p.x[j] = sx;
      p.y[j] = sy;
      p.s[j] = p.sz[j] * clamp(pz * sizeK, 0.8, 2.6);
    }
    for (let g = 1; g <= G; g++) counts[g] += counts[g - 1];
    for (let g = 0; g < G; g++) fillPtr[g] = counts[g];
    for (let j = 0; j < p.M; j++) {
      const g = p.gid[j];
      if (g >= 0) p.order[fillPtr[g]++] = j;
    }
    ctx.globalCompositeOperation = TH.blend;
    const BA = [0.16, 0.3, 0.5, 0.8];
    for (let g = 0; g < G; g++) {
      const st = counts[g];
      const en = counts[g + 1];
      if (en <= st) continue;
      const pal = palette[(g / 12) | 0];
      ctx.fillStyle = pal.shades[((g / 4) | 0) % 3];
      ctx.globalAlpha = BA[g % 4];
      for (let q = st; q < en; q++) {
        const j = p.order[q];
        const s = p.s[j];
        ctx.fillRect(p.x[j] - s * 0.5, p.y[j] - s * 0.5, s, s);
      }
    }
  }
  function drawLinks() {
    ctx.globalCompositeOperation = TH.blend;
    ctx.lineWidth = 1;
    for (const b of linkBuckets) b.length = 0;
    const base = (1 + flatE * 0.35) * fadeIn;
    const focusN = sel || hov;
    for (const l of links) {
      const s = l.s;
      const t = l.t;
      if (focusN && (s === focusN || t === focusN)) continue;
      const v = Math.min(s.vis, t.vis);
      if (v < 0.04) continue;
      const a = base * v * Math.min(s.light, t.light) * Math.min(da(s.pz), da(t.pz));
      const b = a > 0.72 ? 3 : a > 0.46 ? 2 : a > 0.24 ? 1 : a > 0.07 ? 0 : -1;
      if (b < 0) continue;
      const c = (s.K.r <= t.K.r ? s : t).ci;
      linkBuckets[c * 4 + b].push(l);
    }
    const BA = [0.035, 0.07, 0.13, 0.22];
    for (let i = 0; i < linkBuckets.length; i++) {
      const arr = linkBuckets[i];
      if (!arr.length) continue;
      ctx.strokeStyle = palette[(i / 4) | 0].hex;
      ctx.globalAlpha = BA[i % 4];
      ctx.beginPath();
      for (const l of arr) {
        ctx.moveTo(l.s.sx, l.s.sy);
        ctx.lineTo(l.t.sx, l.t.sy);
      }
      ctx.stroke();
    }
    if (focusN && focusN.vis > 0.05) {
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = palette[focusN.ci].hex;
      ctx.globalAlpha = (sel ? 0.8 : 0.55) * focusN.vis;
      ctx.beginPath();
      for (const l of links)
        if ((l.s === focusN || l.t === focusN) && l.s.vis > 0.05 && l.t.vis > 0.05) {
          ctx.moveTo(l.s.sx, l.s.sy);
          ctx.lineTo(l.t.sx, l.t.sy);
        }
      ctx.stroke();
    }
  }
  const drawOrder: N[] = [];
  // on-screen radius of a dot: grows with zoom, but never past about 3x its size, so close-ups stay crisp
  const rad = (n: N) => Math.max(1.15, Math.min(n.r * n.ss * 1.05, n.r * 3.2));
  function drawNodes() {
    ctx.globalCompositeOperation = TH.blend;
    for (const n of nodes) {
      if (n.vis < 0.04) continue;
      const strong = n === sel || n === hov;
      if (!n.K.hub && !strong) continue;
      const g = rad(n) * (strong ? 5.4 : n.kind === "area" || n.kind === "core" ? 5.2 : 4.2);
      if (g < 2) continue;
      ctx.globalAlpha = Math.min(1, (strong ? 0.95 : 0.55) * n.vis * (0.2 + 0.8 * n.light) * da(n.pz) * fadeIn);
      ctx.drawImage(palette[n.ci].sp.glow, n.sx - g, n.sy - g, g * 2, g * 2);
    }
    ctx.globalCompositeOperation = "source-over";
    drawOrder.length = 0;
    for (const n of nodes) if (n.vis >= 0.04) drawOrder.push(n);
    drawOrder.sort((a, b) => b.sz - a.sz);
    for (const n of drawOrder) {
      const c = rad(n);
      ctx.globalAlpha = n.vis * (0.16 + 0.84 * n.light) * (0.42 + 0.58 * da(n.pz)) * (n.done ? 0.55 : 1);
      const sp = palette[n.ci].sp;
      ctx.drawImage(n.K.shape === "ring" ? sp.ring : n.K.shape === "diamond" ? sp.diamond : n.K.shape === "square" ? sp.square : sp.disc, n.sx - c, n.sy - c, c * 2, c * 2);
    }
    if (search && !sel) {
      ctx.lineWidth = 1.2;
      for (const n of search) {
        if (n.vis < 0.3) continue;
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = palette[n.ci].hex;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, Math.max(4, rad(n)) + 3.5, 0, 6.2832);
        ctx.stroke();
      }
    }
    ctx.lineWidth = 1.3;
    for (const n of [hov, sel]) {
      if (!n || n.vis < 0.3) continue;
      const c = Math.max(4.5, rad(n)) + 4;
      ctx.globalAlpha = n === sel ? 0.95 : 0.5;
      ctx.strokeStyle = TH.ink;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, c, 0, 6.2832);
      ctx.stroke();
    }
  }
  interface Pulse {
    l: L;
    from: N;
    t0: number;
    dur: number;
    a: number;
  }
  const pulses: Pulse[] = [];
  let lastAmbient = 0;
  let lastSelPulse = 0;
  function updatePulses(now: number) {
    if (reduce || !hubLinks.length) return;
    if (now - lastAmbient > 150 && pulses.length < 28) {
      lastAmbient = now;
      const l = hubLinks[(rnd() * hubLinks.length) | 0];
      if (l.s.vis > 0.5 && l.t.vis > 0.5) pulses.push({ l, from: rnd() < 0.5 ? l.s : l.t, t0: now, dur: 1000 + rnd() * 900, a: 0.5 });
    }
    if (sel && now - lastSelPulse > 1400) {
      lastSelPulse = now;
      for (const l of links) if ((l.s === sel || l.t === sel) && pulses.length < 80) pulses.push({ l, from: sel, t0: now + rnd() * 260, dur: 650 + rnd() * 350, a: 1 });
    }
  }
  function drawPulses(now: number) {
    ctx.globalCompositeOperation = TH.blend;
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i];
      const u = (now - p.t0) / p.dur;
      if (u > 1) {
        pulses.splice(i, 1);
        continue;
      }
      if (u < 0) continue;
      const a = p.from;
      const b = p.from === p.l.s ? p.l.t : p.l.s;
      const e = u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) * (-2 * u + 2)) / 2;
      const x = a.sx + (b.sx - a.sx) * e;
      const y = a.sy + (b.sy - a.sy) * e;
      const al = Math.sin(Math.PI * u) * p.a * Math.min(a.vis, b.vis) * Math.min(a.light, b.light) * fadeIn;
      if (al < 0.02) continue;
      const g = 6 + p.a * 6;
      ctx.globalAlpha = al;
      ctx.drawImage(palette[a.ci].sp.glow, x - g, y - g, g * 2, g * 2);
      ctx.globalAlpha = al * 0.9;
      ctx.fillStyle = TH.ink;
      ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
    }
  }
  const wcache = new Map<string, number>();
  if (document.fonts) document.fonts.ready.then(() => wcache.clear());
  function textW(t: string, font: string) {
    const key = font + "|" + t;
    let w = wcache.get(key);
    if (w === undefined) {
      ctx.font = font;
      w = ctx.measureText(t).width;
      wcache.set(key, w);
    }
    return w;
  }
  const placed: [number, number, number, number][] = [];
  const cand: N[] = [];
  // where a label sits: 0 below, 1 above, 2 right, 3 left
  function labelAt(n: N, k: number): [number, number, CanvasTextAlign] {
    const c = rad(n);
    return k === 1 ? [n.sx, n.sy - c - 21, "center"] : k === 2 ? [n.sx + c + 7, n.sy - 8, "left"] : k === 3 ? [n.sx - c - 7, n.sy - 8, "right"] : [n.sx, n.sy + c + 6, "center"];
  }
  function drawLabels() {
    cand.length = 0;
    placed.length = 0;
    const hubZoom = mode === "map" ? 3 : 3.9;
    for (const n of nodes) {
      n.show = false;
      n.pr = -1;
      if (n.vis < 0.3 || grow < 0.6) continue;
      let pr = -1;
      if (n === sel) pr = 100;
      else if (n === hov) pr = 95;
      else if (n.kind === "core" || n.kind === "area") pr = (sel && !focus.has(n)) || (!sel && search && !search.has(n)) ? 35 : 90;
      else if (!sel && search && search.has(n)) pr = 80 + n.r;
      else if (sel && focus.has(n)) pr = 70 + n.r;
      else if (hov && n.nb.includes(hov)) pr = 66 + n.r;
      else if (n.K.hub && n.ss * n.r > hubZoom) pr = 40 + n.r;
      else if (n.ss > 2.3) pr = 10 + n.r;
      if (pr < 0 || (pr < 70 && n.light < 0.3)) continue;
      n.pr = pr;
      cand.push(n);
    }
    cand.sort((a, b) => b.pr - a.pr);
    const limit = phone() ? 26 : 64;
    for (const n of cand) {
      if (placed.length >= limit) break;
      const big = n.kind === "core" || n.kind === "area";
      const font = (big ? "600 13.5px " : n.pr >= 66 ? "500 12.5px " : "500 12px ") + TH.font;
      if (!n.short) n.short = shorten(n.label, 36);
      const w = textW(n.short, font);
      const tries = n.pr >= 66 ? [n.lpos || 0, 0, 1, 2, 3] : [0];
      for (const k of tries) {
        const [x, y, al] = labelAt(n, k);
        const b0 = al === "left" ? x - 3 : al === "right" ? x - w - 3 : x - w / 2 - 4;
        const b1 = b0 + w + 7;
        const b2 = y - 2;
        const b3 = y + 17;
        let hit = false;
        for (const b of placed)
          if (!(b1 < b[0] || b0 > b[1] || b3 < b[2] || b2 > b[3])) {
            hit = true;
            break;
          }
        if (hit) continue;
        placed.push([b0, b1, b2, b3]);
        n.show = true;
        n.lfont = font;
        n.lpos = k;
        break;
      }
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    for (const n of nodes) {
      n.la += ((n.show ? 1 : 0) - n.la) * 0.2;
      if (n.la < 0.02 || !n.short) continue;
      const strong = n.pr >= 66;
      const a = n.la * n.vis * (strong ? 1 : da(n.pz) * (0.35 + 0.65 * n.light)) * fadeIn;
      if (a < 0.02) continue;
      const [x, y, al] = labelAt(n, n.lpos || 0);
      ctx.font = n.lfont || "500 12px " + TH.font;
      ctx.textAlign = al;
      ctx.globalAlpha = a;
      ctx.lineWidth = 4;
      ctx.strokeStyle = TH.halo;
      ctx.strokeText(n.short, x, y);
      ctx.fillStyle = n.kind === "core" || n.kind === "area" ? TH.ink : TH.ink2;
      ctx.fillText(n.short, x, y);
    }
  }

  /* ---------- picking, selection, search ---------- */
  let sel: N | null = null;
  let hov: N | null = null;
  let focus = new Set<N>();
  let search: Set<N> | null = null;
  let depth: 1 | 2 = 1;
  function pick(mx: number, my: number) {
    let best: N | null = null;
    let bd = Infinity;
    for (const n of nodes) {
      if (n.vis < 0.5) continue;
      const c = Math.max(7, rad(n) + 5);
      const dx = n.sx - mx;
      const dy = n.sy - my;
      const d2 = dx * dx + dy * dy;
      if (d2 > c * c) continue;
      const score = d2 / (c * c) + n.sz / 3000 - (n.light > 0.5 ? 0.3 : 0);
      if (score < bd) {
        bd = score;
        best = n;
      }
    }
    return best;
  }
  function hood(n: N, steps: number) {
    const out = new Set<N>([n]);
    let edge = [n];
    for (let s = 0; s < steps; s++) {
      const next: N[] = [];
      for (const m of edge)
        for (const o of m.nb)
          if (!out.has(o) && o.vt > 0) {
            out.add(o);
            next.push(o);
          }
      edge = next;
    }
    return out;
  }
  function relight() {
    for (const n of nodes) {
      let t = 1;
      if (sel) t = n === sel ? 1 : focus.has(n) ? 0.95 : 0.07;
      else if (search) t = search.has(n) ? 1 : n.nb.some((m) => search!.has(m)) ? 0.3 : 0.06;
      else if (hov) t = n === hov || hov.nb.includes(n) ? 1 : 0.24;
      n.lt = t;
    }
  }
  let preZoom: number | null = null;
  // zoom so the selected dot and most of what it links to fill the free part of the screen
  function focusZoom(n: N) {
    if (n.kind === "core") return 1;
    const ds: number[] = [];
    for (const m of focus) if (m !== n) ds.push(Math.hypot(m.x - n.x, m.y - n.y, (m.z - n.z) * (1 - flatT)));
    ds.sort((a, b) => a - b);
    const r = ds.length ? ds[Math.min(ds.length - 1, Math.floor(ds.length * 0.8))] : 30;
    const aw = W - (phone() ? 0 : PANEL_W);
    const ah = phone() ? H * 0.3 : H - 120;
    return clamp((Math.min(aw, ah) * 0.34) / (Math.max(r, 18) * fit.t), 1, 8);
  }
  let refitT: ReturnType<typeof setTimeout> | null = null;
  function refitSoon() {
    if (refitT) clearTimeout(refitT);
    refitT = setTimeout(() => {
      refitT = null;
      if (!destroyed) refit();
    }, 60);
  }
  function select(n: N | null, opts: { keepZoom?: boolean } = {}) {
    const was = sel;
    sel = n;
    if (sel) {
      if (!was) preZoom = tgt.zoom;
      focus = hood(sel, depth);
      tgt.px = 0;
      tgt.py = 0;
      if (!opts.keepZoom) tgt.zoom = focusZoom(sel);
      vyaw = vpitch = 0;
      lastSelPulse = 0;
    } else {
      focus = new Set();
      tgt.tx = tgt.ty = tgt.tz = 0;
      tgt.px = tgt.py = 0;
      if (preZoom != null) {
        tgt.zoom = preZoom;
        preZoom = null;
      }
      if (search && search.size && search.size <= 40) frameNodes([...search]);
    }
    const open = !!sel;
    if (open !== panelOpen) {
      panelOpen = open;
      refitSoon();
    }
    relight();
    if ((was?.id ?? null) !== (sel?.id ?? null)) cb.onSelect(sel?.id ?? null);
  }
  let preSearch: number | null = null;
  function setSearch(raw: string) {
    const q = raw.trim().toLowerCase();
    if (q.length < 2) {
      if (preSearch != null && !sel) {
        tgt.tx = tgt.ty = tgt.tz = 0;
        tgt.px = tgt.py = 0;
        tgt.zoom = preSearch;
      }
      search = null;
      preSearch = null;
      relight();
      return [];
    }
    const hits = nodes.filter((n) => n.vt > 0 && (n.label.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)));
    hits.sort((a, b) => Number(b.label.toLowerCase().includes(q)) - Number(a.label.toLowerCase().includes(q)) || b.K.r - a.K.r);
    search = new Set(hits);
    if (!sel && hits.length && hits.length <= 40) frameNodes(hits);
    relight();
    return hits.map((n) => n.id);
  }
  // turn the camera to a handful of matches, so they're in view
  function frameNodes(list: N[]) {
    if (preSearch == null) preSearch = tgt.zoom;
    const c = [0, 0, 0];
    for (const n of list) {
      c[0] += n.x / list.length;
      c[1] += n.y / list.length;
      c[2] += n.z / list.length;
    }
    const ds = list.map((n) => Math.hypot(n.x - c[0], n.y - c[1], (n.z - c[2]) * (1 - flatT))).sort((a, b) => a - b);
    const r = Math.max(30, ds[Math.floor(ds.length * 0.9)] || 0);
    tgt.tx = c[0];
    tgt.ty = c[1];
    tgt.tz = c[2];
    tgt.px = tgt.py = 0;
    const aw = W - panelW();
    const ah = phone() ? H * 0.5 : H - 120;
    tgt.zoom = clamp((Math.min(aw, ah) * 0.26) / (r * fit.t), 0.8, 4);
  }

  /* ---------- filters ---------- */
  let hiddenAreas: ReadonlySet<string> = new Set();
  let hiddenKinds: ReadonlySet<string> = new Set();
  function applyVis() {
    for (const n of nodes) n.vt = n.kind === "core" || !(hiddenAreas.has(n.area) || hiddenKinds.has(n.kind)) ? 1 : 0;
    if (sel && sel.vt === 0) select(null);
    if (search) search = new Set([...search].filter((n) => n.vt > 0));
    actDirty = true;
    alpha = Math.max(alpha, 0.3);
    later(refit, 900);
  }

  /* ---------- pointer, wheel ---------- */
  interface Drag {
    type: "node" | "pan" | "orbit" | "pinch";
    node?: N | null;
    x0: number;
    y0: number;
    lx: number;
    ly: number;
    lt: number;
    moved: boolean;
    d0?: number;
    z0?: number;
    m0?: { x: number; y: number };
  }
  let drag: Drag | null = null;
  const pts = new Map<number, { x: number; y: number }>();
  const ptDist = () => {
    const [a, b] = [...pts.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const ptMid = () => {
    const [a, b] = [...pts.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  function zoomTo(z: number, at: { x: number; y: number }) {
    const zz = clamp(z, 0.3, 10);
    const f = zz / tgt.zoom;
    const cx = view.cx;
    const cy = view.cy;
    tgt.px = at.x - cx - (at.x - cx - tgt.px) * f;
    tgt.py = at.y - cy - (at.y - cy - tgt.py) * f;
    tgt.zoom = zz;
  }
  function moveNodeTo(n: N, mx: number, my: number) {
    const sc = fit.s * cam.zoom * grow;
    const s = n.pz * sc;
    const x1 = (mx - view.cx - cam.px) / s;
    const y2 = (my - view.cy - cam.py) / s;
    const z2 = n.rz;
    const y = y2 * cpt + z2 * spt;
    const z1 = -y2 * spt + z2 * cpt;
    const x = x1 * cyw + z1 * syw;
    const z = -x1 * syw + z1 * cyw;
    n.x = x + cam.tx;
    n.y = y + cam.ty;
    if (flatE < 0.98) n.z = z / (1 - flatE) + cam.tz;
    n.vx = n.vy = n.vz = 0;
  }
  function setHover(n: N | null) {
    if (n === hov) return;
    hov = n;
    cv.classList.toggle("br-hot", !!n);
    if (!sel && !search) relight();
  }
  const touched = () => {
    idleAt = performance.now();
    cb.onTouch?.();
  };
  const onDown = (e: PointerEvent) => {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    touched();
    if (pts.size === 2) {
      drag = { type: "pinch", d0: ptDist(), z0: tgt.zoom, m0: ptMid(), x0: 0, y0: 0, lx: 0, ly: 0, lt: 0, moved: true };
      return;
    }
    const n = pick(e.offsetX, e.offsetY);
    const pan = mode === "map" || e.button === 2 || e.shiftKey;
    drag = { type: n ? "node" : pan ? "pan" : "orbit", node: n, x0: e.offsetX, y0: e.offsetY, lx: e.offsetX, ly: e.offsetY, lt: performance.now(), moved: false };
    vyaw = vpitch = 0;
  };
  const onMove = (e: PointerEvent) => {
    const p = pts.get(e.pointerId);
    if (p) {
      p.x = e.offsetX;
      p.y = e.offsetY;
    }
    if (!drag) {
      if (e.pointerType === "mouse") setHover(pick(e.offsetX, e.offsetY));
      return;
    }
    if (drag.type === "pinch") {
      if (pts.size < 2) return;
      const m = ptMid();
      zoomTo((drag.z0! * ptDist()) / drag.d0!, m);
      tgt.px += m.x - drag.m0!.x;
      tgt.py += m.y - drag.m0!.y;
      drag.m0 = m;
      return;
    }
    const now = performance.now();
    const dx = e.offsetX - drag.lx;
    const dy = e.offsetY - drag.ly;
    const dt = Math.max(8, now - drag.lt);
    if (!drag.moved && Math.hypot(e.offsetX - drag.x0, e.offsetY - drag.y0) > 4) {
      drag.moved = true;
      cv.classList.add("br-grab");
      if (drag.type === "node" && drag.node) {
        drag.node.fixed = true;
        alphaTarget = 0.2;
        alpha = Math.max(alpha, 0.2);
      }
    }
    if (drag.moved) {
      if (drag.type === "node" && drag.node) moveNodeTo(drag.node, e.offsetX, e.offsetY);
      else if (drag.type === "orbit") {
        tgt.yaw += dx * 0.0065;
        tgt.pitch += dy * 0.0065;
        vyaw = ((dx * 0.0065) / dt) * 1000 * 0.6;
        vpitch = ((dy * 0.0065) / dt) * 1000 * 0.6;
      } else {
        tgt.px += dx;
        tgt.py += dy;
        cam.px += dx;
        cam.py += dy;
      }
    }
    drag.lx = e.offsetX;
    drag.ly = e.offsetY;
    drag.lt = now;
  };
  function endDrag(e: PointerEvent, cancel: boolean) {
    pts.delete(e.pointerId);
    if (!drag) return;
    if (drag.type === "pinch") {
      if (!pts.size) drag = null;
      return;
    }
    if (!drag.moved && !cancel) {
      if (drag.node) select(drag.node);
      else if (sel) select(null);
    }
    if (drag.type === "node" && drag.node) {
      drag.node.fixed = false;
      alphaTarget = 0;
    }
    if (drag.type === "orbit" && performance.now() - drag.lt > 90) vyaw = vpitch = 0;
    drag = null;
    cv.classList.remove("br-grab");
    idleAt = performance.now();
  }
  const onUp = (e: PointerEvent) => endDrag(e, false);
  const onCancel = (e: PointerEvent) => endDrag(e, true);
  const onLeave = () => {
    if (!drag) setHover(null);
  };
  const onMenu = (e: Event) => e.preventDefault();
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    zoomTo(tgt.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0017)), { x: e.offsetX, y: e.offsetY });
    touched();
  };
  const onDbl = (e: MouseEvent) => {
    if (!pick(e.offsetX, e.offsetY)) resetView();
  };
  cv.addEventListener("pointerdown", onDown);
  cv.addEventListener("pointermove", onMove);
  cv.addEventListener("pointerup", onUp);
  cv.addEventListener("pointercancel", onCancel);
  cv.addEventListener("pointerleave", onLeave);
  cv.addEventListener("contextmenu", onMenu);
  cv.addEventListener("wheel", onWheel, { passive: false });
  cv.addEventListener("dblclick", onDbl);
  function resetView() {
    select(null);
    tgt.zoom = 1;
    tgt.px = tgt.py = 0;
    tgt.tx = tgt.ty = tgt.tz = 0;
    refit();
  }

  /* ---------- views ---------- */
  function setMode(m: BrainMode) {
    if (m === mode) return;
    mode = m;
    flatT = m === "map" ? 1 : 0;
    if (m === "map") {
      // keep each dot's depth, so going back to Brain puts it back where it was
      if (flatE < 0.5) for (const n of nodes) n.z3 = n.z;
      tgt.yaw = Math.round(cam.yaw / (Math.PI * 2)) * Math.PI * 2;
      tgt.pitch = 0;
      vyaw = vpitch = 0;
    } else {
      for (const n of nodes) if (n.z3 != null) n.z = n.z3;
      tgt.pitch = -0.24;
    }
    // Flat, the clouds need room and time to settle round their new homes on the ring.
    alpha = Math.max(alpha, m === "map" ? 0.8 : 0.5);
    refit();
    later(refit, 1400);
  }

  /* ---------- loop ---------- */
  let slow = 0;
  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const raw = now - lastT;
    lastT = now;
    const dt = Math.min(0.05, Math.max(0.001, raw / 1000));
    if (!reduce) {
      const u = Math.min(1, (now - t0) / 2000);
      grow = 0.05 + 0.95 * (1 - Math.pow(1 - u, 3));
      fadeIn = clamp((now - t0 - 200) / 1500, 0, 1);
    }
    const kv = 1 - Math.exp(-dt * 6);
    const kl = 1 - Math.exp(-dt * 9);
    let crossed = false;
    for (const n of nodes) {
      const was = n.vis > 0.05;
      n.vis += (n.vt - n.vis) * kv;
      if (Math.abs(n.vt - n.vis) < 0.003) n.vis = n.vt;
      if (was !== n.vis > 0.05) crossed = true;
      n.light += (n.lt - n.light) * kl;
    }
    if (crossed) actDirty = true;
    flatE += (flatT - flatE) * (1 - Math.exp(-dt * 2.4));
    if (Math.abs(flatT - flatE) < 0.001) flatE = flatT;
    if (alpha > 0.004 || alphaTarget > 0 || flatE !== flatT || (drag && drag.type === "node")) tick();
    camStep(dt, now);
    project(now);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = TH.bg;
    ctx.fillRect(0, 0, W, H);
    drawParticles();
    drawLinks();
    updatePulses(now);
    drawPulses(now);
    drawNodes();
    drawLabels();
    // if this machine struggles, thin the dust instead of dropping frames
    if (raw > 28 && raw < 120 && document.visibilityState === "visible") {
      if (++slow > 90 && P && P.M > 1500) {
        thinParticles();
        slow = 0;
      }
    } else if (raw <= 28) slow = Math.max(0, slow - 1);
  }
  function resize() {
    W = Math.max(1, cv.clientWidth);
    H = Math.max(1, cv.clientHeight);
    DPR = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    if (!view.cx) {
      view.cx = W / 2;
      view.cy = H / 2;
    }
    if (ready) refit();
  }
  const ro = new ResizeObserver(() => {
    if (running) resize();
  });
  ro.observe(cv);

  function init() {
    for (const d of graph.nodes) makeNode(d);
    for (const [a, b, rel] of graph.links) makeLink(a, b, rel);
    for (const n of nodes) sizeNode(n);
    for (const n of nodes) {
      if (n.kind === "area" || n.kind === "core") continue;
      const h = byId.get(n.area);
      n.hub = h && (h.kind === "area" || h.kind === "core") ? h : null;
    }
    for (const l of links) tuneLink(l);
    hubLinks = links.filter((l) => l.rel === "in" && (l.s.K.hub || l.t.K.hub));
    applyLens();
    seed();
    resize();
    for (let i = 0; i < (reduce ? 300 : 150); i++) tick();
    addParticles(nodes);
    refit();
    fit.s = fit.t;
    view.cx = W / 2;
    view.cy = phone() ? H * 0.55 : H / 2 - 10;
    t0 = performance.now();
    idleAt = t0;
    if (reduce) {
      grow = 1;
      fadeIn = 1;
    }
    ready = true;
  }

  return {
    start() {
      if (running || destroyed) return;
      running = true;
      if (!ready) init();
      else resize();
      lastT = performance.now();
      raf = requestAnimationFrame(frame);
      if (pendingFocus) {
        const id = pendingFocus;
        pendingFocus = null;
        this.focus(id);
      }
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    destroy() {
      destroyed = true;
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      for (const t of timers) clearTimeout(t);
      timers.clear();
      if (refitT) clearTimeout(refitT);
      cv.removeEventListener("pointerdown", onDown);
      cv.removeEventListener("pointermove", onMove);
      cv.removeEventListener("pointerup", onUp);
      cv.removeEventListener("pointercancel", onCancel);
      cv.removeEventListener("pointerleave", onLeave);
      cv.removeEventListener("contextmenu", onMenu);
      cv.removeEventListener("wheel", onWheel);
      cv.removeEventListener("dblclick", onDbl);
    },
    select(id) {
      if (!ready) return;
      const n = id ? byId.get(id) ?? null : null;
      select(n && n.vt > 0 ? n : null);
    },
    focus(id) {
      if (!ready || !running) {
        pendingFocus = id;
        return;
      }
      // Let the picture grow in first, then fly to it.
      const go = () => {
        const n = byId.get(id);
        if (n && n.vt > 0) select(n);
      };
      const wait = reduce ? 0 : 1600 - (performance.now() - t0);
      if (wait > 0) later(go, wait);
      else go();
    },
    setSearch(q) {
      return ready ? setSearch(q) : [];
    },
    setMode(m) {
      if (ready) setMode(m);
      else mode = m;
    },
    setLens(l) {
      lens = l;
      if (ready) applyLens();
    },
    setDepth(d) {
      depth = d;
      if (ready && sel) {
        focus = hood(sel, depth);
        tgt.zoom = focusZoom(sel);
        relight();
      }
    },
    setHidden(areas, kinds) {
      hiddenAreas = areas;
      hiddenKinds = kinds;
      if (ready) applyVis();
    },
    retheme() {
      TH = readTheme();
      spriteCache.clear();
      wcache.clear();
      if (ready) applyLens();
    },
    resetView,
    where(id) {
      const n = byId.get(id);
      return n ? { sx: n.sx, sy: n.sy, vis: n.vis } : null;
    },
    layout() {
      return nodes
        .filter((n) => n.kind === "area" || n.kind === "core")
        .map((hub) => {
          const mine = nodes.filter((n) => n.area === hub.area && n !== hub);
          const c = [0, 0, 0];
          for (const n of mine) {
            c[0] += n.x / Math.max(1, mine.length);
            c[1] += n.y / Math.max(1, mine.length);
            c[2] += n.z / Math.max(1, mine.length);
          }
          const spread = mine.reduce((s, n) => s + Math.hypot(n.x - c[0], n.y - c[1], n.z - c[2]), 0) / Math.max(1, mine.length);
          const r = (v: number) => Math.round(v);
          return { area: hub.label, x: r(hub.x), y: r(hub.y), z: r(hub.z), home: mode === "map" ? hub.h2 : hub.h3, off: r(Math.hypot(c[0] - hub.x, c[1] - hub.y, c[2] - hub.z)), spread: r(spread) };
        });
    },
  };
}
