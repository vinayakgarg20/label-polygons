import { expect, it } from "vitest";
import { stitchTiles, traceLabels, type TracedTile } from "../src/index.js";
import { canonical, mask, random } from "./helpers.js";

function traceTiles(labels: Uint32Array, w: number, h: number, tw: number, th: number): TracedTile[] {
  const tiles: TracedTile[] = [];
  for (let y = 0; y < h; y += th) {
    for (let x = 0; x < w; x += tw) {
      const width = Math.min(tw, w - x);
      const height = Math.min(th, h - y);
      const crop = new Uint32Array(width * height);
      for (let r = 0; r < height; r++) {
        crop.set(labels.subarray((y + r) * w + x, (y + r) * w + x + width), r * width);
      }
      tiles.push({ polygons: traceLabels(crop, width, height, { origin: [x, y] }), x, y, width, height });
    }
  }
  return tiles;
}

it("matches tracing the whole mask, on random masks and tile sizes", () => {
  const next = random(2);
  for (let n = 0; n < 3000; n++) {
    const w = 1 + Math.floor(next() * 14);
    const h = 1 + Math.floor(next() * 14);
    const kinds = 2 + Math.floor(next() * 3);
    const labels = Uint32Array.from({ length: w * h }, () => Math.floor(next() * kinds));
    const tiles = traceTiles(labels, w, h, 1 + Math.floor(next() * 7), 1 + Math.floor(next() * 7));
    expect(canonical(stitchTiles(tiles))).toEqual(canonical(traceLabels(labels, w, h)));
  }
});

it("closes a hole that spans four tiles", () => {
  const m = mask(["1111", "1..1", "1..1", "1111"]);
  const p = stitchTiles(traceTiles(...m, 2, 2));
  expect(canonical(p)).toEqual(canonical(traceLabels(...m)));
  expect([...p.polygonOffsets]).toEqual([0, 2]);
});

it("rejects overlapping tiles", () => {
  const polygons = traceLabels(new Uint8Array(4), 2, 2);
  const tile = { polygons, x: 0, y: 0, width: 2, height: 2 };
  expect(() => stitchTiles([tile, { ...tile, x: 1, y: 1 }])).toThrow(/overlap/);
});
