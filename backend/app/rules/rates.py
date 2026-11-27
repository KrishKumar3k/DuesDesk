"""Rate table loader from database entries."""

from datetime import date
from decimal import Decimal
from typing import Any

from app.rules.duesdesk_rules import RateRecord, RateTable


def load_rate_table(version: str, entries: list[dict[str, Any]], is_test: bool = True) -> RateTable:
    """Build a RateTable from database rows."""
    records = [
        RateRecord(
            effective_from=entry["effective_from"]
            if isinstance(entry["effective_from"], date)
            else date.fromisoformat(str(entry["effective_from"])),
            bank_rate_pct=Decimal(str(entry["bank_rate_pct"])),
            source=str(entry.get("source", "TEST")),
        )
        for entry in entries
    ]
    return RateTable(version=version, entries=records, is_test=is_test)
