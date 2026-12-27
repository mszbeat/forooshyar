import { silkColor, type SilkPalette } from './silk-wave';

// The CPU renderer is needed only on devices without a working WebGL context.
type Frame = { width: number; height: number; phase: number; palette: SilkPalette; layer: number };
self.onmessage = ({ data }: MessageEvent<Frame>) => {
  const { width, height, phase, palette, layer } = data;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, index = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = silkColor(x / width, y / height, phase, palette);
      pixels[index++] = color[0];
      pixels[index++] = color[1];
      pixels[index++] = color[2];
      pixels[index++] = 255;
    }
  }
  self.postMessage({ width, height, layer, pixels }, { transfer: [pixels.buffer] });
};
