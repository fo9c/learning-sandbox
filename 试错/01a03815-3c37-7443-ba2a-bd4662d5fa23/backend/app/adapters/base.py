from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import AsyncIterator


class AdapterError(RuntimeError):
    pass


class LoginRequired(AdapterError):
    pass


class AdapterBlocked(AdapterError):
    pass


@dataclass(slots=True)
class ContactRecord:
    contact_type: str
    value: str
    source_url: str
    visibility: str = "public_page"
    is_personal: bool = False


@dataclass(slots=True)
class SupplierRecord:
    external_id: str
    name: str
    source_url: str
    region: str | None = None
    factory_status: str = "unknown"
    factory_evidence: str | None = None
    business_scope: str | None = None
    address: str | None = None
    years_active: str | None = None
    contacts: list[ContactRecord] = field(default_factory=list)


@dataclass(slots=True)
class ProductRecord:
    external_id: str
    title: str
    source_url: str
    image_url: str | None = None
    price_display: str | None = None
    price_value: float | None = None
    sales_display: str | None = None
    sales_lower_bound: int | None = None
    sales_exact: bool = False
    category: str | None = None
    specifications: str | None = None
    minimum_order: str | None = None
    ship_from: str | None = None
    supplier: SupplierRecord | None = None


class PlatformAdapter(ABC):
    @abstractmethod
    async def collect(self, task) -> AsyncIterator[ProductRecord]:
        """Yield normalized product records from normal visible-page navigation."""
        raise NotImplementedError

    async def close(self) -> None:
        return None

