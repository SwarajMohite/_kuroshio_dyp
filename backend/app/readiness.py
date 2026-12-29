from __future__ import annotations

import re
from datetime import date
from difflib import SequenceMatcher

from .eligibility import evaluate_eligibility
from .eligibility_models import CitizenProfile, EligibilityRequest, EligibilityStatus
from .readiness_models import (
    DocumentReadinessDetail,
    DocumentValidationChecks,
    ReadinessBlocker,
    ReadinessRequest,
    ReadinessResponse,
    ReadinessStatus,
    ReadinessSummary,
    ReasonCode,
    RiskLevel,
    SchemeReadinessResult,
    ValidationStatus,
)
from .roadmap import _evaluate_conditional_applicability, _match_vault_document
from .roadmap_models import DocumentVaultStatus, HeldDocumentInput
from .scheme_rules import SchemeDefinition, SchemeDocument, get_structured_schemes


NAME_SIMILARITY_THRESHOLD = 85

READINESS_DISCLAIMER = (
    "Preparation readiness assessment only — NOT government eligibility or official approval, "
    "and NOT a statistical probability of application rejection."
)


def _normalize_name(name: str) -> str:
    tokens = re.findall(r"[a-z0-9]+", name.casefold())
    return " ".join(sorted(tokens))


def compute_name_similarity(name_a: str, name_b: str) -> int:
    """Pure-Python 0-100 screening similarity score across normalized name tokens."""
    norm_a = _normalize_name(name_a)
    norm_b = _normalize_name(name_b)
    if not norm_a or not norm_b:
        return 0
    token_score = SequenceMatcher(None, norm_a, norm_b).ratio()
    raw_score = SequenceMatcher(
        None,
        " ".join(re.findall(r"[a-z0-9]+", name_a.casefold())),
        " ".join(re.findall(r"[a-z0-9]+", name_b.casefold())),
    ).ratio()
    return round(max(token_score, raw_score) * 100)


