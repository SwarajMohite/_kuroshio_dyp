from __future__ import annotations

from typing import Any

from .eligibility_models import (
    GUIDANCE_DISCLAIMER,
    CitizenProfile,
    ConditionResult,
    EligibilityRequest,
    EligibilityResponse,
    EligibilityStatus,
    EligibilitySummary,
    FieldConflict,
    FollowUpQuestion,
    GroupedEligibilityResults,
    SchemeEligibilityResult,
)
from .scheme_rules import (
    RuleScalar,
    RuleValue,
    SchemeDefinition,
    SchemeRule,
    get_structured_schemes,
)


SUPPORTED_OPERATORS = frozenset({"eq", "lte", "gte", "in"})

# Step and UI metadata for dynamic question registry derived from Module 1 rules.
FIELD_UI_METADATA: dict[str, dict[str, Any]] = {
    "age": {
        "step": 1,
        "step_title": "Basic Information",
        "label": "Age (in years)",
        "input_type": "number",
        "min": 0,
        "max": 120,
        "placeholder": "e.g. 28",
        "help_text": "Enter completed age in years.",
    },
    "gender": {
        "step": 1,
        "step_title": "Basic Information",
        "label": "Gender",
        "input_type": "select",
        "options": [
            {"value": "female", "label": "Female"},
            {"value": "male", "label": "Male"},
            {"value": "other", "label": "Other"},
        ],
    },
    "citizenship": {
        "step": 1,
        "step_title": "Basic Information",
        "label": "Citizenship",
        "input_type": "select",
        "options": [
            {"value": "Indian", "label": "Indian Citizen"},
            {"value": "Other", "label": "Other / Non-Citizen"},
        ],
    },
    "state": {
        "step": 1,
        "step_title": "Basic Information",
        "label": "State / UT of Residence",
        "input_type": "select",
        "options": [
            {"value": "Maharashtra", "label": "Maharashtra"},
            {"value": "Andhra Pradesh", "label": "Andhra Pradesh"},
            {"value": "Bihar", "label": "Bihar"},
            {"value": "Delhi", "label": "Delhi"},
            {"value": "Gujarat", "label": "Gujarat"},
            {"value": "Karnataka", "label": "Karnataka"},
            {"value": "Kerala", "label": "Kerala"},
            {"value": "Madhya Pradesh", "label": "Madhya Pradesh"},
            {"value": "Odisha", "label": "Odisha"},
            {"value": "Rajasthan", "label": "Rajasthan"},
            {"value": "Tamil Nadu", "label": "Tamil Nadu"},
            {"value": "Telangana", "label": "Telangana"},
            {"value": "Uttar Pradesh", "label": "Uttar Pradesh"},
            {"value": "West Bengal", "label": "West Bengal"},
            {"value": "Other State/UT", "label": "Other State / Union Territory"},
        ],
    },
    "income": {
        "step": 2,
        "step_title": "Family & Financial Information",
        "label": "Annual Family Income (in ₹ INR)",
        "input_type": "number",
        "min": 0,
        "placeholder": "e.g. 180000",
        "help_text": "Enter total annual household income in rupees (e.g. 250000 for ₹2.5 Lakh).",
    },
    "is_income_tax_payer": {
        "step": 2,
        "step_title": "Family & Financial Information",
        "label": "Income Tax Payer in Family",
        "input_type": "boolean",
    },
    "pmuy_eligible_household_category": {
        "step": 2,
        "step_title": "Family & Financial Information",
        "label": "Eligible PMUY Household Category",
        "input_type": "boolean",
        "help_text": "SC/ST, PMAY-G, MBC, AAY, Tea/Forest/Island tribe, SECC, or poor household under 14-point deprivation criteria.",
    },
    "has_existing_lpg_connection": {
        "step": 2,
        "step_title": "Family & Financial Information",
        "label": "Existing Household LPG Connection",
        "input_type": "boolean",
    },
    "owns_cultivable_land": {
        "step": 3,
        "step_title": "Occupation, Land & Enterprise",
        "label": "Owns Cultivable Agricultural Land",
        "input_type": "boolean",
    },
    "is_institutional_landholder": {
        "step": 3,
        "step_title": "Occupation, Land & Enterprise",
        "label": "Institutional Landholder",
        "input_type": "boolean",
        "depends_on": {"field": "owns_cultivable_land", "value": True},
    },
    "is_nri": {
        "step": 3,
        "step_title": "Occupation, Land & Enterprise",
        "label": "Non-Resident Indian (NRI)",
        "input_type": "boolean",
        "depends_on": {"field": "owns_cultivable_land", "value": True},
    },
    "is_new_enterprise": {
        "step": 3,
        "step_title": "Occupation, Land & Enterprise",
        "label": "Starting a Brand-New Enterprise",
        "input_type": "boolean",
    },
    "prior_pmegp_cmegp_benefit": {
        "step": 3,
        "step_title": "Occupation, Land & Enterprise",
        "label": "Previously Availed PMEGP / PMRY / REGP / CMEGP",
        "input_type": "boolean",
        "depends_on": {"field": "is_new_enterprise", "value": True},
    },
    "is_student": {
        "step": 4,
        "step_title": "Education Information",
        "label": "Currently Enrolled Student",
        "input_type": "boolean",
    },
    "current_education_level": {
        "step": 4,
        "step_title": "Education Information",
        "label": "Current Class / Course Level",
        "input_type": "select",
        "depends_on": {"field": "is_student", "value": True},
        "options": [
            {"value": "below_10", "label": "Below Class 10"},
            {"value": "class_10", "label": "Class 10"},
            {"value": "class_11", "label": "Class 11"},
            {"value": "class_12", "label": "Class 12"},
            {"value": "diploma", "label": "Diploma"},
            {"value": "graduation", "label": "Graduation / Degree"},
            {"value": "post_graduation", "label": "Post-Graduation"},
        ],
    },
    "course_type": {
        "step": 4,
        "step_title": "Education Information",
        "label": "Course Type",
        "input_type": "select",
        "depends_on": {"field": "is_student", "value": True},
        "options": [
            {"value": "professional_technical", "label": "Professional / Technical Course"},
            {"value": "non_professional", "label": "Non-Professional / General Course"},
        ],
    },
    "admission_mode": {
        "step": 4,
        "step_title": "Education Information",
        "label": "Admission Process Mode",
        "input_type": "select",
        "depends_on": {"field": "is_student", "value": True},
        "options": [
            {"value": "cap", "label": "Centralized Admission Process (CAP)"},
            {"value": "merit", "label": "General Merit / Direct School Admission"},
            {"value": "management", "label": "Management Quota"},
            {"value": "institute_level", "label": "Institute-Level Seat"},
        ],
    },
    "class_10_percentage": {
        "step": 4,
        "step_title": "Education Information",
        "label": "Class 10th (SSC) Percentage",
        "input_type": "number",
        "min": 0,
        "max": 100,
        "placeholder": "e.g. 82",
        "depends_on": {"field": "is_student", "value": True},
    },
    "category": {
        "step": 4,
        "step_title": "Education Information",
        "label": "Social Category",
        "input_type": "select",
        "options": [
            {"value": "general", "label": "General"},
            {"value": "sc", "label": "Scheduled Caste (SC)"},
            {"value": "st", "label": "Scheduled Tribe (ST)"},
            {"value": "obc", "label": "OBC"},
            {"value": "vjnt", "label": "VJNT"},
            {"value": "sbc", "label": "SBC"},
            {"value": "ews", "label": "EWS"},
        ],
    },
    "owns_house_with_roof": {
        "step": 5,
        "step_title": "Housing, Health & Prior Subsidies",
        "label": "Owns House with Roof Suitable for Solar",
        "input_type": "boolean",
    },
    "has_electricity_connection": {
        "step": 5,
        "step_title": "Housing, Health & Prior Subsidies",
        "label": "Active Residential Electricity Connection",
        "input_type": "boolean",
        "depends_on": {"field": "owns_house_with_roof", "value": True},
    },
    "prior_solar_subsidy": {
        "step": 5,
        "step_title": "Housing, Health & Prior Subsidies",
        "label": "Previously Availed Solar Panel Subsidy",
        "input_type": "boolean",
        "depends_on": {"field": "owns_house_with_roof", "value": True},
    },
    "pmjay_pathway_eligible": {
        "step": 5,
        "step_title": "Housing, Health & Prior Subsidies",
        "label": "PM-JAY Senior 70+ or SECC / State List Coverage",
        "input_type": "boolean",
        "help_text": "Note: PM-JAY eligibility requires external verification on beneficiary.nha.gov.in (either age 70+ or SECC/state list inclusion).",
    },
}

