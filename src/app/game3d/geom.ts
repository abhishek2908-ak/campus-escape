import { Rect } from '../game/campus-map';

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;

export function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pushes a circle out of every rectangle it overlaps. Returns true if anything was hit. */
export function pushOut(p: { x: number; y: number }, r: number, rects: readonly Rect[]): boolean {
  let hit = false;
  for (const q of rects) {
    if (p.x + r < q.x || p.x - r > q.x + q.w || p.y + r < q.y || p.y - r > q.y + q.h) continue;
    const cx = clamp(p.x, q.x, q.x + q.w);
    const cy = clamp(p.y, q.y, q.y + q.h);
    const dx = p.x - cx;
    const dy = p.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= r * r) continue;
    hit = true;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      const k = (r - d) / d;
      p.x += dx * k;
      p.y += dy * k;
    } else {
      const l = p.x - q.x;
      const rt = q.x + q.w - p.x;
      const t = p.y - q.y;
      const b = q.y + q.h - p.y;
      const m = Math.min(l, rt, t, b);
      if (m === l) p.x = q.x - r;
      else if (m === rt) p.x = q.x + q.w + r;
      else if (m === t) p.y = q.y - r;
      else p.y = q.y + q.h + r;
    }
  }
  return hit;
}

export function segHitsRect(x1: number, y1: number, x2: number, y2: number, q: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const ps = [-dx, dx, -dy, dy];
  const qs = [x1 - q.x, q.x + q.w - x1, y1 - q.y, q.y + q.h - y1];
  for (let i = 0; i < 4; i++) {
    const p = ps[i] as number;
    const qq = qs[i] as number;
    if (p === 0) {
      if (qq < 0) return false;
    } else {
      const t = qq / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

export function inside(x: number, y: number, q: Rect, pad = 0): boolean {
  return x >= q.x - pad && x <= q.x + q.w + pad && y >= q.y - pad && y <= q.y + q.h + pad;
}