def _validate_single_document(
    doc: SchemeDocument,
    scheme: SchemeDefinition,
    profile: CitizenProfile,
    held: HeldDocumentInput | None,
    ref_today: date,
) -> DocumentReadinessDetail:
    """Validate one document conservatively using only actually available data."""
    applicability, cond_note = _evaluate_conditional_applicability(doc, scheme, profile)
    counted_in_score = (
        doc.required_status == "mandatory" and applicability != "not_required"
    ) or applicability == "applicable"

    wait_display = (
        f"Estimated {doc.waiting_period_days} days ({doc.waiting_period_source})"
        if doc.waiting_period_days is not None and doc.waiting_period_source
        else (
            f"Estimated {doc.waiting_period_days} days"
            if doc.waiting_period_days is not None
            else "Processing time not verified."
        )
    )
    source_info = doc.waiting_period_source or str(scheme.source_url)

    # Conditional document whose condition is explicitly NOT met
    if applicability == "not_required":
        return DocumentReadinessDetail(
            document_id=doc.id,
            document_name=doc.name,
            requirement_type=doc.required_status,
            applicability=applicability,
            counted_in_score=False,
            current_status=held.status if held else "missing",
            validation_status="passed",
            is_ready=True,
            is_blocking=False,
            reason_codes=[],
            reason=cond_note or "Conditional requirement does not apply to your profile.",
            recommended_action="No action needed for this document.",
            source_information=source_info,
            waiting_period_display=wait_display,
            checks=DocumentValidationChecks(
                presence="not_assessed",
                verification="not_assessed",
                expiry="not_assessed",
                name_consistency="not_assessed",
                field_consistency="not_assessed",
                completeness="not_assessed",
            ),
        )

    # Conditional document whose condition cannot be established from profile
    if doc.required_status == "conditional" and applicability == "needs_confirmation":
        current_status: DocumentVaultStatus = held.status if held else "missing"
        return DocumentReadinessDetail(
            document_id=doc.id,
            document_name=doc.name,
            requirement_type=doc.required_status,
            applicability=applicability,
            counted_in_score=False,
            current_status=current_status,
            validation_status="needs_review",
            is_ready=False,
            is_blocking=False,
            reason_codes=["CONDITIONAL_REQUIREMENT_UNKNOWN"],
            reason=cond_note or "Conditional document requirement needs citizen confirmation.",
            recommended_action=f"Confirm whether {doc.name} applies to your case.",
            source_information=source_info,
            waiting_period_display=wait_display,
            checks=DocumentValidationChecks(
                presence="passed" if held and held.status != "missing" else "not_assessed",
                verification="not_assessed",
                expiry="not_assessed",
                name_consistency="not_assessed",
                field_consistency="not_assessed",
                completeness="not_assessed",
            ),
        )

    # Optional documents are informational only (never mandatory blockers)
    if doc.required_status == "optional":
        current_status = held.status if held else "missing"
        return DocumentReadinessDetail(
            document_id=doc.id,
            document_name=doc.name,
            requirement_type="optional",
            applicability=applicability,
            counted_in_score=False,
            current_status=current_status,
            validation_status="not_assessed",
            is_ready=(current_status == "verified"),
            is_blocking=False,
            reason_codes=[],
            reason="Optional document; excluded from mandatory readiness calculation.",
            recommended_action="Include if available to strengthen your application.",
            source_information=source_info,
            waiting_period_display=wait_display,
            checks=DocumentValidationChecks(
                presence="passed" if held and held.status != "missing" else "not_assessed",
                verification="not_assessed",
                expiry="not_assessed",
                name_consistency="not_assessed",
                field_consistency="not_assessed",
                completeness="not_assessed",
            ),
        )

    # Mandatory / established-conditional document validation
    if held is None or held.status == "missing":
        return DocumentReadinessDetail(
            document_id=doc.id,
            document_name=doc.name,
            requirement_type=doc.required_status,
            applicability=applicability,
            counted_in_score=counted_in_score,
            current_status="missing",
            validation_status="failed",
            is_ready=False,
            is_blocking=True,
            reason_codes=["MISSING_MANDATORY_DOCUMENT"],
            reason=f"{doc.name} is missing from your document vault.",
            recommended_action=f"Obtain or upload {doc.name}.",
            source_information=source_info,
            waiting_period_display=wait_display,
            checks=DocumentValidationChecks(
                presence="failed",
                verification="not_assessed",
                expiry="not_assessed",
                name_consistency="not_assessed",
                field_consistency="not_assessed",
                completeness="not_assessed",
            ),
        )

    reason_codes: list[ReasonCode] = []
    reasons: list[str] = []
    actions: list[str] = []

    # C. Expiry check
    is_expired = held.status == "expired" or (
        held.expiry_date is not None and held.expiry_date < ref_today
    )
    if is_expired:
        expiry_check: ValidationStatus = "failed"
        reason_codes.append("EXPIRED_DOCUMENT")
        reasons.append(
            f"{doc.name} expired on {held.expiry_date}."
            if held.expiry_date
            else f"{doc.name} is marked as expired."
        )
        actions.append(f"Renew and replace your expired {doc.name}.")
    elif held.expiry_date is not None:
        expiry_check = "passed"
    else:
        expiry_check = "not_assessed"

    # Status checks (rejected / needs_correction)
    if held.status == "rejected":
        reason_codes.append("DOCUMENT_REJECTED")
        reasons.append(f"{doc.name} is marked rejected.")
        actions.append(f"Replace the rejected {doc.name} with a valid copy.")
    elif held.status == "needs_correction":
        reason_codes.append("DOCUMENT_REQUIRES_CORRECTION")
        reasons.append(f"{doc.name} is flagged as needing correction.")
        actions.append(f"Correct the errors on {doc.name} before submission.")

    # B. Verification check (never treat uploaded / under_review / unknown as verified)
    is_explicitly_verified = (
        held.status == "verified" and held.verified is not False
    ) or (held.status == "held" and held.verified is True)

    if held.status in ("uploaded", "under_review"):
        verification_check: ValidationStatus = "needs_review"
        reason_codes.append("UNVERIFIED_DOCUMENT")
        reasons.append(
            f"{doc.name} is {held.status.replace('_', ' ')} and has not been verified yet."
        )
        actions.append(f"Verify or confirm the details of your uploaded {doc.name}.")
    elif held.status == "held" and held.verified is not True:
        verification_check = "needs_review"
        reason_codes.append("UNVERIFIED_DOCUMENT")
        if held.verified is None:
            reason_codes.append("VALIDATION_NOT_POSSIBLE")
            reasons.append(
                f"{doc.name} verification status is unknown; cannot treat as verified."
            )
        else:
            reasons.append(f"{doc.name} is marked held but unverified.")
        actions.append(f"Confirm verification details for {doc.name}.")
    elif is_explicitly_verified:
        verification_check = "passed"
    else:
        verification_check = "failed"

    # D. Name consistency check (only when both profile.full_name and doc.name_on_document exist)
    similarity_score: int | None = None
    if profile.full_name and held.name_on_document:
        similarity_score = compute_name_similarity(
            profile.full_name, held.name_on_document
        )
        if similarity_score < NAME_SIMILARITY_THRESHOLD:
            name_check: ValidationStatus = "needs_review"
            reason_codes.append("DOCUMENT_NAME_MISMATCH")
            reasons.append(
                f"Name on {doc.name} ('{held.name_on_document}') differs from profile name "
                f"('{profile.full_name}', similarity {similarity_score}% < {NAME_SIMILARITY_THRESHOLD}%)."
            )
            actions.append(
                f"Review name mismatch on {doc.name} and confirm identity or correct the record."
            )
        else:
            name_check = "passed"
    else:
        name_check = "not_assessed"

    # E. Basic field consistency check (only when OCR extracted hints & profile both supply comparable fields)
    field_check: ValidationStatus = "not_assessed"
    hints = held.extracted_hints or {}
    comparable_mismatches: list[str] = []
    if hints.get("state") and profile.state:
        field_check = "passed"
        if str(hints["state"]).strip().casefold() != profile.state.strip().casefold():
            comparable_mismatches.append(
                f"state (document hint '{hints['state']}' vs profile '{profile.state}')"
            )
    if hints.get("category") and profile.category:
        field_check = "passed"
        if str(hints["category"]).strip().casefold() != profile.category.strip().casefold():
            comparable_mismatches.append(
                f"category (document hint '{hints['category']}' vs profile '{profile.category}')"
            )
    if comparable_mismatches:
        field_check = "needs_review"
        reason_codes.append("FIELD_CONSISTENCY_REVIEW")
        reasons.append(
            f"OCR hints differ from profile on: {', '.join(comparable_mismatches)}."
        )
        actions.append(f"Review extracted details on {doc.name} against your profile.")

    # F. Document completeness check
    if held.notes and any(
        tok in held.notes.casefold()
        for tok in ("incomplete", "unreadable", "blurry", "missing page")
    ):
        completeness_check: ValidationStatus = "needs_review"
        if "DOCUMENT_REQUIRES_CORRECTION" not in reason_codes:
            reason_codes.append("DOCUMENT_REQUIRES_CORRECTION")
        reasons.append(f"{doc.name} note indicates missing or unclear content.")
        actions.append(f"Re-upload a clear, complete copy of {doc.name}.")
    elif verification_check == "passed" and not is_expired:
        completeness_check = "passed"
    else:
        completeness_check = "not_assessed"

    # Aggregate document outcome
    critical_codes = {
        "MISSING_MANDATORY_DOCUMENT",
        "EXPIRED_DOCUMENT",
        "DOCUMENT_REJECTED",
        "DOCUMENT_REQUIRES_CORRECTION",
        "DOCUMENT_NAME_MISMATCH",
    }
    has_critical = any(code in critical_codes for code in reason_codes)
    is_ready = len(reason_codes) == 0 and verification_check == "passed"

    if is_ready:
        validation_status: ValidationStatus = "passed"
        final_reason = f"{doc.name} is verified and ready."
        final_action = "Ready for application."
    elif is_expired or held.status in ("rejected", "needs_correction"):
        validation_status = "failed"
        final_reason = " ".join(reasons)
        final_action = " ".join(dict.fromkeys(actions))
    else:
        validation_status = "needs_review"
        final_reason = " ".join(reasons) if reasons else f"{doc.name} needs review."
        final_action = " ".join(dict.fromkeys(actions)) if actions else f"Review {doc.name}."

    effective_status: DocumentVaultStatus = "expired" if is_expired else held.status
    return DocumentReadinessDetail(
        document_id=doc.id,
        document_name=doc.name,
        requirement_type=doc.required_status,
        applicability=applicability,
        counted_in_score=counted_in_score,
        current_status=effective_status,
        validation_status=validation_status,
        is_ready=is_ready,
        is_blocking=(not is_ready and (has_critical or counted_in_score)),
        reason_codes=list(dict.fromkeys(reason_codes)),
        reason=final_reason,
        recommended_action=final_action,
        source_information=source_info,
        waiting_period_display=wait_display,
        checks=DocumentValidationChecks(
            presence="passed",
            verification=verification_check,
            expiry=expiry_check,
            name_consistency=name_check,
            field_consistency=field_check,
            completeness=completeness_check,
            name_similarity_score=similarity_score,
        ),
    )


