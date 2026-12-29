from __future__ import annotations

import json
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .scheme_rules import get_structured_schemes


PERSONAS_PATH = Path(__file__).resolve().parent / "personas.json"

ExpectedStatus = Literal[
    "likely_eligible",
    "not_eligible",
    "incomplete",
    "conflicting",
]

PersonaScalar = str | int | float | bool

CANONICAL_GENDERS = {"female", "male", "other"}
CANONICAL_CATEGORIES = {"general", "sc", "st", "obc", "vjnt", "sbc", "ews"}
CANONICAL_EDUCATION_LEVELS = {
    "below_10",
    "class_10",
    "class_11",
    "class_12",
    "diploma",
    "graduation",
    "post_graduation",
}
CANONICAL_COURSE_TYPES = {"professional_technical", "non_professional"}
CANONICAL_ADMISSION_MODES = {"cap", "management", "institute_level", "merit"}


class PersonaConflict(BaseModel):
    """Preserves both conflicting values and their sources."""

    model_config = ConfigDict(extra="forbid")

    field: str = Field(min_length=1, max_length=80)
    profile_value: PersonaScalar
    profile_source: str = Field(min_length=1, max_length=160)
    document_value: PersonaScalar
    document_source: str = Field(min_length=1, max_length=160)

    @model_validator(mode="after")
    def validate_distinct_values(self) -> "PersonaConflict":
        if self.profile_value == self.document_value:
            raise ValueError(
                f"Conflicting field '{self.field}' must have distinct profile and document values."
            )
        return self


class PersonaDocumentHeld(BaseModel):
    """Synthetic document record held by a persona, referencing Module 1 document IDs."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=200)
    confirmed: bool
    expires: date | None = None
    name_on_document: str = Field(min_length=1, max_length=160)
    note: str = Field(
        default="Synthetic test fixture; not government-verified.",
        min_length=1,
        max_length=240,
    )


class PersonaExpectedScenario(BaseModel):
    """Expected deterministic evaluation outcome for a scheme under Module 1 rules."""

    model_config = ConfigDict(extra="forbid")

    scheme_id: str = Field(min_length=1, max_length=80)
    expected_status: ExpectedStatus
    matched_conditions: list[str] = Field(default_factory=list)
    failed_conditions: list[str] = Field(default_factory=list)
    missing_fields: list[str] = Field(default_factory=list)
    conflicting_fields: list[str] = Field(default_factory=list)
    explanation: str = Field(min_length=1)
    rule_basis: Literal["module_1_verified", "module_1_limited"] = "module_1_verified"


class PersonaDefinition(BaseModel):
    """Synthetic citizen persona consistent with Module 1 canonical fields."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=80, pattern=r"^[a-z0-9_]+$")
    name: str = Field(min_length=1, max_length=160)
    full_name: str = Field(min_length=1, max_length=160)
    category: ExpectedStatus
    scenario: str = Field(min_length=1, max_length=80, pattern=r"^[a-z0-9_]+$")
    description: str = Field(min_length=1, max_length=500)
    profile: dict[str, PersonaScalar] = Field(default_factory=dict)
    from_docs: dict[str, PersonaScalar] = Field(default_factory=dict)
    known_fields: list[str] = Field(default_factory=list)
    unknown_fields: list[str] = Field(default_factory=list)
    conflicting_fields: list[PersonaConflict] = Field(default_factory=list)
    documents_held: list[PersonaDocumentHeld] = Field(default_factory=list)
    expected_scenarios: list[PersonaExpectedScenario] = Field(min_length=1)
    tags: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_persona_consistency(self) -> "PersonaDefinition":
        schemes = get_structured_schemes()
        schemes_by_id = {s.id: s for s in schemes}
        canonical_fields = {rule.field for s in schemes for rule in s.rules}
        canonical_doc_ids = {doc.id for s in schemes for doc in s.documents}

        # Validate profile keys and scalar types against canonical Module 1 fields
        for field_name, value in self.profile.items():
            if field_name not in canonical_fields:
                raise ValueError(
                    f"Persona '{self.id}' uses non-canonical profile field '{field_name}'."
                )
            _validate_canonical_field_value(self.id, field_name, value)

        for field_name, value in self.from_docs.items():
            if field_name not in canonical_fields:
                raise ValueError(
                    f"Persona '{self.id}' uses non-canonical from_docs field '{field_name}'."
                )
            _validate_canonical_field_value(self.id, field_name, value)

        if sorted(self.known_fields) != sorted(self.profile.keys()):
            raise ValueError(
                f"Persona '{self.id}' known_fields must match profile keys exactly."
            )

        for unknown_field in self.unknown_fields:
            if unknown_field not in canonical_fields:
                raise ValueError(
                    f"Persona '{self.id}' unknown_fields contains non-canonical field '{unknown_field}'."
                )
            if unknown_field in self.profile:
                raise ValueError(
                    f"Persona '{self.id}' lists '{unknown_field}' in both profile and unknown_fields."
                )

        conflict_field_names: set[str] = set()
        for conflict in self.conflicting_fields:
            if conflict.field not in canonical_fields:
                raise ValueError(
                    f"Persona '{self.id}' conflicting_fields contains non-canonical field '{conflict.field}'."
                )
            if conflict.field in conflict_field_names:
                raise ValueError(
                    f"Persona '{self.id}' has duplicate conflict entry for '{conflict.field}'."
                )
            conflict_field_names.add(conflict.field)
            if self.profile.get(conflict.field) != conflict.profile_value:
                raise ValueError(
                    f"Persona '{self.id}' profile['{conflict.field}'] must match conflict.profile_value."
                )
            if self.from_docs.get(conflict.field) != conflict.document_value:
                raise ValueError(
                    f"Persona '{self.id}' from_docs['{conflict.field}'] must match conflict.document_value."
                )

        seen_doc_ids: set[str] = set()
        for doc in self.documents_held:
            if doc.id not in canonical_doc_ids:
                raise ValueError(
                    f"Persona '{self.id}' references unknown document id '{doc.id}'."
                )
            if doc.id in seen_doc_ids:
                raise ValueError(
                    f"Persona '{self.id}' has duplicate document id '{doc.id}'."
                )
            seen_doc_ids.add(doc.id)

        seen_scenarios: set[str] = set()
        for scenario in self.expected_scenarios:
            if scenario.scheme_id not in schemes_by_id:
                raise ValueError(
                    f"Persona '{self.id}' expected_scenarios references unknown scheme '{scenario.scheme_id}'."
                )
            if scenario.scheme_id in seen_scenarios:
                raise ValueError(
                    f"Persona '{self.id}' has duplicate expected scenario for '{scenario.scheme_id}'."
                )
            seen_scenarios.add(scenario.scheme_id)

        return self