FIELD_LABELS: dict[str, str] = {
    "admission_mode": "admission mode",
    "age": "age",
    "category": "social category",
    "citizenship": "citizenship",
    "class_10_percentage": "Class 10th percentage",
    "course_type": "course type",
    "current_education_level": "current education level",
    "gender": "gender",
    "has_electricity_connection": "residential electricity connection",
    "has_existing_lpg_connection": "existing LPG connection",
    "income": "annual family income",
    "is_income_tax_payer": "income tax payer status",
    "is_institutional_landholder": "institutional landholder status",
    "is_new_enterprise": "new enterprise status",
    "is_nri": "NRI status",
    "is_student": "student enrollment status",
    "owns_cultivable_land": "cultivable land ownership",
    "owns_house_with_roof": "roof-owning house status",
    "pmjay_pathway_eligible": "PM-JAY pathway eligibility",
    "pmuy_eligible_household_category": "PMUY household category",
    "prior_pmegp_cmegp_benefit": "prior PMEGP/CMEGP benefit history",
    "prior_solar_subsidy": "prior solar subsidy history",
    "state": "state of residence",
}


def get_question_registry(scheme_ids: list[str] | None = None) -> list[dict[str, Any]]:
    """Build a deduplicated, rule-driven question registry from Module 1 schemes."""
    schemes = get_structured_schemes()
    if scheme_ids:
        selected = set(scheme_ids)
        schemes = tuple(s for s in schemes if s.id in selected)

    registry_by_field: dict[str, dict[str, Any]] = {}
    for scheme in schemes:
        for rule in scheme.rules:
            entry = registry_by_field.get(rule.field)
            if entry is None:
                meta = FIELD_UI_METADATA.get(rule.field, {})
                registry_by_field[rule.field] = {
                    "field": rule.field,
                    "question": rule.question,
                    "explanation": rule.explanation,
                    "step": meta.get("step", 5),
                    "step_title": meta.get("step_title", "Additional Details"),
                    "label": meta.get("label", rule.field.replace("_", " ").title()),
                    "input_type": meta.get("input_type", "text"),
                    "options": meta.get("options", []),
                    "min": meta.get("min"),
                    "max": meta.get("max"),
                    "placeholder": meta.get("placeholder"),
                    "help_text": meta.get("help_text"),
                    "depends_on": meta.get("depends_on"),
                    "scheme_ids": [scheme.id],
                }
            else:
                if scheme.id not in entry["scheme_ids"]:
                    entry["scheme_ids"].append(scheme.id)

    ordered = sorted(
        registry_by_field.values(),
        key=lambda item: (
            item["step"],
            list(FIELD_UI_METADATA.keys()).index(item["field"])
            if item["field"] in FIELD_UI_METADATA
            else 999,
            item["field"],
        ),
    )
    return ordered


