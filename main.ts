// Sleepy Owl Barista — a fully procedural 1024x1024 illustration.
// No image assets: every shape below is rasterised by this file at 3x
// supersampling, box-downscaled, and written out as a PNG using only
// Node's built-in zlib. Run with no arguments it writes /output/entry.png;
// an optional first argument overrides the destination (handy for previews).

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

type RGB = [number, number, number];
type Pt = [number, number];

const OUT = 1024; // final edge length
const SS = 3; // supersampling factor for smooth edges
const W = OUT * SS;
const H = OUT * SS;

const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
];

// ---- palette: warm morning café, teal apron for contrast ----
const C = {
  ink: hex("#4a2c1a"), // soft outline brown
  cream: hex("#fff4e0"),
  faceCream: hex("#f7e3c2"),
  feather: hex("#96603a"),
  featherDark: hex("#74452a"),
  featherDeep: hex("#5d3720"),
  belly: hex("#e8c491"),
  amber: hex("#e79a2e"),
  apron: hex("#2e7d76"),
  apronDark: hex("#22635d"),
  apronLight: hex("#4b9a92"),
  mug: hex("#c75b39"),
  mugDark: hex("#a8482a"),
  coffee: hex("#6b3a20"),
  coffeeLight: hex("#8a512c"),
  milk: hex("#fff8ec"),
  blush: hex("#f0a08a"),
  wood: hex("#a9743f"),
  woodDark: hex("#8a5a30"),
  leaf: hex("#5d8a52"),
};

// ---- tiny rasteriser -------------------------------------------------------
// Shapes are described in final-image coordinates (0..1024) and scaled up
// internally. Each primitive scans only its own bounding box.

class Painter {
  buf = new Uint8Array(W * H * 3);
  private clipFn: ((x: number, y: number) => boolean) | null = null;

  private put(px: number, py: number, col: RGB, a: number): void {
    if (px < 0 || py < 0 || px >= W || py >= H) return;
    const i = (py * W + px) * 3;
    if (a >= 1) {
      this.buf[i] = col[0];
      this.buf[i + 1] = col[1];
      this.buf[i + 2] = col[2];
    } else {
      this.buf[i] += (col[0] - this.buf[i]) * a;
      this.buf[i + 1] += (col[1] - this.buf[i + 1]) * a;
      this.buf[i + 2] += (col[2] - this.buf[i + 2]) * a;
    }
  }

  // Fill every pixel in a box (image coords) that passes `inside`.
  private scan(
    x0: number, y0: number, x1: number, y1: number,
    col: RGB, a: number,
    inside: (x: number, y: number) => boolean,
  ): void {
    const px0 = Math.max(0, Math.floor(x0 * SS));
    const py0 = Math.max(0, Math.floor(y0 * SS));
    const px1 = Math.min(W - 1, Math.ceil(x1 * SS));
    const py1 = Math.min(H - 1, Math.ceil(y1 * SS));
    for (let py = py0; py <= py1; py++) {
      const y = (py + 0.5) / SS;
      for (let px = px0; px <= px1; px++) {
        const x = (px + 0.5) / SS;
        if (this.clipFn && !this.clipFn(x, y)) continue;
        if (inside(x, y)) this.put(px, py, col, a);
      }
    }
  }

  withClip(test: (x: number, y: number) => boolean, draw: () => void): void {
    const prev = this.clipFn;
    this.clipFn = prev ? (x, y) => prev(x, y) && test(x, y) : test;
    draw();
    this.clipFn = prev;
  }

  // Fill one horizontal span (image coords) on supersampled row `py`.
  private span(py: number, xa: number, xb: number, col: RGB, a: number): void {
    if (py < 0 || py >= H) return;
    const px0 = Math.max(0, Math.ceil(xa * SS - 0.5));
    const px1 = Math.min(W - 1, Math.floor(xb * SS - 0.5));
    const y = (py + 0.5) / SS;
    for (let px = px0; px <= px1; px++) {
      if (this.clipFn && !this.clipFn((px + 0.5) / SS, y)) continue;
      const i = (py * W + px) * 3;
      if (a >= 1) {
        this.buf[i] = col[0];
        this.buf[i + 1] = col[1];
        this.buf[i + 2] = col[2];
      } else {
        this.buf[i] += (col[0] - this.buf[i]) * a;
        this.buf[i + 1] += (col[1] - this.buf[i + 1]) * a;
        this.buf[i + 2] += (col[2] - this.buf[i + 2]) * a;
      }
    }
  }

