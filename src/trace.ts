import { RingBuilder, signedArea2, splitAtRepeatedVertices } from "./rings.js";
import type { LabelArray, LabelPolygons, TraceOptions } from "./types.js";

// Directions of travel along pixel edges. The cell is always on the right.
const EAST = 0; // along a pixel's top edge
const SOUTH = 1; // right edge
const WEST = 2; // bottom edge
// 3 is north, along a left edge

// `marks` holds, for boundary pixels, polygon index << 2 plus these bits.
const TOP_DONE = 1;
const BOTTOM_DONE = 2;

/**
 * Traces every labelled region of a mask along its pixel edges.
 *
 * Each 4-connected piece becomes one polygon, so a cell in two pieces gives two
 * polygons with the same label. Filling the polygons gives back the exact mask.
 */
export function traceLabels(
  labels: LabelArray,
  width: number,
  height: number,
  options: TraceOptions = {},
): LabelPolygons {
  checkInput(labels, width, height, options);
  const [ox, oy] = options.origin ?? [0, 0];
  const marks = new Uint32Array(labels.length);
  const rings = new RingBuilder();
  const lastRow = height - 1;

  for (let y = 0, i = 0; y < height; y++) {
    let previous = 0;
    let polygon = 0; // polygon of the current run of equal pixels
    for (let x = 0; x < width; x++, i++) {
      const label = labels[i];
      const startsRun = label !== previous;
      previous = label;
      if (label === 0) continue;

      // Rows are scanned top to bottom, so an outer ring is always met first on
      // a top edge, and a hole first on the bottom edge of the pixel above it.
      if ((marks[i] & TOP_DONE) === 0 && (y === 0 || labels[i - width] !== label)) {
        const p = rings.addPolygon(label);
        traceRing(labels, width, height, marks, rings, x, y, EAST, p, ox, oy);
      }
      // The first pixel of a run is on the boundary, and that ring is traced by now.
      if (startsRun) polygon = marks[i] >>> 2;
      if ((marks[i] & BOTTOM_DONE) === 0 && (y === lastRow || labels[i + width] !== label)) {
        traceRing(labels, width, height, marks, rings, x, y, WEST, polygon, ox, oy);
      }
    }
  }
  return rings.finish();
}

function traceRing(
  labels: LabelArray,
  width: number,
  height: number,
  marks: Uint32Array,
  rings: RingBuilder,
  startX: number,
  startY: number,
  startDirection: number,
  polygon: number,
  ox: number,
  oy: number,
): void {
  const label = labels[startY * width + startX];
  const owner = polygon << 2;
  let x = startX;
  let y = startY;
  let direction = startDirection;
  let touchesItself = false;

  do {
    const i = y * width + x;
    let ahead: boolean; // next pixel on the cell's side of the edge is in the cell
    let left: boolean; // so is the one across the edge from it
    if (direction === EAST) {
      marks[i] |= owner | TOP_DONE;
      const inside = x + 1 < width;
      ahead = inside && labels[i + 1] === label;
      left = inside && y > 0 && labels[i + 1 - width] === label;
      if (!ahead) rings.push(ox + x + 1, oy + y);
      else if (left) {
        rings.push(ox + x + 1, oy + y);
        y--;
      }
      if (ahead) x++;
    } else if (direction === SOUTH) {
      marks[i] |= owner;
      const inside = y + 1 < height;
      ahead = inside && labels[i + width] === label;
      left = inside && x + 1 < width && labels[i + width + 1] === label;
      if (!ahead) rings.push(ox + x + 1, oy + y + 1);
      else if (left) {
        rings.push(ox + x + 1, oy + y + 1);
        x++;
      }
      if (ahead) y++;
    } else if (direction === WEST) {
      marks[i] |= owner | BOTTOM_DONE;
      const inside = x > 0;
      ahead = inside && labels[i - 1] === label;
      left = inside && y + 1 < height && labels[i - 1 + width] === label;
      if (!ahead) rings.push(ox + x, oy + y + 1);
      else if (left) {
        rings.push(ox + x, oy + y + 1);
        y++;
      }
      if (ahead) x--;
    } else {
      marks[i] |= owner;
      const inside = y > 0;
      ahead = inside && labels[i - width] === label;
      left = inside && x > 0 && labels[i - width - 1] === label;
      if (!ahead) rings.push(ox + x, oy + y);
      else if (left) {
        rings.push(ox + x, oy + y);
        x--;
      }
      if (ahead) y--;
    }

    if (!ahead) {
      // Turning right even when `left` is in the cell keeps pieces that only
      // touch at a corner apart.
      if (left) touchesItself = true;
      direction = (direction + 1) & 3;
    } else if (left) {
      direction = (direction + 3) & 3;
    }
  } while (x !== startX || y !== startY || direction !== startDirection);

  if (!touchesItself) {
    rings.endRing(polygon, startDirection === EAST);
    return;
  }
  for (const ring of splitAtRepeatedVertices(rings.takeOpenRing())) {
    rings.addRing(polygon, ring, signedArea2(ring) > 0);
  }
}

function checkInput(
  labels: LabelArray,
  width: number,
  height: number,
  { origin }: TraceOptions,
): void {
  if (
    !(labels instanceof Uint8Array || labels instanceof Uint16Array || labels instanceof Uint32Array)
  ) {
    throw new TypeError("labels must be a Uint8Array, Uint16Array or Uint32Array");
  }
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 0 || height < 0) {
    throw new RangeError(`width and height must be whole numbers, got ${width} x ${height}`);
  }
  if (labels.length !== width * height) {
    throw new RangeError(`labels has ${labels.length} values, expected ${width} x ${height}`);
  }
  if (origin && !origin.every(Number.isInteger)) {
    throw new RangeError("origin must be whole numbers");
  }
}
