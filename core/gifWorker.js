import { parentPort, workerData } from 'worker_threads';
import GIFEncoder from 'gif-encoder-2';

const { width, height, frames, delay, quality } = workerData;

const encoder = new GIFEncoder(width, height, 'octree', true);
encoder.setDelay(delay);
encoder.setRepeat(0);
encoder.setQuality(quality);
encoder.start();

for (const frameBuffer of frames) {
  encoder.addFrame(new Uint8ClampedArray(frameBuffer));
}

encoder.finish();
const gifData = encoder.out.getData();

parentPort.postMessage(gifData);