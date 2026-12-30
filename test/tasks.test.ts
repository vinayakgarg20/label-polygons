import { expect, it } from "vitest";
import { toDeckPolygons } from "../src/deck.js";
import { stitchTiles } from "../src/index.js";
import { tasks } from "../src/tasks.js";
import { mask } from "./helpers.js";

function arraysIn(value: unknown): ArrayBufferView[] {
  if (ArrayBuffer.isView(value)) return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(arraysIn) : [];
}

it("hands over every array it returns, once, and leaves the tiles usable", () => {
  const [labels, width, height] = mask(["1122", "1.12", "1112"]);
  const left = tasks.trace(labels, width, height);
  const right = tasks.trace(labels, width, height, { origin: [width, 0] });
  const tiles = [left, right].map(({ result: polygons }, i) => ({
    polygons, x: i * width, y: 0, width, height,
  }));
  const before = structuredClone(tiles);
  const stitched = tasks.stitch(tiles);
  for (const { result, transfer } of [left, stitched]) {
    const buffers = arraysIn(result).map((array) => array.buffer);
    expect(new Set(transfer)).toEqual(new Set(buffers));
    expect(transfer.length).toBe(new Set(transfer).size);
  }
  expect(tiles).toEqual(before);
  expect(stitched.result.polygons).toEqual(stitchTiles(tiles));
  expect(stitched.result.fills).toEqual(toDeckPolygons(stitchTiles(tiles)));
});