def _format_value(field: str, value: RuleValue) -> str:
    if field == "income" and isinstance(value, (int, float)) and not isinstance(value, bool):
        return f"₹{int(value):,}"
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, list):
        return ", ".join(str(item) for item in value)
    return str(value)


def _evaluate_operator(operator: str, actual: RuleScalar, expected: RuleValue) -> bool:
    if operator not in SUPPORTED_OPERATORS:
        raise ValueError(f"Unsupported eligibility operator: '{operator}'.")

    if operator == "eq":
        if isinstance(actual, str) and isinstance(expected, str):
            return actual.strip().casefold() == expected.strip().casefold()
        return actual == expected

    if operator == "lte":
        if isinstance(actual, bool) or not isinstance(actual, (int, float)):
            raise ValueError(f"Operator 'lte' requires a numeric actual value, got {type(actual).__name__}.")
        if isinstance(expected, bool) or not isinstance(expected, (int, float)):
            raise ValueError("Operator 'lte' requires a numeric expected value.")
        return float(actual) <= float(expected)

    if operator == "gte":
        if isinstance(actual, bool) or not isinstance(actual, (int, float)):
            raise ValueError(f"Operator 'gte' requires a numeric actual value, got {type(actual).__name__}.")
        if isinstance(expected, bool) or not isinstance(expected, (int, float)):
            raise ValueError("Operator 'gte' requires a numeric expected value.")
        return float(actual) >= float(expected)

    if operator == "in":
        if not isinstance(expected, list):
            raise ValueError("Operator 'in' requires a list of allowed values.")
        if isinstance(actual, str):
            normalized = {str(item).strip().casefold() for item in expected}
            return actual.strip().casefold() in normalized
        return actual in expected

    raise ValueError(f"Unsupported eligibility operator: '{operator}'.")


