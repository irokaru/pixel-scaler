---
okf_version: "0.3"
title: PiXel ScaLer Knowledge Bundle
description: Knowledge bundle for PiXel ScaLer algorithms, lifecycle, contributing playbooks, architecture, and engineering conventions.
license: MIT
---

# PiXel ScaLer Knowledge Bundle

* [Pixel Scaling Algorithms](algorithms/scaling-guide.md) - Smooth/xBR vs Sharp/cleanEdge vs Simple/Nearest, trade-offs and gotchas
* [Scale Parameters & Limits](algorithms/scale-parameters.md) - ScaleSizePercent / OriginalPixelSize / XbrMaxPercent limits and Sharp scaling
* [Entry & Convert Lifecycle](lifecycle/entry-convert-lifecycle.md) - input → scaled → download/zip flow
* [Error Handling Model](lifecycle/error-model.md) - error kinds, flow, recoverable vs fatal semantics
* [Error Code → i18n Key Catalog](lifecycle/error-code-catalog.md) - every error code mapped to its i18n key
* [Theme Contribution Playbook](contributing/theme-playbook.md) - how to add a theme
* [i18n Contribution Playbook](contributing/i18n-playbook.md) - how to add a locale
* [Release Playbook](contributing/release-playbook.md) - version bump, tag, Release build, and PWA deploy flow
* [Build Targets & Environment Matrix](contributing/build-targets.md) - PWA / Tauri / standalone env matrix
* [Project Architecture](project/architecture.md) - layer model, dependency direction, src/core boundary, key directories
* [Engineering Conventions](project/conventions.md) - TypeScript / Vue / testing / comments / git conventions
