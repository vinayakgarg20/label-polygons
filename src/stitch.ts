import { RingBuilder, signedArea2, splitAtRepeatedVertices } from "./rings.js";
import type { LabelPolygons } from "./types.js";

/** Polygons of one tile, traced with `origin: [x, y]`. */
export interface TracedTile {
  polygons: LabelPolygons;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Edge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  used: boolean;
}

interface Piece {
  tile: TracedTile;
  polygon: number;
}

/**
 * Joins cells that were cut by tile edges.
 *
 * Tiles must not overlap, and a cell must have the same label in every tile it
 * touches. The result has the same polygons as tracing the whole mask at once,
 * in a different order.
 */
export function stitchTiles(tiles: readonly TracedTile[]): LabelPolygons {
  checkOverlap(tiles);
  const out = new RingBuilder();
  const cut = new Map<number, Piece[]>();
  for (const tile of tiles) {
    const { labels } = tile.polygons;
    for (let polygon = 0; polygon < labels.length; polygon++) {
      const piece = { tile, polygon };
      if (!touchesTileEdge(piece)) {
        copyPiece(piece, out);
        continue;
      }
      const pieces = cut.get(labels[polygon]);
      if (pieces) pieces.push(piece);
      else cut.set(labels[polygon], [piece]);
    }
  }
  for (const [label, pieces] of cut) {
    if (pieces.length === 1) copyPiece(pieces[0], out);
    else joinPieces(label, pieces, out);
  }
  return out.finish();
}

function checkOverlap(tiles: readonly TracedTile[]): void {
  const byTop = [...tiles].sort((a, b) => a.y - b.y);
  for (let i = 0; i < byTop.length; i++) {
    const a = byTop[i];
    for (let j = i + 1; j < byTop.length && byTop[j].y < a.y + a.height; j++) {
      const b = byTop[j];
      if (a.x < b.x + b.width && b.x < a.x + a.width) {
        throw new Error(`tiles at (${a.x}, ${a.y}) and (${b.x}, ${b.y}) overlap`);
      }
    }
  }
}

function touchesTileEdge({ tile, polygon }: Piece): boolean {
  const { polygonOffsets, ringOffsets, positions } = tile.polygons;
  const outer = polygonOffsets[polygon];
  for (let v = ringOffsets[outer]; v < ringOffsets[outer + 1]; v++) {
    const x = positions[2 * v];
    const y = positions[2 * v + 1];
    if (x === tile.x || x === tile.x + tile.width) return true;
    if (y === tile.y || y === tile.y + tile.height) return true;
  }
  return false;
}

function copyPiece({ tile, polygon }: Piece, out: RingBuilder): void {
  const { labels, polygonOffsets, ringOffsets, positions } = tile.polygons;
  const target = out.addPolygon(labels[polygon]);
  for (let r = polygonOffsets[polygon]; r < polygonOffsets[polygon + 1]; r++) {
    const ring = positions.subarray(2 * ringOffsets[r], 2 * (ringOffsets[r + 1] - 1));
    out.addRing(target, ring, r === polygonOffsets[polygon]);
  }
}

function joinPieces(label: number, pieces: readonly Piece[], out: RingBuilder): void {
  const outers: { ring: number[]; area: number; polygon: number }[] = [];
  const holes: number[][] = [];
  for (const ring of linkEdges(remainingEdges(pieces))) {
    for (const simple of splitAtRepeatedVertices(ring)) {
      const area = signedArea2(simple);
      if (area > 0) outers.push({ ring: simple, area, polygon: out.addPolygon(label) });
      else holes.push(simple);
    }
  }
  // Smallest first, so a hole goes to the innermost piece around it.
  outers.sort((a, b) => a.area - b.area);
  for (const { ring, polygon } of outers) out.addRing(polygon, ring, true);
  for (const hole of holes) {
    const [x, y] = cellPixelBeside(hole);
    const owner = outers.length === 1 ? outers[0] : outers.find((o) => contains(o.ring, x, y));
    if (!owner) throw new Error(`label ${label} has a hole outside its outline; check the tiles`);
    out.addRing(owner.polygon, hole, false);
  }
}

