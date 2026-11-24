import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { Worker } from 'worker_threads';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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


  toGifBufferAsync(drawFrames, { delay = 140, scale = 0.5, quality = 12 } = {}) {
    const outW = Math.round(this.width * scale);
    const outH = Math.round(this.height * scale);

    const scaledCanvas = createCanvas(outW, outH);
    const scaledCtx = scaledCanvas.getContext('2d');
    const rawFrames = [];

    for (const drawFrame of drawFrames) {
      drawFrame();
      scaledCtx.clearRect(0, 0, outW, outH);
      scaledCtx.drawImage(this.canvas, 0, 0, outW, outH);
      const imageData = scaledCtx.getImageData(0, 0, outW, outH);
      const transferableBuffer = Uint8Array.from(imageData.data).buffer;
      rawFrames.push(transferableBuffer);
    }

    const workerPath = path.join(__dirname, 'gifWorker.js');

    return new Promise((resolve, reject) => {
      const worker = new Worker(workerPath, {
        workerData: {
          width: outW,
          height: outH,
          frames: rawFrames,
          delay,
          quality,
        },
        transferList: rawFrames,
      });

      worker.once('message', (gifUint8Array) => resolve(Buffer.from(gifUint8Array)));
      worker.once('error', reject);
      worker.once('exit', (code) => {
        if (code !== 0) reject(new Error(`GIF worker exited with code ${code}`));
      });
    });
  }
}