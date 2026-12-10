"""Reference endpoints for policies, clinical guidelines (LOS table), and tariff benchmarks."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, require_roles
from app.models.db_models import Claim, ClinicalGuideline, PolicyTemplate, TariffBenchmark
from app.models.db_models import User
from app.services.hospital_directory import list_active_hospitals
from app.schemas.reference import (
    ClinicalGuidelineCreateRequest,
    ClinicalGuidelineResponse,
    HospitalOptionResponse,
    PolicyTemplateCreateRequest,
    PolicyTemplateResponse,
    PolicyStatusUpdateRequest,
    TariffBenchmarkCreateRequest,
    TariffBenchmarkResponse,
)

router = APIRouter(
    prefix="/api/v1/reference",
    tags=["Reference Rules & Guidelines"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/policies", response_model=list[PolicyTemplateResponse])
def list_policies(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[PolicyTemplate]:
    query = db.query(PolicyTemplate)
    if current_user.role != "ADMIN":
        query = query.filter(PolicyTemplate.is_active.is_(True))
    return query.order_by(PolicyTemplate.policy_number).all()


@router.get("/hospitals", response_model=list[HospitalOptionResponse])
def get_hospitals(db: Session = Depends(get_db)) -> list[HospitalOptionResponse]:
    return list_active_hospitals(db)


@router.post("/policies", response_model=PolicyTemplateResponse, status_code=status.HTTP_201_CREATED)
def create_policy(
    payload: PolicyTemplateCreateRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> PolicyTemplate:
    existing = db.query(PolicyTemplate).filter(PolicyTemplate.policy_number == payload.policy_number).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Policy '{payload.policy_number}' already exists.")
    data = payload.model_dump()
    if data["available_balance"] is None:
        data["available_balance"] = data["sum_insured"]
    obj = PolicyTemplate(**data)
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return obj


@router.put("/policies/{policy_id}", response_model=PolicyTemplateResponse)
def update_policy(
    policy_id: str,
    payload: PolicyTemplateCreateRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> PolicyTemplate:
    policy = db.query(PolicyTemplate).filter(PolicyTemplate.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Policy not found.")
    if payload.policy_number != policy.policy_number:
        if db.query(PolicyTemplate).filter(
            PolicyTemplate.policy_number == payload.policy_number,
            PolicyTemplate.id != policy.id,
        ).first():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Policy '{payload.policy_number}' already exists.",
            )
        if db.query(Claim).filter(Claim.policy_number == policy.policy_number).first():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Policy number cannot be changed while claims reference it.",
            )
    values = payload.model_dump()
    if values["available_balance"] is None:
        values["available_balance"] = values["sum_insured"]
    for field, value in values.items():
        setattr(policy, field, value)
    db.commit()
    db.refresh(policy)
    return policy


@router.patch("/policies/{policy_id}/status", response_model=PolicyTemplateResponse)
def update_policy_status(
    policy_id: str,
    payload: PolicyStatusUpdateRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> PolicyTemplate:
    policy = db.query(PolicyTemplate).filter(PolicyTemplate.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Policy not found.")
    policy.is_active = payload.is_active
    db.commit()
    db.refresh(policy)
    return policy


@router.delete("/policies/{policy_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_policy(
    policy_id: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> None:
    policy = db.query(PolicyTemplate).filter(PolicyTemplate.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Policy not found.")
    if db.query(Claim).filter(Claim.policy_number == policy.policy_number).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This policy is referenced by claims and cannot be deleted. Deactivate it instead.",
        )
    db.delete(policy)
    db.commit()


@router.get("/guidelines", response_model=list[ClinicalGuidelineResponse])
def list_clinical_guidelines(db: Session = Depends(get_db)) -> list[ClinicalGuideline]:
    return db.query(ClinicalGuideline).order_by(ClinicalGuideline.condition_code).all()


@router.post("/guidelines", response_model=ClinicalGuidelineResponse, status_code=status.HTTP_201_CREATED)
def create_clinical_guideline(
    payload: ClinicalGuidelineCreateRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> ClinicalGuideline:
    existing = db.query(ClinicalGuideline).filter(ClinicalGuideline.condition_code == payload.condition_code).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Guideline '{payload.condition_code}' already exists.")
    obj = ClinicalGuideline(**payload.model_dump())
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return obj


@router.get("/tariffs", response_model=list[TariffBenchmarkResponse])
def list_tariff_benchmarks(db: Session = Depends(get_db)) -> list[TariffBenchmark]:
    return db.query(TariffBenchmark).order_by(TariffBenchmark.category, TariffBenchmark.item_code).all()


@router.post("/tariffs", response_model=TariffBenchmarkResponse, status_code=status.HTTP_201_CREATED)
def create_tariff_benchmark(
    payload: TariffBenchmarkCreateRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> TariffBenchmark:
    existing = db.query(TariffBenchmark).filter(TariffBenchmark.item_code == payload.item_code).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Tariff '{payload.item_code}' already exists.")
    obj = TariffBenchmark(**payload.model_dump())
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return obj


@router.put("/tariffs/{tariff_id}", response_model=TariffBenchmarkResponse)
def update_tariff_benchmark(
    tariff_id: str,
    payload: TariffBenchmarkCreateRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> TariffBenchmark:
    tariff = db.query(TariffBenchmark).filter(TariffBenchmark.id == tariff_id).first()
    if not tariff:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hospital rate not found.")
    if payload.item_code != tariff.item_code and db.query(TariffBenchmark).filter(
        TariffBenchmark.item_code == payload.item_code,
        TariffBenchmark.id != tariff.id,
    ).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Hospital rate '{payload.item_code}' already exists.",
        )
    for field, value in payload.model_dump().items():
        setattr(tariff, field, value)
    db.commit()
    db.refresh(tariff)
    return tariff


@router.delete("/tariffs/{tariff_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_tariff_benchmark(
    tariff_id: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("ADMIN")),
) -> None:
    tariff = db.query(TariffBenchmark).filter(TariffBenchmark.id == tariff_id).first()
    if not tariff:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hospital rate not found.")
    db.delete(tariff)
    db.commit()
