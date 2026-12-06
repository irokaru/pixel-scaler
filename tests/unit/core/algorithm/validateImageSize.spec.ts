import { describe, expect, test } from "vitest";

import { validateImageSize } from "@/core/algorithm/validateImageSize";
import type { PSImageDataObject } from "@/types/convert";

const stubImage = (
  width: number,
  height: number,
  originalPixelSize: number,
): PSImageDataObject => {
  return { width, height, originalPixelSize } as unknown as PSImageDataObject;
};

describe("validateImageSize", () => {
  test("returns true when both dimensions are multiples of the original pixel size", () => {
    expect(validateImageSize(stubImage(4, 6, 2))).toBe(true);
  });

  test("returns false when the width is not a multiple of the original pixel size", () => {
    expect(validateImageSize(stubImage(5, 6, 2))).toBe(false);
  });

  test("returns false when the height is not a multiple of the original pixel size", () => {
    expect(validateImageSize(stubImage(6, 7, 3))).toBe(false);
  });

  test("returns false when neither dimension is a multiple of the original pixel size", () => {
    expect(validateImageSize(stubImage(5, 7, 3))).toBe(false);
  });
});
