// Packs the package, installs it in an empty project and uses it the way a reader of the README would:
// in Node, through TypeScript, and in a browser bundle. Run with `npm run check-package`.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "label-polygons-"));
const run = (command, ...args) => execFileSync(command, args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const versions = JSON.parse(execFileSync("npm", ["pkg", "get", "devDependencies"], { encoding: "utf8" }));
const dev = (...names) => names.map((name) => `${name}@${versions[name]}`);

try {
  const [{ filename, files, size }] = JSON.parse(
    execFileSync("npm", ["pack", "--json", "--pack-destination", dir], { encoding: "utf8" }),
  );
  console.log(`${filename}: ${files.length} files, ${(size / 1000).toFixed(1)} kB`);
  const stray = files.filter(({ path }) => !/^(dist\/|README\.md$|LICENSE$|CHANGELOG\.md$|package\.json$)/.test(path));
  if (stray.length) throw new Error(`unexpected files: ${stray.map(({ path }) => path)}`);

  writeFileSync(join(dir, "package.json"), '{ "private": true, "type": "module" }');
  run("npm", "install", "--no-audit", "--no-fund", join(dir, filename));
  writeFileSync(join(dir, "use.mjs"), `
    import { stitchTiles, toGeoJSON, traceLabels } from "label-polygons";
    import { toDeckPolygons } from "label-polygons/deck";
    const whole = traceLabels(new Uint32Array([7, 7, 0, 9]), 2, 2);
    const tiles = [0, 1].map((x) => ({
      polygons: traceLabels(new Uint8Array([5]), 1, 1, { origin: [x, 0] }), x, y: 0, width: 1, height: 1,
    }));
    if (toGeoJSON(whole).features.length !== 2) throw new Error("trace");
    if (stitchTiles(tiles).labels.length !== 1) throw new Error("stitch");
    if (!toDeckPolygons(whole)) throw new Error("deck");
  `);
  run("node", "use.mjs"); // before deck.gl is installed: it must stay optional
  console.log("Node: ok");

  run("npm", "install", "--no-audit", "--no-fund",
    ...dev("@deck.gl/core", "@deck.gl/layers", "@luma.gl/core", "@luma.gl/engine", "typescript", "vite"));
  writeFileSync(join(dir, "app.ts"), `
    import { SolidPolygonLayer } from "@deck.gl/layers";
    import { traceLabels, type LabelPolygons } from "label-polygons";
    import { LabelTracer } from "label-polygons/client";
    import { toDeckPolygons } from "label-polygons/deck";
    import { LabelOutlineLayer } from "label-polygons/outline-layer";
    const polygons: LabelPolygons = traceLabels(new Uint32Array(4), 2, 2);
    const data = toDeckPolygons(polygons);
    export const layers = [
      new SolidPolygonLayer({ id: "a", data, _normalize: false, pickable: true }),
      new LabelOutlineLayer({ id: "b", polygons, color: [255, 220, 0], width: 1 }),
    ];
    export const traced: Promise<LabelPolygons> = new LabelTracer().trace(new Uint32Array(4), 2, 2);
  `);
  for (const [module, resolution] of [["esnext", "bundler"], ["nodenext", "nodenext"]]) {
    run("npx", "tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "es2022", "--lib", "es2022,dom",
      "--module", module, "--moduleResolution", resolution, "app.ts");
  }
  console.log("TypeScript: ok");

  writeFileSync(join(dir, "index.html"), '<script type="module" src="./app.ts"></script>');
  run("npx", "vite", "build", "--logLevel", "error");
  const assets = readdirSync(join(dir, "dist", "assets"));
  if (!assets.some((name) => name.startsWith("worker"))) throw new Error(`worker not bundled: ${assets}`);
  console.log("Vite bundle with worker: ok");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
