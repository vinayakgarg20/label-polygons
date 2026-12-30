import type { LabelPolygons } from "../src/index.js";

export function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mask(rows: string[]): [Uint32Array, number, number] {
  return [Uint32Array.from(rows.join(""), (c) => (c === "." ? 0 : Number(c))), rows[0].length, rows.length];
}

export function ringsOf(p: LabelPolygons, polygon: number): number[][] {
  const rings: number[][] = [];
  for (let r = p.polygonOffsets[polygon]; r < p.polygonOffsets[polygon + 1]; r++) {
    rings.push(Array.from(p.positions.subarray(2 * p.ringOffsets[r], 2 * p.ringOffsets[r + 1])));
  }
  return rings;
}

/** Even-odd fill of every polygon, written independently of the tracer. Throws on overlaps. */
export function fill(p: LabelPolygons, width: number, height: number): Uint32Array {
  const out = new Uint32Array(width * height);
  for (let i = 0; i < p.labels.length; i++) {
    const crossings = new Map<number, number[]>();
    for (const ring of ringsOf(p, i)) {
      for (let k = 0; k + 3 < ring.length; k += 2) {
        if (ring[k] !== ring[k + 2]) continue;
        const [a, b] = [ring[k + 1], ring[k + 3]].sort((m, n) => m - n);
        for (let y = a; y < b; y++) crossings.set(y, [...(crossings.get(y) ?? []), ring[k]]);
      }
    }
    for (const [y, xs] of crossings) {
      xs.sort((m, n) => m - n);
      for (let k = 0; k < xs.length; k += 2) {
        for (let x = xs[k]; x < xs[k + 1]; x++) {
          if (out[y * width + x] !== 0) throw new Error(`pixel ${x},${y} filled twice`);
          out[y * width + x] = p.labels[i];
        }
      }
    }
  }
  return out;
}

/** Same string for the same polygons, whatever their order or ring start. */
export function canonical(p: LabelPolygons): string[] {
  const ringKey = (closed: number[]) => {
    const pts: string[] = [];
    for (let k = 0; k < closed.length - 2; k += 2) pts.push(`${closed[k]},${closed[k + 1]}`);
    const first = pts.indexOf([...pts].sort()[0]);
    return [...pts.slice(first), ...pts.slice(0, first)].join(" ");
  };
  return Array.from(p.labels, (label, i) => {
    const [outer, ...holes] = ringsOf(p, i).map(ringKey);
    return `${label}: ${outer} | ${holes.sort().join(" | ")}`;
  }).sort();
}

/** 4-connected pieces, counted by flood fill. */
export function countPieces(labels: Uint32Array, w: number, h: number): number {
  const seen = new Uint8Array(labels.length);
  let count = 0;
  for (let s = 0; s < labels.length; s++) {
    if (labels[s] === 0 || seen[s]) continue;
    count++;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && !seen[j] && labels[j] === labels[s]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
  }
  return count;
}
