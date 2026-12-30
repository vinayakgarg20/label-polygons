import type { LabelPolygons } from "./types.js";

/** Collects open rings in any order, then lays them out polygon by polygon. */
export class RingBuilder {
  private xy = new Int32Array(1 << 14);
  private size = 0;
  private readonly labels: number[] = [];
  private readonly ringEnds: number[] = [];
  private readonly ringPolygon: number[] = [];
  private readonly ringIsOuter: boolean[] = [];

  addPolygon(label: number): number {
    return this.labels.push(label) - 1;
  }

  push(x: number, y: number): void {
    if (this.size + 2 > this.xy.length) {
      const grown = new Int32Array(this.xy.length * 2);
      grown.set(this.xy);
      this.xy = grown;
    }
    this.xy[this.size++] = x;
    this.xy[this.size++] = y;
  }

  /** Ends the ring made of the vertices pushed since the last ring ended. */
  endRing(polygon: number, isOuter: boolean): void {
    this.ringEnds.push(this.size);
    this.ringPolygon.push(polygon);
    this.ringIsOuter.push(isOuter);
  }

  /** Removes and returns the vertices pushed since the last ring ended. */
  takeOpenRing(): number[] {
    const start = this.ringEnds.length ? this.ringEnds[this.ringEnds.length - 1] : 0;
    const ring = Array.from(this.xy.subarray(start, this.size));
    this.size = start;
    return ring;
  }

  addRing(polygon: number, ring: ArrayLike<number>, isOuter: boolean): void {
    for (let i = 0; i < ring.length; i += 2) this.push(ring[i], ring[i + 1]);
    this.endRing(polygon, isOuter);
  }

  finish(): LabelPolygons {
    const { labels, ringEnds, ringPolygon, ringIsOuter, xy } = this;
    const nRings = ringEnds.length;
    const polygonOffsets = new Uint32Array(labels.length + 1);
    for (let r = 0; r < nRings; r++) polygonOffsets[ringPolygon[r] + 1]++;
    for (let p = 0; p < labels.length; p++) polygonOffsets[p + 1] += polygonOffsets[p];

    // Outer ring first, then holes in the order they were found.
    const nextHole = new Uint32Array(labels.length);
    const order = new Uint32Array(nRings);
    for (let r = 0; r < nRings; r++) {
      const p = ringPolygon[r];
      order[polygonOffsets[p] + (ringIsOuter[r] ? 0 : ++nextHole[p])] = r;
    }

    const ringOffsets = new Uint32Array(nRings + 1);
    const positions = new Int32Array(this.size + nRings * 2);
    let out = 0;
    for (let i = 0; i < nRings; i++) {
      const start = order[i] === 0 ? 0 : ringEnds[order[i] - 1];
      const end = ringEnds[order[i]];
      for (let k = start; k < end; k++) positions[out++] = xy[k];
      positions[out++] = xy[start];
      positions[out++] = xy[start + 1];
      ringOffsets[i + 1] = out / 2;
    }
    return { labels: Uint32Array.from(labels), polygonOffsets, ringOffsets, positions };
  }
}

/** Twice the signed area of an open ring. Positive for outer rings, negative for holes. */
export function signedArea2(ring: ArrayLike<number>): number {
  let sum = 0;
  let px = ring[ring.length - 2];
  let py = ring[ring.length - 1];
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i];
    const y = ring[i + 1];
    sum += px * y - x * py;
    px = x;
    py = y;
  }
  return sum;
}

/**
 * Cuts a ring that touches itself at a corner into simple rings.
 *
 * Two pixels of one cell that meet only at a corner make its boundary pass
 * through that corner twice, which is not a valid polygon ring. Cutting there
 * gives an outer ring and holes that touch at a point, which is valid.
 */
export function splitAtRepeatedVertices(ring: ArrayLike<number>): number[][] {
  const rings: number[][] = [];
  const stack: number[] = [];
  const seenAt = new Map<string, number>();
  for (let i = 0; i < ring.length; i += 2) {
    const key = `${ring[i]},${ring[i + 1]}`;
    const at = seenAt.get(key);
    if (at === undefined) {
      seenAt.set(key, stack.length);
      stack.push(ring[i], ring[i + 1]);
      continue;
    }
    const loop = stack.splice(at);
    rings.push(loop);
    for (let k = 0; k < loop.length; k += 2) seenAt.delete(`${loop[k]},${loop[k + 1]}`);
    seenAt.set(key, stack.length);
    stack.push(ring[i], ring[i + 1]);
  }
  rings.push(stack);
  return rings;
}
