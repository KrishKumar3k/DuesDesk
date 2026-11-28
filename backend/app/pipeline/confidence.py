"""Confidence gating and cross-extractor agreement checks."""

from __future__ import annotations

from dataclasses import dataclass

from app.config import settings
from app.pipeline.schemas import CRITICAL_FIELDS, ExtractedFact


@dataclass(frozen=True)
class EvaluatedFact:
    fact: ExtractedFact
    status: str  # extracted | needs_manual
    needs_review_reason: str | None = None


def evaluate_facts(
    primary: list[ExtractedFact],
    secondary: list[ExtractedFact] | None = None,
    threshold: float | None = None,
) -> list[EvaluatedFact]:
    """Check critical-field confidence and cross-extractor agreement.

    Critical fields with confidence < threshold or disagreement between extractors
    are marked ``needs_manual`` so the user must re-type the value.
    """
    cutoff = threshold if threshold is not None else settings.CONFIDENCE_THRESHOLD
    sec_by_field = {f.field: f for f in (secondary or [])}
    evaluated: list[EvaluatedFact] = []

    for fact in primary:
        other = sec_by_field.get(fact.field)
        disagreement = (
            other is not None
            and fact.value_norm is not None
            and other.value_norm is not None
            and fact.value_norm != other.value_norm
        )
        if disagreement:
            evaluated.append(
                EvaluatedFact(
                    fact=fact,
                    status="needs_manual",
                    needs_review_reason=f"Extractors disagreed on {fact.field}; please enter it manually.",
                )
            )
            continue

        if fact.field in CRITICAL_FIELDS and (fact.confidence < cutoff or fact.value_norm is None):
            evaluated.append(
                EvaluatedFact(
                    fact=fact,
                    status="needs_manual",
                    needs_review_reason=f"Low confidence on {fact.field}; please re-type from the source.",
                )
            )
            continue

        evaluated.append(EvaluatedFact(fact=fact, status="extracted"))

    return evaluated
