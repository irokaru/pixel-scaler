# OKF validator

Vendored copy of the official Open Knowledge Format validator, used to validate the `docs/` OKF v0.3 bundle locally and in CI.

## Provenance

- Source repository: https://github.com/open-knowledge-format/open-knowledge-format
- Pinned commit: `dfef2d1572aba0f9a1b7d305f6cf02836b62cce1`
- Upstream paths:
  - `skills/okf-generate/scripts/validate.py` → `scripts/okf/validate.py`
  - `LICENSE.md` → `scripts/okf/LICENSE.md`
- OKF spec version: v0.3
- SHA256 of `scripts/okf/validate.py`: `7f92df7d6a2118a5b7e5c388aa97de48f6ad31b942abc9e2fc7d344830661f49`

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

When OKF releases a new spec or validator version, update the pinned commit SHA and re-copy `validate.py` and `LICENSE.md` from upstream in an explicit PR, then update the SHA256 above. Do not fetch the latest version from the network at runtime.

## License

The vendored validator and license files are licensed under Apache-2.0. See `scripts/okf/LICENSE.md`.
