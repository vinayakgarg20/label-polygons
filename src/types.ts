/** Cell ids per pixel, row by row. 0 is background. */
export type LabelArray = Uint8Array | Uint16Array | Uint32Array;

/**
 * Polygons as flat arrays (the GeoArrow polygon layout).
 *
 * Polygon `p` has id `labels[p]` and rings `polygonOffsets[p]` to
 * `polygonOffsets[p + 1]`; the first is the outer ring, the rest are holes.
 * Ring `r` has vertices `ringOffsets[r]` to `ringOffsets[r + 1]`, and vertex
 * `v` is `positions[2 * v], positions[2 * v + 1]`. The last vertex of a ring
 * repeats its first.
 *
 * Coordinates are pixel corners: pixel (0, 0) covers (0, 0) to (1, 1), y down.
 */
export interface LabelPolygons {
  labels: Uint32Array;
  polygonOffsets: Uint32Array;
  ringOffsets: Uint32Array;
  positions: Int32Array;
}

export interface TraceOptions {
  /** Position of the mask's top-left corner, added to every vertex. Integers. */
  origin?: [x: number, y: number];
}
