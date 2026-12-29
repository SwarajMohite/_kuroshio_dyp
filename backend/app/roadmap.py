from __future__ import annotations

from datetime import date
from graphlib import CycleError, TopologicalSorter
from typing import Any

from .eligibility_models import CitizenProfile
from .roadmap_models import (
    ConditionalApplicability,
    DocumentVaultStatus,
    HeldDocumentInput,
    RoadmapDocumentItem,
    RoadmapRequest,
    RoadmapResponse,
    RoadmapSchemeRef,
    RoadmapSummary,
    RoadmapTask,
    RoadmapWave,
    TaskStatus,
)
from .scheme_rules import RequiredStatus, SchemeDefinition, SchemeDocument, get_structured_schemes


REQUIRED_PRIORITY: dict[RequiredStatus, int] = {
    "mandatory": 3,
    "conditional": 2,
    "optional": 1,
}

# Safe synonym tokens for matching existing free-text Document Vault items to canonical IDs
DOCUMENT_NAME_ALIASES: dict[str, tuple[str, ...]] = {
    "aadhaar_card": ("aadhaar", "aadhar"),
    "identity_proof": ("identity proof", "aadhaar", "voter id", "pan card"),
    "address_proof": ("address proof", "utility bill", "passport", "voter id"),
    "domicile_certificate": ("domicile", "residence certificate"),
    "income_certificate": ("income certificate", "utpannacha dakhla"),
    "caste_certificate": ("caste certificate", "sc certificate", "jat pramanpatra"),
    "caste_or_income_certificate": ("income certificate", "caste certificate"),
    "bank_passbook": ("bank passbook", "passbook", "cancelled cheque", "bank account"),
    "pan_card": ("pan card",),
    "parent_pan_card": ("father's pan", "parent pan", "pan card"),
    "ration_card_or_family_doc": ("ration card", "family composition", "annexure-i"),
    "ration_card_or_family_id": ("ration card", "family id"),
    "land_ownership_records": ("7/12", "8-a", "khatauni", "khasra", "land ownership"),
    "electricity_bill": ("electricity bill",),
    "roof_ownership_proof": ("roof ownership", "property proof"),
    "class_10_marksheet": ("class 10", "10th", "ssc mark"),
    "ssc_hsc_marksheets": ("ssc", "hsc", "10th", "12th"),
    "previous_year_marksheet": ("previous year", "semester mark"),
    "school_leaving_certificate": ("school leaving", "transfer certificate", "lc"),
    "college_admission_certificate": ("admission receipt", "bonafide certificate"),
    "cap_allotment_letter": ("cap allotment",),
    "hostel_residence_proof": ("hostel", "rented accommodation"),
    "project_report_dpr": ("project report", "dpr"),
    "machinery_quotations": ("quotation", "machinery"),
    "education_certificate": ("educational qualification", "marksheet", "passing certificate"),
    "passport_photo": ("passport", "photograph", "photo"),
    "marriage_certificate": ("marriage certificate",),
}


def _match_vault_document(
    doc_id: str,
    doc_name: str,
    held_docs: list[HeldDocumentInput],
) -> HeldDocumentInput | None:
    """Match a canonical Module 1 document against citizen-held/vault entries."""
    for held in held_docs:
        if held.document_id and held.document_id.strip().lower() == doc_id.lower():
            return held

    lowered_doc_name = doc_name.casefold()
    aliases = DOCUMENT_NAME_ALIASES.get(doc_id, ())
    for held in held_docs:
        h_name = held.document_name.strip().casefold()
        if not h_name or len(h_name) < 3:
            continue
        if h_name in lowered_doc_name or lowered_doc_name in h_name:
            return held
        if any(alias in h_name for alias in aliases):
            return held
    return None


