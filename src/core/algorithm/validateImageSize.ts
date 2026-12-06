import type { PSImageDataObject } from "@/types/convert";

/**
Validates if the dimensions of the input image are multiples of the original pixel size.

@param inputImageData - The input image data containing width, height, and original pixel size.
@returns `true` if both the width and height of the image are multiples of the original pixel size, otherwise `false`.
*/
export const validateImageSize = (inputImageData: PSImageDataObject) => {
  const widthModule = inputImageData.width % inputImageData.originalPixelSize;
  const heightModule = inputImageData.height % inputImageData.originalPixelSize;

  return widthModule === 0 && heightModule === 0;
};