  // Vertical two-stop gradient over the whole canvas.
  backdrop(top: RGB, bottom: RGB): void {
    const row = new Uint8Array(W * 3);
    for (let py = 0; py < H; py++) {
      const t = py / (H - 1);
      const r = top[0] + (bottom[0] - top[0]) * t;
      const g = top[1] + (bottom[1] - top[1]) * t;
      const b = top[2] + (bottom[2] - top[2]) * t;
      for (let px = 0; px < W; px++) {
        row[px * 3] = r;
        row[px * 3 + 1] = g;
        row[px * 3 + 2] = b;
      }
      this.buf.set(row, py * W * 3);
    }
  }

  // Row-span ellipse: solve the rotated quadratic per row instead of
  // testing every pixel in the bounding square.
  ellipse(cx: number, cy: number, rx: number, ry: number, col: RGB, a = 1, rot = 0): void {
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const extY = Math.sqrt((rx * sin) ** 2 + (ry * cos) ** 2) + 1;
    const qa = (cos / rx) ** 2 + (sin / ry) ** 2;
    const py0 = Math.max(0, Math.floor((cy - extY) * SS));
    const py1 = Math.min(H - 1, Math.ceil((cy + extY) * SS));
    for (let py = py0; py <= py1; py++) {
      const dy = (py + 0.5) / SS - cy;
      const qb = 2 * dy * sin * cos * (1 / (rx * rx) - 1 / (ry * ry));
      const qc = dy * dy * ((sin / rx) ** 2 + (cos / ry) ** 2) - 1;
      const disc = qb * qb - 4 * qa * qc;
      if (disc < 0) continue;
      const root = Math.sqrt(disc);
      this.span(py, cx + (-qb - root) / (2 * qa), cx + (-qb + root) / (2 * qa), col, a);
    }
  }

  // Elliptical ring; optional angle window (radians, image space) for arcs.
  ring(
    cx: number, cy: number, rx: number, ry: number, width: number,
    col: RGB, a = 1, rot = 0, from = -Math.PI, to = Math.PI,
  ): void {
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const extX = Math.sqrt((rx * cos) ** 2 + (ry * sin) ** 2) + width;
    const extY = Math.sqrt((rx * sin) ** 2 + (ry * cos) ** 2) + width;
    this.scan(cx - extX, cy - extY, cx + extX, cy + extY, col, a, (x, y) => {
      const dx = x - cx, dy = y - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      const d = Math.sqrt(u * u + v * v);
      if (Math.abs(d - 1) * Math.min(rx, ry) > width / 2) return false;
      const ang = Math.atan2(v, u);
      return ang >= from && ang <= to;
    });
  }

  // Scanline polygon: intersect each row with the edges, fill between pairs.
  poly(points: Pt[], col: RGB, a = 1): void {
    let y0 = Infinity, y1 = -Infinity;
    for (const [, y] of points) {
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const py0 = Math.max(0, Math.floor(y0 * SS));
    const py1 = Math.min(H - 1, Math.ceil(y1 * SS));
    const hits: number[] = [];
    for (let py = py0; py <= py1; py++) {
      const y = (py + 0.5) / SS;
      hits.length = 0;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if (yi > y !== yj > y) hits.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
      }
      hits.sort((m, n) => m - n);
      for (let k = 0; k + 1 < hits.length; k += 2) {
        this.span(py, hits[k], hits[k + 1], col, a);
      }
    }
  }