def _citizen_condition_explanation(
    rule: SchemeRule,
    result: str,
    actual_value: RuleValue | None = None,
) -> str:
    label = FIELD_LABELS.get(rule.field, rule.field.replace("_", " "))
    expected_str = _format_value(rule.field, rule.value)

    if result == "passed":
        actual_str = _format_value(rule.field, actual_value) if actual_value is not None else ""
        return f"Met: Your {label} ({actual_str}) satisfies this requirement. {rule.explanation}"

    if result == "failed":
        actual_str = _format_value(rule.field, actual_value) if actual_value is not None else ""
        if rule.operator == "lte":
            return f"Not met: Your {label} ({actual_str}) exceeds the encoded limit of {expected_str}. {rule.explanation}"
        if rule.operator == "gte":
            return f"Not met: Your {label} ({actual_str}) is below the minimum requirement of {expected_str}. {rule.explanation}"
        if rule.operator == "in":
            return f"Not met: Your {label} ({actual_str}) is not among the eligible options ({expected_str}). {rule.explanation}"
        return f"Not met: Your {label} ({actual_str}) does not match the required condition ({expected_str}). {rule.explanation}"

    if result == "conflicting":
        return f"Conflict detected for {label}: multiple unresolved values were provided. Please confirm the accurate value. ({rule.explanation})"

    return f"Missing information: {rule.field.replace('_', ' ')} has not been provided yet. {rule.explanation}"


def _build_scheme_summary_explanation(
    scheme: SchemeDefinition,
    status: EligibilityStatus,
    applicable: bool,
    failed: list[ConditionResult],
    conflicting: list[ConditionResult],
    missing: list[ConditionResult],
) -> str:
    if not applicable and scheme.level == "State" and scheme.state:
        return (
            f"This is a {scheme.state} State scheme and does not apply to your reported state of residence."
        )
    if not scheme.rules:
        return "No eligibility rules are encoded for this scheme, so eligibility cannot be determined."
    if status == "not_eligible":
        first_fail = failed[0].explanation if failed else "One or more required conditions were not met."
        return f"Not eligible under the encoded rules. {first_fail}"
    if status == "conflicting":
        fields = ", ".join(sorted({c.field for c in conflicting}))
        return (
            f"Conflicting information found for: {fields}. "
            "Resolve the conflicting values so Sevarth can finalize this check."
        )
    if status == "incomplete":
        fields = ", ".join(sorted({c.field for c in missing}))
        return (
            f"More information is needed ({fields}) before confirming whether the encoded rules are satisfied."
        )
    if scheme.id == "ayushman_bharat_pmjay":
        return (
            "Reported pathway input matches AB PM-JAY criteria. "
            "External verification via beneficiary.nha.gov.in / Ayushman App is still required."
        )
    return (
        "All currently encoded rules for this scheme are satisfied. "
        "Review notes/exceptions and verify on the official portal before applying."
    )


