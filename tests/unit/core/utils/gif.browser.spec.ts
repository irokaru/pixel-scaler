import { describe, test, expect } from "vitest";

import {
  hasTransparentPixels,
  countUniqueColors,
  encodeAsGif,
  isAnimatedGif,
  decodeGifFrames,
} from "@/core/utils/gif";

import {
  create1pxGifFile,
  createAnimatedGifFile,
} from "../../../utils/imageTestHelper";

const GIF_HEADER = new Uint8Array([0x47, 0x49, 0x46, 0x38]); // "GIF8"

const generate300UniqueColorPixels = (): Uint8ClampedArray => {
  const data = new Uint8ClampedArray(300 * 4);
  for (let index = 0; index < 300; index++) {
    data[index * 4] = index % 256;
    data[index * 4 + 1] = Math.floor(index / 256);
    data[index * 4 + 2] = 0;
    data[index * 4 + 3] = 255;
  }
  return data;
};

describe("hasTransparentPixels", () => {
  test.each<{ description: string; pixels: number[]; expected: boolean }>([
    {
      description: "all pixels are fully opaque",
      pixels: [255, 0, 0, 255, 0, 255, 0, 255],
      expected: false,
    },
    {
      description: "at least one pixel is semi-transparent",
      pixels: [255, 0, 0, 255, 0, 0, 255, 128],
      expected: true,
    },
    {
      description: "all pixels are fully transparent",
      pixels: [255, 0, 0, 0, 0, 0, 255, 0],
      expected: true,
    },
  ])("should return $expected when $description", ({ pixels, expected }) => {
    const data = new Uint8ClampedArray(pixels);
    expect(hasTransparentPixels(data)).toBe(expected);
  });
});

describe("countUniqueColors", () => {
  test.each<{ description: string; data: Uint8ClampedArray; expected: number }>(
    [
      {
        description: "single-color image",
        data: new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255]),
        expected: 2,
      },
      {
        description: "3 distinct RGBA colors",
        data: new Uint8ClampedArray([
          255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
        ]),
        expected: 3,
      },
      {
        description: "more than 256 unique colors (capped at 256)",
        data: generate300UniqueColorPixels(),
        expected: 256,
      },
      {
        description: "pixels differing only in alpha treated as distinct",
        data: new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 0]),
        expected: 2,
      },
    ],
  )("should return $expected for $description", ({ data, expected }) => {
    expect(countUniqueColors(data)).toBe(expected);
  });
});

describe("isAnimatedGif", () => {
  test.each<{ description: string; file: File; expected: boolean }>([
    {
      description: "static (single-frame) GIF",
      file: create1pxGifFile(),
      expected: false,
    },
    {
      description: "animated (multi-frame) GIF",
      file: createAnimatedGifFile(),
      expected: true,
    },
  ])("should return $expected for $description", async ({ file, expected }) => {
    const result = await isAnimatedGif(file);
    expect(result).toBe(expected);
  });
});

describe("decodeGifFrames", () => {
  test("returns correct number of frames for animated GIF", async () => {
    const file = createAnimatedGifFile();
    const { frames, width, height } = await decodeGifFrames(file);

    expect(frames.length).toBe(2);
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
  });

  test("each frame has ImageData and delay", async () => {
    const file = createAnimatedGifFile();
    const { frames } = await decodeGifFrames(file);

    for (const frame of frames) {
      expect(frame.imageData).toBeInstanceOf(ImageData);
      expect(frame.delay).toBeGreaterThan(0);
    }
  });

  test("delay matches the value encoded in the source GIF (ms)", async () => {
    // createAnimatedGifFile() encodes each frame with delay=100ms
    // gifuct-js returns delay in ms; decodeGifFrames must not multiply again
    const file = createAnimatedGifFile();
    const { frames } = await decodeGifFrames(file);

    expect(frames[0].delay).toBe(100);
    expect(frames[1].delay).toBe(100);
  });

  test("frame imageData dimensions match GIF logical screen", async () => {
    const file = createAnimatedGifFile();
    const { frames, width, height } = await decodeGifFrames(file);

    for (const frame of frames) {
      expect(frame.imageData.width).toBe(width);
      expect(frame.imageData.height).toBe(height);
    }
  });
});

