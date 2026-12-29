from __future__ import annotations

import json
from datetime import date
from functools import lru_cache
from graphlib import CycleError, TopologicalSorter
from pathlib import Path
from typing import Any, Literal

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, HttpUrl, model_validator


SCHEMES_DIR = Path(__file__).resolve().parent / "schemes"

RuleOperator = Literal["eq", "lte", "gte", "in"]
SchemeLevel = Literal["Central", "State"]
RequiredStatus = Literal["mandatory", "conditional", "optional"]
RuleScalar = str | int | float | bool
RuleValue = RuleScalar | list[RuleScalar]


class SchemeRule(BaseModel):
    """Structured eligibility rule for deterministic scheme evaluation."""

    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    field: str = Field(min_length=1, max_length=80)
    operator: RuleOperator = Field(
        validation_alias=AliasChoices("operator", "op"),
    )
    value: RuleValue
    explanation: str = Field(
        min_length=1,
        validation_alias=AliasChoices("explanation", "why"),
    )
    question: str = Field(
        min_length=1,
        validation_alias=AliasChoices("question", "ask"),
    )

    @model_validator(mode="after")
    def validate_operator_value_pair(self) -> "SchemeRule":
        if self.operator in ("lte", "gte"):
            if isinstance(self.value, bool) or not isinstance(self.value, (int, float)):
                raise ValueError(
                    f"Rule '{self.field}' with operator '{self.operator}' must have a numeric value."
                )
        elif self.operator == "in":
            if not isinstance(self.value, list) or len(self.value) == 0:
                raise ValueError(
                    f"Rule '{self.field}' with operator 'in' must have a non-empty list value."
                )
        elif self.operator == "eq":
            if isinstance(self.value, list):
                raise ValueError(
                    f"Rule '{self.field}' with operator 'eq' must have a scalar value."
                )
        return self


class SchemeDocument(BaseModel):
    """Structured document requirement with verified dependencies and waiting period."""

    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=200)
    required_status: RequiredStatus = Field(
        validation_alias=AliasChoices("required_status", "required"),
    )
    dependencies: list[str] = Field(
        default_factory=list,
        validation_alias=AliasChoices("dependencies", "needs"),
    )
    waiting_period_days: int | None = Field(
        default=None,
        ge=0,
        validation_alias=AliasChoices("waiting_period_days", "wait_days"),
    )
    waiting_period_note: str | None = None
    waiting_period_source: str | None = None


class SchemeDefinition(BaseModel):
    """Top-level structured scheme definition used by deterministic backend modules."""

    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    id: str = Field(min_length=1, max_length=80, pattern=r"^[a-z0-9_]+$")
    name: str = Field(min_length=1, max_length=240)
    level: SchemeLevel
    state: str | None = None
    source_url: HttpUrl
    additional_source_urls: list[HttpUrl] = Field(default_factory=list)
    effective_from: date | None = None
    effective_from_note: str | None = None
    checked_on: date
    catalog_slug: str | None = None
    benefits: list[str] = Field(min_length=1)
    rules: list[SchemeRule] = Field(min_length=1)
    documents: list[SchemeDocument] = Field(min_length=1)
    notes_and_exceptions: list[str] = Field(default_factory=list)
    unverified_details: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_scheme_integrity(self) -> "SchemeDefinition":
        if self.level == "Central" and self.state is not None:
            raise ValueError("Central schemes must set 'state' to null.")
        if self.level == "State" and (not self.state or not self.state.strip()):
            raise ValueError("State schemes must specify a non-empty 'state'.")

        if self.effective_from is not None and self.effective_from > self.checked_on:
            raise ValueError("'effective_from' cannot be later than 'checked_on'.")

        doc_ids: list[str] = []
        seen_ids: set[str] = set()
        for doc in self.documents:
            if doc.id in seen_ids:
                raise ValueError(f"Duplicate document id '{doc.id}' in scheme '{self.id}'.")
            seen_ids.add(doc.id)
            doc_ids.append(doc.id)

        sorter: TopologicalSorter[str] = TopologicalSorter()
        for doc in self.documents:
            for dep in doc.dependencies:
                if dep == doc.id:
                    raise ValueError(
                        f"Document '{doc.id}' in scheme '{self.id}' cannot depend on itself."
                    )
                if dep not in seen_ids:
                    raise ValueError(
                        f"Document '{doc.id}' in scheme '{self.id}' references unknown dependency '{dep}'."
                    )
            sorter.add(doc.id, *doc.dependencies)

        try:
            list(sorter.static_order())
        except CycleError as exc:
            raise ValueError(
                f"Circular document dependency detected in scheme '{self.id}': {exc}"
            ) from exc

        return self


def load_scheme_file(path: Path) -> SchemeDefinition:
    """Load and validate a single structured scheme JSON file."""
    raw: Any = json.loads(path.read_text(encoding="utf-8"))
    scheme = SchemeDefinition.model_validate(raw)
    if scheme.id != path.stem:
        raise ValueError(
            f"Scheme id '{scheme.id}' must match filename stem '{path.stem}'."
        )
    return scheme


def load_all_schemes(schemes_dir: Path | None = None) -> list[SchemeDefinition]:
    """Load and validate all structured scheme JSON files from disk."""
    target_dir = schemes_dir or SCHEMES_DIR
    if not target_dir.is_dir():
        raise FileNotFoundError(f"Structured schemes directory not found: {target_dir}")

    files = sorted(target_dir.glob("*.json"))
    if not files:
        raise ValueError(f"No structured scheme JSON files found in: {target_dir}")

    schemes: list[SchemeDefinition] = []
    seen_scheme_ids: set[str] = set()
    for file_path in files:
        scheme = load_scheme_file(file_path)
        if scheme.id in seen_scheme_ids:
            raise ValueError(f"Duplicate scheme id detected: '{scheme.id}'.")
        seen_scheme_ids.add(scheme.id)
        schemes.append(scheme)
    return schemes


@lru_cache(maxsize=1)
def get_structured_schemes() -> tuple[SchemeDefinition, ...]:
    """Return all validated structured schemes (cached)."""
    return tuple(load_all_schemes())


def get_structured_scheme(scheme_id: str) -> SchemeDefinition | None:
    """Look up a single structured scheme by its canonical id."""
    for scheme in get_structured_schemes():
        if scheme.id == scheme_id:
            return scheme
    return None
