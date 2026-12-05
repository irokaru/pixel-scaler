/*** MIT LICENSE
Copyright (c) 2022 torcado

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.
***/

/**
CPU port of cleanEdge (https://gist.github.com/torcado194/e2794f5a4b22049ac0a41f972d14c329,
pinned revision c63c342777c774b7bc62c7959adb3cad8eba17d9).

Sampling mapping shipped: the demo/Godot floor-based mapping. For each output
pixel center, `s = (o + 0.5) / outSize * srcSize`, the source texel is
`floor(s)` and the sub-pixel position is `fract(s)`. The pinned gist writes
`size = iResolution.xy` (degenerate 1:1 identity) and `px = ceil(px) - 0.5`,
which breaks 4-connectivity at non-integer scales such as 2.5x by assigning
exact source-pixel boundaries to the previous texel; the floor mapping assigns
them to the next texel instead. The two mappings are byte-identical at integer
scales and differ only at exact boundaries otherwise.
pointDir uses JS Math.round (half up), matching the Godot shader; the pinned
Shadertoy GLSL round is half even and may pick the mirrored direction at
exact .5 positions.

Other port choices: texture lookups clamp to the edge (never sample outside
the image); fully transparent input pixels are canonicalized to 0 (matching
the reference demo's premultiplied upload); distances are compared in byte
units with EPS rescaled accordingly; `higher()` compares squared RGB
distances to white (order-equivalent); `similar()` is exact RGBA equality.
*/

import { validateImageSize } from "@/core/algorithm/validateImageSize";
import { ScaleError } from "@/core/models/errors/ScaleError";
import { createPSImageDataFromImageData } from "@/core/models/InputImageData";
import type { PSImageDataObject } from "@/types/convert";

// shortcut: 64M output-pixel guard (~512MB peak at 8B/px); revisit if a Worker or streaming path lands.
const MAX_OUTPUT_PIXELS = 64_000_000;

/**
Scales an input image using the cleanEdge algorithm and returns the resized image data.

@param inputImageData - The input image data object containing the image to be scaled.
@param scaleSizePercent - The scaling percentage to apply to the image.
@returns A promise that resolves to the resized image data object.
@throws {ScaleError} If the input image size is invalid.
*/
// shortcut: naive per-pixel CPU port, ~0.4us per output pixel; move to palette-index tables or a Worker if large images/GIFs cause jank.
export const cleanEdge = async (
  inputImageData: PSImageDataObject,
  scaleSizePercent: number,
): Promise<PSImageDataObject> => {
  if (!Number.isFinite(scaleSizePercent) || scaleSizePercent <= 0) {
    throw new ScaleError("unsupported-scale-size", { scaleSizePercent });
  }
  // Order: percent validation, then output cap, then image-size validation.
  // The cap dimensions are the rendered dimensions (passed to the kernel below),
  // so the guard matches the allocated output exactly.
  const outW = Math.max(
    1,
    Math.round((inputImageData.width * scaleSizePercent) / 100),
  );
  const outH = Math.max(
    1,
    Math.round((inputImageData.height * scaleSizePercent) / 100),
  );
  if (outW * outH > MAX_OUTPUT_PIXELS) {
    throw new ScaleError("unsupported-scale-size", { scaleSizePercent });
  }
  if (!validateImageSize(inputImageData)) {
    throw new ScaleError("invalid-image-size", {
      filename: inputImageData.data.name,
      originalPixelSize: inputImageData.originalPixelSize,
    });
  }

  // Scaled entries discard pixel data to free memory, so imageData can be null.
  const source = inputImageData.imageData;
  if (!source) {
    throw new ScaleError("invalid-image-size", {
      filename: inputImageData.data.name,
      originalPixelSize: inputImageData.originalPixelSize,
    });
  }

  if (scaleSizePercent === 100) {
    const bytes = new Uint8ClampedArray(source.data);
    for (let index = 0; index < bytes.length; index += 4) {
      if (bytes[index + 3] !== 0) continue;
      bytes[index] = 0;
      bytes[index + 1] = 0;
      bytes[index + 2] = 0;
    }
    return createPSImageDataFromImageData(
      new ImageData(bytes, source.width, source.height),
      inputImageData,
    );
  }

  const originalPixelSize = inputImageData.originalPixelSize;
  // NOTE: the pre-downscale is a direct center-sample per pixel block, not a
  // canvas resize, so low-alpha RGB survives without premultiplied rounding.
  const baseImageData =
    originalPixelSize > 1
      ? downscaleToPixelSize(source, originalPixelSize)
      : source;

  const uArray = new Uint32Array(
    baseImageData.data.buffer,
    baseImageData.data.byteOffset,
    baseImageData.data.byteLength / Uint32Array.BYTES_PER_ELEMENT,
  );
  if (uArray.length !== baseImageData.width * baseImageData.height) {
    throw new ScaleError("invalid-image-size", {
      filename: inputImageData.data.name,
      originalPixelSize: inputImageData.originalPixelSize,
    });
  }

  const { data, width, height } = applyCleanEdge(
    uArray,
    baseImageData.width,
    baseImageData.height,
    outW,
    outH,
    scaleSizePercent,
  );

  // NOTE: byte view over the kernel's buffer instead of a copy; the cast is
  // safe because `data` is a regular ArrayBuffer freshly allocated by the
  // kernel for this call, never shared and never reused after return.
  const byteArray = new Uint8ClampedArray(
    data.buffer as ArrayBuffer,
    data.byteOffset,
    data.byteLength,
  );
  const scaledImageData = new ImageData(byteArray, width, height);
  return createPSImageDataFromImageData(scaledImageData, inputImageData);
};

