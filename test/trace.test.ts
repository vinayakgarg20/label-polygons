import { describe, expect, it } from "vitest";
import { toGeoJSON, traceLabels } from "../src/index.js";
import { countPieces, fill, mask, random, ringsOf } from "./helpers.js";

describe("traceLabels", () => {
  it("traces one pixel clockwise as a closed ring", () => {
    const p = traceLabels(...mask(["7"]));
    expect([...p.labels]).toEqual([7]);
    expect(ringsOf(p, 0)).toEqual([[1, 0, 1, 1, 0, 1, 0, 0, 1, 0]]);
  });

  it("returns nothing for empty masks", () => {
    for (const p of [traceLabels(new Uint8Array(0), 0, 0), traceLabels(new Uint8Array(6), 3, 2)]) {
      expect(p.labels.length).toBe(0);
      expect([...p.ringOffsets]).toEqual([0]);
      expect(p.positions.length).toBe(0);
    }
  });

  it("keeps only corners, also where a wide hole starts", () => {
    const p = traceLabels(...mask(["11111", "1...1", "11111"]));
    expect(ringsOf(p, 0).map((r) => r.length)).toEqual([10, 10]);
  });

  it("gives each hole to the piece around it, with nested pieces of one label", () => {
    const m = mask(["1111111", "1.....1", "1.111.1", "1.1.1.1", "1.111.1", "1.....1", "1111111"]);
    const p = traceLabels(...m);
    expect([...p.labels]).toEqual([1, 1]);
    expect([...p.polygonOffsets]).toEqual([0, 2, 4]);
    expect(ringsOf(p, 1)[1]).toEqual(expect.arrayContaining([3, 4]));
    expect(fill(p, m[1], m[2])).toEqual(m[0]);
  });

  it("splits a ring that touches itself at a corner", () => {
    // The centre hole meets the outside at one corner.
    const p = traceLabels(...mask(["111", "1.1", "11."]));
    expect([...p.polygonOffsets]).toEqual([0, 2]);
    // Two holes meeting at a corner.
    const q = traceLabels(...mask(["1111", "1.11", "11.1", "1111"]));
    expect([...q.polygonOffsets]).toEqual([0, 3]);
  });

  it("makes two polygons of pixels that only share a corner", () => {
    expect([...traceLabels(...mask(["1.", ".1"])).labels]).toEqual([1, 1]);
  });

  it("keeps large ids exact", () => {
    const ids = [16777217, 4000000000, 4294967295];
    expect([...traceLabels(Uint32Array.from(ids), 3, 1).labels]).toEqual(ids);
  });

  it("adds the origin", () => {
    const p = traceLabels(Uint8Array.of(1), 1, 1, { origin: [100, -5] });
    expect(ringsOf(p, 0)[0].slice(0, 4)).toEqual([101, -5, 101, -4]);
  });

  it("rejects bad input", () => {
    expect(() => traceLabels(new Uint8Array(5), 2, 2)).toThrow(/expected 2 x 2/);
    expect(() => traceLabels(new Uint8Array(3), 1.5, 2)).toThrow(/whole numbers/);
    expect(() => traceLabels(new Float32Array(4) as never, 2, 2)).toThrow(TypeError);
    expect(() => traceLabels(new Uint8Array(4), 2, 2, { origin: [0.5, 0] })).toThrow(/origin/);
  });

  it("fills back to the same mask with simple rings, on random masks", () => {
    const next = random(1);
    for (let n = 0; n < 3000; n++) {
      const w = 1 + Math.floor(next() * 14);
      const h = 1 + Math.floor(next() * 14);
      const kinds = 2 + Math.floor(next() * 3);
      const labels = Uint32Array.from({ length: w * h }, () => Math.floor(next() * kinds));
      const p = traceLabels(labels, w, h);
      expect(fill(p, w, h)).toEqual(labels);
      expect(p.labels.length).toBe(countPieces(labels, w, h));
      for (let i = 0; i < p.labels.length; i++) {
        ringsOf(p, i).forEach((ring, r) => {
          let area = 0;
          const seen = new Set<string>();
          for (let k = 0; k + 3 < ring.length; k += 2) {
            seen.add(`${ring[k]},${ring[k + 1]}`);
            area += ring[k] * ring[k + 3] - ring[k + 2] * ring[k + 1];
          }
          expect(seen.size).toBe(ring.length / 2 - 1);
          expect(area > 0).toBe(r === 0);
        });
      }
    }
  });
});

it("toGeoJSON keeps labels and holes", () => {
  const { features } = toGeoJSON(traceLabels(...mask(["222", "2.2", "222"])));
  expect(features).toHaveLength(1);
  expect(features[0].properties).toEqual({ label: 2 });
  expect(features[0].geometry.coordinates).toHaveLength(2);
  expect(features[0].geometry.coordinates[1]).toHaveLength(5);
});
