# OKF validator

Vendored copy of the official Open Knowledge Format validator, used to validate the `docs/` OKF v0.3 bundle locally and in CI.

## Provenance

- Source repository: https://github.com/open-knowledge-format/open-knowledge-format
- Pinned commit: `dfef2d1572aba0f9a1b7d305f6cf02836b62cce1`
- Upstream paths:
  - `skills/okf-generate/scripts/validate.py` → `scripts/okf/validate.py`
  - `LICENSE.md` → `scripts/okf/LICENSE.md`
- OKF spec version: v0.3
- SHA256 of `scripts/okf/validate.py` (with local patches): `ce5cddf73d7c138e7cff33760a18a36ba747544b2243ef381d64395e3de5f843`

## Local modifications

`scripts/okf/validate.py` starts from the upstream file above and adds these fixes:

- SPDX license expressions accept parenthesized groups and `DocumentRef`/`LicenseRef` tokens.
- YAML frontmatter uses YAML 1.2 core scalar resolution (`on`/`yes` stay strings; `true` stays boolean; `0o` integers supported).
- Markdown fence scanners track the opening delimiter length and character.
- Non-string path fields and root license values emit a warning instead of being ignored.
- YAML construction errors (for example invalid `!!int` values or sequence-valued mapping keys) are reported as invalid YAML instead of aborting the run.

## Setup

Run `mise install` and activate mise so `python` and `uv` resolve to the versions in `mise.toml`. `uv` installs the pinned dependency on first run.

## Usage

```sh
bun run docs:validate
```

or directly:

```sh
uv run --python 3.12.13 --with-requirements scripts/okf/requirements.txt python scripts/okf/validate.py docs --strict
```

## Tests

```sh
uv run --python 3.12.13 --with-requirements scripts/okf/requirements.txt python scripts/okf/test_validate.py
```

## Updating

When OKF releases a new spec or validator version, update the pinned commit SHA and re-copy `validate.py` and `LICENSE.md` from upstream in an explicit PR, re-apply or drop the local modifications, then update the SHA256 above. Run the tests and `bun run docs:validate`. Do not fetch the latest version from the network at runtime.

## License

The vendored validator and license files are licensed under Apache-2.0. See `scripts/okf/LICENSE.md`.
