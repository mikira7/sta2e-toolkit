/**
 * sta2e-toolkit | planet-bake-worker.js
 * Module worker for planet-bake.js: bakes one strip of one cube face and
 * transfers its five layers back.
 */
import { bakeFaceStrip } from "./planet-bake.js";

self.onmessage = ({ data }) => {
  try {
    const strip = bakeFaceStrip(data.recipe, data.faceSize, data.face, data.rowStart, data.rowEnd, data.colStart, data.colEnd);
    strip.id = data.id;
    self.postMessage(strip, Object.values(strip.layers).map(layer => layer.buffer));
  } catch (error) {
    self.postMessage({ error: String(error?.stack ?? error) });
  }
};
