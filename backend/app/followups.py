from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .clarification_models import (
    AnswerType,
    ClarifyRequest,
    ClarifyResponse,
    ConflictHistoryEntry,
    PrioritizedFollowUpQuestion,
)
from .eligibility import evaluate_eligibility, get_question_registry
from .eligibility_models import (
    CitizenProfile,
    ConflictSourceValue,
    EligibilityRequest,
    EligibilityResponse,
    FieldConflict,
)
from .scheme_rules import RuleScalar, get_structured_schemes


CORE_DECISION_FIELDS = frozenset(
    {
        "state",
        "income",
        "age",
        "gender",
        "citizenship",
        "category",
        "is_student",
        "owns_cultivable_land",
    }
)


def _map_answer_type(input_type: str) -> AnswerType:
    if input_type == "select":
        return "single_select"
    if input_type in ("boolean", "number", "text", "single_select"):
        return input_type  # type: ignore[return-value]
    return "text"


def _validate_field_value(field: str, value: RuleScalar) -> RuleScalar:
    """Validate a single canonical field value using CitizenProfile rules."""
    valid_fields = set(CitizenProfile.model_fields.keys()) - {"full_name"}
    if field not in valid_fields:
        raise ValueError(f"Unknown canonical eligibility field: '{field}'.")
    validated = CitizenProfile.model_validate({field: value})
    return getattr(validated, field)  # type: ignore[no-any-return]


def _build_conflict_history(conflicts: list[FieldConflict]) -> list[ConflictHistoryEntry]:
    return [
        ConflictHistoryEntry(
            field=c.field,
            entries=list(c.entries),
            resolved=c.resolved,
            resolved_value=c.resolved_value,
            resolved_at=c.resolved_at,
            resolution_source=c.resolution_source,
        )
        for c in conflicts
    ]


def generate_followup_questions(
    evaluation: EligibilityResponse,
    request: EligibilityRequest | None = None,
) -> list[PrioritizedFollowUpQuestion]:
    """Generate deduplicated follow-up questions from incomplete and conflicting schemes."""
    registry = {item["field"]: item for item in get_question_registry()}
    conflicts_by_field = {c.field: c for c in evaluation.unresolved_conflicts}
    if request is not None:
        for c in request.conflicting_fields:
            if not c.resolved:
                conflicts_by_field[c.field] = c

    merged: dict[str, dict[str, Any]] = {}

    for scheme_res in evaluation.results:
        if not scheme_res.applicable or scheme_res.status not in (
            "incomplete",
            "conflicting",
        ):
            continue

        for fq in scheme_res.follow_up_questions:
            existing = merged.get(fq.field)
            if existing is None:
                reg = registry.get(fq.field, {})
                conflict_obj = conflicts_by_field.get(fq.field)
                current_val: RuleScalar | list[RuleScalar] | None = None
                if fq.reason == "conflicting" and conflict_obj is not None:
                    current_val = [entry.value for entry in conflict_obj.entries]
                elif fq.field in evaluation.profile_echo:
                    current_val = evaluation.profile_echo[fq.field]

                merged[fq.field] = {
                    "question_id": f"fq_{fq.reason}_{fq.field}",
                    "field": fq.field,
                    "question_text": reg.get("question", fq.question),
                    "answer_type": _map_answer_type(reg.get("input_type", "text")),
                    "options": reg.get("options", []),
                    "related_scheme_ids": [scheme_res.scheme_id],
                    "reason": fq.reason,
                    "current_value": current_val,
                    "conflict_options": list(fq.conflict_options)
                    or (list(conflict_obj.entries) if conflict_obj else []),
                    "help_text": reg.get("help_text"),
                }
            else:
                if scheme_res.scheme_id not in existing["related_scheme_ids"]:
                    existing["related_scheme_ids"].append(scheme_res.scheme_id)
                # Conflict takes priority over missing if both appear across schemes
                if fq.reason == "conflicting" and existing["reason"] != "conflicting":
                    existing["reason"] = "conflicting"
                    existing["question_id"] = f"fq_conflicting_{fq.field}"
                    if fq.conflict_options:
                        existing["conflict_options"] = list(fq.conflict_options)

    questions = [
        PrioritizedFollowUpQuestion(
            question_id=data["question_id"],
            field=data["field"],
            question_text=data["question_text"],
            answer_type=data["answer_type"],
            options=data["options"],
            related_scheme_ids=data["related_scheme_ids"],
            reason=data["reason"],
            priority=0,
            current_value=data["current_value"],
            conflict_options=data["conflict_options"],
            is_required_for_evaluation=True,
            help_text=data["help_text"],
        )
        for data in merged.values()
    ]
    return prioritize_followup_questions(questions, evaluation)


def prioritize_followup_questions(
    questions: list[PrioritizedFollowUpQuestion],
    evaluation: EligibilityResponse,
) -> list[PrioritizedFollowUpQuestion]:
    """Deterministically prioritize questions by conflict, multi-scheme impact, and unlock potential."""
    # Check which fields are the sole remaining blocker on any incomplete/conflicting scheme
    sole_blocker_fields: set[str] = set()
    for scheme_res in evaluation.results:
        if not scheme_res.applicable or scheme_res.status not in (
            "incomplete",
            "conflicting",
        ):
            continue
        blocker_fields = {c.field for c in scheme_res.missing_conditions} | {
            c.field for c in scheme_res.conflicting_conditions
        }
        if len(blocker_fields) == 1:
            sole_blocker_fields.update(blocker_fields)

    scored: list[PrioritizedFollowUpQuestion] = []
    for q in questions:
        score = 100 if q.reason == "conflicting" else 50
        score += 20 * len(q.related_scheme_ids)
        if q.field in CORE_DECISION_FIELDS:
            score += 15
        if q.field in sole_blocker_fields:
            score += 10
        scored.append(q.model_copy(update={"priority": score}))

    scored.sort(key=lambda item: (-item.priority, item.field))
    return scored