describe("encodeAsGif", () => {
  const rgbKey = (r: number, g: number, b: number): number =>
    (r << 16) | (g << 8) | b;

  const collectOpaqueKeys = (
    frames: { imageData: ImageData }[],
  ): Set<number> => {
    const keys = new Set<number>();
    for (const frame of frames) {
      const pixels = frame.imageData.data;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index + 3] < 128) continue;
        keys.add(rgbKey(pixels[index], pixels[index + 1], pixels[index + 2]));
      }
    }
    return keys;
  };

  const createImageData = (
    width: number,
    height: number,
    alpha = 255,
  ): ImageData => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < data.length; index += 4) {
      data[index] = 255; // R
      data[index + 1] = 0; // G
      data[index + 2] = 0; // B
      data[index + 3] = alpha; // A
    }
    return new ImageData(data, width, height);
  };

  test.each<{ description: string; alpha: number }>([
    { description: "opaque image", alpha: 255 },
    { description: "fully transparent image", alpha: 0 },
  ])(
    "should produce valid GIF file for single-frame $description",
    async ({ alpha }) => {
      const imageData = createImageData(4, 4, alpha);
      const file = encodeAsGif([{ imageData, delay: 100 }], "test.gif");

      expect(file.name).toBe("test.gif");
      expect(file.type).toBe("image/gif");

      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      expect(bytes.subarray(0, 4)).toEqual(GIF_HEADER);
    },
  );

  test("multi-frame GIF preserves frame count and delays after round-trip decode", async () => {
    const frame1 = createImageData(2, 2, 255);
    const frame2 = createImageData(2, 2, 128);
    const file = encodeAsGif(
      [
        { imageData: frame1, delay: 100 },
        { imageData: frame2, delay: 200 },
      ],
      "animated.gif",
    );

    // re-decode via the same decodeGifFrames to verify GIF content
    const { frames } = await decodeGifFrames(file);

    expect(frames.length).toBe(2);
    // gifenc stores delay in centiseconds (/10), gifuct-js restores to ms (x10)
    // so 100ms and 200ms must survive the round-trip exactly
    expect(frames[0].delay).toBe(100);
    expect(frames[1].delay).toBe(200);
  });

  test("keeps close but distinct colors as separate entries after round-trip decode", async () => {
    const data = new Uint8ClampedArray([96, 0, 0, 255, 100, 0, 0, 255]);
    const imageData = new ImageData(data, 2, 1);
    const file = encodeAsGif([{ imageData, delay: 100 }], "close-colors.gif");

    const { frames } = await decodeGifFrames(file);
    const decodedKeys = collectOpaqueKeys(frames);

    expect(decodedKeys.has(rgbKey(96, 0, 0))).toBe(true);
    expect(decodedKeys.has(rgbKey(100, 0, 0))).toBe(true);
  });

  test("round-trips all 256 opaque colors with the palette intact", async () => {
    const width = 16;
    const height = 16;
    const data = new Uint8ClampedArray(width * height * 4);
    const expectedKeys = new Set<number>();
    for (let pixel = 0; pixel < width * height; pixel++) {
      const r = pixel;
      const g = (pixel * 2) % 256;
      const b = (pixel * 3) % 256;
      data[pixel * 4] = r;
      data[pixel * 4 + 1] = g;
      data[pixel * 4 + 2] = b;
      data[pixel * 4 + 3] = 255;
      expectedKeys.add(rgbKey(r, g, b));
    }
    expect(expectedKeys.size).toBe(256);
    const file = encodeAsGif(
      [{ imageData: new ImageData(data, width, height), delay: 100 }],
      "full-palette.gif",
    );

    const { frames } = await decodeGifFrames(file);

    expect(collectOpaqueKeys(frames)).toEqual(expectedKeys);
  });
});
