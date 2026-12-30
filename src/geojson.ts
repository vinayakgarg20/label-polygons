import type { LabelPolygons } from "./types.js";

export interface LabelFeature {
  type: "Feature";
  properties: { label: number };
  geometry: { type: "Polygon"; coordinates: [number, number][][] };
}

export interface LabelFeatureCollection {
  type: "FeatureCollection";
  features: LabelFeature[];
}

/** One GeoJSON feature per polygon. Coordinates stay in pixels, y down. */
export function toGeoJSON(polygons: LabelPolygons): LabelFeatureCollection {
  const { labels, polygonOffsets, ringOffsets, positions } = polygons;
  const features: LabelFeature[] = [];
  for (let p = 0; p < labels.length; p++) {
    const coordinates: [number, number][][] = [];
    for (let r = polygonOffsets[p]; r < polygonOffsets[p + 1]; r++) {
      const ring: [number, number][] = [];
      for (let v = ringOffsets[r]; v < ringOffsets[r + 1]; v++) {
        ring.push([positions[2 * v], positions[2 * v + 1]]);
      }
      coordinates.push(ring);
    }
    features.push({
      type: "Feature",
      properties: { label: labels[p] },
      geometry: { type: "Polygon", coordinates },
    });
  }
  return { type: "FeatureCollection", features };
}