// NOTE: the section below is a 1:1 transcription of the cleanEdge GLSL shader
// (names, constants, branch structure), so the unicorn style rules that conflict
// with that transcription are disabled until the matching eslint-enable.
/* eslint-disable unicorn/consistent-boolean-name, unicorn/name-replacements, unicorn/no-constant-zero-expression, unicorn/no-useless-else, unicorn/no-zero-fractions, unicorn/prefer-modern-math-apis, unicorn/prefer-simplified-conditions, unicorn/prefer-ternary, no-useless-assignment */

type CleanEdgeResult = {
  data: Uint32Array;
  width: number;
  height: number;
};

const LINE_WIDTH = 1.0;
const SLOPE_MIN_WIDTH = 0.45;
const SLOPE_MAX_WIDTH = 1.142;
// 0.001 in normalized (0..1) RGBA units, expressed in byte units.
const EPS = 0.001 * 255;

// NOTE: packing is little-endian 0xAABBGGRR, so the bytes in memory are R,G,B,A,
// which is exactly what a Uint32Array view over ImageData gives on a little-endian host.
const R = (p: number) => p & 0xff;
const G = (p: number) => (p >>> 8) & 0xff;
const B = (p: number) => (p >>> 16) & 0xff;
const A = (p: number) => (p >>> 24) & 0xff;

// similarThreshold is fixed at 0 for v1, so "similar" is exact equality.
// (Both-fully-transparent is covered because transparent pixels are canonicalized to 0.)
const similar = (p: number, q: number): boolean => {
  return p === q;
};

const similar3 = (a: number, b: number, c: number): boolean => {
  return similar(a, b) && similar(b, c);
};

const similar4 = (a: number, b: number, c: number, d: number): boolean => {
  return similar(a, b) && similar(b, c) && similar(c, d);
};

// distance(vec4) in byte units (255x the shader's normalized units)
const cd = (p: number, q: number): number => {
  const dr = R(p) - R(q);
  const dg = G(p) - G(q);
  const db = B(p) - B(q);
  const da = A(p) - A(q);
  return Math.sqrt(dr * dr + dg * dg + db * db + da * da);
};

// higherColor is white (255,255,255). Squared distance preserves the ordering.
const higher = (p: number, q: number): boolean => {
  if (similar(p, q)) return false;
  const pa = A(p);
  const qa = A(q);
  if (pa === qa) {
    const pr = 255 - R(p);
    const pg = 255 - G(p);
    const pb = 255 - B(p);
    const qr = 255 - R(q);
    const qg = 255 - G(q);
    const qb = 255 - B(q);
    return pr * pr + pg * pg + pb * pb < qr * qr + qg * qg + qb * qb;
  }
  return pa > qa;
};

