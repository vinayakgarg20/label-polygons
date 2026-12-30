import { Deck, OrthographicView } from "@deck.gl/core";
import { SolidPolygonLayer } from "@deck.gl/layers";
import { LabelTracer } from "../dist/client.js";
import { toDeckPolygons } from "../dist/deck.js";
import { LabelOutlineLayer } from "../dist/outline-layer.js";

const SIZE = 512;
const info = document.getElementById("info");

// Made-up cells: touching discs, every third one with a hole.
const labels = new Uint32Array(SIZE * SIZE);
for (let id = 1, gy = 0; gy < 16; gy++) {
  for (let gx = 0; gx < 16; gx++, id++) {
    const cx = gx * 32 + 16 + ((id * 7) % 9) - 4;
    const cy = gy * 32 + 16 + ((id * 5) % 9) - 4;
    const r = 13 + (id % 6);
    for (let y = Math.max(0, cy - r); y < Math.min(SIZE, cy + r); y++) {
      for (let x = Math.max(0, cx - r); x < Math.min(SIZE, cx + r); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d < r && !(id % 3 === 0 && d < r / 3)) labels[y * SIZE + x] = id;
      }
    }
  }
}
const color = (id) => [(id * 97) % 200 + 55, (id * 57) % 200 + 55, (id * 23) % 200 + 55];

const tracer = new LabelTracer();
const started = performance.now();
const polygons = await tracer.trace(labels, SIZE, SIZE);
const ms = performance.now() - started;
const rejected = await tracer.trace(labels, 3, 3).catch((error) => error.message);

const outlines = new URLSearchParams(location.search).get("outlines") !== "0";
const deck = new Deck({
  parent: document.getElementById("map"),
  width: SIZE,
  height: SIZE,
  useDevicePixels: false,
  deviceProps: { webgl: { preserveDrawingBuffer: true, antialias: false } },
  views: new OrthographicView({ flipY: true }),
  initialViewState: { target: [SIZE / 2, SIZE / 2], zoom: 0 },
  controller: true,
  layers: [
    new SolidPolygonLayer({
      id: "cells",
      data: toDeckPolygons(polygons),
      _normalize: false,
      getFillColor: (_, { index }) => color(polygons.labels[index]),
      pickable: true,
    }),
    outlines &&
      new LabelOutlineLayer({ id: "outlines", polygons, color: [255, 255, 255] }),
  ],
  onHover: ({ index }) => {
    if (index >= 0) info.textContent = `cell ${polygons.labels[index]}`;
  },
});
info.textContent = `${polygons.labels.length} polygons in ${ms.toFixed(1)} ms (worker, with copy)\nbad input: ${rejected}`;
Object.assign(window, { deck, labels, polygons, color });
