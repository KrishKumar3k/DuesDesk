"""Deterministic neutral wording templates and XML escaping for ReportLab."""

from __future__ import annotations

from xml.sax.saxutils import escape

MANDATORY_DISCLAIMER = (
    "This document is an informational evidence-preparation report. It does not constitute legal advice, "
    "determine statutory eligibility or guarantee recovery of a disputed amount. All facts and calculations "
    "should be reviewed by a qualified professional."
)


def esc(value: object) -> str:
    """Escape extracted or user-supplied text before passing to ReportLab Paragraph."""
    if value is None:
        return "Not found in uploaded documents"
    return escape(str(value))
