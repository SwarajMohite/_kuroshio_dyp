from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .scheme_rules import RuleOperator, RuleScalar, RuleValue, get_structured_schemes


EvaluationResult = Literal["passed", "failed", "unknown", "conflicting"]
EligibilityStatus = Literal[
    "likely_eligible",
    "not_eligible",
    "incomplete",
    "conflicting",
]

GUIDANCE_DISCLAIMER = (
    "Guidance only, not a promise of eligibility. Results reflect only the "
    "structured rules currently encoded in Sevarth; verify final eligibility on official portals."
)


class CitizenProfile(BaseModel):
    """Normalized citizen profile using canonical Module 1 fields."""

    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, max_length=160)
    citizenship: str | None = Field(default=None, max_length=80)
    state: str | None = Field(default=None, max_length=80)
    age: int | None = Field(default=None, ge=0, le=120)
    gender: Literal["female", "male", "other"] | None = None
    income: int | None = Field(default=None, ge=0)
    category: Literal["general", "sc", "st", "obc", "vjnt", "sbc", "ews"] | None = None
    is_student: bool | None = None
    current_education_level: (
        Literal[
            "below_10",
            "class_10",
            "class_11",
            "class_12",
            "diploma",
            "graduation",
            "post_graduation",
        ]
        | None
    ) = None
    course_type: Literal["professional_technical", "non_professional"] | None = None
    admission_mode: Literal["cap", "management", "institute_level", "merit"] | None = None
    class_10_percentage: float | None = Field(default=None, ge=0, le=100)
    owns_cultivable_land: bool | None = None
    is_institutional_landholder: bool | None = None
    is_nri: bool | None = None
    is_income_tax_payer: bool | None = None
    owns_house_with_roof: bool | None = None
    has_electricity_connection: bool | None = None
    prior_solar_subsidy: bool | None = None
    has_existing_lpg_connection: bool | None = None
    pmuy_eligible_household_category: bool | None = None
    is_new_enterprise: bool | None = None
    prior_pmegp_cmegp_benefit: bool | None = None
    pmjay_pathway_eligible: bool | None = None

    @field_validator("age", "income", mode="before")
    @classmethod
    def reject_bool_for_integers(cls, value: object) -> object:
        if isinstance(value, bool):
            raise ValueError("Boolean values are not valid for numeric fields.")
        return value

    @field_validator("class_10_percentage", mode="before")
    @classmethod
    def reject_bool_for_float(cls, value: object) -> object:
        if isinstance(value, bool):
            raise ValueError("Boolean values are not valid for percentage fields.")
        return value

    @field_validator("citizenship", "state", "full_name", mode="before")
    @classmethod
    def normalize_non_empty_strings(cls, value: object) -> object:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Expected a text value.")
        stripped = value.strip()
        if not stripped:
            raise ValueError("Text fields cannot be empty strings; omit or mark unknown instead.")
        return stripped


class ConflictSourceValue(BaseModel):
    """Single value and source pair participating in a field conflict."""

    model_config = ConfigDict(extra="forbid")

    value: RuleScalar
    source: str = Field(default="Citizen Input", min_length=1, max_length=160)


class FieldConflict(BaseModel):
    """Conflicting field record preserving values, sources, and resolution status."""

    model_config = ConfigDict(extra="forbid")

    field: str = Field(min_length=1, max_length=80)
    entries: list[ConflictSourceValue] = Field(default_factory=list)
    profile_value: RuleScalar | None = None
    profile_source: str | None = None
    document_value: RuleScalar | None = None
    document_source: str | None = None
    resolved: bool = False
    resolved_value: RuleScalar | None = None
    resolved_at: datetime | None = None
    resolution_source: str | None = None

    @model_validator(mode="after")
    def validate_conflict_structure(self) -> "FieldConflict":
        canonical_fields = {
            rule.field for scheme in get_structured_schemes() for rule in scheme.rules
        }
        if self.field not in canonical_fields:
            raise ValueError(f"Unknown canonical field in conflict: '{self.field}'.")

        normalized_entries = list(self.entries)
        if not normalized_entries and self.profile_value is not None and self.document_value is not None:
            normalized_entries = [
                ConflictSourceValue(
                    value=self.profile_value,
                    source=self.profile_source or "Citizen Questionnaire",
                ),
                ConflictSourceValue(
                    value=self.document_value,
                    source=self.document_source or "Document Record",
                ),
            ]
        self.entries = normalized_entries

        if self.resolved:
            if self.resolved_value is None:
                raise ValueError(
                    f"Resolved conflict for '{self.field}' must include resolved_value."
                )
        else:
            distinct_values = {repr(item.value) for item in self.entries}
            if len(distinct_values) < 2:
                raise ValueError(
                    f"Unresolved conflict for '{self.field}' must include at least two distinct values."
                )
        return self