  roundedRect(x: number, y: number, w: number, h: number, r: number, col: RGB, a = 1): void {
    const cy = y + h / 2;
    const py0 = Math.max(0, Math.floor(y * SS));
    const py1 = Math.min(H - 1, Math.ceil((y + h) * SS));
    for (let py = py0; py <= py1; py++) {
      const dy = Math.abs((py + 0.5) / SS - cy) - (h / 2 - r);
      const half = dy <= 0 ? w / 2 : w / 2 - r + Math.sqrt(Math.max(0, r * r - dy * dy));
      this.span(py, x + w / 2 - half, x + w / 2 + half, col, a);
    }
  }

  rect(x: number, y: number, w: number, h: number, col: RGB, a = 1): void {
    const py0 = Math.max(0, Math.floor(y * SS));
    const py1 = Math.min(H - 1, Math.ceil((y + h) * SS));
    for (let py = py0; py <= py1; py++) this.span(py, x, x + w, col, a);
  }

  // Polyline with round joins; width may taper along its length. Each
  // segment scans only its own small bounding box.
  stroke(points: Pt[], width: number, col: RGB, a = 1, taper?: (t: number) => number): void {
    if (points.length < 2) return;
    const segLen: number[] = [];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const d = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      segLen.push(d);
      total += d;
    }
    let travelled = 0;
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy || 1;
      const pad = width / 2 + 2;
      const before = travelled;
      this.scan(
        Math.min(ax, bx) - pad, Math.min(ay, by) - pad,
        Math.max(ax, bx) + pad, Math.max(ay, by) + pad,
        col, a,
        (x, y) => {
          let t = ((x - ax) * dx + (y - ay) * dy) / len2;
          t = Math.max(0, Math.min(1, t));
          const wHere = taper ? width * taper((before + segLen[i - 1] * t) / total) : width;
          return Math.hypot(x - (ax + dx * t), y - (ay + dy * t)) <= wHere / 2;
        },
      );
      travelled += segLen[i - 1];
    }
  }
}

// Cubic Bézier sampled into a polyline.
function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, steps = 40): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

// A heart from the classic parametric curve. `squash` flattens it onto the
// coffee surface, `rot` tips it crooked, and the right lobe is inflated a
// touch so it looks hand-poured rather than stamped.
function heartPoints(cx: number, cy: number, size: number, rot: number, squash: number): Pt[] {
  const pts: Pt[] = [];
  const cos = Math.cos(rot), sin = Math.sin(rot);
  for (let i = 0; i < 90; i++) {
    const t = (i / 90) * Math.PI * 2;
    let x = 16 * Math.pow(Math.sin(t), 3);
    let y =
      13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    if (x > 0) x *= 1.18; // one lobe poured a little too generously
    x *= size / 34;
    y = (-y * size) / 34; // curve is y-up; image is y-down
    if (y > size * 0.18) x += (y - size * 0.18) * 0.22; // bent, drifting tip
    pts.push([cx + x * cos - y * squash * sin, cy + x * sin + y * squash * cos]);
  }
  return pts;
}

// Deterministic speckle so every run paints the identical picture.
function speckles(seed: number, n: number): Array<[number, number, number]> {
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return Array.from({ length: n }, () => [rnd(), rnd(), rnd()]);
}

// ---- PNG writing (own encoder, zlib only for the IDAT stream) -------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([len, body, tail]);
}

