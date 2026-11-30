"""Shared model configuration."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict


class CanonicalModel(BaseModel):
    """Base model for canonical Open RIS Monitor objects."""

    model_config = ConfigDict(extra="forbid")


class SourceTrackedModel(CanonicalModel):
    """Base class for records that originate from a source system."""

    id: str
    source_id: str | None = None
    retrieved_at: datetime
