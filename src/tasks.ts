import { type DeckPolygonData, toDeckPolygons } from "./deck.js";
import { type TracedTile, stitchTiles } from "./stitch.js";
import { traceLabels } from "./trace.js";
import type { LabelArray, LabelPolygons, TraceOptions } from "./types.js";

/** Joined tiles, ready to draw. */
export interface StitchedTiles {
  polygons: LabelPolygons;
  /** `data` for a `SolidPolygonLayer` with `_normalize: false`. */
  fills: DeckPolygonData;
}

/** What the worker can do. Each task returns its result and the memory to hand over with it. */
export const tasks = {
  trace(labels: LabelArray, width: number, height: number, options?: TraceOptions) {
    const result = traceLabels(labels, width, height, options);
    return { result, transfer: buffersOf(result) };
  },
  stitch(tiles: readonly TracedTile[]) {
    const polygons = stitchTiles(tiles);
    const fills = toDeckPolygons(polygons);
    const result: StitchedTiles = { polygons, fills };
    return {
      result,
      transfer: [
        ...buffersOf(polygons),
        fills.startIndices.buffer,
        fills.attributes.getPolygon.value.buffer,
        fills.attributes.indices.value.buffer,
      ],
    };
  },
};

function buffersOf(polygons: LabelPolygons): ArrayBufferLike[] {
  return Object.values(polygons).map((array) => array.buffer);
}

type Tasks = typeof tasks;
export type TaskName = keyof Tasks;
export type TaskArgs<T extends TaskName> = Parameters<Tasks[T]>;
export type TaskResult<T extends TaskName> = ReturnType<Tasks[T]>["result"];
