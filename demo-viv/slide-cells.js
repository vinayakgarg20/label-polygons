// Cell polygons for whatever part of the slide is in view, at the mask level that suits the zoom.
// The whole slide at the coarsest level fills in while finer tiles load.
import { LabelTracer } from "label-polygons/client";

const POOL = 3;
const MAX_CACHED_PIXELS = 32 * 4096 ** 2;
const MARGIN = 0.25; // of the view, on each side, so small pans need nothing new

class MaskReader {
  pending = new Map();
  nextId = 0;
  worker = new Worker(new URL("./mask-worker.js", import.meta.url), { type: "module" });

  constructor(url, levels) {
    this.worker.postMessage({ url, open: levels.map((_, level) => level) });
    this.worker.onmessage = ({ data: { id, data, error } }) => {
      const { resolve, reject } = this.pending.get(id);
      this.pending.delete(id);
      if (error) reject(new Error(error));
      else resolve(data);
    };
  }

  read(tile) {
    return new Promise((resolve, reject) => {
      this.pending.set(this.nextId, { resolve, reject });
      this.worker.postMessage({ id: this.nextId++, ...tile });
    });
  }
}

export class SlideCells {
  /** @param levels [{ width, height, tileSize }], full size first */
  constructor({ url, levels, onChange, onError }) {
    Object.assign(this, { url, levels, onChange, onError });
    this.pool = Array.from({ length: POOL }, () => ({ reader: new MaskReader(url, levels), tracer: new LabelTracer() }));
    this.stitcher = new LabelTracer();
    this.nextWorker = 0;
    this.tiles = new Map(); // key -> promise of a traced tile, least recently used first
    this.wantedKey = "";
    this.shown = null;
    this.backdrop = this.prepare(this.tilesIn(levels.length - 1));
    this.backdrop.catch((error) => this.closed || onError(error));
  }

  /** Stops all workers. Reads still running never finish. */
  close() {
    this.closed = true;
    this.stitcher.terminate();
    for (const { reader, tracer } of this.pool) {
      reader.worker.terminate();
      tracer.terminate();
    }
  }

  /** The finest level whose pixels are not smaller than a screen pixel. */
  levelFor(zoom) {
    return Math.min(this.levels.length - 1, Math.max(0, Math.floor(-zoom)));
  }

  /** Mask tiles of a level that touch `area` (full-size pixels), or all of them. */
  tilesIn(level, area = [0, 0, Infinity, Infinity]) {
    const { tileSize, width, height } = this.levels[level];
    const starts = (from, to, full) => {
      const first = Math.max(0, Math.floor(from / 2 ** level / tileSize));
      const last = Math.min(Math.ceil(full / tileSize) - 1, Math.floor(to / 2 ** level / tileSize));
      return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => (first + i) * tileSize);
    };
    return starts(area[1], area[3], height).flatMap((y) =>
      starts(area[0], area[2], width).map((x) => ({
        level, x, y, width: Math.min(tileSize, width - x), height: Math.min(tileSize, height - y),
      })),
    );
  }

  /** Call whenever the view moves. `onChange` fires when there is something better to show. */
  async setView(view, level = this.levelFor(view.zoom)) {
    const wanted = this.tilesIn(level, visibleArea(view, MARGIN));
    const key = keyOf(wanted);
    if (key === this.wantedKey) return;
    this.wantedKey = key;
    const isCurrent = () => key === this.wantedKey;

    let ready = false;
    if (!this.covers(view)) {
      this.backdrop.then((cells) => {
        if (isCurrent() && !ready) this.show(cells);
      }, () => {}); // already reported
    }
    try {
      const cells = await this.prepare(wanted, isCurrent);
      ready = true;
      if (cells && isCurrent()) this.show(cells);
    } catch (error) {
      if (this.closed || !isCurrent()) return;
      this.wantedKey = ""; // so the next move tries again
      this.onError(error);
    }
  }

  /** Whether the polygons on screen reach every edge of the view, at whatever level. */
  covers(view) {
    if (!this.shown) return false;
    const { level, keys } = this.shown;
    return this.tilesIn(level, visibleArea(view, 0)).every((tile) => keys.has(keyOf([tile])));
  }

  show(cells) {
    if (this.closed || cells === this.shown) return;
    this.shown = cells;
    this.onChange(cells);
  }

  async prepare(wanted, stillWanted = () => true) {
    const started = performance.now();
    const tiles = await Promise.all(wanted.map((tile) => this.tracedTile(tile)));
    if (!stillWanted()) return null;
    const traced = performance.now();
    const { polygons, fills } = await this.stitcher.stitch(tiles);
    return {
      level: wanted[0]?.level ?? 0,
      keys: new Set(wanted.map((tile) => keyOf([tile]))),
      polygons,
      fills,
      timing: { traceMs: traced - started, stitchMs: performance.now() - traced },
    };
  }

  tracedTile(tile) {
    const key = keyOf([tile]);
    let traced = this.tiles.get(key);
    this.tiles.delete(key);
    if (!traced) {
      const { reader, tracer } = this.pool[this.nextWorker++ % POOL];
      const { x, y, width, height } = tile;
      traced = reader
        .read({ url: this.url, ...tile })
        .then((mask) => tracer.trace(mask, width, height, { origin: [x, y], transfer: true }))
        .then((polygons) => ({ polygons, x, y, width, height }));
      traced.catch(() => {
        if (this.tiles.get(key) === traced) this.tiles.delete(key);
      });
    }
    this.tiles.set(key, traced);
    if (this.tiles.size * this.levels[0].tileSize ** 2 > MAX_CACHED_PIXELS) this.tiles.delete(this.tiles.keys().next().value);
    return traced;
  }
}

function keyOf(tiles) {
  return tiles.map(({ level, x, y }) => `${level}/${x}/${y}`).join(" ");
}

/** minX, minY, maxX, maxY in full-size pixels, with `margin` view sizes added on each side. */
function visibleArea({ target: [cx, cy], zoom, width, height }, margin) {
  const halfW = ((0.5 + margin) * width) / 2 ** zoom;
  const halfH = ((0.5 + margin) * height) / 2 ** zoom;
  return [cx - halfW, cy - halfH, cx + halfW, cy + halfH];
}
