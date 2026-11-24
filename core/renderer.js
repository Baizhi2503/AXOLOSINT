import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import GIFEncoder from 'gif-encoder-2';
import path from 'path';

export class BaseRenderer {
  static #fontsRegistered = false;

  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.canvas = createCanvas(width, height);
    this.ctx = this.canvas.getContext('2d');
    this.#registerDefaultFonts();
  }

  #registerDefaultFonts() {
    if (BaseRenderer.#fontsRegistered) return;
    const fontsDir = path.join(process.cwd(), 'fonts');
    GlobalFonts.registerFromPath(path.join(fontsDir, 'Oswald-SemiBold.ttf'), 'Oswald');
    GlobalFonts.registerFromPath(path.join(fontsDir, 'Montserrat-Medium.ttf'), 'Montserrat');
    BaseRenderer.#fontsRegistered = true;
  }

  wrapText(text, maxWidth) {
    const out = [];
    for (const para of String(text).split('\n')) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      let line = '';
      for (const w of words) {
        const test = line ? `${line} ${w}` : w;
        if (this.ctx.measureText(test).width <= maxWidth || !line) {
          line = test;
        } else {
          out.push(line);
          line = w;
        }
      }
      out.push(line);
    }
    return out;
  }

  drawRoundRect(x, y, w, h, r) {
    this.ctx.beginPath();
    if (this.ctx.roundRect) {
      this.ctx.roundRect(x, y, w, h, r);
    } else {
      this.ctx.rect(x, y, w, h);
    }
  }

  toPngBuffer() {
    return this.canvas.toBuffer('image/png');
  }

  /**
   * Encodes one or more frame draw callbacks into an animated/static GIF buffer.
   * Scales down cleanly if requested to keep Discord GIF uploads fast and snappy.
   */
  toGifBuffer(drawFrames, { delay = 140, scale = 0.5 } = {}) {
    const outW = Math.round(this.width * scale);
    const outH = Math.round(this.height * scale);

    const encoder = new GIFEncoder(outW, outH, 'octree', true);
    encoder.setDelay(delay);
    encoder.setRepeat(0);
    encoder.setQuality(12);
    encoder.start();

    const scaledCanvas = createCanvas(outW, outH);
    const scaledCtx = scaledCanvas.getContext('2d');

    for (const drawFrame of drawFrames) {
      drawFrame();
      scaledCtx.clearRect(0, 0, outW, outH);
      scaledCtx.drawImage(this.canvas, 0, 0, outW, outH);
      encoder.addFrame(scaledCtx);
    }

    encoder.finish();
    return encoder.out.getData();
  }
}