const distToLine = (
  tx: number,
  ty: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  dx: number,
  dy: number,
): number => {
  const lx = p2x - p1x;
  const ly = p2y - p1y;
  const nx = ly;
  const ny = -lx;
  const d1x = p1x - tx;
  const d1y = p1y - ty;
  const sign = nx * dx + ny * dy > 0 ? 1 : -1;
  const len = Math.sqrt(nx * nx + ny * ny);
  return sign * ((nx * d1x + ny * d1y) / len);
};

// Verbatim translation of sliceDist with SLOPE and CLEANUP defined.
// Parameter order is the shader's: ub, u, uf, uff, b, c, f, ff, db, d, df, dff, ddb, dd, ddf.
const sliceDist = (
  px: number,
  py: number,
  mainX: number,
  mainY: number,
  pdx: number,
  pdy: number,
  ub: number,
  u: number,
  uf: number,
  uff: number,
  b: number,
  c: number,
  f: number,
  ff: number,
  db: number,
  d: number,
  df: number,
  dff: number,
  ddb: number,
  dd: number,
  ddf: number,
): number => {
  const lw = Math.max(SLOPE_MIN_WIDTH, Math.min(SLOPE_MAX_WIDTH, LINE_WIDTH));
  const x = mainX * (px - 0.5) + 0.5;
  const y = mainY * (py - 0.5) + 0.5;
  const half = lw / 2;

  // edge detection
  const distAgainst =
    4 * cd(f, d) + cd(uf, c) + cd(c, db) + cd(ff, df) + cd(df, dd);
  const distTowards =
    4 * cd(c, df) + cd(u, f) + cd(f, dff) + cd(b, d) + cd(d, ddf);
  let shouldSlice =
    distAgainst < distTowards ||
    (distAgainst < distTowards + EPS && !higher(c, f));
  if (similar4(f, d, b, u) && similar4(uf, df, db, ub) && !similar(c, f)) {
    shouldSlice = false; // checkerboard edge case
  }
  if (!shouldSlice) return -1;

  let dist = 1.0;
  let flip = false;

  if (similar3(f, d, db) && !similar3(f, d, b) && !similar(uf, db)) {
    // lower shallow 2:1 slant
    if (similar(c, df) && higher(c, f)) {
      // single pixel wide diagonal, dont flip
    } else {
      // priority edge cases
      if (higher(c, f)) flip = true;
      if (similar(u, f) && !similar(c, df) && !higher(c, u)) flip = true;
    }
    if (flip) {
      dist =
        lw -
        distToLine(
          x,
          y,
          0.5 + 1.5 * pdx,
          0.5 - 1.0 * pdy,
          0.5 - 0.5 * pdx,
          0.5 + 0.0 * pdy,
          -pdx,
          -pdy,
        );
    } else {
      dist = distToLine(
        x,
        y,
        0.5 + 1.5 * pdx,
        0.5 + 0.0 * pdy,
        0.5 - 0.5 * pdx,
        0.5 + 1.0 * pdy,
        pdx,
        pdy,
      );
    }
    // cleanup slant transitions (shallow)
    if (
      !flip &&
      similar(c, uf) &&
      !(similar3(c, uf, uff) && !similar3(c, uf, ff) && !similar(d, uff))
    ) {
      const dist2 = distToLine(
        x,
        y,
        0.5 + 2.0 * pdx,
        0.5 - 1.0 * pdy,
        0.5 - 0.0 * pdx,
        0.5 + 1.0 * pdy,
        pdx,
        pdy,
      );
      dist = Math.min(dist, dist2);
    }
    dist -= half;
    return dist <= 0 ? (cd(c, f) <= cd(c, d) ? f : d) : -1;
  } else if (similar3(uf, f, d) && !similar3(u, f, d) && !similar(uf, db)) {
    // forward steep 2:1 slant
    if (similar(c, df) && higher(c, d)) {
      // single pixel wide diagonal, dont flip
    } else {
      // priority edge cases
      if (higher(c, d)) flip = true;
      if (similar(b, d) && !similar(c, df) && !higher(c, d)) flip = true;
    }
    if (flip) {
      dist =
        lw -
        distToLine(
          x,
          y,
          0.5 + 0.0 * pdx,
          0.5 - 0.5 * pdy,
          0.5 - 1.0 * pdx,
          0.5 + 1.5 * pdy,
          -pdx,
          -pdy,
        );
    } else {
      dist = distToLine(
        x,
        y,
        0.5 + 1.0 * pdx,
        0.5 - 0.5 * pdy,
        0.5 + 0.0 * pdx,
        0.5 + 1.5 * pdy,
        pdx,
        pdy,
      );
    }
    // cleanup slant transitions (steep)
    if (
      !flip &&
      similar(c, db) &&
      !(similar3(c, db, ddb) && !similar3(c, db, dd) && !similar(f, ddb))
    ) {
      const dist2 = distToLine(
        x,
        y,
        0.5 + 1.0 * pdx,
        0.5 + 0.0 * pdy,
        0.5 - 1.0 * pdx,
        0.5 + 2.0 * pdy,
        pdx,
        pdy,
      );
      dist = Math.min(dist, dist2);
    }
    dist -= half;
    return dist <= 0 ? (cd(c, f) <= cd(c, d) ? f : d) : -1;
  }

  if (similar(f, d)) {
    // 45 diagonal
    if (similar(c, df) && higher(c, f)) {
      // single pixel diagonal along neighbors, dont flip
      if (!similar(c, dd) && !similar(c, ff)) {
        // line against triple color stripe edge case
        flip = true;
      }
    } else {
      // priority edge cases
      if (higher(c, f)) flip = true;
      if (!similar(c, b) && similar4(b, f, d, u)) flip = true;
    }
    // single pixel 2:1 slope, dont flip
    if (
      ((similar(f, db) && similar3(u, f, df)) ||
        (similar(uf, d) && similar3(b, d, df))) &&
      !similar(c, df)
    ) {
      flip = true;
    }
    if (flip) {
      dist =
        lw -
        distToLine(
          x,
          y,
          0.5 + 1.0 * pdx,
          0.5 - 1.0 * pdy,
          0.5 - 1.0 * pdx,
          0.5 + 1.0 * pdy,
          -pdx,
          -pdy,
        );
    } else {
      dist = distToLine(
        x,
        y,
        0.5 + 1.0 * pdx,
        0.5 + 0.0 * pdy,
        0.5 + 0.0 * pdx,
        0.5 + 1.0 * pdy,
        pdx,
        pdy,
      );
    }
    // cleanup slant transitions
    if (
      !flip &&
      similar3(c, uf, uff) &&
      !similar3(c, uf, ff) &&
      !similar(d, uff)
    ) {
      const dist2 = distToLine(
        x,
        y,
        0.5 + 1.5 * pdx,
        0.5 + 0.0 * pdy,
        0.5 - 0.5 * pdx,
        0.5 + 1.0 * pdy,
        pdx,
        pdy,
      );
      dist = Math.max(dist, dist2);
    }
    if (
      !flip &&
      similar3(ddb, db, c) &&
      !similar3(dd, db, c) &&
      !similar(ddb, f)
    ) {
      const dist2 = distToLine(
        x,
        y,
        0.5 + 1.0 * pdx,
        0.5 - 0.5 * pdy,
        0.5 + 0.0 * pdx,
        0.5 + 1.5 * pdy,
        pdx,
        pdy,
      );
      dist = Math.max(dist, dist2);
    }
    dist -= half;
    return dist <= 0 ? (cd(c, f) <= cd(c, d) ? f : d) : -1;
  }

  if (similar3(ff, df, d) && !similar3(ff, df, c) && !similar(uff, d)) {
    // far corner of shallow slant
    if (similar(f, dff) && higher(f, ff)) {
      // single pixel wide diagonal, dont flip
    } else {
      // priority edge cases
      if (higher(f, ff)) flip = true;
      if (similar(uf, ff) && !similar(f, dff) && !higher(f, uf)) flip = true;
    }
    if (flip) {
      dist =
        lw -
        distToLine(
          x,
          y,
          0.5 + (1.5 + 1.0) * pdx,
          0.5 - 1.0 * pdy,
          0.5 + (-0.5 + 1.0) * pdx,
          0.5 + 0.0 * pdy,
          -pdx,
          -pdy,
        );
    } else {
      dist = distToLine(
        x,
        y,
        0.5 + (1.5 + 1.0) * pdx,
        0.5 + 0.0 * pdy,
        0.5 + (-0.5 + 1.0) * pdx,
        0.5 + 1.0 * pdy,
        pdx,
        pdy,
      );
    }
    dist -= half;
    return dist <= 0 ? (cd(f, ff) <= cd(f, df) ? ff : df) : -1;
  } else if (similar3(f, df, dd) && !similar3(c, df, dd) && !similar(f, ddb)) {
    // far corner of steep slant
    if (similar(d, ddf) && higher(d, dd)) {
      // single pixel wide diagonal, dont flip
    } else {
      // priority edge cases
      if (higher(d, dd)) flip = true;
      if (similar(db, dd) && !similar(d, ddf) && !higher(d, dd)) flip = true;
    }
    if (flip) {
      dist =
        lw -
        distToLine(
          x,
          y,
          0.5 + 0.0 * pdx,
          0.5 + (-0.5 + 1.0) * pdy,
          0.5 - 1.0 * pdx,
          0.5 + (1.5 + 1.0) * pdy,
          -pdx,
          -pdy,
        );
    } else {
      dist = distToLine(
        x,
        y,
        0.5 + 1.0 * pdx,
        0.5 + (-0.5 + 1.0) * pdy,
        0.5 + 0.0 * pdx,
        0.5 + (1.5 + 1.0) * pdy,
        pdx,
        pdy,
      );
    }
    dist -= half;
    return dist <= 0 ? (cd(d, df) <= cd(d, dd) ? df : dd) : -1;
  }

  return -1;
};