def _evaluate_conditional_applicability(
    doc: SchemeDocument,
    scheme: SchemeDefinition,
    profile: CitizenProfile,
) -> tuple[ConditionalApplicability, str | None]:
    """Determine conditional applicability conservatively without inventing rules."""
    if doc.required_status == "mandatory":
        return "required", None

    if doc.required_status == "optional":
        return "needs_confirmation", "Optional document; confirm whether it applies to your case."

    # Conditional documents with verifiable Module 1 profile links
    if scheme.id == "cmegp_maharashtra" and doc.id == "caste_certificate":
        if profile.category == "general":
            return (
                "not_required",
                "Not required for General category applicants under CMEGP (required only for SC/ST/OBC/VJNT special category).",
            )
        if profile.category in ("sc", "st", "obc", "vjnt"):
            return (
                "applicable",
                f"Applies because reported category is '{profile.category.upper()}' for CMEGP special-category benefits.",
            )
        return (
            "needs_confirmation",
            "Required only if claiming SC/ST/OBC/VJNT special-category subsidy or age relaxation.",
        )

    if scheme.id == "ayushman_bharat_pmjay" and doc.id in (
        "caste_or_income_certificate",
        "ration_card_or_family_id",
    ):
        if profile.age is not None and profile.age >= 70:
            return (
                "needs_confirmation",
                "Universal 70+ senior citizen track relies on Aadhaar DOB; Ration Card / Income / Caste certificate is needed only for SECC/state-sponsored pathways.",
            )
        return (
            "needs_confirmation",
            "Confirm whether your state/SECC PM-JAY verification pathway requires this supporting record.",
        )

    return (
        "needs_confirmation",
        doc.waiting_period_note
        or "Conditional document — confirm whether this condition applies to your household/application.",
    )


def _is_document_ready(
    held: HeldDocumentInput | None,
    today: date,
) -> tuple[bool, DocumentVaultStatus, bool, str | None]:
    """
    Determine whether a document is genuinely ready (confirmed & unexpired).
    Uploaded or under_review documents are NEVER treated as verified or ready.
    """
    if held is None:
        return False, "missing", False, None

    expired = bool(held.expiry_date is not None and held.expiry_date < today)
    if held.status == "expired" or expired:
        return False, "expired", False, "Document has expired and must be renewed."

    if held.status in ("rejected", "needs_correction"):
        msg = (
            "Document requires correction before submission."
            if held.status == "needs_correction"
            else "Document was marked rejected and must be replaced."
        )
        return False, held.status, False, msg

    if held.status == "missing":
        return False, "missing", False, None

    if held.status in ("uploaded", "under_review"):
        return (
            False,
            held.status,
            False,
            "Document is uploaded/under review in vault, but its validity is not yet verified.",
        )

    if held.status == "verified" or (held.status == "held" and held.confirmed):
        is_verified = held.status == "verified"
        note = (
            "Document verified in synthetic/vault record."
            if is_verified
            else "Confirmed by citizen as currently held (not independently government-verified)."
        )
        return True, held.status, is_verified, note

    # held=True with confirmed=False
    return (
        False,
        "held",
        False,
        "Document is listed as held but unconfirmed; please confirm validity before treating it as ready.",
    )


def _topological_waves(
    doc_ids: list[str],
    deps_by_doc: dict[str, list[str]],
) -> tuple[list[str], list[RoadmapWave]]:
    """Compute both topological static order and parallel dependency waves via graphlib."""
    sorter: TopologicalSorter[str] = TopologicalSorter()
    for doc_id in sorted(doc_ids):
        sorter.add(doc_id, *deps_by_doc.get(doc_id, []))

    try:
        sorter.prepare()
    except CycleError as exc:
        raise ValueError(f"Circular document dependency detected: {exc}") from exc

    flat_order: list[str] = []
    waves: list[RoadmapWave] = []
    wave_num = 1
    while sorter.is_active():
        ready = sorted(sorter.get_ready())
        if not ready:
            break
        flat_order.extend(ready)
        is_parallel = len(ready) > 1
        label = (
            f"Stage {wave_num}: Prerequisites & Independent Documents"
            if wave_num == 1
            else f"Stage {wave_num}: Dependent Documents (After Prerequisites)"
        )
        explanation = (
            "These documents have no remaining prerequisites in this set and can be gathered or started in parallel."
            if wave_num == 1
            else "Obtain these documents after the prerequisite documents in earlier stages are ready."
        )
        waves.append(
            RoadmapWave(
                wave_number=wave_num,
                label=label,
                is_parallel=is_parallel,
                document_ids=ready,
                explanation=explanation,
            )
        )
        for doc_id in ready:
            sorter.done(doc_id)
        wave_num += 1

    return flat_order, waves


