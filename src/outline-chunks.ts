import type { LabelPolygons } from "./types.js";

/** Stands between rings. An edge that starts or ends here is not drawn. */
export const RING_BREAK = 1e30;

/** Rings that are uploaded and drawn together, and the box around them. */
export interface OutlineChunk {
  /** x, y pairs; each closed ring is followed by a RING_BREAK pair. */
  vertices: Float32Array;
  /** minX, minY, maxX, maxY */
  bounds: [number, number, number, number];
  /** Side of a square with the average ring's perimeter. */
  cellSize: number;
}

/**
 * Cuts the rings into runs of about `targetVertices`. Polygons come out of the
 * tracer row by row and tile by tile, so neighbours in the arrays are mostly
 * neighbours on the slide and the boxes stay small.
 */
export function buildOutlineChunks(
  { ringOffsets, positions }: LabelPolygons,
  targetVertices = 1 << 17,
): OutlineChunk[] {
  const chunks: OutlineChunk[] = [];
  const nRings = ringOffsets.length - 1;
  for (let first = 0, end = 0; first < nRings; first = end) {
    do end++;
    while (end < nRings && ringOffsets[end + 1] - ringOffsets[first] <= targetVertices);

    const vertices = new Float32Array(2 * (ringOffsets[end] - ringOffsets[first] + end - first));
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    let perimeter = 0;
    let out = 0;
    for (let r = first; r < end; r++) {
      for (let i = 2 * ringOffsets[r]; i < 2 * ringOffsets[r + 1]; i += 2) {
        const x = positions[i];
        const y = positions[i + 1];
        if (i > 2 * ringOffsets[r]) {
          perimeter += Math.abs(x - positions[i - 2]) + Math.abs(y - positions[i - 1]);
        }
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        vertices[out++] = x;
        vertices[out++] = y;
      }
      vertices[out++] = RING_BREAK;
      vertices[out++] = RING_BREAK;
    }
    chunks.push({ vertices, bounds: [minX, minY, maxX, maxY], cellSize: perimeter / 4 / (end - first) });
  }
  return chunks;
}
