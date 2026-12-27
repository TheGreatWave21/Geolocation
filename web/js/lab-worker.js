// Runs the slow image maths outside the page, so that the questions never freeze.
import { enhance, difference, noise, sweep, gradient, pca, clones } from './forensics.js';

const MOST = 24e6;   // pixels; larger photos are scaled down first
let photo;           // { canvas, w, h, data }

const canvasOf = (image, w, h) => { const c = new OffscreenCanvas(w, h); c.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0, w, h); return c; };
const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
const picture = (data, w, h) => { const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0); return c.transferToImageBitmap(); };

const RUN = {
  magnifier: (o, { data, w, h }) => picture(enhance(data.slice(), o.enhancement), w, h),
  noise: (o, { data, w, h }) => picture(noise(data, w, h, o), w, h),
  sweep: (o, { data, w, h }) => picture(sweep(data, o), w, h),
  gradient: (o, { data, w, h }) => picture(gradient(data, w, h, o), w, h),
  pca: (o, { data, w, h }) => picture(pca(data, { ...o, component: Number(o.component) }), w, h),
  async ela(o, { canvas, data, w, h }) {
    const again = await createImageBitmap(await canvas.convertToBlob({ type: 'image/jpeg', quality: o.quality / 100 }));
    return picture(difference(data, pixels(canvasOf(again, w, h)), o.scale), w, h);
  },
  clone(o, { canvas, w, h }) {
    const s = Math.min(1, o.size / Math.max(w, h)), W = Math.round(w * s), H = Math.round(h * s);
    const { layer, links } = clones(pixels(canvasOf(canvas, W, H)), W, H, o);
    return { layer: picture(layer, W, H), links };
  },
};

onmessage = async ({ data: { id, bitmap, tool, options } }) => {
  if (bitmap) {
    const s = Math.min(1, Math.sqrt(MOST / (bitmap.width * bitmap.height))), w = Math.round(bitmap.width * s), h = Math.round(bitmap.height * s), canvas = canvasOf(bitmap, w, h);
    bitmap.close();
    photo = { canvas, w, h, data: pixels(canvas) };
    return;
  }
  try {
    const r = await RUN[tool](options, photo), { layer, links = null } = r.layer ? r : { layer: r };
    postMessage({ id, layer, links }, [layer]);
  } catch (error) { postMessage({ id, error: error.message }); }
};
