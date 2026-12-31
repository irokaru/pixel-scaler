# OKF validator

Vendored copy of the official Open Knowledge Format validator, used to validate the `docs/` OKF v0.3 bundle locally and in CI.

## Provenance

- Source repository: https://github.com/open-knowledge-format/open-knowledge-format
- Pinned commit: `dfef2d1572aba0f9a1b7d305f6cf02836b62cce1`
- Upstream paths:
  - `skills/okf-generate/scripts/validate.py` → `scripts/okf/validate.py`
  - `LICENSE.md` → `scripts/okf/LICENSE.md`
- OKF spec version: v0.3
- SHA256 of `scripts/okf/validate.py` (with local patches): `96ff0e72c71b410686db31f38cc2ddefaa0a56928ae2476b48ed5373d944735f`

## Local modifications

`scripts/okf/validate.py` starts from the upstream file above and adds these fixes:

- SPDX license expressions accept parenthesized groups and `DocumentRef`/`LicenseRef` tokens.
- YAML frontmatter uses YAML 1.2 core scalar resolution (`on`/`yes` stay strings; `true` stays boolean; `0o` integers supported).
- Markdown fence scanners track the opening delimiter length and character.
- Non-string path fields and root license values emit a warning instead of being ignored.
- YAML construction errors (for example invalid `!!int` values or sequence-valued mapping keys) are reported as invalid YAML instead of aborting the run.

Regression tests live in `scripts/okf/test_validate.py`:

```sh
python3 scripts/okf/test_validate.py
```

## Setup

Install the pinned runtime dependency:

```sh
python3 -m pip install -r scripts/okf/requirements.txt
```

If PyYAML is already installed, this step can be skipped.

## Usage

```sh
bun run docs:validate
```

or directly:

```sh
python3 scripts/okf/validate.py docs --strict
```

## Updating

When OKF releases a new spec or validator version, update the pinned commit SHA and re-copy `validate.py` and `LICENSE.md` from upstream in an explicit PR, re-apply or drop the local modifications, then update the SHA256 above. Run `python3 scripts/okf/test_validate.py` and `bun run docs:validate`. Do not fetch the latest version from the network at runtime.

## License

The vendored validator and license files are licensed under Apache-2.0. See `scripts/okf/LICENSE.md`.