def assess_scheme_readiness(
    scheme: SchemeDefinition,
    eligibility_status: EligibilityStatus,
    profile: CitizenProfile,
    documents_held: list[HeldDocumentInput],
    ref_today: date,
) -> SchemeReadinessResult:
    """Assess preparation readiness for a single scheme."""
    details: list[DocumentReadinessDetail] = []
    for doc in scheme.documents:
        held = _match_vault_document(doc.id, doc.name, documents_held)
        details.append(
            _validate_single_document(doc, scheme, profile, held, ref_today)
        )

    counted = [d for d in details if d.counted_in_score]
    conditional_docs = [
        d for d in details if d.requirement_type == "conditional" and not d.counted_in_score
    ]
    optional_docs = [d for d in details if d.requirement_type == "optional"]

    total_mandatory = len(counted)
    ready_mandatory = sum(1 for d in counted if d.is_ready)

    missing_docs = [
        d.document_id for d in counted if "MISSING_MANDATORY_DOCUMENT" in d.reason_codes
    ]
    expired_docs = [
        d.document_id for d in counted if "EXPIRED_DOCUMENT" in d.reason_codes
    ]
    unverified_docs = [
        d.document_id for d in counted if "UNVERIFIED_DOCUMENT" in d.reason_codes
    ]
    review_docs = [
        d.document_id
        for d in details
        if d.validation_status == "needs_review" and d.document_id not in missing_docs
    ]

    blockers: list[ReadinessBlocker] = []
    high_codes = {
        "MISSING_MANDATORY_DOCUMENT",
        "EXPIRED_DOCUMENT",
        "DOCUMENT_REJECTED",
        "DOCUMENT_REQUIRES_CORRECTION",
        "DOCUMENT_NAME_MISMATCH",
    }
    for d in counted:
        if d.is_ready:
            continue
        for code in d.reason_codes:
            severity = "HIGH" if code in high_codes else "MEDIUM"
            blockers.append(
                ReadinessBlocker(
                    document_id=d.document_id,
                    document_name=d.document_name,
                    reason_code=code,
                    severity=severity,
                    message=d.reason,
                    recommended_action=d.recommended_action,
                )
            )
    for d in conditional_docs:
        if "CONDITIONAL_REQUIREMENT_UNKNOWN" in d.reason_codes:
            blockers.append(
                ReadinessBlocker(
                    document_id=d.document_id,
                    document_name=d.document_name,
                    reason_code="CONDITIONAL_REQUIREMENT_UNKNOWN",
                    severity="MEDIUM",
                    message=d.reason,
                    recommended_action=d.recommended_action,
                )
            )

    if total_mandatory == 0:
        readiness_score: int | None = None
        score_formula = "0 applicable mandatory documents (not applicable)"
        readiness_status: ReadinessStatus = "not_applicable"
        risk_level: RiskLevel = "NOT_APPLICABLE"
        risk_explanation = (
            "No mandatory documents apply for this scheme under your current profile."
        )
    else:
        readiness_score = round(100 * ready_mandatory / total_mandatory)
        score_formula = (
            f"round(100 * {ready_mandatory} ready / {total_mandatory} applicable mandatory) = {readiness_score}%"
        )
        has_high_blocker = any(b.severity == "HIGH" for b in blockers)
        has_medium_blocker = any(b.severity == "MEDIUM" for b in blockers)

        if has_high_blocker:
            risk_level = "HIGH"
            readiness_status = "not_ready"
            risk_explanation = (
                f"Your application preparation currently has a HIGH risk level because "
                f"{sum(1 for b in blockers if b.severity == 'HIGH')} critical mandatory document issue(s) remain unresolved."
            )
        elif has_medium_blocker:
            risk_level = "MEDIUM"
            readiness_status = "needs_attention"
            risk_explanation = (
                "Your application preparation currently has a MEDIUM risk level because "
                "documents are present but unverified, need review, or have unconfirmed conditional requirements."
            )
        else:
            risk_level = "LOW"
            readiness_status = "ready"
            risk_explanation = (
                "Your application preparation currently has a LOW risk level: all applicable mandatory documents are verified and unexpired."
            )

    recommendations = list(dict.fromkeys(b.recommended_action for b in blockers))
    if not recommendations and readiness_status == "ready":
        recommendations.append(
            f"All {ready_mandatory} mandatory document(s) are ready. Proceed to verify official guidelines at {scheme.source_url}."
        )

    limitations = [READINESS_DISCLAIMER]
    if any(d.checks.name_consistency == "not_assessed" for d in counted):
        limitations.append(
            "Name consistency could not be assessed for documents missing name_on_document or citizen full_name."
        )
    if any(d.checks.expiry == "not_assessed" for d in counted):
        limitations.append(
            "Expiry was not assessed where no expiry_date was supplied."
        )

    return SchemeReadinessResult(
        scheme_id=scheme.id,
        scheme_name=scheme.name,
        eligibility_status=eligibility_status,
        readiness_score=readiness_score,
        score_formula=score_formula,
        readiness_status=readiness_status,
        risk_level=risk_level,
        risk_explanation=risk_explanation,
        total_mandatory_documents=total_mandatory,
        ready_mandatory_documents=ready_mandatory,
        missing_documents=missing_docs,
        expired_documents=expired_docs,
        unverified_documents=unverified_docs,
        documents_needing_review=review_docs,
        conditional_documents=conditional_docs,
        optional_documents=optional_docs,
        document_details=details,
        blockers=blockers,
        recommendations=recommendations,
        assessment_limitations=limitations,
    )


