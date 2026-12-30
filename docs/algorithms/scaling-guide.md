---
type: Guide
title: Pixel Scaling Algorithms
description: How to choose between xBR Smooth, cleanEdge Sharp, Nearest Neighbor, and animated GIF scaling.
tags: [algorithms, xbr, cleanedge, nearest-neighbor, gif]
resource: https://github.com/irokaru/pixel-scaler/blob/main/src/core/algorithm/xBR.ts
sources:
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/src/core/algorithm/xBR.ts
    id: xbr-impl
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/src/core/algorithm/cleanEdge.ts
    id: cleanedge-impl
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/src/core/algorithm/Nearestneighbor.ts
    id: nearest-impl
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/src/core/services/image/convertService.ts
    id: convert-dispatch
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/src/core/utils/gif.ts
    id: gif-utils
generated:
  by: human:maintainer
  at: 2026-09-07T00:00:00Z
status: stable
---

# Pixel Scaling Algorithms

## Background

The app offers three scale modes, dispatched by scale setting (`src/core/services/image/convertService.ts#getScaleMethod`): Smooth mode runs the xBR algorithm, Sharp mode runs the cleanEdge algorithm, Nearest mode runs Nearest Neighbor. Animated GIFs are scaled frame by frame through the same dispatch and re-encoded with original frame delays preserved.

## Trade-offs

* **Smooth (xBR)** — best for pixel art that should look like a smooth illustration. It wraps `xbr-js` (`xbr2x`/`3x`/`4x`), first downscales the image to its original pixel size, decomposes the effective percent (`originalPixelSize` × requested percent) into 2x/3x/4x passes (`XbrMaxPercent = 400`, recursive `calcScalePercents`), then resizes to the exact target size.
* **Sharp (cleanEdge)** — best for crisp pixel art with cleaner diagonal edges. It is a CPU port of torcado's cleanEdge shader (MIT, 2022; see `src/core/algorithm/cleanEdge.ts` header) that copies source pixels without introducing new colors, so the palette is preserved in the scaled pixel buffer, apart from fully transparent pixels, which are canonicalized to zero RGB at every scale. It scales to arbitrary percents in a single pass (no 2x/3x/4x chaining, no final resize): output width is `Math.max(1, Math.round(inputWidth * scaleSizePercent / 100))` and output height uses the same formula with `inputHeight` (see [Scale Parameters & Limits](scale-parameters.md)). At scales other than 100%, when `originalPixelSize > 1`, the image is first pre-downscaled to its original-pixel size by sampling the source bytes directly (Nearest Neighbor, no canvas round-trip), preserving low-alpha RGBA; xBR uses a smoothing-on downscale. Setting scale to 100% returns identical pixels in the scaled pixel buffer (fully transparent pixels are canonicalized to zero RGB); unlike Smooth, it does not apply anti-aliasing. GIF export preserves the palette with 256 or fewer total entries across all frames (255 or fewer opaque colors when transparency exists or the GIF has multiple frames, as one slot is reserved for transparency); inputs above the limit are still re-quantized and may differ, and in animated output near-identical inter-frame changes are coalesced into transparency so exact per-frame colors may not survive. Performance is roughly 0.4 us per output pixel on the prototype machine (for 4x input sizes: about 100 ms for 128x128 input, ~262k output px; 500 ms for 256x256 input, ~1.05M output px; 1.75 s for 512x512 input, ~4.2M output px), so large images and high-frame-count GIFs will be slow.
* **Nearest Neighbor** — best for crisp, blocky pixels. It resizes on canvas with smoothing disabled (`src/core/algorithm/Nearestneighbor.ts`) and rounds target dimensions to whole pixels.
* **Animated GIF** — each frame is scaled with the selected mode and re-encoded with its delay kept (`convertAnimatedGif`). An image with no frames fails with an `encoding-error`.
* The in-app tips recommend converting original-size pixel art (not pre-enlarged art) and note that non-pixel-art illustrations do not upscale cleanly.

## Gotchas

* xBR and Sharp input dimensions must be multiples of the original pixel size, otherwise conversion throws (`invalid-image-size`); set the Pixel field to match already-enlarged art.
* Setting scale to 100% in Smooth mode still applies anti-aliasing rather than returning identical pixels (Sharp at 100% is identity for the scaled pixel buffer; GIF export preserves the palette with 256 or fewer total entries across all frames (255 or fewer opaque colors when transparency exists or the GIF has multiple frames), while inputs above the limit are still re-quantized and may differ).
* Sharp rejects outputs above 64M pixels with `unsupported-scale-size` as a safety guard; this is separate from the xBR 400% pass cap.
* The 64M px cap is checked before `validateImageSize`, so a request that is both too large and not a multiple of Pixel reports `unsupported-scale-size`, not `invalid-image-size` (e.g. `101x100`, Pixel `2`, `10000%` trips the cap first).
* Gap: no frame-count cap for animated GIFs was found in code (Sharp frame outputs are capped at 64M px each; Smooth and Nearest have no output cap), so large or high-frame-count GIFs may still be slow or memory-heavy.

## References

* `src/core/algorithm/xBR.ts` — xBR passes, 400% cap, size validation
* `src/core/algorithm/cleanEdge.ts` — cleanEdge port (MIT, torcado 2022), single-pass arbitrary scaling, size validation
* `src/core/algorithm/Nearestneighbor.ts` — smoothing-disabled resize
* `src/core/services/image/convertService.ts` — mode dispatch and GIF loop
* `src/core/utils/gif.ts` — GIF encode/decode helpers
* `src/core/utils/imageUtilities.ts` — shared canvas resize helper
