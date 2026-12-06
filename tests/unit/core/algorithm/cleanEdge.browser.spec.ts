import { afterEach, describe, expect, test } from "vitest";

import { cleanEdge } from "@/core/algorithm/cleanEdge";
import { ScaleError } from "@/core/models/errors/ScaleError";
import type { PSImageDataObject } from "@/types/convert";

import { createMockPSImageDataObject } from "./helpers";

const withImageData = (
  base: PSImageDataObject,
  imageData: ImageData,
): PSImageDataObject => {
  return {
    ...base,
    imageData,
    width: imageData.width,
    height: imageData.height,
  };
};

const createSolidPSImageDataObject = async (
  rgba: [number, number, number, number],
): Promise<PSImageDataObject> => {
  const width = 4;
  const height = 4;
  const base = await createMockPSImageDataObject(width, height);
  const imageData = new ImageData(width, height);
  for (let index = 0; index < width * height; index++) {
    imageData.data[index * 4] = rgba[0];
    imageData.data[index * 4 + 1] = rgba[1];
    imageData.data[index * 4 + 2] = rgba[2];
    imageData.data[index * 4 + 3] = rgba[3];
  }
  return withImageData(base, imageData);
};

const canonicalKey = (r: number, g: number, b: number, a: number): string => {
  return a === 0 ? "0,0,0,0" : `${r},${g},${b},${a}`;
};

const paletteOf = (imageData: ImageData): Set<string> => {
  const palette = new Set<string>();
  for (let index = 0; index < imageData.data.length; index += 4) {
    palette.add(
      canonicalKey(
        imageData.data[index],
        imageData.data[index + 1],
        imageData.data[index + 2],
        imageData.data[index + 3],
      ),
    );
  }
  return palette;
};

const expectPaletteSubset = (input: ImageData, output: ImageData): void => {
  const inputPalette = paletteOf(input);
  const outputPalette = paletteOf(output);
  for (const color of outputPalette) {
    expect(inputPalette.has(color)).toBe(true);
  }
};

type RGBA = [number, number, number, number];

const NOISE_COLORS: RGBA[] = [
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
  [255, 255, 0, 255],
  [255, 0, 255, 255],
  [0, 255, 255, 255],
  [255, 255, 255, 255],
  [0, 0, 0, 255],
];

const createPatternPSImageDataObject = async (
  width: number,
  height: number,
  fill: (x: number, y: number) => RGBA,
): Promise<PSImageDataObject> => {
  const base = await createMockPSImageDataObject(width, height);
  const imageData = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const [r, g, b, a] = fill(x, y);
      imageData.data[offset] = r;
      imageData.data[offset + 1] = g;
      imageData.data[offset + 2] = b;
      imageData.data[offset + 3] = a;
    }
  }
  return withImageData(base, imageData);
};

// Byte content the algorithm compares against: fully transparent
// pixels are canonicalized to 0 (premultiplied upload equivalent).
const canonicalBytes = (imageData: ImageData): number[] => {
  const bytes = [...imageData.data];
  for (let index = 0; index < bytes.length; index += 4) {
    if (bytes[index + 3] !== 0) continue;
    bytes[index] = 0;
    bytes[index + 1] = 0;
    bytes[index + 2] = 0;
  }
  return bytes;
};

const createTransparentSprite = async (): Promise<PSImageDataObject> => {
  return createPatternPSImageDataObject(8, 8, (x, y) => {
    const isInBlock = x >= 2 && x < 6 && y >= 2 && y < 6;
    // Non-zero RGB under alpha 0 exercises the canonicalization path.
    return isInBlock ? [255, 0, 0, 255] : [123, 45, 67, 0];
  });
};

