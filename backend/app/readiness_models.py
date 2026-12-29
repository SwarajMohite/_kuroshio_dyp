from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .eligibility_models import CitizenProfile, EligibilityStatus
from .roadmap_models import (
    ConditionalApplicability,
    DocumentVaultStatus,
    HeldDocumentInput,
)
from .scheme_rules import RequiredStatus, get_structured_schemes


RiskLevel = Literal["LOW", "MEDIUM", "HIGH", "NOT_APPLICABLE"]
ReadinessStatus = Literal["ready", "needs_attention", "not_ready", "not_applicable"]
ValidationStatus = Literal["passed", "failed", "needs_review", "not_assessed"]

ReasonCode = Literal[
    "MISSING_MANDATORY_DOCUMENT",
    "EXPIRED_DOCUMENT",
    "UNVERIFIED_DOCUMENT",
    "DOCUMENT_NAME_MISMATCH",
    "DOCUMENT_REQUIRES_CORRECTION",
    "CONDITIONAL_REQUIREMENT_UNKNOWN",
    "DOCUMENT_REJECTED",
    "VALIDATION_NOT_POSSIBLE",
    "FIELD_CONSISTENCY_REVIEW",
]


class ReadinessRequest(BaseModel):
    """Input payload for POST /api/readiness."""

    model_config = ConfigDict(extra="forbid")

    scheme_ids: list[str] = Field(min_length=1)
    profile: CitizenProfile = Field(default_factory=CitizenProfile)
    eligibility_statuses: dict[str, EligibilityStatus] = Field(default_factory=dict)
    documents_held: list[HeldDocumentInput] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_scheme_ids(self) -> "ReadinessRequest":
        valid_ids = {scheme.id for scheme in get_structured_schemes()}
        seen: set[str] = set()
        for sid in self.scheme_ids:
            if sid not in valid_ids:
                raise ValueError(f"Unknown scheme_id '{sid}'.")
            if sid in seen:
                raise ValueError(f"Duplicate scheme_id '{sid}' in readiness request.")
            seen.add(sid)
        return self


class DocumentValidationChecks(BaseModel):
    """Per-check validation outcomes reflecting only actually available data."""

    presence: ValidationStatus
    verification: ValidationStatus
    expiry: ValidationStatus
    name_consistency: ValidationStatus
    field_consistency: ValidationStatus
    completeness: ValidationStatus
    name_similarity_score: int | None = None


class DocumentReadinessDetail(BaseModel):
    """Document-level readiness and validation result."""

    document_id: str
    document_name: str
    requirement_type: RequiredStatus
    applicability: ConditionalApplicability
    counted_in_score: bool
    current_status: DocumentVaultStatus
    validation_status: ValidationStatus
    is_ready: bool
    is_blocking: bool
    reason_codes: list[ReasonCode] = Field(default_factory=list)
    reason: str
    recommended_action: str
    source_information: str | None = None
    waiting_period_display: str
    checks: DocumentValidationChecks


class ReadinessBlocker(BaseModel):
    """Structured preparation blocker with transparent reason code."""

    document_id: str
    document_name: str
    reason_code: ReasonCode
    severity: Literal["HIGH", "MEDIUM"]
    message: str
    recommended_action: str


class SchemeReadinessResult(BaseModel):
    """Scheme-wise application preparation readiness (distinct from eligibility)."""

    scheme_id: str
    scheme_name: str
    eligibility_status: EligibilityStatus
    readiness_score: int | None
    score_formula: str
    readiness_status: ReadinessStatus
    risk_level: RiskLevel
    risk_explanation: str
    total_mandatory_documents: int
    ready_mandatory_documents: int
    missing_documents: list[str] = Field(default_factory=list)
    expired_documents: list[str] = Field(default_factory=list)
    unverified_documents: list[str] = Field(default_factory=list)
    documents_needing_review: list[str] = Field(default_factory=list)
    conditional_documents: list[DocumentReadinessDetail] = Field(default_factory=list)
    optional_documents: list[DocumentReadinessDetail] = Field(default_factory=list)
    document_details: list[DocumentReadinessDetail] = Field(default_factory=list)
    blockers: list[ReadinessBlocker] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)
    assessment_limitations: list[str] = Field(default_factory=list)


class ReadinessSummary(BaseModel):
    total_selected_schemes: int
    total_applicable_mandatory_documents: int
    ready_mandatory_documents: int
    missing_documents: int
    documents_needing_attention: int
    overall_readiness_score: int | None
    overall_risk_level: RiskLevel


class ReadinessResponse(BaseModel):
    """Complete Module 7 readiness assessment response."""

    summary: ReadinessSummary
    schemes: list[SchemeReadinessResult]
    blockers: list[ReadinessBlocker]
    recommendations: list[str]
    disclaimer: str
