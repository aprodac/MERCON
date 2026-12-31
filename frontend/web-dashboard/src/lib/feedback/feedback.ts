/** Opening the feedback window, and the pictures in it. */
import { withReadableMaps } from './maps';

export const FEEDBACK_EVENT = 'mercon:feedback';
/** Open the "Send feedback" window from anywhere. */
export function openFeedback() {
  window.dispatchEvent(new Event(FEEDBACK_EVENT));
}

export const MAX_SHOTS = 4;

export interface Point { x: number; y: number }

/** One picture and what was drawn on it, in the picture's own pixels. */
export interface Shot {
  id: string;
  image: HTMLCanvasElement;
  strokes: Point[][];
}

let nextId = 0;
export const newShot = (image: HTMLCanvasElement): Shot => ({ id: `shot-${++nextId}`, image, strokes: [] });

/** Longest wait for the automatic picture; after it the window opens without one. */
const CAPTURE_LIMIT_MS = 6000;

/** Not in the picture: this feature's own notice, and parts of the page that aren't shown. */
function inPicture(node: Node): boolean {
  if (!(node instanceof HTMLElement)) return true;
  if (node.dataset.feedbackUi !== undefined) return false;
  return node.getClientRects().length > 0 || getComputedStyle(node).display !== 'none';
}

async function drawPage(): Promise<HTMLCanvasElement> {
  const { createContext, destroyContext, domToCanvas } = await import('modern-screenshot');
  const context = await createContext(document.body, {
    width: window.innerWidth,
    height: window.innerHeight,
    scale: Math.min(window.devicePixelRatio || 1, 2),
    backgroundColor: '#F8FAFC',
    style: { margin: '0' },
    features: { restoreScrollPosition: true },
    // Colours and sizes are already worked out here, so Tailwind's few hundred
    // variables per element aren't needed; leaving them out is about 4× faster.
    includeStyleProperties: Array.from(getComputedStyle(document.body)).filter((name) => !name.startsWith('--')),
    filter: inPicture,
    // First only a short wait for images: lazy ones further down never load.
    timeout: 300,
  });
  // The drawing itself may take longer on a slow computer.
  context.timeout = 5000;
  try {
    return await domToCanvas(context);
  } finally {
    destroyContext(context);
  }
}

/** What is on screen now, or null when the browser can't draw it in time. Never throws. */
export async function captureScreen(): Promise<HTMLCanvasElement | null> {
  try {
    const late = new Promise<null>((resolve) => { setTimeout(() => resolve(null), CAPTURE_LIMIT_MS); });
    const canvas = await Promise.race([withReadableMaps(drawPage), late]);
    return canvas && canvas.width > 0 && canvas.height > 0 ? canvas : null;
  } catch {
    return null;
  }
}

/** A pasted or chosen picture. Rejects when the file isn't one the browser can open. */
export async function canvasFromFile(file: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

/** Draws the picture and its red marks. */
export function paintShot(target: HTMLCanvasElement, shot: Shot) {
  target.width = shot.image.width;
  target.height = shot.image.height;
  const ctx = target.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(shot.image, 0, 0);
  ctx.strokeStyle = ctx.fillStyle = '#DC2626';
  ctx.lineWidth = Math.max(3, shot.image.width / 300);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [first, ...rest] of shot.strokes) {
    if (!first) continue;
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    // A tap without a drag still leaves a dot.
    if (rest.length === 0) ctx.lineTo(first.x + 0.1, first.y);
    for (const p of rest) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
}

/** The picture with its marks, ready to send. */
export function shotToBlob(shot: Shot): Promise<Blob> {
  const canvas = document.createElement('canvas');
  paintShot(canvas, shot);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not prepare the picture'))), 'image/jpeg', 0.9);
  });
}