const texel = (
  src: Uint32Array,
  w: number,
  h: number,
  x: number,
  y: number,
): number => {
  if (x < 0) x = 0;
  else if (x >= w) x = w - 1;
  if (y < 0) y = 0;
  else if (y >= h) y = h - 1;
  return src[y * w + x];
};

// Samples the input down to its original-pixel size without a canvas round-trip.
// Each base pixel copies the full 32-bit RGBA value of the source texel at the
// center of its block, so low-alpha colors survive unblended.
const downscaleToPixelSize = (
  imageData: ImageData,
  originalPixelSize: number,
): ImageData => {
  const baseWidth = imageData.width / originalPixelSize;
  const baseHeight = imageData.height / originalPixelSize;
  const src = new Uint32Array(
    imageData.data.buffer,
    imageData.data.byteOffset,
    imageData.data.byteLength / Uint32Array.BYTES_PER_ELEMENT,
  );
  const bytes = new Uint8ClampedArray(baseWidth * baseHeight * 4);
  const out = new Uint32Array(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength / Uint32Array.BYTES_PER_ELEMENT,
  );
  const center = Math.floor(originalPixelSize / 2);
  for (let y = 0; y < baseHeight; y++) {
    const sy = Math.min(imageData.height - 1, y * originalPixelSize + center);
    for (let x = 0; x < baseWidth; x++) {
      const sx = Math.min(imageData.width - 1, x * originalPixelSize + center);
      out[y * baseWidth + x] = src[sy * imageData.width + sx]!;
    }
  }
  return new ImageData(bytes, baseWidth, baseHeight);
};

