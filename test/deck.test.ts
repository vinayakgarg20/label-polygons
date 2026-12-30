import { expect, it } from "vitest";
import { toDeckOutlines, toDeckPolygons } from "../src/deck.js";
import { traceLabels } from "../src/index.js";
import { mask, random } from "./helpers.js";

it("triangles cover each polygon's exact pixel area", () => {
  const next = random(3);
  for (let n = 0; n < 1000; n++) {
    const w = 12;
    const labels = Uint32Array.from({ length: w * w }, () => (next() < 0.7 ? 1 : 0));
    const p = traceLabels(labels, w, w);
    const { startIndices, attributes } = toDeckPolygons(p);
    const xy = attributes.getPolygon.value;
    const ix = attributes.indices.value;
    let area = 0;
    for (let t = 0; t < ix.length; t += 3) {
      const [a, b, c] = [ix[t] * 2, ix[t + 1] * 2, ix[t + 2] * 2];
      area += Math.abs((xy[b] - xy[a]) * (xy[c + 1] - xy[a + 1]) - (xy[c] - xy[a]) * (xy[b + 1] - xy[a + 1])) / 2;
    }
    expect(area).toBe(labels.reduce((s, v) => s + v, 0));
    expect(startIndices[p.labels.length] * 2).toBe(xy.length);
  }
});

it("makes one outline per ring", () => {
  const d = toDeckOutlines(traceLabels(...mask(["111", "1.1", "111"])));
  expect(d.length).toBe(2);
  expect([...d.startIndices]).toEqual([0, 5, 10]);
});
