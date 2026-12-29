from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .eligibility_models import CitizenProfile
from .scheme_rules import RequiredStatus, get_structured_schemes


DocumentVaultStatus = Literal[
    "held",
    "missing",
    "uploaded",
    "under_review",
    "verified",
    "expired",
    "rejected",
    "needs_correction",
]

TaskStatus = Literal[
    "completed",
    "available",
    "blocked",
    "in_progress",
    "needs_review",
]

ConditionalApplicability = Literal[
    "required",
    "applicable",
    "needs_confirmation",
    "not_required",
]


class HeldDocumentInput(BaseModel):
    """Normalized citizen document record compatible with Document Vault and synthetic personas."""

    model_config = ConfigDict(extra="forbid")

    document_id: str | None = Field(default=None, max_length=80)
    document_name: str = Field(min_length=1, max_length=200)
    status: DocumentVaultStatus = "held"
    confirmed: bool = False
    uploaded_at: str | None = None
    expiry_date: date | None = None
    name_on_document: str | None = Field(default=None, max_length=160)
    verified: bool | None = None
    extracted_hints: dict[str, Any] = Field(default_factory=dict)
    associated_schemes: list[str] = Field(default_factory=list)
    notes: str | None = Field(default=None, max_length=400)


class RoadmapRequest(BaseModel):
    """Input payload for POST /api/roadmap."""

    model_config = ConfigDict(extra="forbid")

    scheme_ids: list[str] = Field(min_length=1)
    profile: CitizenProfile = Field(default_factory=CitizenProfile)
    documents_held: list[HeldDocumentInput] = Field(default_factory=list)
    task_status_overrides: dict[str, TaskStatus] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_scheme_ids(self) -> "RoadmapRequest":
        valid_ids = {scheme.id for scheme in get_structured_schemes()}
        seen: set[str] = set()
        for sid in self.scheme_ids:
            if sid not in valid_ids:
                raise ValueError(f"Unknown scheme_id '{sid}'.")
            if sid in seen:
                raise ValueError(f"Duplicate scheme_id '{sid}' in roadmap request.")
            seen.add(sid)
        return self


class RoadmapDocumentItem(BaseModel):
    """Merged document requirement across selected schemes."""

    document_id: str
    document_name: str
    required_status: RequiredStatus
    applicability: ConditionalApplicability
    citizen_status: DocumentVaultStatus
    vault_verified: bool = False
    expiry_date: date | None = None
    is_expired: bool = False
    related_scheme_ids: list[str] = Field(default_factory=list)
    related_scheme_names: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    waiting_period_days: int | None = None
    waiting_period_display: str
    waiting_period_source: str | None = None
    waiting_period_note: str | None = None
    notes: list[str] = Field(default_factory=list)


class RoadmapTask(BaseModel):
    """Actionable acquisition task ordered via TopologicalSorter."""

    task_id: str
    document_id: str
    document_name: str
    required_status: RequiredStatus
    applicability: ConditionalApplicability
    action: str
    status: TaskStatus
    manual_override_applied: bool = False
    priority: int
    depends_on: list[str] = Field(default_factory=list)
    unmet_dependencies: list[str] = Field(default_factory=list)
    related_scheme_ids: list[str] = Field(default_factory=list)
    related_scheme_names: list[str] = Field(default_factory=list)
    estimated_wait_days: int | None = None
    waiting_period_display: str
    waiting_period_source: str | None = None
    explanation: str
    is_blocking: bool = False
    is_independent: bool = True
    wave_number: int = 1


class RoadmapWave(BaseModel):
    """Parallel acquisition wave computed from the dependency DAG."""

    wave_number: int
    label: str
    is_parallel: bool
    document_ids: list[str]
    explanation: str


class RoadmapSummary(BaseModel):
    total_schemes: int
    total_required_documents: int
    completed_documents: int
    missing_documents: int
    needs_review_documents: int
    blocked_tasks: int
    not_required_conditional: int


class RoadmapSchemeRef(BaseModel):
    scheme_id: str
    scheme_name: str
    level: Literal["Central", "State"]
    state: str | None = None
    source_url: str


class RoadmapResponse(BaseModel):
    """Structured document acquisition roadmap response."""

    summary: RoadmapSummary
    schemes: list[RoadmapSchemeRef]
    documents: list[RoadmapDocumentItem]
    tasks: list[RoadmapTask]
    dependency_order: list[str]
    dependency_waves: list[RoadmapWave]
    missing_documents: list[str]
    completed_documents: list[str]
    blocked_documents: list[str]
    needs_review_documents: list[str]
    flagged_dependencies: list[str] = Field(default_factory=list)
    unverified_details: list[str] = Field(default_factory=list)
    timeline_note: str
    disclaimer: str
