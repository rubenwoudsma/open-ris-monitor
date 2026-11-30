"""Shared runtime configuration for bounded harvest profiles.

The profiles are intentionally small and explicit. They describe how a run should
behave operationally, without changing the public export contract.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Final


@dataclass(frozen=True)
class HarvestProfile:
    """Resolved defaults for one harvest strategy."""

    mode: str
    limit: int
    batch_size: int
    max_documents: int | None
    include_relations: bool
    meeting_scan_limit: int
    meeting_session_batch_size: int
    meeting_item_limit: int | None
    include_organization: bool
    organization_batch_size: int
    meeting_scan_offset: int = 0
    meeting_date_from: str | None = None
    meeting_date_to: str | None = None
    meeting_window_past_days: int | None = None
    meeting_window_future_days: int | None = None
    relation_max_workers: int = 1


LEGACY_DEFAULTS: Final[HarvestProfile] = HarvestProfile(
    mode="latest",
    limit=25,
    batch_size=100,
    max_documents=None,
    include_relations=False,
    meeting_scan_limit=250,
    meeting_session_batch_size=100,
    meeting_item_limit=1000,
    include_organization=False,
    organization_batch_size=100,
)

HARVEST_PROFILES: Final[dict[str, HarvestProfile]] = {
    "quick": HarvestProfile(
        mode="latest",
        limit=10,
        batch_size=50,
        max_documents=None,
        include_relations=True,
        meeting_scan_limit=50,
        meeting_session_batch_size=50,
        meeting_item_limit=200,
        include_organization=False,
        organization_batch_size=100,
    ),
    "latest": HarvestProfile(
        mode="latest",
        limit=250,
        batch_size=100,
        max_documents=None,
        include_relations=True,
        meeting_scan_limit=250,
        meeting_session_batch_size=100,
        meeting_item_limit=None,
        include_organization=False,
        organization_batch_size=100,
        meeting_window_past_days=60,
        meeting_window_future_days=60,
    ),
    # Backwards-compatible name for the public latest/incremental export profile.
    "public": HarvestProfile(
        mode="latest",
        limit=250,
        batch_size=100,
        max_documents=None,
        include_relations=True,
        meeting_scan_limit=250,
        meeting_session_batch_size=100,
        meeting_item_limit=None,
        include_organization=False,
        organization_batch_size=100,
        meeting_window_past_days=60,
        meeting_window_future_days=60,
    ),
    # Incremental historical meeting-relation window (e.g. per year or offset slice).
    "relations_window": HarvestProfile(
        mode="latest",
        limit=25,
        batch_size=100,
        max_documents=None,
        include_relations=True,
        meeting_scan_limit=1000,
        meeting_session_batch_size=100,
        meeting_item_limit=None,
        include_organization=False,
        organization_batch_size=100,
        relation_max_workers=4,
    ),
    # Lightweight monthly council organisation refresh decoupled from full document backfill.
    "organization": HarvestProfile(
        mode="latest",
        limit=25,
        batch_size=100,
        max_documents=None,
        include_relations=False,
        meeting_scan_limit=50,
        meeting_session_batch_size=50,
        meeting_item_limit=None,
        include_organization=True,
        organization_batch_size=100,
    ),
    "backfill": HarvestProfile(
        mode="full",
        limit=1000,
        batch_size=100,
        max_documents=None,
        include_relations=True,
        meeting_scan_limit=1000,
        meeting_session_batch_size=100,
        # A backfill can become the authoritative public baseline after a reviewed
        # shrink approval. Do not silently truncate agenda-item relations.
        meeting_item_limit=None,
        include_organization=True,
        organization_batch_size=100,
    ),
    # Explicit broad recomputation alias for manual workflow_dispatch runs.
    "full": HarvestProfile(
        mode="full",
        limit=1000,
        batch_size=100,
        max_documents=None,
        include_relations=True,
        meeting_scan_limit=1000,
        meeting_session_batch_size=100,
        meeting_item_limit=None,
        include_organization=True,
        organization_batch_size=100,
    ),
}

HARVEST_PROFILE_NAMES: Final[tuple[str, ...]] = tuple(HARVEST_PROFILES)
PROFILE_OPTION_KEYS: Final[frozenset[str]] = frozenset(asdict(LEGACY_DEFAULTS))


def resolve_harvest_options(
    profile_name: str | None,
    overrides: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Resolve a harvest profile and apply explicit overrides.

    When no profile is selected, legacy CLI defaults are returned. Overrides are
    applied by key presence, so values such as ``None`` remain valid explicit
    overrides for unbounded backfill-style runs.
    """

    if profile_name is None:
        resolved = asdict(LEGACY_DEFAULTS)
    else:
        try:
            resolved = asdict(HARVEST_PROFILES[profile_name])
        except KeyError as exc:
            valid_names = ", ".join(HARVEST_PROFILE_NAMES)
            raise ValueError(
                f"Unknown harvest profile: {profile_name}. Valid profiles: {valid_names}"
            ) from exc

    for key, value in (overrides or {}).items():
        if key not in PROFILE_OPTION_KEYS:
            raise ValueError(f"Unknown harvest profile option: {key}")
        resolved[key] = value

    return resolved