class EligibilityRequest(BaseModel):
    """Input payload for deterministic scheme eligibility evaluation."""

    model_config = ConfigDict(extra="forbid")

    profile: CitizenProfile = Field(default_factory=CitizenProfile)
    unknown_fields: list[str] = Field(default_factory=list)
    conflicting_fields: list[FieldConflict] = Field(default_factory=list)
    scheme_ids: list[str] | None = None

    @model_validator(mode="after")
    def validate_request_integrity(self) -> "EligibilityRequest":
        schemes = get_structured_schemes()
        valid_scheme_ids = {scheme.id for scheme in schemes}
        canonical_fields = {
            rule.field for scheme in schemes for rule in scheme.rules
        }

        if self.scheme_ids is not None:
            if len(self.scheme_ids) == 0:
                raise ValueError("scheme_ids cannot be an empty list; omit it to evaluate all schemes.")
            for scheme_id in self.scheme_ids:
                if scheme_id not in valid_scheme_ids:
                    raise ValueError(f"Unknown scheme_id '{scheme_id}'.")

        unresolved_conflict_fields = {
            conflict.field for conflict in self.conflicting_fields if not conflict.resolved
        }

        seen_unknown: set[str] = set()
        for field_name in self.unknown_fields:
            if field_name not in canonical_fields:
                raise ValueError(f"Unknown canonical field in unknown_fields: '{field_name}'.")
            if field_name in seen_unknown:
                raise ValueError(f"Duplicate entry in unknown_fields: '{field_name}'.")
            seen_unknown.add(field_name)

            profile_val = getattr(self.profile, field_name)
            if profile_val is not None and field_name not in unresolved_conflict_fields:
                raise ValueError(
                    f"Field '{field_name}' cannot be both known in profile and listed in unknown_fields without an explicit conflict."
                )

        seen_conflicts: set[str] = set()
        for conflict in self.conflicting_fields:
            if conflict.field in seen_conflicts:
                raise ValueError(
                    f"Duplicate conflict record for field '{conflict.field}'."
                )
            seen_conflicts.add(conflict.field)

        return self


class ConditionResult(BaseModel):
    """Rule-level evaluation outcome with plain-language reasoning."""

    field: str
    operator: RuleOperator
    expected_value: RuleValue
    actual_value: RuleValue | None = None
    explanation: str
    evaluation_result: EvaluationResult


class FollowUpQuestion(BaseModel):
    """Deduplicated follow-up question generated from missing/conflicting rules."""

    field: str
    question: str
    reason: Literal["missing", "conflicting"]
    scheme_ids: list[str] = Field(default_factory=list)
    conflict_options: list[ConflictSourceValue] = Field(default_factory=list)


class SchemeEligibilityResult(BaseModel):
    """Deterministic eligibility output for a single structured scheme."""

    scheme_id: str
    scheme_name: str
    level: Literal["Central", "State"]
    state: str | None = None
    catalog_slug: str | None = None
    source_url: str
    checked_on: date
    status: EligibilityStatus
    applicable: bool = True
    matched_conditions: list[ConditionResult] = Field(default_factory=list)
    failed_conditions: list[ConditionResult] = Field(default_factory=list)
    missing_conditions: list[ConditionResult] = Field(default_factory=list)
    conflicting_conditions: list[ConditionResult] = Field(default_factory=list)
    explanation: str
    follow_up_questions: list[FollowUpQuestion] = Field(default_factory=list)
    notes_and_exceptions: list[str] = Field(default_factory=list)
    guidance_disclaimer: str = GUIDANCE_DISCLAIMER


class EligibilitySummary(BaseModel):
    total_evaluated: int
    likely_eligible: int
    incomplete: int
    conflicting: int
    not_eligible: int
    not_applicable_other_state: int


class GroupedEligibilityResults(BaseModel):
    likely_eligible: list[SchemeEligibilityResult] = Field(default_factory=list)
    incomplete: list[SchemeEligibilityResult] = Field(default_factory=list)
    conflicting: list[SchemeEligibilityResult] = Field(default_factory=list)
    not_eligible: list[SchemeEligibilityResult] = Field(default_factory=list)
    not_applicable: list[SchemeEligibilityResult] = Field(default_factory=list)


class EligibilityResponse(BaseModel):
    """Complete deterministic evaluation response returned by POST /api/eligibility/evaluate."""

    summary: EligibilitySummary
    profile_echo: dict[str, RuleScalar]
    known_fields: list[str]
    unknown_fields: list[str]
    unresolved_conflicts: list[FieldConflict]
    follow_up_questions: list[FollowUpQuestion]
    results: list[SchemeEligibilityResult]
    grouped: GroupedEligibilityResults
    guidance_disclaimer: str = GUIDANCE_DISCLAIMER