def build_document_roadmap(
    request: RoadmapRequest,
    schemes: tuple[SchemeDefinition, ...] | list[SchemeDefinition] | None = None,
    today: date | None = None,
) -> RoadmapResponse:
    """Aggregate required documents across selected schemes and generate a dependency roadmap."""
    ref_today = today or date.today()
    all_schemes = tuple(schemes) if schemes is not None else get_structured_schemes()
    scheme_map = {s.id: s for s in all_schemes}

    selected_schemes: list[SchemeDefinition] = []
    for sid in request.scheme_ids:
        if sid not in scheme_map:
            raise ValueError(f"Unknown scheme_id '{sid}'.")
        selected_schemes.append(scheme_map[sid])

    # Aggregate unique documents across selected schemes
    aggregated: dict[str, dict[str, Any]] = {}
    for scheme in selected_schemes:
        for doc in scheme.documents:
            applicability, cond_note = _evaluate_conditional_applicability(
                doc, scheme, request.profile
            )
            entry = aggregated.get(doc.id)
            if entry is None:
                notes: list[str] = []
                if doc.waiting_period_note:
                    notes.append(doc.waiting_period_note)
                if cond_note and cond_note not in notes:
                    notes.append(cond_note)

                aggregated[doc.id] = {
                    "doc": doc,
                    "required_status": doc.required_status,
                    "applicability": applicability,
                    "related_scheme_ids": [scheme.id],
                    "related_scheme_names": [scheme.name],
                    "dependencies": list(doc.dependencies),
                    "waiting_period_days": doc.waiting_period_days,
                    "waiting_period_source": doc.waiting_period_source,
                    "waiting_period_note": doc.waiting_period_note,
                    "notes": notes,
                }
            else:
                if scheme.id not in entry["related_scheme_ids"]:
                    entry["related_scheme_ids"].append(scheme.id)
                    entry["related_scheme_names"].append(scheme.name)
                if REQUIRED_PRIORITY[doc.required_status] > REQUIRED_PRIORITY[entry["required_status"]]:
                    entry["required_status"] = doc.required_status
                # Merge applicability: required > applicable > needs_confirmation > not_required
                app_rank = {
                    "required": 4,
                    "applicable": 3,
                    "needs_confirmation": 2,
                    "not_required": 1,
                }
                if app_rank[applicability] > app_rank[entry["applicability"]]:
                    entry["applicability"] = applicability
                for dep in doc.dependencies:
                    if dep not in entry["dependencies"]:
                        entry["dependencies"].append(dep)
                if entry["waiting_period_days"] is None and doc.waiting_period_days is not None:
                    entry["waiting_period_days"] = doc.waiting_period_days
                    entry["waiting_period_source"] = doc.waiting_period_source
                if cond_note and cond_note not in entry["notes"]:
                    entry["notes"].append(cond_note)
                if doc.waiting_period_note and doc.waiting_period_note not in entry["notes"]:
                    entry["notes"].append(doc.waiting_period_note)

    # Check for missing/unknown dependency references without inventing or silently ignoring
    flagged_dependencies: list[str] = []
    valid_deps_by_doc: dict[str, list[str]] = {}
    for doc_id, entry in aggregated.items():
        valid_deps: list[str] = []
        for dep in entry["dependencies"]:
            if dep == doc_id:
                raise ValueError(f"Document '{doc_id}' cannot depend on itself.")
            if dep not in aggregated:
                flagged_dependencies.append(
                    f"Document '{doc_id}' lists dependency '{dep}', which is not present in the selected scheme document list."
                )
            else:
                valid_deps.append(dep)
        valid_deps_by_doc[doc_id] = valid_deps

    # Evaluate document readiness for active (applicable/required/needs_confirmation) vs not_required docs
    doc_items: list[RoadmapDocumentItem] = []
    ready_map: dict[str, bool] = {}
    unverified_details: list[str] = []

    for doc_id, entry in aggregated.items():
        held = _match_vault_document(doc_id, entry["doc"].name, request.documents_held)
        is_ready, citizen_status, vault_verified, status_note = _is_document_ready(
            held, ref_today
        )
        ready_map[doc_id] = is_ready

        notes = list(entry["notes"])
        if status_note and status_note not in notes:
            notes.append(status_note)

        wait_days = entry["waiting_period_days"]
        wait_source = entry["waiting_period_source"]
        if wait_days is not None:
            wait_display = (
                f"Estimated {wait_days} days ({wait_source})"
                if wait_source
                else f"Estimated {wait_days} days"
            )
        else:
            wait_display = "Processing time not verified."
            unverified_details.append(
                f"{entry['doc'].name}: Processing time not verified."
            )

        doc_items.append(
            RoadmapDocumentItem(
                document_id=doc_id,
                document_name=entry["doc"].name,
                required_status=entry["required_status"],
                applicability=entry["applicability"],
                citizen_status=citizen_status,
                vault_verified=vault_verified,
                expiry_date=held.expiry_date if held else None,
                is_expired=(citizen_status == "expired"),
                related_scheme_ids=entry["related_scheme_ids"],
                related_scheme_names=entry["related_scheme_names"],
                dependencies=valid_deps_by_doc[doc_id],
                waiting_period_days=wait_days,
                waiting_period_display=wait_display,
                waiting_period_source=wait_source,
                waiting_period_note=entry["waiting_period_note"],
                notes=notes,
            )
        )

    active_doc_ids = [
        d.document_id for d in doc_items if d.applicability != "not_required"
    ]
    active_deps_by_doc = {
        doc_id: [dep for dep in valid_deps_by_doc.get(doc_id, []) if dep in active_doc_ids]
        for doc_id in active_doc_ids
    }
    dependency_order, dependency_waves = _topological_waves(
        active_doc_ids, active_deps_by_doc
    )

    wave_lookup = {
        doc_id: wave.wave_number
        for wave in dependency_waves
        for doc_id in wave.document_ids
    }

    # Determine which documents are blocking downstream uncompleted documents
    blocking_doc_ids: set[str] = set()
    for doc_id in active_doc_ids:
        if not ready_map[doc_id]:
            # If any other active doc depends on doc_id, doc_id is a blocker
            if any(doc_id in active_deps_by_doc.get(other, []) for other in active_doc_ids):
                blocking_doc_ids.add(doc_id)

    doc_item_map = {d.document_id: d for d in doc_items}
    tasks: list[RoadmapTask] = []
    completed_documents: list[str] = []
    missing_documents: list[str] = []
    blocked_documents: list[str] = []
    needs_review_documents: list[str] = []

    for doc_id in dependency_order:
        item = doc_item_map[doc_id]
        deps = active_deps_by_doc.get(doc_id, [])
        unmet_deps = [dep for dep in deps if not ready_map.get(dep, False)]
        is_ready = ready_map[doc_id]

        if is_ready:
            default_status: TaskStatus = "completed"
            action = "Already available (confirmed & unexpired)."
            explanation = (
                f"{item.document_name} is marked ready for {', '.join(item.related_scheme_names)}."
            )
        elif item.citizen_status in ("uploaded", "under_review", "held"):
            default_status = "needs_review"
            action = "Confirm document validity before applying."
            explanation = (
                f"{item.document_name} is in your vault ({item.citizen_status}), "
                "but has not been confirmed as valid/verified yet."
            )
        elif unmet_deps:
            default_status = "blocked"
            unmet_names = [doc_item_map[d].document_name for d in unmet_deps]
            action = f"Obtain prerequisite first: {', '.join(unmet_names)}."
            explanation = (
                f"Cannot complete {item.document_name} until prerequisite document(s) "
                f"({', '.join(unmet_names)}) are available."
            )
        elif item.applicability == "needs_confirmation":
            default_status = "needs_review"
            action = "Confirm whether this conditional document applies to you, then obtain if needed."
            explanation = (
                item.notes[-1]
                if item.notes
                else f"Confirm applicability for {item.document_name}."
            )
        elif item.citizen_status in ("expired", "rejected"):
            default_status = "available"
            action = f"Renew or replace {item.document_name}."
            explanation = (
                f"Your previous {item.document_name} is {item.citizen_status}; obtain an updated copy."
            )
        else:
            default_status = "available"
            action = f"Apply for / gather {item.document_name}."
            if deps:
                dep_names = [doc_item_map[d].document_name for d in deps]
                explanation = (
                    f"Prerequisites ({', '.join(dep_names)}) are satisfied. "
                    f"Required for {', '.join(item.related_scheme_names)}."
                )
            else:
                explanation = f"Required for {', '.join(item.related_scheme_names)}."

        override = request.task_status_overrides.get(doc_id)
        final_status: TaskStatus = override if override is not None else default_status
        manual_override_applied = override is not None

        if final_status == "completed":
            completed_documents.append(doc_id)
        elif final_status == "blocked":
            blocked_documents.append(doc_id)
            missing_documents.append(doc_id)
        elif final_status == "needs_review":
            needs_review_documents.append(doc_id)
            if item.citizen_status in ("missing", "expired", "rejected"):
                missing_documents.append(doc_id)
        else:
            missing_documents.append(doc_id)

        # Deterministic task priority: blockers & Wave 1 items rank higher, then multi-scheme items
        priority = (
            (50 if doc_id in blocking_doc_ids else 0)
            + (30 if final_status == "available" else 15 if final_status == "needs_review" else 10)
            + (10 * len(item.related_scheme_ids))
            - (5 * wave_lookup.get(doc_id, 1))
        )

        is_independent = len(deps) == 0 and not any(
            doc_id in active_deps_by_doc.get(other, []) for other in active_doc_ids
        )

        tasks.append(
            RoadmapTask(
                task_id=f"task_{doc_id}",
                document_id=doc_id,
                document_name=item.document_name,
                required_status=item.required_status,
                applicability=item.applicability,
                action=action,
                status=final_status,
                manual_override_applied=manual_override_applied,
                priority=priority,
                depends_on=deps,
                unmet_dependencies=unmet_deps,
                related_scheme_ids=item.related_scheme_ids,
                related_scheme_names=item.related_scheme_names,
                estimated_wait_days=item.waiting_period_days,
                waiting_period_display=item.waiting_period_display,
                waiting_period_source=item.waiting_period_source,
                explanation=explanation,
                is_blocking=(doc_id in blocking_doc_ids),
                is_independent=is_independent,
                wave_number=wave_lookup.get(doc_id, 1),
            )
        )

    not_required_count = sum(1 for d in doc_items if d.applicability == "not_required")
    summary = RoadmapSummary(
        total_schemes=len(selected_schemes),
        total_required_documents=len(active_doc_ids),
        completed_documents=len(completed_documents),
        missing_documents=len(missing_documents),
        needs_review_documents=len(needs_review_documents),
        blocked_tasks=len(blocked_documents),
        not_required_conditional=not_required_count,
    )

    return RoadmapResponse(
        summary=summary,
        schemes=[
            RoadmapSchemeRef(
                scheme_id=s.id,
                scheme_name=s.name,
                level=s.level,
                state=s.state,
                source_url=str(s.source_url),
            )
            for s in selected_schemes
        ],
        documents=doc_items,
        tasks=tasks,
        dependency_order=dependency_order,
        dependency_waves=dependency_waves,
        missing_documents=missing_documents,
        completed_documents=completed_documents,
        blocked_documents=blocked_documents,
        needs_review_documents=needs_review_documents,
        flagged_dependencies=flagged_dependencies,
        unverified_details=unverified_details,
        timeline_note=(
            "Verified processing times shown are statutory/administrative estimates from official sources and are not guaranteed completion dates. "
            "Independent documents in Stage 1 can be initiated in parallel; dependent documents require prerequisites to finish first."
        ),
        disclaimer=(
            "Guidance only, not a promise of eligibility or document approval. "
            "Self-tracked task statuses and uploaded files are not government verification."
        ),
    )
