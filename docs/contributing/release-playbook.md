---
type: Playbook
title: Release Playbook
description: Step-by-step workflow for releasing a new version across Tauri builds and the PWA.
tags: [contributing, release, ci, tauri]
resource: https://github.com/irokaru/pixel-scaler/blob/main/.github/workflows/test-and-deploy.yaml
sources:
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/.github/workflows/test-and-deploy.yaml
    id: test-and-deploy-workflow
  - resource: https://github.com/irokaru/pixel-scaler/blob/main/.github/workflows/release-build.yaml
    id: release-build-workflow
generated:
  by: human:maintainer
  at: 2026-12-31T00:00:00Z
status: stable
---

# Release Playbook

## Background

Every push to `main` that passes tests and e2e builds and deploys the PWA to `gh-pages`. When the pushed commit carries a version without an existing tag, `.github/workflows/test-and-deploy.yaml` creates the tag and GitHub Release, then `.github/workflows/release-build.yaml` builds and uploads the Tauri bundles for macOS (Apple Silicon and Intel), Linux, and Windows. `.github/workflows/release-build.yaml` also runs when a plain `X.Y.Z` tag is pushed directly.

## Workflow

1. Pick the next semantic version as a bare `X.Y.Z` string with no `v` prefix.
2. Update the version in all four files:

   | File | Location |
   | --- | --- |
   | `package.json` | top-level `version` |
   | `src-tauri/tauri.conf.json` | top-level `version` |
   | `src-tauri/Cargo.toml` | `[package]` `version` |
   | `src-tauri/Cargo.lock` | `version` under `[[package]] name = "pixel-scaler"` |

3. Open a PR, conventionally titled `chore: bump version to X.Y.Z`. The PR body becomes the `## What's Changed` section of the release notes (falling back to `* Version X.Y.Z` if empty), followed by GitHub's generated `## Merged Pull Requests` list.
4. Merge the PR to `main`. `.github/workflows/test-and-deploy.yaml` checks that `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` agree; if the tag does not exist, it creates the tag and GitHub Release and triggers `.github/workflows/release-build.yaml`.
5. Verify the GitHub Release has the macOS (Apple Silicon), macOS (Intel), Linux, and Windows assets plus the Windows ZIP (`PiXel.ScaLer_<version>-x64_windows.zip`), and that the PWA is updated on `gh-pages`.

## Gotchas

* CI compares only `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`, and runs only on push to `main`, not in PR checks; a stale version in `src-tauri/Cargo.lock` passes silently, so update it by hand.
* If the tag already exists, Release creation and the Release Build are skipped, so re-merging the same version does not retry. For an already published Release, choose a new version instead.
* If a failed release attempt has no tag or Release, re-run Test and Deploy directly.
* To retry a failed release with an existing tag/Release, preserve the original commit: fetch and replace the local tag (`git fetch origin +refs/tags/X.Y.Z:refs/tags/X.Y.Z`), record its commit (`git rev-list -n 1 X.Y.Z`), delete the Release and remote/local tags (`git push origin :refs/tags/X.Y.Z`, `git tag -d X.Y.Z`). Re-run the release's Test and Deploy run with **Re-run all jobs** (or recreate and push the tag at that commit to run only Release Build, with empty release notes).
* Re-running an older Test and Deploy run deploys its commit to `gh-pages`. Before retrying, note the latest successful PWA deployment on `main` (the latest Test and Deploy run whose `build` job succeeded); afterward re-run that noted run with **Re-run all jobs** and confirm the PWA is restored.

## References

* `.github/workflows/test-and-deploy.yaml` — version check, Release and tag creation, PWA deploy
* `.github/workflows/release-build.yaml` — Tauri build matrix and Windows ZIP upload
