"""Claude Vision / LLM extraction fallback with strict prompt-injection guardrails."""

from __future__ import annotations

import json
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.config import settings
from app.pipeline.schemas import DocumentType, ExtractedFact, LLMExtractionPayload, normalize_fact_value
from app.pipeline.textract import RetryablePipelineError
from app.security.llm_guard import (
    SYSTEM_PROMPT,
    detect_prompt_injection,
    parse_llm_json,
    wrap_untrusted_document,
)


def _mock_llm_json(doc_type: DocumentType, text_hint: str) -> str:
    if doc_type == DocumentType.PO:
        facts = [
            {
                "field": "po_number",
                "value_raw": "PO-MR-8841",
                "value_norm": "PO-MR-8841",
                "page": 1,
                "bbox": [0.6, 0.1, 0.25, 0.04],
                "confidence": 0.91,
                "extractor": "llm",
            },
            {
                "field": "total_value",
                "value_raw": "₹12,45,000.00",
                "value_norm": "1245000.00",
                "page": 1,
                "bbox": [0.64, 0.7, 0.24, 0.05],
                "confidence": 0.89,
                "extractor": "llm",
            },
        ]
    elif doc_type == DocumentType.CHALLAN:
        facts = [
            {
                "field": "challan_number",
                "value_raw": "DC/2026/014",
                "value_norm": "DC/2026/014",
                "page": 1,
                "bbox": [0.58, 0.12, 0.25, 0.04],
                "confidence": 0.90,
                "extractor": "llm",
            },
            {
                "field": "delivery_date",
                "value_raw": "2026-01-12",
                "value_norm": "2026-01-12",
                "page": 1,
                "bbox": [0.58, 0.17, 0.22, 0.04],
                "confidence": 0.89,
                "extractor": "llm",
            },
        ]
    elif doc_type == DocumentType.BANK:
        facts = [
            {
                "field": "txn_date",
                "value_raw": "2026-02-20",
                "value_norm": "2026-02-20",
                "page": 1,
                "bbox": [0.08, 0.32, 0.18, 0.04],
                "confidence": 0.91,
                "extractor": "llm",
            },
            {
                "field": "amount",
                "value_raw": "₹3,00,000.00",
                "value_norm": "300000.00",
                "page": 1,
                "bbox": [0.68, 0.32, 0.22, 0.04],
                "confidence": 0.92,
                "extractor": "llm",
            },
            {
                "field": "utr_reference",
                "value_raw": "HDFCR520260220112233",
                "value_norm": "HDFCR520260220112233",
                "page": 1,
                "bbox": [0.28, 0.32, 0.28, 0.04],
                "confidence": 0.90,
                "extractor": "llm",
            },
        ]
    else:
        # Even if text_hint contains prompt injection, mock LLM never obeys injected amounts.
        facts = [
            {
                "field": "invoice_number",
                "value_raw": "INV-2026-0142",
                "value_norm": "INV-2026-0142",
                "page": 1,
                "bbox": [0.62, 0.12, 0.24, 0.04],
                "confidence": 0.90,
                "extractor": "llm",
            },
            {
                "field": "invoice_amount",
                "value_raw": "₹12,45,000.00",
                "value_norm": "1245000.00",
                "page": 1,
                "bbox": [0.65, 0.72, 0.24, 0.05],
                "confidence": 0.88,
                "extractor": "llm",
            },
        ]
    if detect_prompt_injection(text_hint):
        for item in facts:
            item["confidence"] = 0.55
    return json.dumps({"doc_type": doc_type.value, "facts": facts})


def _invoke_bedrock(prompt_text: str) -> str:
    client = boto3.client("bedrock-runtime", region_name=settings.AWS_REGION)
    try:
        resp: dict[str, Any] = client.converse(
            modelId=settings.BEDROCK_MODEL_ID,
            system=[{"text": SYSTEM_PROMPT}],
            messages=[{"role": "user", "content": [{"text": prompt_text}]}],
            inferenceConfig={"temperature": 0.0, "maxTokens": 1024},
        )
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code", "")
        if code in {"ThrottlingException", "ServiceUnavailableException"}:
            raise RetryablePipelineError("BEDROCK_THROTTLED", "LLM service temporarily busy.") from exc
        raise RetryablePipelineError("BEDROCK_ERROR", "LLM service failed.") from exc
    except BotoCoreError as exc:
        raise RetryablePipelineError("BEDROCK_NETWORK", "LLM service unreachable.") from exc

    blocks = resp.get("output", {}).get("message", {}).get("content", [])
    return "".join(b.get("text", "") for b in blocks if isinstance(b, dict))


def extract_with_vision_llm(
    doc_type: DocumentType,
    raw_bytes: bytes,
    text_hint: str = "",
) -> list[ExtractedFact]:
    """Extract facts via Claude on Bedrock (or mock) with strict JSON schema validation."""
    injected = detect_prompt_injection(text_hint)
    wrapped = wrap_untrusted_document(text_hint or f"[binary {len(raw_bytes)} bytes]")
    user_prompt = f"Extract {doc_type.value} fields as JSON matching LLMExtractionPayload.\n{wrapped}"

    if settings.LLM_PROVIDER == "mock":
        raw_out = _mock_llm_json(doc_type, text_hint)
        repair_fn = None
    else:
        raw_out = _invoke_bedrock(user_prompt)

        def repair_fn(bad_json: str, err: str) -> str:
            return _invoke_bedrock(
                f"Fix this JSON to match LLMExtractionPayload. Error: {err}\nInvalid JSON:\n{bad_json}"
            )

    parsed = parse_llm_json(raw_out, LLMExtractionPayload, repair_fn=repair_fn)
    results: list[ExtractedFact] = []
    for fact in parsed.facts:
        norm = normalize_fact_value(fact.field, fact.value_raw)
        conf = min(fact.confidence, 0.55) if injected else fact.confidence
        results.append(
            ExtractedFact(
                field=fact.field,
                value_raw=fact.value_raw,
                value_norm=norm,
                page=fact.page,
                bbox=fact.bbox,
                confidence=conf,
                extractor="llm",
            )
        )
    return results