def evaluate_single_scheme(
    scheme: SchemeDefinition,
    effective_profile: dict[str, RuleScalar],
    unknown_set: set[str],
    unresolved_conflicts: dict[str, FieldConflict],
) -> SchemeEligibilityResult:
    """Evaluate one structured scheme deterministically against a citizen profile."""
    # Empty rule set guard: never automatically return likely_eligible
    if not scheme.rules:
        return SchemeEligibilityResult(
            scheme_id=scheme.id,
            scheme_name=scheme.name,
            level=scheme.level,
            state=scheme.state,
            catalog_slug=scheme.catalog_slug,
            source_url=str(scheme.source_url),
            checked_on=scheme.checked_on,
            status="incomplete",
            applicable=True,
            explanation="No eligibility rules are encoded for this scheme yet; eligibility cannot be determined.",
            notes_and_exceptions=list(scheme.notes_and_exceptions),
        )

    # Check state-specific applicability when state is clearly another state (not missing or conflicting)
    if scheme.level == "State" and scheme.state:
        if "state" not in unresolved_conflicts and "state" in effective_profile:
            citizen_state = str(effective_profile["state"]).strip()
            if citizen_state.casefold() != scheme.state.strip().casefold():
                state_rule = next((r for r in scheme.rules if r.field == "state"), None)
                failed_state = (
                    [
                        ConditionResult(
                            field="state",
                            operator=state_rule.operator,
                            expected_value=state_rule.value,
                            actual_value=citizen_state,
                            explanation=_citizen_condition_explanation(
                                state_rule, "failed", citizen_state
                            ),
                            evaluation_result="failed",
                        )
                    ]
                    if state_rule
                    else []
                )
                return SchemeEligibilityResult(
                    scheme_id=scheme.id,
                    scheme_name=scheme.name,
                    level=scheme.level,
                    state=scheme.state,
                    catalog_slug=scheme.catalog_slug,
                    source_url=str(scheme.source_url),
                    checked_on=scheme.checked_on,
                    status="not_eligible",
                    applicable=False,
                    failed_conditions=failed_state,
                    explanation=_build_scheme_summary_explanation(
                        scheme, "not_eligible", False, failed_state, [], []
                    ),
                    notes_and_exceptions=list(scheme.notes_and_exceptions),
                )

    matched: list[ConditionResult] = []
    failed: list[ConditionResult] = []
    missing: list[ConditionResult] = []
    conflicting: list[ConditionResult] = []
    follow_ups_by_field: dict[str, FollowUpQuestion] = {}

    for rule in scheme.rules:
        if rule.operator not in SUPPORTED_OPERATORS:
            raise ValueError(f"Unsupported eligibility operator '{rule.operator}'.")

        conflict = unresolved_conflicts.get(rule.field)
        if conflict is not None:
            outcomes = [
                _evaluate_operator(rule.operator, entry.value, rule.value)
                for entry in conflict.entries
            ]
            # If every conflicting value fails the rule, the condition definitively fails
            if all(not ok for ok in outcomes):
                actual_summary = " vs ".join(
                    _format_value(rule.field, entry.value) for entry in conflict.entries
                )
                failed.append(
                    ConditionResult(
                        field=rule.field,
                        operator=rule.operator,
                        expected_value=rule.value,
                        actual_value=actual_summary,
                        explanation=_citizen_condition_explanation(
                            rule, "failed", actual_summary
                        ),
                        evaluation_result="failed",
                    )
                )
            elif all(ok for ok in outcomes):
                # Both conflicting values still satisfy this specific threshold (e.g. age >= 18 for 44 vs 53)
                actual_summary = " vs ".join(
                    _format_value(rule.field, entry.value) for entry in conflict.entries
                )
                matched.append(
                    ConditionResult(
                        field=rule.field,
                        operator=rule.operator,
                        expected_value=rule.value,
                        actual_value=actual_summary,
                        explanation=_citizen_condition_explanation(
                            rule, "passed", actual_summary
                        ),
                        evaluation_result="passed",
                    )
                )
            else:
                values_list: list[RuleScalar] = [entry.value for entry in conflict.entries]
                conflicting.append(
                    ConditionResult(
                        field=rule.field,
                        operator=rule.operator,
                        expected_value=rule.value,
                        actual_value=values_list,
                        explanation=_citizen_condition_explanation(rule, "conflicting"),
                        evaluation_result="conflicting",
                    )
                )
                if rule.field not in follow_ups_by_field:
                    follow_ups_by_field[rule.field] = FollowUpQuestion(
                        field=rule.field,
                        question=rule.question,
                        reason="conflicting",
                        scheme_ids=[scheme.id],
                        conflict_options=list(conflict.entries),
                    )
            continue

        if rule.field in unknown_set or rule.field not in effective_profile:
            missing.append(
                ConditionResult(
                    field=rule.field,
                    operator=rule.operator,
                    expected_value=rule.value,
                    actual_value=None,
                    explanation=_citizen_condition_explanation(rule, "unknown"),
                    evaluation_result="unknown",
                )
            )
            if rule.field not in follow_ups_by_field:
                follow_ups_by_field[rule.field] = FollowUpQuestion(
                    field=rule.field,
                    question=rule.question,
                    reason="missing",
                    scheme_ids=[scheme.id],
                )
            continue

        actual_val = effective_profile[rule.field]
        passed = _evaluate_operator(rule.operator, actual_val, rule.value)
        if passed:
            matched.append(
                ConditionResult(
                    field=rule.field,
                    operator=rule.operator,
                    expected_value=rule.value,
                    actual_value=actual_val,
                    explanation=_citizen_condition_explanation(
                        rule, "passed", actual_val
                    ),
                    evaluation_result="passed",
                )
            )
        else:
            failed.append(
                ConditionResult(
                    field=rule.field,
                    operator=rule.operator,
                    expected_value=rule.value,
                    actual_value=actual_val,
                    explanation=_citizen_condition_explanation(
                        rule, "failed", actual_val
                    ),
                    evaluation_result="failed",
                )
            )

    # Status priority: not_eligible > conflicting > incomplete > likely_eligible
    if failed:
        status: EligibilityStatus = "not_eligible"
    elif conflicting:
        status = "conflicting"
    elif missing:
        status = "incomplete"
    else:
        status = "likely_eligible"

    # Follow-up questions are only generated when a scheme is incomplete or conflicting
    follow_up_questions = (
        list(follow_ups_by_field.values())
        if status in ("incomplete", "conflicting")
        else []
    )

    return SchemeEligibilityResult(
        scheme_id=scheme.id,
        scheme_name=scheme.name,
        level=scheme.level,
        state=scheme.state,
        catalog_slug=scheme.catalog_slug,
        source_url=str(scheme.source_url),
        checked_on=scheme.checked_on,
        status=status,
        applicable=True,
        matched_conditions=matched,
        failed_conditions=failed,
        missing_conditions=missing,
        conflicting_conditions=conflicting,
        explanation=_build_scheme_summary_explanation(
            scheme, status, True, failed, conflicting, missing
        ),
        follow_up_questions=follow_up_questions,
        notes_and_exceptions=list(scheme.notes_and_exceptions),
    )