def resolve_field_conflict(
    conflict: FieldConflict,
    selected_value: RuleScalar,
    resolution_source: str = "Citizen Confirmation",
) -> tuple[FieldConflict, ConflictHistoryEntry]:
    """Resolve a conflict while preserving all prior values and sources."""
    validated_val = _validate_field_value(conflict.field, selected_value)
    updated_entries = list(conflict.entries)
    if not any(entry.value == validated_val for entry in updated_entries):
        updated_entries.append(
            ConflictSourceValue(value=validated_val, source=resolution_source)
        )

    now = datetime.now(timezone.utc)
    resolved_conflict = FieldConflict(
        field=conflict.field,
        entries=updated_entries,
        profile_value=conflict.profile_value,
        profile_source=conflict.profile_source,
        document_value=conflict.document_value,
        document_source=conflict.document_source,
        resolved=True,
        resolved_value=validated_val,
        resolved_at=now,
        resolution_source=resolution_source,
    )
    history_entry = ConflictHistoryEntry(
        field=conflict.field,
        entries=updated_entries,
        resolved=True,
        resolved_value=validated_val,
        resolved_at=now,
        resolution_source=resolution_source,
    )
    return resolved_conflict, history_entry


def apply_profile_clarifications(
    request: ClarifyRequest,
) -> tuple[EligibilityRequest, list[str], list[ConflictHistoryEntry]]:
    """Validate and apply submitted answers and confirmed conflict resolutions."""
    canonical_fields = {
        rule.field for scheme in get_structured_schemes() for rule in scheme.rules
    }

    profile_dict: dict[str, Any] = request.profile.model_dump(exclude_none=True)
    unknown_set = set(request.unknown_fields)
    conflicts_by_field: dict[str, FieldConflict] = {
        c.field: c for c in request.conflicting_fields
    }
    resolved_fields: list[str] = []

    # 1. Process explicit conflict resolutions first (never auto-select without confirmation)
    for res in request.resolved_conflicts:
        if res.field not in canonical_fields:
            raise ValueError(f"Unknown canonical field in resolved_conflicts: '{res.field}'.")
        existing = conflicts_by_field.get(res.field)
        if existing is None:
            raise ValueError(
                f"Cannot resolve conflict for '{res.field}': no matching conflict record exists."
            )
        resolved_conflict, _ = resolve_field_conflict(
            existing,
            res.selected_value,
            res.resolution_source,
        )
        conflicts_by_field[res.field] = resolved_conflict
        profile_dict[res.field] = resolved_conflict.resolved_value
        unknown_set.discard(res.field)
        if res.field not in resolved_fields:
            resolved_fields.append(res.field)

    # 2. Process submitted answers for missing / unknown fields
    resolved_conflict_fields = {c.field for c in request.resolved_conflicts}
    for answer in request.answers:
        if answer.field not in canonical_fields:
            raise ValueError(f"Unknown canonical field in answers: '{answer.field}'.")

        # Never silently overwrite an unresolved conflict via answers[] alone
        existing_conflict = conflicts_by_field.get(answer.field)
        if (
            existing_conflict is not None
            and not existing_conflict.resolved
            and answer.field not in resolved_conflict_fields
        ):
            raise ValueError(
                f"Field '{answer.field}' has an unresolved conflict; confirm it via resolved_conflicts."
            )

        if answer.mark_unknown or answer.value is None:
            profile_dict.pop(answer.field, None)
            unknown_set.add(answer.field)
            continue

        validated_val = _validate_field_value(answer.field, answer.value)
        profile_dict[answer.field] = validated_val
        unknown_set.discard(answer.field)
        if answer.field not in resolved_fields:
            resolved_fields.append(answer.field)

    updated_profile = CitizenProfile.model_validate(profile_dict)
    updated_conflicts = list(conflicts_by_field.values())
    history = _build_conflict_history(updated_conflicts)

    eligibility_request = EligibilityRequest(
        profile=updated_profile,
        unknown_fields=sorted(unknown_set),
        conflicting_fields=updated_conflicts,
        scheme_ids=request.scheme_ids,
    )
    return eligibility_request, resolved_fields, history


def reevaluate_after_clarification(request: ClarifyRequest) -> ClarifyResponse:
    """Apply clarifications, re-run Module 4 eligibility engine, and prioritize remaining questions."""
    eligibility_request, resolved_fields, history = apply_profile_clarifications(request)
    evaluation = evaluate_eligibility(eligibility_request)
    prioritized_questions = generate_followup_questions(evaluation, eligibility_request)

    return ClarifyResponse(
        updated_profile=evaluation.profile_echo,
        unknown_fields=evaluation.unknown_fields,
        resolved_fields=resolved_fields,
        conflict_history=history,
        unresolved_conflicts=evaluation.unresolved_conflicts,
        evaluation=evaluation,
        prioritized_questions=prioritized_questions,
        remaining_question_count=len(prioritized_questions),
    )
