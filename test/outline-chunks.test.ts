import { expect, it } from "vitest";
import { traceLabels } from "../src/index.js";
import { RING_BREAK, buildOutlineChunks } from "../src/outline-chunks.js";
import { random } from "./helpers.js";

it("keeps every ring once, whole, and inside its chunk's box", () => {
  const next = random(4);
  const w = 60;
  const labels = Uint32Array.from({ length: w * w }, () => Math.floor(next() * 3));
  const p = traceLabels(labels, w, w);
  for (const target of [1, 50, 1000, 1 << 17]) {
    const chunks = buildOutlineChunks(p, target);
    const rings: number[][] = [[]];
    for (const { vertices, bounds } of chunks) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i < vertices.length; i += 2) {
        if (vertices[i] >= RING_BREAK / 10) {
          rings.push([]);
          continue;
        }
        xs.push(vertices[i]);
        ys.push(vertices[i + 1]);
        rings[rings.length - 1].push(vertices[i], vertices[i + 1]);
      }
      expect(bounds).toEqual([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    }
    expect(rings.pop()).toEqual([]);
    expect(rings.length).toBe(p.ringOffsets.length - 1);
    expect(rings.flat()).toEqual([...p.positions]);
    if (target === 1) expect(chunks.length).toBe(rings.length);
    if (target === 1 << 17) expect(chunks.length).toBe(1);
  }
});

it("makes no chunks for an empty mask", () => {
  expect(buildOutlineChunks(traceLabels(new Uint8Array(4), 2, 2))).toEqual([]);
});

it("measures the average cell size", () => {
  // One 2 x 2 cell and one 4 x 4 cell.
  const labels = new Uint8Array(70);
  for (let y = 0; y < 4; y++) labels.fill(1, y * 10, y * 10 + 4);
  for (let y = 0; y < 2; y++) labels.fill(2, y * 10 + 6, y * 10 + 8);
  expect(buildOutlineChunks(traceLabels(labels, 10, 7)).map((c) => c.cellSize)).toEqual([3]);
});
