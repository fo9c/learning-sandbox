from __future__ import annotations

import asyncio
import hashlib
from typing import AsyncIterator

from .base import ContactRecord, PlatformAdapter, ProductRecord, SupplierRecord


SUPPLIERS = [
    {
        "name": "东阳澄木工艺有限公司",
        "region": "浙江·东阳",
        "factory_status": "platform_verified",
        "factory_evidence": "演示数据：平台认证生产厂家",
        "scope": "木制工艺品、家具、定制加工",
        "address": "浙江省金华市东阳市演示产业园",
        "years": "8年",
        "contacts": [("business_phone", "0579-86681234"), ("business_email", "sales@chengmu.example")],
    },
    {
        "name": "义乌市简物家居商行",
        "region": "浙江·义乌",
        "factory_status": "merchant_claimed",
        "factory_evidence": "演示数据：商家页面自称源头厂家，尚未外部核验",
        "scope": "家居摆件、木制品批发",
        "address": "浙江省义乌市演示商贸城",
        "years": "5年",
        "contacts": [("business_phone", "13800138000")],
    },
    {
        "name": "仙游县木语家具厂",
        "region": "福建·仙游",
        "factory_status": "platform_verified",
        "factory_evidence": "演示数据：平台工厂档案可见",
        "scope": "实木家具、古典家具、来图定制",
        "address": "福建省莆田市仙游县演示工业区",
        "years": "11年",
        "contacts": [("business_phone", "0594-8812666"), ("business_wechat", "muyujiaju_demo")],
    },
    {
        "name": "中山市榫卯木作工作室",
        "region": "广东·中山",
        "factory_status": "unknown",
        "factory_evidence": "演示数据：页面未展示平台工厂认证",
        "scope": "木作定制、样品加工",
        "address": "广东省中山市演示路",
        "years": "3年",
        "contacts": [],
    },
]


class DemoAdapter(PlatformAdapter):
    """Deterministic adapter that exercises the entire product/supplier workflow offline."""

    async def collect(self, task) -> AsyncIterator[ProductRecord]:
        total = min(task.max_items, 40)
        seed = int(hashlib.sha256(task.keyword.encode("utf-8")).hexdigest()[:8], 16)
        for index in range(total):
            supplier_index = (seed + index) % len(SUPPLIERS)
            raw_supplier = SUPPLIERS[supplier_index]
            supplier_id = f"demo-supplier-{supplier_index + 1}"
            contacts = [
                ContactRecord(
                    contact_type=contact_type,
                    value=value,
                    source_url=f"https://demo.local/suppliers/{supplier_id}",
                    visibility="public_page",
                    is_personal=contact_type == "business_phone" and value.startswith("1"),
                )
                for contact_type, value in raw_supplier["contacts"]
            ]
            supplier = SupplierRecord(
                external_id=supplier_id,
                name=raw_supplier["name"],
                source_url=f"https://demo.local/suppliers/{supplier_id}",
                region=raw_supplier["region"],
                factory_status=raw_supplier["factory_status"],
                factory_evidence=raw_supplier["factory_evidence"],
                business_scope=raw_supplier["scope"],
                address=raw_supplier["address"],
                years_active=raw_supplier["years"],
                contacts=contacts,
            )
            sales = 36 + ((seed + index * 73) % 2400)
            price = 680 + ((seed + index * 211) % 7200)
            product_id = f"demo-{seed:x}-{index + 1}"
            await asyncio.sleep(0.08)
            yield ProductRecord(
                external_id=product_id,
                title=f"{task.keyword} · {['标准款', '定制款', '实木款', '工程款'][index % 4]} {index + 1}",
                source_url=f"https://demo.local/products/{product_id}",
                image_url=f"/api/assets/demo-product/{(index % 6) + 1}.svg",
                price_display=f"¥{price:,}",
                price_value=float(price),
                sales_display=f"已售{sales}+" if index % 3 == 0 else f"已售{sales}",
                sales_lower_bound=sales,
                sales_exact=index % 3 != 0,
                category=task.category or "木制品",
                specifications="支持尺寸、材质与表面工艺定制",
                minimum_order="1件起订" if index % 2 == 0 else "5件起订",
                ship_from=raw_supplier["region"],
                supplier=supplier,
            )

