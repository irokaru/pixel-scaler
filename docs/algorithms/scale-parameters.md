---
type: Reference
title: Scale Parameters & Limits
description: Lookup table for scale percent, pixel size, xBR caps, and Sharp scaling.
tags: [algorithms, parameters, limits]
resource: https://github.com/irokaru/pixel-scaler/blob/main/src/constants/form.ts
sources:
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/src/constants/form.ts
    id: param-constants
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/src/core/algorithm/xBR.ts
    id: xbr-limits
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/src/core/algorithm/cleanEdge.ts
    id: cleanedge-limits
generated:
  by: human:maintainer
  at: 2026-09-07T00:00:00Z
status: stable
---

# Scale Parameters & Limits

## Background

Scale settings are bounded by constants so the UI, validation, and the xBR pass decomposition agree on what is allowed.

## Catalog

| Parameter | Min | Max | Default | Lives |
|---|---|---|---|---|
| Scale percent (`ScaleSizePercent`) | 100 | 10000 | 200 | `src/constants/form.ts` |
| Original pixel size (`OriginalPixelSize`) | 1 | 100 | 1 | `src/constants/form.ts` |
| Single xBR pass cap (`XbrMaxPercent`) | — | 400 | — | `src/core/algorithm/xBR.ts` |

* The effective percent (`originalPixelSize` × requested percent) above 400% is split into multiple xBR passes by `calcScalePercents`; effective percents below 200 normalize to a 2x pass (`normalizeScalePercent`). The 400% cap applies to xBR only — Sharp (cleanEdge) scales to any requested percent in a single pass, within the 64M output cap below.
* Sharp output width is `Math.max(1, Math.round(inputWidth * scaleSizePercent / 100))` (same for height); the wrapper computes these once and passes them to the kernel, so the 64M px cap guard and the rendered size always agree. Internally, the image is first reduced to `inputWidth / originalPixelSize` by directly sampling the center texel of each Pixel block (no canvas round-trip).
* Sharp rejects outputs above 64M pixels with `ScaleError("unsupported-scale-size")` as a safety guard against OOM/frozen tabs (no clamping or silent resize).
* `validateImageSize` requires `width % originalPixelSize == 0` and `height % originalPixelSize == 0`, else a `ScaleError("invalid-image-size")` is thrown.

## Gotchas

* The Pixel field is 1 for original-size art; for already-enlarged art enter the enlargement factor so the divisibility rule holds. For Sharp, the Pixel value also sets the sampling grid: each original pixel block contributes its center texel to the pre-downscale.

## References

* `src/constants/form.ts` — `ScaleSizePercent`, `OriginalPixelSize`, `ScaleMode`
* `src/core/algorithm/xBR.ts` — `XbrMaxPercent`, `calcScalePercents`, `validateImageSize`
* `src/core/algorithm/cleanEdge.ts` — single-pass scaling (no `XbrMaxPercent` cap), `validateImageSize`
