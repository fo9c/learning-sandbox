from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class TaskCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    platform: str = Field(default="demo", min_length=2, max_length=80)
    adapter_kind: str = Field(default="demo", pattern="^(demo|generic_browser)$")
    keyword: str = Field(min_length=1, max_length=200)
    category: str | None = Field(default=None, max_length=120)
    region: str | None = Field(default=None, max_length=120)
    min_sales: int | None = Field(default=None, ge=0)
    min_price: float | None = Field(default=None, ge=0)
    max_price: float | None = Field(default=None, ge=0)
    factory_only: bool = False
    max_items: int = Field(default=20, ge=1, le=500)
    min_interval_seconds: float = Field(default=10.0, ge=1.0, le=300.0)
    schedule_mode: str = Field(default="manual", pattern="^(manual|daily)$")
    run_now: bool = False

    @field_validator("max_price")
    @classmethod
    def max_price_must_be_valid(cls, value: float | None, info):
        min_price = info.data.get("min_price")
        if value is not None and min_price is not None and value < min_price:
            raise ValueError("最高价不能低于最低价")
        return value


class TaskOut(ORMModel):
    id: int
    name: str
    platform: str
    adapter_kind: str
    keyword: str
    category: str | None
    region: str | None
    min_sales: int | None
    min_price: float | None
    max_price: float | None
    factory_only: bool
    max_items: int
    min_interval_seconds: float
    schedule_mode: str
    next_run_at: datetime | None
    status: str
    progress_current: int
    progress_total: int
    products_found: int
    suppliers_found: int
    contacts_found: int
    error_message: str | None
    created_at: datetime
    updated_at: datetime
    started_at: datetime | None
    completed_at: datetime | None


class ContactOut(ORMModel):
    id: int
    contact_type: str
    masked_value: str
    visibility: str
    is_personal: bool
    source_url: str
    observed_at: datetime


class ContactCreate(BaseModel):
    contact_type: str = Field(
        pattern="^(business_phone|business_email|aliwangwang|wechat|other)$"
    )
    value: str = Field(min_length=2, max_length=200)
    source_url: str = Field(min_length=8, max_length=2000, pattern=r"^https?://")
    is_personal: bool = False
    operator: str = Field(default="local-operator", min_length=2, max_length=120)
    reason: str = Field(default="采购人员从授权页面人工登记", min_length=2, max_length=200)

    @field_validator("value", "source_url", "operator", "reason")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return value.strip()


class SupplierSummary(ORMModel):
    id: int
    platform: str
    external_id: str
    name: str
    source_url: str
    region: str | None
    factory_status: str
    factory_evidence: str | None
    business_scope: str | None
    address: str | None
    years_active: str | None
    contact_status: str
    observed_at: datetime
    contacts: list[ContactOut] = Field(default_factory=list)
    product_count: int = 0


class ProductOut(ORMModel):
    id: int
    platform: str
    external_id: str
    title: str
    image_url: str | None
    source_url: str
    price_display: str | None
    price_value: float | None
    sales_display: str | None
    sales_lower_bound: int | None
    sales_exact: bool
    category: str | None
    specifications: str | None
    minimum_order: str | None
    ship_from: str | None
    observed_at: datetime
    suppliers: list[SupplierSummary] = Field(default_factory=list)


class TaskLogOut(ORMModel):
    id: int
    task_id: int
    level: str
    message: str
    created_at: datetime


class AuditOut(ORMModel):
    id: int
    operator: str
    action: str
    entity_type: str
    entity_id: int | None
    detail_json: str | None
    created_at: datetime


class DashboardOut(BaseModel):
    task_total: int
    task_running: int
    task_attention: int
    product_total: int
    supplier_total: int
    contact_total: int
    verified_factory_total: int


class RevealRequest(BaseModel):
    operator: str = Field(default="local-operator", min_length=2, max_length=120)
    reason: str = Field(default="采购询价", min_length=2, max_length=200)


class RevealOut(BaseModel):
    id: int
    value: str
    contact_type: str
    supplier_id: int
    audited_at: datetime