def evaluate_eligibility(
    request: EligibilityRequest,
    schemes: tuple[SchemeDefinition, ...] | list[SchemeDefinition] | None = None,
) -> EligibilityResponse:
    """Evaluate a citizen profile deterministically against structured Module 1 schemes."""
    target_schemes = tuple(schemes) if schemes is not None else get_structured_schemes()
    if request.scheme_ids is not None:
        selected = set(request.scheme_ids)
        target_schemes = tuple(s for s in target_schemes if s.id in selected)

    # Build effective profile (excluding full_name from rule evaluation dict, applying resolved conflicts)
    raw_profile = request.profile.model_dump(exclude_none=True)
    effective_profile: dict[str, RuleScalar] = {
        key: val for key, val in raw_profile.items() if key != "full_name"
    }

    unresolved_conflicts: dict[str, FieldConflict] = {}
    for conflict in request.conflicting_fields:
        if conflict.resolved and conflict.resolved_value is not None:
            effective_profile[conflict.field] = conflict.resolved_value
        else:
            unresolved_conflicts[conflict.field] = conflict

    unknown_set = set(request.unknown_fields) - set(effective_profile.keys())

    results: list[SchemeEligibilityResult] = []
    grouped = GroupedEligibilityResults()
    global_follow_ups: dict[tuple[str, str], FollowUpQuestion] = {}

    for scheme in target_schemes:
        result = evaluate_single_scheme(
            scheme=scheme,
            effective_profile=effective_profile,
            unknown_set=unknown_set,
            unresolved_conflicts=unresolved_conflicts,
        )
        results.append(result)

        if not result.applicable:
            grouped.not_applicable.append(result)
        elif result.status == "likely_eligible":
            grouped.likely_eligible.append(result)
        elif result.status == "incomplete":
            grouped.incomplete.append(result)
        elif result.status == "conflicting":
            grouped.conflicting.append(result)
        else:
            grouped.not_eligible.append(result)

        for fq in result.follow_up_questions:
            key = (fq.field, fq.reason)
            existing = global_follow_ups.get(key)
            if existing is None:
                global_follow_ups[key] = fq.model_copy(deep=True)
            elif scheme.id not in existing.scheme_ids:
                existing.scheme_ids.append(scheme.id)

    summary = EligibilitySummary(
        total_evaluated=len(results),
        likely_eligible=len(grouped.likely_eligible),
        incomplete=len(grouped.incomplete),
        conflicting=len(grouped.conflicting),
        not_eligible=len(grouped.not_eligible),
        not_applicable_other_state=len(grouped.not_applicable),
    )

    known_fields = sorted(
        key for key in effective_profile.keys() if key not in unresolved_conflicts
    )
    missing_from_followups = {
        fq.field for fq in global_follow_ups.values() if fq.reason == "missing"
    }
    all_unknown = sorted(unknown_set | missing_from_followups)

    return EligibilityResponse(
        summary=summary,
        profile_echo=effective_profile,
        known_fields=known_fields,
        unknown_fields=all_unknown,
        unresolved_conflicts=list(unresolved_conflicts.values()),
        follow_up_questions=list(global_follow_ups.values()),
        results=results,
        grouped=grouped,
        guidance_disclaimer=GUIDANCE_DISCLAIMER,
    )
