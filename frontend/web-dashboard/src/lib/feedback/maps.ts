import type { Map as LiveMap } from 'maplibre-gl';

/**
 * A map's canvas is empty when read, except in the moment it has just been drawn. So maps
 * register here, and the feedback picture asks each one for a copy taken at that moment.
 */
const maps = new Set<LiveMap>();

export function rememberMap(map: LiveMap) {
  maps.add(map);
  map.once('remove', () => maps.delete(map));
}

function copyOf(map: LiveMap): Promise<string | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 500);
    map.once('render', () => {
      clearTimeout(timer);
      resolve(map.getCanvas().toDataURL());
    });
    map.triggerRepaint();
  });
}

/** Runs `draw` with every map's canvas readable, then puts them back. */
export async function withReadableMaps<T>(draw: () => Promise<T>): Promise<T> {
  const canvases: HTMLCanvasElement[] = [];
  await Promise.all([...maps].map(async (map) => {
    const url = await copyOf(map).catch(() => null);
    if (!url) return;
    const canvas = map.getCanvas();
    canvas.toDataURL = () => url;
    canvases.push(canvas);
  }));
  try {
    return await draw();
  } finally {
    // Removes our own version, so the browser's shows through again.
    for (const c of canvases) delete (c as Partial<HTMLCanvasElement>).toDataURL;
  }
}
