"""Hospital team directory used for claim routing and hospital reference details."""

from sqlalchemy.orm import Session

from app.models.db_models import PolicyTemplate, User
from app.schemas.reference import HospitalOptionResponse


def list_active_hospitals(db: Session) -> list[HospitalOptionResponse]:
    organizations = {
        organization
        for (organization,) in db.query(User.organization).filter(
            User.role == "HOSPITAL_DESK",
            User.is_active.is_(True),
            User.organization.is_not(None),
        ).all()
        if organization and organization.strip()
    }

    details_by_name: dict[str, dict[str, str]] = {}
    policies = db.query(PolicyTemplate.network_hospitals).filter(
        PolicyTemplate.is_active.is_(True)
    ).order_by(PolicyTemplate.policy_number).all()
    for (network_hospitals,) in policies:
        if not isinstance(network_hospitals, list):
            continue
        for hospital in network_hospitals:
            if not isinstance(hospital, dict):
                continue
            name = hospital.get("hospital_name")
            if not isinstance(name, str) or not name.strip():
                continue
            details = details_by_name.setdefault(name.strip().casefold(), {})
            for source, target in (
                ("hospital_id", "hospital_id"),
                ("city", "city"),
                ("tier", "tier"),
            ):
                value = hospital.get(source)
                if isinstance(value, str) and value.strip() and target not in details:
                    details[target] = value.strip()

    return [
        HospitalOptionResponse(
            hospital_name=name,
            **details_by_name.get(name.strip().casefold(), {}),
        )
        for name in sorted(organizations, key=str.casefold)
    ]