def assess_readiness(
    request: ReadinessRequest,
    schemes: tuple[SchemeDefinition, ...] | list[SchemeDefinition] | None = None,
    today: date | None = None,
) -> ReadinessResponse:
    """Assess application preparation readiness across selected schemes (distinct from eligibility)."""
    ref_today = today or date.today()
    all_schemes = tuple(schemes) if schemes is not None else get_structured_schemes()
    scheme_map = {s.id: s for s in all_schemes}

    # Derive eligibility statuses via Module 4 where not explicitly supplied
    elig_statuses = dict(request.eligibility_statuses)
    missing_elig_ids = [sid for sid in request.scheme_ids if sid not in elig_statuses]
    if missing_elig_ids:
        for sid in missing_elig_ids:
            if sid not in scheme_map:
                raise ValueError(f"Unknown scheme_id '{sid}'.")
        elig_res = evaluate_eligibility(
            EligibilityRequest.model_construct(
                profile=request.profile,
                unknown_fields=[],
                conflicting_fields=[],
                scheme_ids=missing_elig_ids,
            ),
            schemes=all_schemes,
        )
        for item in elig_res.results:
            elig_statuses[item.scheme_id] = item.status

    scheme_results: list[SchemeReadinessResult] = []
    unique_counted_docs: dict[str, DocumentReadinessDetail] = {}
    all_blockers: list[ReadinessBlocker] = []
    all_recommendations: list[str] = []

    for sid in request.scheme_ids:
        if sid not in scheme_map:
            raise ValueError(f"Unknown scheme_id '{sid}'.")
        res = assess_scheme_readiness(
            scheme=scheme_map[sid],
            eligibility_status=elig_statuses.get(sid, "incomplete"),
            profile=request.profile,
            documents_held=request.documents_held,
            ref_today=ref_today,
        )
        scheme_results.append(res)
        for detail in res.document_details:
            if detail.counted_in_score:
                prev = unique_counted_docs.get(detail.document_id)
                # Keep stricter state if shared doc differs across schemes
                if prev is None or (prev.is_ready and not detail.is_ready):
                    unique_counted_docs[detail.document_id] = detail
        all_blockers.extend(res.blockers)
        for rec in res.recommendations:
            if rec not in all_recommendations:
                all_recommendations.append(rec)

    total_mand = len(unique_counted_docs)
    ready_mand = sum(1 for d in unique_counted_docs.values() if d.is_ready)
    missing_mand = sum(
        1
        for d in unique_counted_docs.values()
        if "MISSING_MANDATORY_DOCUMENT" in d.reason_codes
    )
    attention_mand = sum(
        1
        for d in unique_counted_docs.values()
        if not d.is_ready and "MISSING_MANDATORY_DOCUMENT" not in d.reason_codes
    )

    overall_score = round(100 * ready_mand / total_mand) if total_mand > 0 else None
    if total_mand == 0:
        overall_risk: RiskLevel = "NOT_APPLICABLE"
    elif any(r.risk_level == "HIGH" for r in scheme_results):
        overall_risk = "HIGH"
    elif any(r.risk_level == "MEDIUM" for r in scheme_results):
        overall_risk = "MEDIUM"
    else:
        overall_risk = "LOW"

    return ReadinessResponse(
        summary=ReadinessSummary(
            total_selected_schemes=len(scheme_results),
            total_applicable_mandatory_documents=total_mand,
            ready_mandatory_documents=ready_mand,
            missing_documents=missing_mand,
            documents_needing_attention=attention_mand,
            overall_readiness_score=overall_score,
            overall_risk_level=overall_risk,
        ),
        schemes=scheme_results,
        blockers=all_blockers,
        recommendations=all_recommendations,
        disclaimer=READINESS_DISCLAIMER,
    )
