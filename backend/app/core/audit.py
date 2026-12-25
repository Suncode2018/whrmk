import logging
from typing import Optional

audit_logger = logging.getLogger("whrmk.security.audit")
if not audit_logger.handlers:
    handler = logging.StreamHandler()
    formatter = logging.Formatter(
        "%(asctime)s [SECURITY_AUDIT] %(levelname)s %(message)s"
    )
    handler.setFormatter(formatter)
    audit_logger.addHandler(handler)
    audit_logger.setLevel(logging.INFO)


def log_security_event(
    action: str,
    *,
    actor: str = "anonymous",
    client_ip: str = "unknown",
    target: Optional[str] = None,
    detail: Optional[str] = None,
    level: int = logging.INFO,
) -> None:
    """Record structured security events without ever logging secrets or tokens."""
    parts = [f"action={action}", f"actor={actor}", f"ip={client_ip}"]
    if target:
        parts.append(f"target={target}")
    if detail:
        parts.append(f"detail={detail}")
    audit_logger.log(level, " | ".join(parts))
