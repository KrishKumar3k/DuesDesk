"""Legal provision gating. Any rule depending on a provision not `in_force` must not run."""

from enum import StrEnum

from app.rules.duesdesk_rules import NeedsReview


class ProvisionStatus(StrEnum):
    IN_FORCE = "in_force"
    NOT_COMMENCED = "not_commenced"
    UNKNOWN = "unknown"


def check_provision(code: str, provisions: dict[str, str]) -> ProvisionStatus:
    """Return status for a provision code from the registry."""
    raw = provisions.get(code, ProvisionStatus.UNKNOWN)
    try:
        return ProvisionStatus(raw)
    except ValueError:
        return ProvisionStatus.UNKNOWN


def require_in_force(code: str, provisions: dict[str, str]) -> None:
    """Raise NeedsReview(PROVISION_NOT_COMMENCED) unless the provision is in_force."""
    status = check_provision(code, provisions)
    if status != ProvisionStatus.IN_FORCE:
        raise NeedsReview(
            "PROVISION_NOT_COMMENCED",
            f"Provision {code} is '{status.value}' and cannot be applied.",
        )