describe("cleanEdge", () => {
  let revokeUrls: string[] = [];

  afterEach(() => {
    for (const url of revokeUrls) {
      URL.revokeObjectURL(url);
    }
    revokeUrls = [];
  });

  describe("valid scaling", () => {
    test.each<{
      description: string;
      inputWidth: number;
      inputHeight: number;
      originalPixelSize: number;
      scalePercentage: number;
      expectedWidth: number;
      expectedHeight: number;
    }>([
      {
        description: "should scale image to 200% using cleanEdge algorithm",
        inputWidth: 4,
        inputHeight: 4,
        originalPixelSize: 1,
        scalePercentage: 200,
        expectedWidth: 8,
        expectedHeight: 8,
      },
      {
        description: "should scale image to 300% using cleanEdge algorithm",
        inputWidth: 4,
        inputHeight: 4,
        originalPixelSize: 1,
        scalePercentage: 300,
        expectedWidth: 12,
        expectedHeight: 12,
      },
      {
        description: "should scale image to 400% using cleanEdge algorithm",
        inputWidth: 4,
        inputHeight: 4,
        originalPixelSize: 1,
        scalePercentage: 400,
        expectedWidth: 16,
        expectedHeight: 16,
      },
      {
        description: "should scale image to 150% using cleanEdge algorithm",
        inputWidth: 4,
        inputHeight: 4,
        originalPixelSize: 1,
        scalePercentage: 150,
        expectedWidth: 6,
        expectedHeight: 6,
      },
      {
        description: "should scale image to 250% using cleanEdge algorithm",
        inputWidth: 4,
        inputHeight: 4,
        originalPixelSize: 1,
        scalePercentage: 250,
        expectedWidth: 10,
        expectedHeight: 10,
      },
      {
        description: "should scale image to 800% using cleanEdge algorithm",
        inputWidth: 4,
        inputHeight: 4,
        originalPixelSize: 1,
        scalePercentage: 800,
        expectedWidth: 32,
        expectedHeight: 32,
      },
      {
        description: "should scale image to 1600% using cleanEdge algorithm",
        inputWidth: 4,
        inputHeight: 4,
        originalPixelSize: 1,
        scalePercentage: 1600,
        expectedWidth: 64,
        expectedHeight: 64,
      },
      {
        description: "should handle rectangular images with valid dimensions",
        inputWidth: 6,
        inputHeight: 4,
        originalPixelSize: 1,
        scalePercentage: 200,
        expectedWidth: 12,
        expectedHeight: 8,
      },
      {
        description: "should handle 1x1 source images",
        inputWidth: 1,
        inputHeight: 1,
        originalPixelSize: 1,
        scalePercentage: 400,
        expectedWidth: 4,
        expectedHeight: 4,
      },
    ])(
      "$description",
      async ({
        inputWidth,
        inputHeight,
        originalPixelSize,
        scalePercentage,
        expectedWidth,
        expectedHeight,
      }) => {
        const inputImageData = await createMockPSImageDataObject(
          inputWidth,
          inputHeight,
          originalPixelSize,
          "pixelart",
        );

        const result = await cleanEdge(inputImageData, scalePercentage);

        expect(result.width).toBe(expectedWidth);
        expect(result.height).toBe(expectedHeight);
        expect(result.width).toBe(result.imageData!.width);
        expect(result.height).toBe(result.imageData!.height);
        expect(result.imageData!.data.length).toBe(
          expectedWidth * expectedHeight * 4,
        );
        expect(result.originalPixelSize).toBe(originalPixelSize);
      },
    );

    test("should generate valid image data after cleanEdge scaling", async () => {
      const originalPixelSize = 1;
      const inputImageData = await createMockPSImageDataObject(
        2,
        2,
        originalPixelSize,
        "pixelart",
      );

      const result = await cleanEdge(inputImageData, 200);

      expect(result.imageData).toBeInstanceOf(ImageData);
      expect(result.imageData!.width).toBe(4);
      expect(result.imageData!.height).toBe(4);
      expect(result.imageData!.data.length).toBe(4 * 4 * 4); // width * height * 4 (RGBA)

      // Test if generated URL is valid
      const url = result.url;
      expect(url).toMatch(/^data:image\/png;base64,/);

      const img = new Image();
      img.src = url;
      await img.decode();

      revokeUrls.push(url);
    });

    test.each<{
      description: string;
      build: () => Promise<PSImageDataObject>;
      expectedWidth: number;
      expectedHeight: number;
    }>([
      {
        description: "8x8 checkerboard",
        build: () =>
          createPatternPSImageDataObject(8, 8, (x, y) =>
            (x + y) % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255],
          ),
        expectedWidth: 8,
        expectedHeight: 8,
      },
      {
        description: "1px diagonal",
        build: () =>
          createPatternPSImageDataObject(8, 8, (x, y) =>
            x === y ? [255, 255, 255, 255] : [0, 0, 0, 255],
          ),
        expectedWidth: 8,
        expectedHeight: 8,
      },
      {
        description: "random 8-colour noise",
        build: () =>
          createPatternPSImageDataObject(8, 8, (x, y) => {
            // Deterministic hash: same bytes on every run, no shared PRNG state.
            let hash = Math.trunc(x * 374_761_393 + y * 668_265_263 + 974_634);
            hash = Math.imul(hash ^ (hash >>> 13), 1_274_121_777);
            return NOISE_COLORS[Math.abs(hash) % NOISE_COLORS.length]!;
          }),
        expectedWidth: 8,
        expectedHeight: 8,
      },
      {
        description: "transparent-background sprite",
        build: () => createTransparentSprite(),
        expectedWidth: 8,
        expectedHeight: 8,
      },
      {
        description: "1x1",
        build: () =>
          createPatternPSImageDataObject(1, 1, () => [120, 210, 130, 255]),
        expectedWidth: 1,
        expectedHeight: 1,
      },
      {
        description: "2x1",
        build: () =>
          createPatternPSImageDataObject(2, 1, (x) =>
            x === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255],
          ),
        expectedWidth: 2,
        expectedHeight: 1,
      },
      {
        description: "1x2",
        build: () =>
          createPatternPSImageDataObject(1, 2, (_x, y) =>
            y === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255],
          ),
        expectedWidth: 1,
        expectedHeight: 2,
      },
      {
        description: "rectangular 6x4 source",
        build: () =>
          createPatternPSImageDataObject(6, 4, (x, y) =>
            (x + y) % 2 === 0 ? [255, 0, 0, 255] : [0, 255, 0, 255],
          ),
        expectedWidth: 6,
        expectedHeight: 4,
      },
    ])(
      "should return the $description unchanged at 100%",
      async ({ build, expectedWidth, expectedHeight }) => {
        const inputImageData = await build();

        const result = await cleanEdge(inputImageData, 100);

        expect(result.width).toBe(expectedWidth);
        expect(result.height).toBe(expectedHeight);
        expect([...result.imageData!.data]).toEqual(
          canonicalBytes(inputImageData.imageData!),
        );
      },
    );

    test("should return the doubled diagonal unchanged at 100% with originalPixelSize 2", async () => {
      const inputImageData = await createPatternPSImageDataObject(
        4,
        4,
        (x, y) =>
          Math.floor(x / 2) === Math.floor(y / 2)
            ? [255, 255, 255, 255]
            : [0, 0, 0, 255],
      );
      inputImageData.originalPixelSize = 2;

      const result = await cleanEdge(inputImageData, 100);

      expect(result.width).toBe(4);
      expect(result.height).toBe(4);
      expect([...result.imageData!.data]).toEqual(
        canonicalBytes(inputImageData.imageData!),
      );
    });
  });

  describe("rectangular at non-integer scales", () => {
    test.each<{
      description: string;
      inputWidth: number;
      inputHeight: number;
      scalePercentage: number;
      expectedWidth: number;
      expectedHeight: number;
    }>([
      {
        description: "6x4 at 150%",
        inputWidth: 6,
        inputHeight: 4,
        scalePercentage: 150,
        expectedWidth: 9,
        expectedHeight: 6,
      },
      {
        description: "7x5 at 250%",
        inputWidth: 7,
        inputHeight: 5,
        scalePercentage: 250,
        expectedWidth: 18,
        expectedHeight: 13,
      },
    ])(
      "should scale $description to the rounded dimensions with input-only colors",
      async ({
        inputWidth,
        inputHeight,
        scalePercentage,
        expectedWidth,
        expectedHeight,
      }) => {
        const inputImageData = await createMockPSImageDataObject(
          inputWidth,
          inputHeight,
          1,
          "pixelart",
        );

        const result = await cleanEdge(inputImageData, scalePercentage);

        expect(result.width).toBe(expectedWidth);
        expect(result.height).toBe(expectedHeight);

        expectPaletteSubset(inputImageData.imageData!, result.imageData!);
      },
    );

    test("should render exactly the capped dimensions for 30x10 Pixel=2 at 205%", async () => {
      const inputImageData = await createPatternPSImageDataObject(
        30,
        10,
        (x, y) => ((x + y) % 2 === 0 ? [255, 0, 0, 255] : [0, 255, 0, 255]),
      );
      inputImageData.originalPixelSize = 2;

      const result = await cleanEdge(inputImageData, 205);

      // Math.round(30 * 205 / 100) x Math.round(10 * 205 / 100)
      expect(result.width).toBe(62);
      expect(result.height).toBe(21);
      expect(result.imageData!.width).toBe(62);
      expect(result.imageData!.height).toBe(21);
    });

    test("should sample the next texel at exact source-pixel boundaries", async () => {
      const inputImageData = await createPatternPSImageDataObject(22, 1, (x) =>
        x < 13 ? [255, 0, 0, 255] : [0, 0, 255, 255],
      );

      const result = await cleanEdge(inputImageData, 250);

      expect(result.width).toBe(55);
      // Output column 32 maps exactly onto source x=13: (2*32+1)*22 / (2*55).
      const data = result.imageData!.data;
      const offset = 32 * 4;
      expect(data[offset]).toBe(0);
      expect(data[offset + 1]).toBe(0);
      expect(data[offset + 2]).toBe(255);
      expect(data[offset + 3]).toBe(255);
    });
  });

  describe("palette subset", () => {
    test.each([200, 300])(
      "should only output colors from the canonicalized input palette at %i%%",
      async (scalePercentage) => {
        const inputImageData = await createMockPSImageDataObject(
          4,
          4,
          1,
          "pixelart",
        );

        const result = await cleanEdge(inputImageData, scalePercentage);

        const inputPalette = paletteOf(inputImageData.imageData!);
        const outputPalette = paletteOf(result.imageData!);

        expect(outputPalette.size).toBeLessThanOrEqual(inputPalette.size);
        expectPaletteSubset(inputImageData.imageData!, result.imageData!);
      },
    );

    test.each([200, 300, 400, 250])(
      "should only output colors from the canonicalized transparent sprite at %i%%",
      async (scalePercentage) => {
        const inputImageData = await createTransparentSprite();

        const result = await cleanEdge(inputImageData, scalePercentage);

        expectPaletteSubset(inputImageData.imageData!, result.imageData!);
      },
    );
  });

  describe("transparency", () => {
    test("should keep a fully transparent input transparent", async () => {
      const inputImageData = await createSolidPSImageDataObject([0, 0, 0, 0]);

      const result = await cleanEdge(inputImageData, 200);

      expect(result.width).toBe(8);
      expect(result.height).toBe(8);
      expect(result.imageData!.data.every((value) => value === 0)).toBe(true);
    });

    test("should not gain transparent border pixels from an opaque image", async () => {
      const inputImageData = await createMockPSImageDataObject(
        4,
        4,
        1,
        "pixelart",
      );

      const result = await cleanEdge(inputImageData, 400);

      const data = result.imageData!.data;
      for (let index = 3; index < data.length; index += 4) {
        expect(data[index]).toBe(255);
      }
    });

    test("should render a semi-transparent edge case deterministically", async () => {
      const base = await createMockPSImageDataObject(4, 4);
      const imageData = new ImageData(4, 4);
      const setPixel = (
        x: number,
        y: number,
        rgba: [number, number, number, number],
      ) => {
        const offset = (y * 4 + x) * 4;
        imageData.data[offset] = rgba[0];
        imageData.data[offset + 1] = rgba[1];
        imageData.data[offset + 2] = rgba[2];
        imageData.data[offset + 3] = rgba[3];
      };
      setPixel(1, 1, [255, 0, 0, 255]);
      setPixel(2, 1, [255, 0, 0, 255]);
      setPixel(1, 2, [255, 0, 0, 255]);
      setPixel(2, 2, [255, 0, 0, 255]);
      setPixel(0, 0, [0, 0, 255, 128]);
      const inputImageData = withImageData(base, imageData);

      const first = await cleanEdge(inputImageData, 200);
      const second = await cleanEdge(inputImageData, 200);

      expect(first.width).toBe(8);
      expect(first.height).toBe(8);
      expect([...first.imageData!.data]).toEqual([...second.imageData!.data]);

      // cleanEdge only copies input texels, never blends, so every output
      // alpha must already exist in the input.
      const inputAlphas = new Set<number>();
      const inputBytes = inputImageData.imageData!.data;
      for (let index = 3; index < inputBytes.length; index += 4) {
        inputAlphas.add(inputBytes[index]!);
      }
      const outputBytes = first.imageData!.data;
      for (let index = 3; index < outputBytes.length; index += 4) {
        expect(inputAlphas.has(outputBytes[index]!)).toBe(true);
      }

      // The central 2x2 opaque block scales to 4x4 at 200% and stays opaque.
      for (let y = 2; y < 6; y++) {
        for (let x = 2; x < 6; x++) {
          expect(outputBytes[(y * 8 + x) * 4 + 3]).toBe(255);
        }
      }

      // An alpha-blending regression would create a new colour, so the
      // output palette must stay within the canonicalized input palette.
      expectPaletteSubset(inputImageData.imageData!, first.imageData!);
    });

    test("should preserve a low-alpha pixel through the Pixel=2 pre-downscale", async () => {
      const base = await createMockPSImageDataObject(2, 2);
      const imageData = new ImageData(2, 2);
      const colors: RGBA[] = [
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0, 0, 255, 255],
        [17, 33, 65, 1],
      ];
      for (const [index, color] of colors.entries()) {
        imageData.data[index * 4] = color[0];
        imageData.data[index * 4 + 1] = color[1];
        imageData.data[index * 4 + 2] = color[2];
        imageData.data[index * 4 + 3] = color[3];
      }
      const inputImageData = withImageData(base, imageData);
      inputImageData.originalPixelSize = 2;

      const result = await cleanEdge(inputImageData, 200);

      // The block center (1,1) holds the low-alpha pixel; the 1x1 base
      // renders uniformly, so every output pixel must match it exactly.
      expect(result.width).toBe(4);
      expect(result.height).toBe(4);
      const output = result.imageData!.data;
      const expected = new Uint8ClampedArray(4 * 4 * 4);
      for (let pixel = 0; pixel < 4 * 4; pixel++) {
        expected.set([17, 33, 65, 1], pixel * 4);
      }
      expect([...output]).toEqual([...expected]);
    });

    test.each([1, 2])(
      "should preserve a uniform low-alpha color with originalPixelSize %i",
      async (originalPixelSize) => {
        const base = await createMockPSImageDataObject(2, 2);
        const imageData = new ImageData(2, 2);
        for (let index = 0; index < 4; index++) {
          imageData.data[index * 4] = 17;
          imageData.data[index * 4 + 1] = 33;
          imageData.data[index * 4 + 2] = 65;
          imageData.data[index * 4 + 3] = 1;
        }
        const inputImageData = withImageData(base, imageData);
        inputImageData.originalPixelSize = originalPixelSize;

        const result = await cleanEdge(inputImageData, 200);

        expect(result.width).toBe(4);
        expect(result.height).toBe(4);
        const output = result.imageData!.data;
        const expected = new Uint8ClampedArray(4 * 4 * 4);
        for (let pixel = 0; pixel < 4 * 4; pixel++) {
          expected.set([17, 33, 65, 1], pixel * 4);
        }
        expect([...output]).toEqual([...expected]);
      },
    );
  });

  describe("error handling", () => {
    test.each<{
      description: string;
      inputWidth: number;
      inputHeight: number;
      originalPixelSize: number;
    }>([
      {
        description:
          "should throw ScaleError for invalid image size (width not multiple of originalPixelSize)",
        inputWidth: 4,
        inputHeight: 6,
        originalPixelSize: 3,
      },
      {
        description:
          "should throw ScaleError for invalid image size (height not multiple of originalPixelSize)",
        inputWidth: 6,
        inputHeight: 4,
        originalPixelSize: 3,
      },
      {
        description:
          "should throw ScaleError for invalid image size (both dimensions invalid)",
        inputWidth: 4,
        inputHeight: 5,
        originalPixelSize: 3,
      },
    ])(
      "$description",
      async ({ inputWidth, inputHeight, originalPixelSize }) => {
        const inputImageData = await createMockPSImageDataObject(
          inputWidth,
          inputHeight,
          originalPixelSize,
          "pixelart",
        );

        const result = cleanEdge(inputImageData, 200);
        await expect(result).rejects.toThrow(ScaleError);
        await expect(result).rejects.toThrow("invalid-image-size");
      },
    );

    test.each([100, 200])(
      "should throw ScaleError with invalid-image-size when imageData is null at %i%%",
      async (scaleSizePercent) => {
        const inputImageData = await createMockPSImageDataObject(
          4,
          4,
          1,
          "pixelart",
        );
        inputImageData.imageData = null;

        const result = cleanEdge(inputImageData, scaleSizePercent);
        await expect(result).rejects.toThrow(ScaleError);
        await expect(result).rejects.toThrow("invalid-image-size");
      },
    );

    test.each<{
      description: string;
      scaleSizePercent: number;
    }>([
      { description: "zero", scaleSizePercent: 0 },
      { description: "negative", scaleSizePercent: -200 },
      { description: "NaN", scaleSizePercent: NaN },
      { description: "Infinity", scaleSizePercent: Infinity },
    ])(
      "should throw ScaleError with unsupported-scale-size for $description scale percent",
      async ({ scaleSizePercent }) => {
        const inputImageData = await createMockPSImageDataObject(
          4,
          4,
          1,
          "pixelart",
        );

        const result = cleanEdge(inputImageData, scaleSizePercent);
        await expect(result).rejects.toThrow(ScaleError);
        await expect(result).rejects.toThrow("unsupported-scale-size");
      },
    );

    test("should carry the filename and originalPixelSize payload", async () => {
      const inputImageData = await createMockPSImageDataObject(
        4,
        5,
        3,
        "pixelart",
      );

      let caught: unknown;
      try {
        await cleanEdge(inputImageData, 200);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ScaleError);
      const scaleError = caught as ScaleError<"invalid-image-size">;
      expect(scaleError.code).toBe("invalid-image-size");
      expect(scaleError.params).toEqual({
        filename: inputImageData.data.name,
        originalPixelSize: inputImageData.originalPixelSize,
      });
    });
  });

  describe("output pixel cap", () => {
    test("should reject 128x128 at 10000% without allocating the output", async () => {
      const inputImageData = await createMockPSImageDataObject(
        128,
        128,
        1,
        "pixelart",
      );

      const result = cleanEdge(inputImageData, 10_000);
      await expect(result).rejects.toThrow(ScaleError);
      await expect(result).rejects.toThrow("unsupported-scale-size");
      let caught: unknown;
      try {
        await result;
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ScaleError);
      expect((caught as ScaleError<"unsupported-scale-size">).code).toBe(
        "unsupported-scale-size",
      );
    });

    test("should scale 128x128 at 400% below the cap", async () => {
      const inputImageData = await createMockPSImageDataObject(
        128,
        128,
        1,
        "pixelart",
      );

      const result = await cleanEdge(inputImageData, 400);

      expect(result.width).toBe(512);
      expect(result.height).toBe(512);
    });

    // Precedence: the 64M output cap is checked before validateImageSize.
    test("should reject an over-cap source with unsupported-scale-size even when not a multiple of Pixel", async () => {
      const inputImageData = await createMockPSImageDataObject(
        101,
        100,
        2,
        "pixelart",
      );

      const result = cleanEdge(inputImageData, 10_000);
      await expect(result).rejects.toThrow(ScaleError);
      let caught: unknown;
      try {
        await result;
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ScaleError);
      expect((caught as ScaleError<"unsupported-scale-size">).code).toBe(
        "unsupported-scale-size",
      );
    });
  });

  describe("originalPixelSize handling", () => {
    test("should downscale to the original pixel size first and preserve the palette", async () => {
      const inputImageData = await createMockPSImageDataObject(
        4,
        4,
        2,
        "pixelart",
      );

      const result = await cleanEdge(inputImageData, 200);

      expect(result.width).toBe(8);
      expect(result.height).toBe(8);
      expect(result.originalPixelSize).toBe(2);

      expectPaletteSubset(inputImageData.imageData!, result.imageData!);
    });

    test.each<{
      description: string;
      originalPixelSize: number;
      scalePercentage: number;
      expectedWidth: number;
      expectedHeight: number;
    }>([
      {
        description: "4x4 with originalPixelSize 2 at 100%",
        originalPixelSize: 2,
        scalePercentage: 100,
        expectedWidth: 4,
        expectedHeight: 4,
      },
      {
        description: "4x4 with originalPixelSize 2 at 300%",
        originalPixelSize: 2,
        scalePercentage: 300,
        expectedWidth: 12,
        expectedHeight: 12,
      },
      {
        description: "4x4 with originalPixelSize 4 at 100%",
        originalPixelSize: 4,
        scalePercentage: 100,
        expectedWidth: 4,
        expectedHeight: 4,
      },
      {
        description: "4x4 with originalPixelSize 4 at 200%",
        originalPixelSize: 4,
        scalePercentage: 200,
        expectedWidth: 8,
        expectedHeight: 8,
      },
    ])(
      "should lock originalPixelSize * scale semantics for $description",
      async ({
        originalPixelSize,
        scalePercentage,
        expectedWidth,
        expectedHeight,
      }) => {
        const inputImageData = await createMockPSImageDataObject(
          4,
          4,
          originalPixelSize,
          "pixelart",
        );

        const result = await cleanEdge(inputImageData, scalePercentage);

        expect(result.width).toBe(expectedWidth);
        expect(result.height).toBe(expectedHeight);
        expect(result.originalPixelSize).toBe(originalPixelSize);

        expectPaletteSubset(inputImageData.imageData!, result.imageData!);
      },
    );
  });

  describe("determinism", () => {
    test("should produce identical bytes across runs", async () => {
      const inputImageData = await createMockPSImageDataObject(
        4,
        4,
        1,
        "pixelart",
      );

      const first = await cleanEdge(inputImageData, 300);
      const second = await cleanEdge(inputImageData, 300);

      expect([...first.imageData!.data]).toEqual([...second.imageData!.data]);
    });
  });

  describe("mutation resistance", () => {
    test("should smooth a 4x4 diagonal beyond nearest-neighbor", async () => {
      const inputImageData = await createPatternPSImageDataObject(
        4,
        4,
        (x, y) => (x === y ? [255, 255, 255, 255] : [0, 0, 0, 255]),
      );

      const result = await cleanEdge(inputImageData, 200);

      expect(result.width).toBe(8);
      expect(result.height).toBe(8);

      const data = result.imageData!.data;
      const pixelAt = (x: number, y: number): string => {
        const offset = (y * 8 + x) * 4;
        return canonicalKey(
          data[offset]!,
          data[offset + 1]!,
          data[offset + 2]!,
          data[offset + 3]!,
        );
      };

      let whiteCount = 0;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          if (pixelAt(x, y) === "255,255,255,255") whiteCount++;
        }
      }

      // Nearest-neighbor would keep exactly 16 white pixels.
      expect(whiteCount).toBe(22);
      expect(pixelAt(2, 1)).toBe("255,255,255,255");
      expect(pixelAt(1, 2)).toBe("255,255,255,255");
    });

    test("should smooth a 2:1 slope via the shallow-slant slice", async () => {
      // 8x8 filled wedge with a 2:1 sloped edge (white where x >= 2*y).
      // A 2:1 slope satisfies the lower shallow-slant preconditions
      // (f == d == db along the edge), unlike the 1px 45-degree diagonal
      // above, so these pixels are produced by that slice path rather
      // than nearest-neighbor or the 45-degree slice (branch attribution
      // verified with temporary slice instrumentation).
      const inputImageData = await createPatternPSImageDataObject(
        8,
        8,
        (x, y) => (x >= 2 * y ? [255, 255, 255, 255] : [0, 0, 0, 255]),
      );

      const result = await cleanEdge(inputImageData, 200);

      expect(result.width).toBe(16);
      expect(result.height).toBe(16);

      const data = result.imageData!.data;
      const pixelAt = (x: number, y: number): string => {
        const offset = (y * 16 + x) * 4;
        return canonicalKey(
          data[offset]!,
          data[offset + 1]!,
          data[offset + 2]!,
          data[offset + 3]!,
        );
      };

      // Nearest-neighbor would leave (3,2) black and (4,3) white;
      // the shallow-slant slice flips both along the 2:1 edge.
      expect(pixelAt(3, 2)).toBe("255,255,255,255");
      expect(pixelAt(4, 3)).toBe("0,0,0,255");
      expect(pixelAt(7, 4)).toBe("255,255,255,255");
    });
  });
});
