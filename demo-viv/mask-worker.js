// Reads one tile of the label mask. Decoding 64 MB a tile would make the page stutter.
import * as zarr from "zarrita";

const arrays = new Map();
function openLevel(url, level) {
  const key = `${url}/s${level}`;
  if (!arrays.has(key)) {
    const store = new zarr.FetchStore(url);
    const opening = zarr.open.v3(zarr.root(store).resolve(`s${level}`), { kind: "array" });
    opening.catch(() => arrays.delete(key));
    arrays.set(key, opening);
  }
  return arrays.get(key);
}

self.onmessage = async ({ data: { id, url, level, x, y, width, height, open } }) => {
  if (open) return open.forEach((l) => openLevel(url, l).catch(() => {})); // retried on first read
  try {
    const array = await openLevel(url, level);
    const { data } = await zarr.get(array, [zarr.slice(y, y + height), zarr.slice(x, x + width)]);
    self.postMessage({ id, data }, [data.buffer]);
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
};