def _validate_canonical_field_value(
    persona_id: str, field_name: str, value: PersonaScalar
) -> None:
    bool_fields = {
        "has_electricity_connection",
        "has_existing_lpg_connection",
        "is_income_tax_payer",
        "is_institutional_landholder",
        "is_new_enterprise",
        "is_nri",
        "is_student",
        "owns_cultivable_land",
        "owns_house_with_roof",
        "pmjay_pathway_eligible",
        "pmuy_eligible_household_category",
        "prior_pmegp_cmegp_benefit",
        "prior_solar_subsidy",
    }
    if field_name in bool_fields:
        if not isinstance(value, bool):
            raise ValueError(f"Persona '{persona_id}' field '{field_name}' must be boolean.")
        return

    if field_name in {"age", "income"}:
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise ValueError(
                f"Persona '{persona_id}' field '{field_name}' must be a non-negative integer."
            )
        return

    if field_name == "class_10_percentage":
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not (0 <= value <= 100):
            raise ValueError(
                f"Persona '{persona_id}' field 'class_10_percentage' must be between 0 and 100."
            )
        return

    if field_name == "gender" and value not in CANONICAL_GENDERS:
        raise ValueError(f"Persona '{persona_id}' has invalid gender '{value}'.")
    if field_name == "category" and value not in CANONICAL_CATEGORIES:
        raise ValueError(f"Persona '{persona_id}' has invalid category '{value}'.")
    if field_name == "current_education_level" and value not in CANONICAL_EDUCATION_LEVELS:
        raise ValueError(
            f"Persona '{persona_id}' has invalid current_education_level '{value}'."
        )
    if field_name == "course_type" and value not in CANONICAL_COURSE_TYPES:
        raise ValueError(f"Persona '{persona_id}' has invalid course_type '{value}'.")
    if field_name == "admission_mode" and value not in CANONICAL_ADMISSION_MODES:
        raise ValueError(f"Persona '{persona_id}' has invalid admission_mode '{value}'.")


def load_personas(path: Path | None = None) -> list[PersonaDefinition]:
    """Load and validate all synthetic citizen personas from disk."""
    target = path or PERSONAS_PATH
    if not target.is_file():
        raise FileNotFoundError(f"Personas file not found: {target}")

    raw: Any = json.loads(target.read_text(encoding="utf-8"))
    if not isinstance(raw, list) or not raw:
        raise ValueError("personas.json must contain a non-empty JSON array.")

    personas: list[PersonaDefinition] = []
    seen_ids: set[str] = set()
    for item in raw:
        persona = PersonaDefinition.model_validate(item)
        if persona.id in seen_ids:
            raise ValueError(f"Duplicate persona id detected: '{persona.id}'.")
        seen_ids.add(persona.id)
        personas.append(persona)
    return personas


@lru_cache(maxsize=1)
def get_personas() -> tuple[PersonaDefinition, ...]:
    """Return all validated synthetic personas (cached)."""
    return tuple(load_personas())


def get_persona(persona_id: str) -> PersonaDefinition | None:
    """Look up a single synthetic persona by id."""
    for persona in get_personas():
        if persona.id == persona_id:
            return persona
    return None
