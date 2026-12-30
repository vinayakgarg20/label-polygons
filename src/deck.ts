import earcut from "earcut";
import type { LabelPolygons } from "./types.js";

/** Binary `data` for a deck.gl layer. Object `i` is drawn from vertex `startIndices[i]`. */
export interface DeckBinaryData<Attributes> {
  length: number;
  startIndices: Uint32Array;
  attributes: Attributes;
}

interface Attribute<T> {
  value: T;
  size: number;
}

export type DeckPolygonData = DeckBinaryData<{
  getPolygon: Attribute<Float32Array>;
  indices: Attribute<Uint32Array>;
}>;

export type DeckPathData = DeckBinaryData<{ getPath: Attribute<Float32Array> }>;

/**
 * `data` for `SolidPolygonLayer`; also set `_normalize: false`.
 * A picked `index` is the polygon index, so its cell is `polygons.labels[index]`.
 */
export function toDeckPolygons(polygons: LabelPolygons): DeckPolygonData {
  const { labels, polygonOffsets, ringOffsets, positions } = polygons;
  const startIndices = new Uint32Array(labels.length + 1);
  // A ring of n vertices adds at most n triangles, so this is always enough room.
  const triangles = new Uint32Array(3 * (positions.length / 2));
  let used = 0;
  for (let p = 0; p < labels.length; p++) {
    const firstRing = polygonOffsets[p];
    const endRing = polygonOffsets[p + 1];
    const start = ringOffsets[firstRing];
    const end = ringOffsets[endRing];
    startIndices[p + 1] = end;
    const holes: number[] = [];
    for (let r = firstRing + 1; r < endRing; r++) holes.push(ringOffsets[r] - start);
    const local = earcut(positions.subarray(2 * start, 2 * end), holes);
    for (let i = 0; i < local.length; i++) triangles[used++] = start + local[i];
  }
  return {
    length: labels.length,
    startIndices,
    attributes: {
      getPolygon: { value: new Float32Array(positions), size: 2 },
      indices: { value: triangles.slice(0, used), size: 1 },
    },
  };
}

/**
 * `data` for `PathLayer` outlines, one path per ring; also set `_pathType: "open"`
 * (the rings are already closed).
 */
export function toDeckOutlines(polygons: LabelPolygons): DeckPathData {
  return {
    length: polygons.ringOffsets.length - 1,
    startIndices: polygons.ringOffsets,
    attributes: { getPath: { value: new Float32Array(polygons.positions), size: 2 } },
  };
}
