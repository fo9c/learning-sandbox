from __future__ import annotations

import hashlib
import json
import re

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .adapters.base import ContactRecord, ProductRecord, SupplierRecord
from .config import settings
from .models import (
    AuditLog,
    FieldEvidence,
    Product,
    ProductSupplier,
    Supplier,
    SupplierContact,
    Task,
    TaskLog,
    TaskProduct,
    utcnow,
)


def _evidence_kind(task: Task) -> str:
    if task.adapter_kind == "demo":
        return "demo"
    return "visible_dom"


def mask_contact(value: str, contact_type: str) -> str:
    if "email" in contact_type and "@" in value:
        name, domain = value.split("@", 1)
        return f"{name[:2]}***@{domain}"
    digits = re.sub(r"\D", "", value)
    if len(digits) >= 8:
        return f"{value[:3]}****{value[-4:]}"
    if len(value) > 4:
        return f"{value[:2]}***{value[-2:]}"
    return "***"


def add_task_log(db: Session, task_id: int, message: str, level: str = "info", run_id: int | None = None) -> None:
    db.add(TaskLog(task_id=task_id, run_id=run_id, level=level, message=message))


def add_audit(
    db: Session,
    action: str,
    entity_type: str,
    entity_id: int | None,
    detail: dict | None = None,
    operator: str | None = None,
) -> AuditLog:
    audit = AuditLog(
        operator=operator or settings.operator_name,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        detail_json=json.dumps(detail, ensure_ascii=False) if detail else None,
    )
    db.add(audit)
    return audit


def _content_hash(record: ProductRecord) -> str:
    raw = "|".join(
        [
            record.title,
            record.price_display or "",
            record.sales_display or "",
            record.source_url,
        ]
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def upsert_supplier(db: Session, task: Task, record: SupplierRecord) -> Supplier:
    supplier = db.scalar(
        select(Supplier).where(
            Supplier.platform == task.platform,
            Supplier.external_id == record.external_id,
        )
    )
    if supplier is None:
        supplier = Supplier(platform=task.platform, external_id=record.external_id, name=record.name, source_url=record.source_url)
        db.add(supplier)
        db.flush()

    supplier.name = record.name
    supplier.source_url = record.source_url
    supplier.region = record.region
    supplier.factory_status = record.factory_status
    supplier.factory_evidence = record.factory_evidence
    supplier.business_scope = record.business_scope
    supplier.address = record.address
    supplier.years_active = record.years_active
    supplier.observed_at = utcnow()

    for contact_record in record.contacts:
        upsert_contact(db, task, supplier, contact_record)
    supplier.contact_status = "public_available" if record.contacts else "not_public"

    db.add(
        FieldEvidence(
            task_id=task.id,
            supplier_id=supplier.id,
            field_name="factory_status",
            value_preview=record.factory_evidence,
            source_url=record.source_url,
            evidence_kind=_evidence_kind(task),
        )
    )
    return supplier


def upsert_contact(db: Session, task: Task, supplier: Supplier, record: ContactRecord) -> SupplierContact:
    contact = db.scalar(
        select(SupplierContact).where(
            SupplierContact.supplier_id == supplier.id,
            SupplierContact.contact_type == record.contact_type,
            SupplierContact.value == record.value,
        )
    )
    if contact is None:
        contact = SupplierContact(
            supplier_id=supplier.id,
            contact_type=record.contact_type,
            value=record.value,
            masked_value=mask_contact(record.value, record.contact_type),
            is_personal=record.is_personal,
            visibility=record.visibility,
            source_url=record.source_url,
        )
        db.add(contact)
        db.flush()
        db.add(
            FieldEvidence(
                task_id=task.id,
                supplier_id=supplier.id,
                contact_id=contact.id,
                field_name=record.contact_type,
                value_preview=contact.masked_value,
                source_url=record.source_url,
                evidence_kind=_evidence_kind(task),
            )
        )
    contact.observed_at = utcnow()
    return contact


def upsert_product(db: Session, task: Task, record: ProductRecord) -> Product:
    product = db.scalar(
        select(Product).where(
            Product.platform == task.platform,
            Product.external_id == record.external_id,
        )
    )
    if product is None:
        product = Product(
            platform=task.platform,
            external_id=record.external_id,
            title=record.title,
            source_url=record.source_url,
        )
        db.add(product)
        db.flush()

    product.title = record.title
    product.image_url = record.image_url
    product.source_url = record.source_url
    product.price_display = record.price_display
    product.price_value = record.price_value
    product.sales_display = record.sales_display
    product.sales_lower_bound = record.sales_lower_bound
    product.sales_exact = record.sales_exact
    product.category = record.category
    product.specifications = record.specifications
    product.minimum_order = record.minimum_order
    product.ship_from = record.ship_from
    product.content_hash = _content_hash(record)
    product.observed_at = utcnow()

    task_link = db.scalar(
        select(TaskProduct).where(TaskProduct.task_id == task.id, TaskProduct.product_id == product.id)
    )
    if task_link is None:
        db.add(TaskProduct(task_id=task.id, product_id=product.id))
    else:
        task_link.last_seen_at = utcnow()

    if record.supplier:
        supplier = upsert_supplier(db, task, record.supplier)
        relation = db.scalar(
            select(ProductSupplier).where(
                ProductSupplier.product_id == product.id,
                ProductSupplier.supplier_id == supplier.id,
            )
        )
        if relation is None:
            db.add(ProductSupplier(product_id=product.id, supplier_id=supplier.id))

    db.add(
        FieldEvidence(
            task_id=task.id,
            product_id=product.id,
            field_name="product_snapshot",
            value_preview=f"{record.title} | {record.price_display or '-'} | {record.sales_display or '-'}",
            source_url=record.source_url,
            evidence_kind=_evidence_kind(task),
        )
    )
    return product


def refresh_task_counters(db: Session, task: Task) -> None:
    task.products_found = db.scalar(select(func.count()).select_from(TaskProduct).where(TaskProduct.task_id == task.id)) or 0
    supplier_ids = db.scalars(
        select(ProductSupplier.supplier_id)
        .join(TaskProduct, TaskProduct.product_id == ProductSupplier.product_id)
        .where(TaskProduct.task_id == task.id)
        .distinct()
    ).all()
    task.suppliers_found = len(supplier_ids)
    task.contacts_found = (
        db.scalar(select(func.count()).select_from(SupplierContact).where(SupplierContact.supplier_id.in_(supplier_ids)))
        if supplier_ids
        else 0
    ) or 0