const applyCleanEdge = (
  src: Uint32Array,
  width: number,
  height: number,
  outW: number,
  outH: number,
  scaleSizePercent: number,
): CleanEdgeResult => {
  if (!(width > 0 && height > 0) || !(outW > 0 && outH > 0)) {
    throw new ScaleError("unsupported-scale-size", { scaleSizePercent });
  }

  // premultiplyAlpha:1 equivalent. Do not mutate the caller's buffer.
  const input = new Uint32Array(src);
  for (let index = 0; index < input.length; index++) {
    if (input[index] >>> 24 === 0) input[index] = 0;
  }

  const out = new Uint32Array(outW * outH);

  for (let oy = 0; oy < outH; oy++) {
    // Exact integer form of the output-center mapping s = (oy + 0.5) / outH * height.
    // An exact source-pixel boundary belongs to the next texel (floor mapping).
    const numY = (2 * oy + 1) * height;
    const denY = 2 * outH;
    const iy = Math.min(height - 1, Math.max(0, Math.floor(numY / denY)));
    const ly = (numY - iy * denY) / denY;
    const pdy = Math.round(ly) * 2 - 1;

    for (let ox = 0; ox < outW; ox++) {
      const numX = (2 * ox + 1) * width;
      const denX = 2 * outW;
      const ix = Math.min(width - 1, Math.max(0, Math.floor(numX / denX)));
      const lx = (numX - ix * denX) / denX;
      const pdx = Math.round(lx) * 2 - 1;

      const uub = texel(input, width, height, ix - pdx, iy - 2 * pdy);
      const uu = texel(input, width, height, ix, iy - 2 * pdy);
      const uuf = texel(input, width, height, ix + pdx, iy - 2 * pdy);

      const ubb = texel(input, width, height, ix - 2 * pdx, iy - pdy);
      const ub = texel(input, width, height, ix - pdx, iy - pdy);
      const u = texel(input, width, height, ix, iy - pdy);
      const uf = texel(input, width, height, ix + pdx, iy - pdy);
      const uff = texel(input, width, height, ix + 2 * pdx, iy - pdy);

      const bb = texel(input, width, height, ix - 2 * pdx, iy);
      const b = texel(input, width, height, ix - pdx, iy);
      const c = texel(input, width, height, ix, iy);
      const f = texel(input, width, height, ix + pdx, iy);
      const ff = texel(input, width, height, ix + 2 * pdx, iy);

      const dbb = texel(input, width, height, ix - 2 * pdx, iy + pdy);
      const db = texel(input, width, height, ix - pdx, iy + pdy);
      const d = texel(input, width, height, ix, iy + pdy);
      const df = texel(input, width, height, ix + pdx, iy + pdy);
      const dff = texel(input, width, height, ix + 2 * pdx, iy + pdy);

      const ddb = texel(input, width, height, ix - pdx, iy + 2 * pdy);
      const dd = texel(input, width, height, ix, iy + 2 * pdy);
      const ddf = texel(input, width, height, ix + pdx, iy + 2 * pdy);

      let col = c;

      // c_orner, b_ack, and u_p slices
      const cCol = sliceDist(
        lx,
        ly,
        1.0,
        1.0,
        pdx,
        pdy,
        ub,
        u,
        uf,
        uff,
        b,
        c,
        f,
        ff,
        db,
        d,
        df,
        dff,
        ddb,
        dd,
        ddf,
      );
      const bCol = sliceDist(
        lx,
        ly,
        -1.0,
        1.0,
        pdx,
        pdy,
        uf,
        u,
        ub,
        ubb,
        f,
        c,
        b,
        bb,
        df,
        d,
        db,
        dbb,
        ddf,
        dd,
        ddb,
      );
      const uCol = sliceDist(
        lx,
        ly,
        1.0,
        -1.0,
        pdx,
        pdy,
        db,
        d,
        df,
        dff,
        b,
        c,
        f,
        ff,
        ub,
        u,
        uf,
        uff,
        uub,
        uu,
        uuf,
      );

      if (cCol >= 0) col = cCol;
      if (bCol >= 0) col = bCol;
      if (uCol >= 0) col = uCol;

      out[oy * outW + ox] = col;
    }
  }

  return { data: out, width: outW, height: outH };
};

/* eslint-enable unicorn/consistent-boolean-name, unicorn/name-replacements, unicorn/no-constant-zero-expression, unicorn/no-useless-else, unicorn/no-zero-fractions, unicorn/prefer-modern-math-apis, unicorn/prefer-simplified-conditions, unicorn/prefer-ternary, no-useless-assignment */
