from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from .eligibility_models import (
    CitizenProfile,
    ConflictSourceValue,
    EligibilityResponse,
    FieldConflict,
)
from .scheme_rules import RuleScalar


AnswerType = Literal["boolean", "number", "text", "single_select"]


class ConflictHistoryEntry(BaseModel):
    """Preserved history record for a field conflict and its resolution."""

    field: str
    entries: list[ConflictSourceValue] = Field(default_factory=list)
    resolved: bool = False
    resolved_value: RuleScalar | None = None
    resolved_at: datetime | None = None
    resolution_source: str | None = None


class PrioritizedFollowUpQuestion(BaseModel):
    """Structured, deduplicated, prioritized follow-up question."""

    question_id: str
    field: str
    question_text: str
    answer_type: AnswerType
    options: list[dict[str, str]] = Field(default_factory=list)
    related_scheme_ids: list[str] = Field(default_factory=list)
    reason: Literal["missing", "conflicting"]
    priority: int
    current_value: RuleScalar | list[RuleScalar] | None = None
    conflict_options: list[ConflictSourceValue] = Field(default_factory=list)
    is_required_for_evaluation: bool = True
    help_text: str | None = None


class ClarificationAnswer(BaseModel):
    """Citizen answer submitted to resolve a missing or unknown field."""

    model_config = ConfigDict(extra="forbid")

    field: str = Field(min_length=1, max_length=80)
    value: RuleScalar | None = None
    mark_unknown: bool = False


class ResolvedConflictInput(BaseModel):
    """Explicit citizen confirmation resolving a field conflict."""

    model_config = ConfigDict(extra="forbid")

    field: str = Field(min_length=1, max_length=80)
    selected_value: RuleScalar
    resolution_source: str = Field(
        default="Citizen Confirmation", min_length=1, max_length=160
    )


class ClarifyRequest(BaseModel):
    """Payload for updating citizen answers, resolving conflicts, and re-evaluating."""

    model_config = ConfigDict(extra="forbid")

    profile: CitizenProfile = Field(default_factory=CitizenProfile)
    unknown_fields: list[str] = Field(default_factory=list)
    conflicting_fields: list[FieldConflict] = Field(default_factory=list)
    answers: list[ClarificationAnswer] = Field(default_factory=list)
    resolved_conflicts: list[ResolvedConflictInput] = Field(default_factory=list)
    scheme_ids: list[str] | None = None


class ClarifyResponse(BaseModel):
    """Updated profile, preserved conflict history, re-evaluated results, and next questions."""

    updated_profile: dict[str, RuleScalar]
    unknown_fields: list[str]
    resolved_fields: list[str]
    conflict_history: list[ConflictHistoryEntry]
    unresolved_conflicts: list[FieldConflict]
    evaluation: EligibilityResponse
    prioritized_questions: list[PrioritizedFollowUpQuestion]
    remaining_question_count: int