function encodePng(p: Painter): Buffer {
  // Box-downscale the supersampled buffer to the final size.
  const raw = Buffer.alloc(OUT * (OUT * 3 + 1));
  for (let y = 0; y < OUT; y++) {
    const rowStart = y * (OUT * 3 + 1);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < OUT; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const i = ((y * SS + dy) * W + x * SS + dx) * 3;
          r += p.buf[i];
          g += p.buf[i + 1];
          b += p.buf[i + 2];
        }
      }
      const o = rowStart + 1 + x * 3;
      raw[o] = Math.round(r / (SS * SS));
      raw[o + 1] = Math.round(g / (SS * SS));
      raw[o + 2] = Math.round(b / (SS * SS));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(OUT, 0);
  ihdr.writeUInt32BE(OUT, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- the scene -------------------------------------------------------------
// Big simple shapes only: the owl and the mug own the frame, the crooked
// latte heart is the payoff, and everything else is quiet café dressing so
// the joke still reads at thumbnail size.

function archPoints(x: number, y: number, w: number, h: number): Pt[] {
  const r = w / 2;
  const pts: Pt[] = [[x, y + h], [x, y + r]];
  for (let i = 1; i < 40; i++) {
    const a = Math.PI - (i / 40) * Math.PI;
    pts.push([x + r + Math.cos(a) * r, y + r - Math.sin(a) * r]);
  }
  pts.push([x + w, y + r], [x + w, y + h]);
  return pts;
}

function paint(p: Painter): void {
  p.backdrop(hex("#f3c98f"), hex("#ffedd2"));

  // Arched café window with early sun behind the owl.
  p.poly(archPoints(134, 62, 756, 806), C.woodDark);
  p.poly(archPoints(146, 74, 732, 794), hex("#ffe9bd"));
  p.withClip(
    (x, y) => x > 146 && x < 878 && y > 74 && y < 868,
    () => {
      p.ellipse(742, 232, 92, 92, hex("#ffd873"), 0.95);
      p.ellipse(742, 232, 128, 128, hex("#ffd873"), 0.28);
      for (const a of [0.4, 1.1, 1.9, 2.7, 3.5, 4.3, 5.2]) {
        p.stroke(
          [
            [742 + Math.cos(a) * 112, 232 + Math.sin(a) * 112],
            [742 + Math.cos(a) * 152, 232 + Math.sin(a) * 152],
          ],
          13, hex("#f5bd55"), 0.55,
        );
      }
    },
  );
  p.stroke([[512, 92], [512, 862]], 10, C.wood, 0.3);
  p.stroke([[158, 452], [866, 452]], 10, C.wood, 0.22);

  // Two small hanging lamps frame the top corners.
  for (const [lx, shade] of [[104, C.apron], [920, C.mug]] as Array<[number, RGB]>) {
    p.ellipse(lx, 168, 74, 74, hex("#ffdf9e"), 0.4);
    p.stroke([[lx, 0], [lx, 104]], 7, C.ink, 0.8);
    p.poly([[lx - 58, 168], [lx + 58, 168], [lx + 30, 104], [lx - 30, 104]], shade);
    p.ellipse(lx, 176, 17, 17, hex("#fff3c4"));
  }

  // --- the owl -------------------------------------------------------------
  // Messy ear tufts first, sticking up at tired angles.
  const tuftL: Pt[] = [[268, 268], [196, 128], [272, 196], [258, 92], [330, 188], [344, 238]];
  const tuftR: Pt[] = [[452, 232], [512, 150], [528, 226], [604, 132], [566, 252], [516, 272]];
  for (const tuft of [tuftL, tuftR]) {
    p.poly(tuft, C.featherDark);
    p.stroke([...tuft, tuft[0]], 9, C.ink, 0.75);
  }

  // Body: one big egg, leaning very slightly toward the mug.
  p.ellipse(392, 568, 272, 345, C.ink, 1, -0.04);
  p.ellipse(392, 568, 262, 335, C.feather, 1, -0.04);
  p.withClip(
    (x, y) => ((x - 392) / 262) ** 2 + ((y - 568) / 335) ** 2 <= 1,
    () => {
      p.ellipse(528, 620, 185, 310, C.featherDark, 0.42, -0.1); // shaded side
      p.ellipse(258, 470, 120, 240, hex("#b57e4e"), 0.5, 0.15); // lit side
      for (const [u, v, w] of speckles(97, 90)) {
        const x = 150 + u * 490;
        const y = 270 + v * 580;
        if (y < 520 && x > 210 && x < 580) continue; // keep the face clean
        p.ellipse(x, y, 4 + w * 5, 3 + w * 4, C.featherDeep, 0.3, w * 3);
      }
    },
  );
  p.ellipse(392, 700, 188, 238, C.belly); // chest, mostly under the apron

  // Left wing resting against the body, scalloped feather rows.
  p.ellipse(176, 648, 86, 222, C.ink, 1, 0.26);
  p.ellipse(178, 648, 77, 213, C.featherDark, 1, 0.26);
  for (let row = 0; row < 4; row++) {
    p.ring(178, 540 + row * 72, 52, 40, 7, C.featherDeep, 0.5, 0.26, 0.15 * Math.PI, 0.85 * Math.PI);
  }

  // Face disc.
  p.ellipse(392, 374, 214, 194, C.ink);
  p.ellipse(392, 374, 205, 185, C.faceCream);
  p.ellipse(316, 352, 108, 122, hex("#fbeed3"));
  p.ellipse(468, 352, 108, 122, hex("#fbeed3"));
  // Two stray head feathers curling the wrong way — bed-head, café edition.
  p.stroke(bez([356, 204], [348, 150], [376, 128], [408, 140]), 17, C.featherDark, 1, (t) => 1 - t * 0.6);
  p.stroke(bez([428, 200], [452, 152], [486, 146], [506, 170]), 15, C.featherDark, 1, (t) => 1 - t * 0.6);

  // Eyes, both glancing down at the mug. The right one is losing the fight:
  // its lid has slid two-thirds shut, pupil just peeking underneath.
  const eye = (cx: number, cy: number, lidDrop: number) => {
    p.ellipse(cx, cy, 60, 62, C.ink);
    p.ellipse(cx, cy, 54, 56, hex("#fffaf0"));
    p.ellipse(cx + 11, cy + 13, 37, 37, C.amber);
    p.ellipse(cx + 13, cy + 15, 19, 19, C.ink);
    p.ellipse(cx + 5, cy + 6, 7, 7, hex("#ffffff"));
    // lidDrop is where the lid's lower edge lands, relative to eye centre.
    p.withClip(
      (x, y) => ((x - cx) / 54) ** 2 + ((y - cy) / 56) ** 2 <= 1,
      () => p.ellipse(cx, cy + lidDrop - 58, 68, 58, C.feather),
    );
    p.ring(cx, cy + lidDrop - 58, 68, 58, 9, C.ink, 0.9, 0, 0.12 * Math.PI, 0.88 * Math.PI);
  };
  eye(316, 360, -26); // open, lid just heavy
  eye(468, 368, 20); // half-mast: the sleepy tell, pupil peeking under

  // Droopy brow feathers.
  p.stroke(bez([252, 288], [300, 264], [344, 264], [378, 284]), 14, C.featherDeep, 0.9);
  p.stroke(bez([410, 280], [458, 268], [500, 278], [532, 300]), 14, C.featherDeep, 0.9);

  // Tiny beak, slightly agape mid-yawn.
  p.poly([[392, 462], [360, 424], [424, 424]], hex("#e8862e"));
  p.stroke([[392, 462], [360, 424], [424, 424], [392, 462]], 7, C.ink, 0.8);
  p.ellipse(392, 438, 13, 8, hex("#9c4a1e"));

  p.ellipse(258, 452, 44, 25, C.blush, 0.55, -0.15);
  p.ellipse(526, 456, 44, 25, C.blush, 0.55, 0.15);

  // Drifting Z's — he is awake in body only.
  const zed = (x: number, y: number, s: number, a: number) =>
    p.stroke([[x, y], [x + s, y], [x, y + s], [x + s, y + s]], s * 0.24, C.apronDark, a);
  zed(618, 196, 56, 0.9);
  zed(688, 132, 40, 0.65);
  zed(738, 86, 27, 0.45);

  // --- apron ---------------------------------------------------------------
  p.stroke([[326, 548], [296, 508]], 15, C.apronDark); // shoulder straps
  p.stroke([[460, 548], [490, 508]], 15, C.apronDark);
  const apronBody: Pt[] = [[252, 562], [534, 562], [566, 862], [218, 862]];
  p.poly(apronBody, C.apron);
  p.withClip(
    (x, y) => y > 562 && x > 252 - (y - 562) * 0.11 && x < 534 + (y - 562) * 0.11,
    () => {
      p.ellipse(520, 730, 120, 210, C.apronDark, 0.45); // side shade
      p.rect(210, 692, 380, 36, C.apronDark); // waist band
      for (let i = 0; i < 5; i++) {
        p.stroke([[268 + i * 62, 578], [262 + i * 66, 850]], 6, C.apronLight, 0.35);
      }
    },
  );
  p.stroke([...apronBody, apronBody[0]], 8, C.ink, 0.8);
  p.roundedRect(314, 530, 158, 104, 28, C.apronLight); // bib
  p.ellipse(393, 582, 23, 31, C.cream, 1, 0.5); // coffee-bean badge
  p.stroke(bez([383, 556], [403, 582], [383, 582], [403, 608]), 7, C.apronDark);
  p.roundedRect(334, 742, 118, 92, 18, C.apronDark); // pocket
  p.roundedRect(346, 754, 94, 68, 14, C.apronLight, 0.35);
  // Waist tie bow flopping at his left side.
  p.ellipse(222, 694, 32, 19, C.apronLight, 1, -0.55);
  p.ellipse(224, 732, 30, 18, C.apronLight, 1, 0.6);
  p.ellipse(250, 712, 15, 15, C.apronDark);

  // --- counter -------------------------------------------------------------
  p.rect(0, 858, 1024, 166, C.wood);
  p.rect(0, 858, 1024, 26, C.woodDark);
  for (let i = 0; i < 6; i++) {
    p.stroke([[90 + i * 172, 892], [90 + i * 172, 1016]], 7, C.woodDark, 0.55);
  }
  p.stroke([[0, 958], [1024, 958]], 7, C.woodDark, 0.4);
  // Scattered beans on the counter, left of the mug.
  for (const [bx, by, r] of [[150, 922, 0.6], [206, 948, -0.4], [118, 966, 1.1]] as Array<[number, number, number]>) {
    p.ellipse(bx, by, 21, 29, C.coffee, 1, r);
    p.stroke(bez([bx - 8, by - 20], [bx + 10, by], [bx - 10, by], [bx + 8, by + 20]), 6, C.coffeeLight);
  }

  // --- the mug and its crooked heart ---------------------------------------
  p.ellipse(738, 950, 252, 30, C.ink, 0.22); // shadow
  p.ellipse(737, 932, 262, 44, C.ink); // saucer, mug sits on it
  p.ellipse(737, 928, 254, 40, C.cream);
  p.ring(737, 928, 208, 29, 7, C.mugDark, 0.5);
  p.ring(918, 806, 76, 98, 56, C.ink, 1, 0, -1.8, 1.8); // handle outline
  p.ring(918, 806, 76, 98, 42, C.mug, 1, 0, -1.8, 1.8);
  const mugBody: Pt[] = [[552, 692], [922, 692], [896, 924], [578, 924]];
  p.poly(mugBody, C.mug);
  p.withClip(
    (x, y) => y > 692 && x > 552 + (y - 692) * 0.11 && x < 922 - (y - 692) * 0.11,
    () => {
      p.ellipse(884, 812, 110, 150, C.mugDark, 0.55);
      p.roundedRect(596, 728, 44, 168, 22, C.cream, 0.32); // glaze highlight
    },
  );
  p.stroke([[552, 692], [578, 924], [896, 924], [922, 692]], 9, C.ink, 0.85);
  // Coffee surface, then the star of the show: a big cream heart poured
  // crooked — tipped, lopsided, tip drifting — exactly what a half-asleep
  // barista produces on his first try.
  p.ellipse(737, 692, 192, 65, C.ink);
  p.ellipse(737, 692, 184, 59, C.cream);
  p.ellipse(737, 692, 168, 51, C.coffee);
  p.ellipse(672, 678, 92, 30, C.coffeeLight, 0.55, -0.12);
  p.poly(heartPoints(746, 696, 168, 0.19, 0.66), hex("#e8b07d"), 0.85);
  p.poly(heartPoints(742, 692, 156, 0.19, 0.66), C.milk);
  p.ellipse(836, 714, 15, 8, C.milk, 0.9, 0.4); // stray milk blob
  p.ellipse(652, 716, 10, 6, C.milk, 0.8, -0.3);

  // --- pouring arm, pitcher, milk stream -----------------------------------
  const arm = bez([566, 622], [640, 600], [652, 552], [678, 524]);
  p.stroke(arm, 88, C.ink, 1, (t) => 1 - t * 0.25);
  p.stroke(arm, 76, C.featherDark, 1, (t) => 1 - t * 0.25);
  for (let i = 0; i < 3; i++) {
    p.ring(610 + i * 26, 600 - i * 30, 30, 22, 6, C.featherDeep, 0.55, -0.5, 0.1 * Math.PI, 0.9 * Math.PI);
  }

  // Cream pitcher tipped toward the mug, teal stripe to match the apron.
  p.ring(624, 522, 44, 60, 26, C.ink, 1, 0, 0.5 * Math.PI, 1.5 * Math.PI); // handle
  p.ring(624, 522, 44, 60, 16, hex("#e9e2d4"), 1, 0, 0.5 * Math.PI, 1.5 * Math.PI);
  const jug: Pt[] = [[628, 452], [764, 486], [738, 596], [652, 602]];
  p.poly(jug, hex("#f3ead9"));
  p.withClip(
    (x, y) => y > 440 && x > 620 && x < 775 && y < 610,
    () => {
      p.ellipse(742, 545, 62, 86, hex("#ddd0ba"), 0.8, 0.2);
      p.stroke([[640, 528], [736, 552]], 20, C.apron);
    },
  );
  p.poly([[758, 482], [822, 524], [748, 540]], hex("#f3ead9")); // spout
  p.stroke([...jug, jug[0]], 8, C.ink, 0.85);
  p.stroke([[758, 482], [822, 524], [748, 540]], 8, C.ink, 0.85);
  p.ellipse(696, 468, 72, 23, C.ink, 1, 0.24); // jug mouth
  p.ellipse(696, 468, 64, 18, C.milk, 1, 0.24);
  // Wing tip wrapped over the handle.
  p.ellipse(626, 528, 34, 52, C.featherDark, 1, 0.25);
  for (let i = 0; i < 3; i++) {
    p.stroke(bez([604, 496 + i * 30], [630, 490 + i * 30], [640, 506 + i * 30], [618, 518 + i * 30]), 8, C.featherDeep, 0.7);
  }

  // The wobbly milk stream landing beside the heart.
  const stream = bez([812, 528], [800, 592], [748, 626], [700, 664]);
  p.stroke(stream, 20, C.ink, 0.22, (t) => 1 - t * 0.4);
  p.stroke(stream, 13, C.milk, 1, (t) => 1 - t * 0.45);
  p.ring(700, 670, 28, 9, 6, C.milk, 0.85);
  for (const [dx, dy, r] of [[674, 656, 6], [726, 652, 5], [712, 680, 4]] as Array<[number, number, number]>) {
    p.ellipse(dx, dy, r, r, C.milk);
  }

  // Steam curls and two tiny sparkles of first-latte pride.
  for (const [sx, flip] of [[886, -1]] as Array<[number, number]>) {
    const curl = bez([sx, 636], [sx - 34 * flip, 584], [sx + 34 * flip, 548], [sx - 8 * flip, 486]);
    p.stroke(curl, 24, C.ink, 0.1, (t) => 1 - t * 0.55);
    p.stroke(curl, 16, C.cream, 0.8, (t) => 1 - t * 0.55);
  }
  for (const [sx, sy, s] of [[512, 640, 26], [962, 612, 20]] as Array<[number, number, number]>) {
    p.poly(
      [[sx, sy - s], [sx + s * 0.28, sy - s * 0.28], [sx + s, sy], [sx + s * 0.28, sy + s * 0.28],
       [sx, sy + s], [sx - s * 0.28, sy + s * 0.28], [sx - s, sy], [sx - s * 0.28, sy - s * 0.28]],
      C.amber, 0.9,
    );
  }
}

function main(): void {
  const painter = new Painter();
  paint(painter);
  const png = encodePng(painter);
  const requested = process.argv[2];
  let dest = requested ?? "/output/entry.png";
  try {
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, png);
  } catch {
    if (requested) throw new Error(`cannot write to ${requested}`);
    dest = "entry.png"; // /output unavailable (local run): fall back to cwd
    writeFileSync(dest, png);
  }
  console.log(`wrote ${dest} (${OUT}x${OUT} PNG, ${png.length} bytes)`);
}

main();
