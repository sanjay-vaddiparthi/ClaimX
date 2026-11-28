"""Reference endpoints for policies, clinical guidelines (LOS table), and tariff benchmarks."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, require_roles
from app.models.db_models import ClinicalGuideline, PolicyTemplate, TariffBenchmark
from app.models.db_models import User
from app.schemas.reference import (
    ClinicalGuidelineCreateRequest,
    ClinicalGuidelineResponse,
    PolicyTemplateCreateRequest,
    PolicyTemplateResponse,
    TariffBenchmarkCreateRequest,
    TariffBenchmarkResponse,
)

router = APIRouter(
    prefix="/api/v1/reference",
    tags=["Reference Rules & Guidelines"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/policies", response_model=list[PolicyTemplateResponse])
def list_policies(db: Session = Depends(get_db)) -> list[PolicyTemplate]:
    return db.query(PolicyTemplate).order_by(PolicyTemplate.policy_number).all()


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