/** Boundary edges of the pieces, without the ones two pieces share. */
function remainingEdges(pieces: readonly Piece[]): Edge[] {
  const edges: Edge[] = [];
  // Unit edges on tile borders. A neighbour's copy runs the other way and cancels it.
  const border = new Map<string, Edge>();
  for (const { tile, polygon } of pieces) {
    const { polygonOffsets, ringOffsets, positions } = tile.polygons;
    for (let r = polygonOffsets[polygon]; r < polygonOffsets[polygon + 1]; r++) {
      for (let v = ringOffsets[r]; v < ringOffsets[r + 1] - 1; v++) {
        const x0 = positions[2 * v];
        const y0 = positions[2 * v + 1];
        const x1 = positions[2 * v + 2];
        const y1 = positions[2 * v + 3];
        const onBorder =
          (x0 === x1 && (x0 === tile.x || x0 === tile.x + tile.width)) ||
          (y0 === y1 && (y0 === tile.y || y0 === tile.y + tile.height));
        if (!onBorder) {
          edges.push({ x0, y0, x1, y1, used: false });
          continue;
        }
        const dx = Math.sign(x1 - x0);
        const dy = Math.sign(y1 - y0);
        for (let x = x0, y = y0; x !== x1 || y !== y1; x += dx, y += dy) {
          if (!border.delete(`${x + dx},${y + dy},${x},${y}`)) {
            border.set(`${x},${y},${x + dx},${y + dy}`, {
              x0: x,
              y0: y,
              x1: x + dx,
              y1: y + dy,
              used: false,
            });
          }
        }
      }
    }
  }
  for (const edge of border.values()) edges.push(edge);
  return edges;
}

/** Joins edges end to end into rings, keeping only the corners. */
function linkEdges(edges: readonly Edge[]): number[][] {
  const from = new Map<string, Edge[]>();
  for (const edge of edges) {
    const key = `${edge.x0},${edge.y0}`;
    const list = from.get(key);
    if (list) list.push(edge);
    else from.set(key, [edge]);
  }
  const rings: number[][] = [];
  for (const start of edges) {
    if (start.used) continue;
    const ring: number[] = [];
    let edge = start;
    do {
      edge.used = true;
      const choices = from.get(`${edge.x1},${edge.y1}`) ?? [];
      // Two ways out means pixels touching at a corner: turn right, as when tracing.
      const next = choices.length > 1 ? choices.find((c) => cross(edge, c) > 0) : choices[0];
      if (!next) throw new Error("tile outlines do not join up; check the tile positions");
      if (cross(edge, next) !== 0) ring.push(edge.x1, edge.y1);
      edge = next;
    } while (edge !== start);
    rings.push(ring);
  }
  return rings;
}

/** Positive when `b` turns right from `a` (y down), 0 when it goes straight on. */
function cross(a: Edge, b: Edge): number {
  return (a.x1 - a.x0) * (b.y1 - b.y0) - (a.y1 - a.y0) * (b.x1 - b.x0);
}

/** Centre of a cell pixel next to the ring's first edge. The cell is on its right. */
function cellPixelBeside(ring: readonly number[]): [number, number] {
  const dx = Math.sign(ring[2] - ring[0]);
  const dy = Math.sign(ring[3] - ring[1]);
  return [ring[0] + (dx - dy) / 2, ring[1] + (dy + dx) / 2];
}

function contains(ring: readonly number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    // Edges are axis-aligned, so only vertical ones can cross a horizontal ray.
    if (ring[i + 1] > y !== ring[j + 1] > y && x < ring[i]) inside = !inside;
  }
  return inside;
}
