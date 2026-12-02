"""Reproducible pack manifest builder."""

from __future__ import annotations

from typing import Any


def build_manifest(
    version: int,
    rules_version: str,
    rate_table_version: str,
    exhibits: list[dict[str, Any]],
    pack_sha256: str,
    generated_on: str,
) -> dict[str, Any]:
    """Build deterministic manifest.json structure for a generated pack."""
    return {
        "version": version,
        "generated_on": generated_on,
        "rules_version": rules_version,
        "rate_table_version": rate_table_version,
        "pack_sha256": pack_sha256,
        "exhibits": exhibits,
    }
