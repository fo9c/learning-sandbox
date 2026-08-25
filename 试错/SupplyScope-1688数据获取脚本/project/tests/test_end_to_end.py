from __future__ import annotations

import asyncio
from datetime import timedelta

from fastapi.testclient import TestClient

from app.main import app
from app.adapters.generic_browser import GenericBrowserAdapter
from app.db import SessionLocal
from app.models import Task, utcnow
from app.services import mask_contact
from app.worker import worker_loop


client = TestClient(app)


def make_task(**overrides):
    payload = {
        "name": "离线闭环测试",
        "platform": "demo",
        "adapter_kind": "demo",
        "keyword": "红木供桌",
        "category": "木制品",
        "max_items": 8,
        "min_interval_seconds": 10,
        "schedule_mode": "manual",
        "factory_only": False,
        "run_now": True,
    }
    payload.update(overrides)
    response = client.post("/api/tasks", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def test_demo_task_product_supplier_contact_and_audit_flow():
    task = make_task()
    asyncio.run(worker_loop(once=True))

    task_response = client.get(f"/api/tasks/{task['id']}")
    assert task_response.status_code == 200
    finished = task_response.json()
    assert finished["status"] == "completed"
    assert finished["products_found"] == 8
    assert finished["suppliers_found"] == 4
    assert finished["contacts_found"] == 5

    products = client.get(f"/api/products?task_id={task['id']}").json()
    assert len(products) == 8
    assert products[0]["suppliers"]
    assert products[0]["source_url"].startswith("https://demo.local/")

    suppliers = client.get("/api/suppliers").json()
    assert len(suppliers) == 4
    contact = next(item for supplier in suppliers for item in supplier["contacts"])
    assert "***" in contact["masked_value"] or "****" in contact["masked_value"]

    reveal = client.post(
        f"/api/contacts/{contact['id']}/reveal",
        json={"operator": "pytest", "reason": "采购测试"},
    )
    assert reveal.status_code == 200
    assert reveal.json()["value"]
    audit = client.get("/api/audit").json()
    assert any(item["action"] == "contact_revealed" for item in audit)


def test_factory_filter_only_keeps_verified_factories():
    task = make_task(name="认证工厂筛选测试", keyword="实木茶台", factory_only=True)
    asyncio.run(worker_loop(once=True))
    products = client.get(f"/api/products?task_id={task['id']}").json()
    assert products
    assert all(
        supplier["factory_status"] == "platform_verified"
        for product in products
        for supplier in product["suppliers"]
    )


def test_mask_contact_does_not_expose_full_value():
    assert mask_contact("13800138000", "business_phone") == "138****8000"
    assert mask_contact("sales@example.com", "business_email") == "sa***@example.com"


def test_scheduled_task_is_claimed_when_due():
    task = make_task(name="每日任务测试", keyword="木作摆件", max_items=2, schedule_mode="daily")
    asyncio.run(worker_loop(once=True))
    first = client.get(f"/api/tasks/{task['id']}").json()
    assert first["status"] == "scheduled"
    with SessionLocal() as db:
        stored = db.get(Task, task["id"])
        assert stored is not None
        stored.next_run_at = utcnow() - timedelta(seconds=1)
        db.commit()
    asyncio.run(worker_loop(once=True))
    second = client.get(f"/api/tasks/{task['id']}").json()
    assert second["status"] == "scheduled"
    assert second["progress_current"] == 2


def test_visible_number_parser_uses_first_value_and_chinese_unit():
    assert GenericBrowserAdapter._parse_number("¥680-900") == 680
    assert GenericBrowserAdapter._parse_number("已售2.3万+") == 23000


def test_1688_query_uses_gbk_url_encoding_instead_of_mojibake():
    adapter = GenericBrowserAdapter("1688")
    assert adapter._quote_query("小挂件") == "%D0%A1%B9%D2%BC%FE"
    assert "detail.m.1688.com" in adapter.config["selectors"]["search_ready"]


def test_search_card_title_drops_price_and_following_metadata():
    assert GenericBrowserAdapter._card_title("卡通小挂件 ¥ 1.50 已售900件") == "卡通小挂件"
    assert GenericBrowserAdapter._card_price("卡通小挂件 ¥ 1 .50 已售900件") == "¥1.50"
    assert GenericBrowserAdapter._card_sales("卡通小挂件 ¥ 1.50 全网2.3万+件") == "2.3万+件"
    assert GenericBrowserAdapter._usable_short_text("很长" * 100) is None


def test_platforms_exposes_ready_1688_browser_state_without_ak():
    platforms = client.get("/api/platforms").json()
    platform = next(item for item in platforms if item["key"] == "1688")
    assert platform["adapter_kind"] == "generic_browser"
    assert platform["ready"] is True
    assert platform["setup_url"] is None
    assert "登录" in platform["action_label"]


def test_1688_login_status_is_available_before_opening_browser():
    response = client.get("/api/platforms/1688/login-status")
    assert response.status_code == 200
    assert response.json()["state"] in {
        "idle", "starting", "waiting_for_user", "saved", "closed_unverified", "failed", "unknown"
    }


def test_authorized_contact_can_be_manually_recorded_masked_and_audited():
    task = make_task(name="人工联系方式登记测试", keyword="木制品", max_items=1)
    asyncio.run(worker_loop(once=True))
    supplier = client.get("/api/suppliers").json()[0]
    response = client.post(
        f"/api/suppliers/{supplier['id']}/contacts",
        json={
            "contact_type": "business_phone",
            "value": "057912345678",
            "source_url": supplier["source_url"],
            "operator": "pytest",
            "reason": "采购人员人工核对",
        },
    )
    assert response.status_code == 201
    assert response.json()["masked_value"] == "057****5678"
    refreshed = client.get(f"/api/suppliers/{supplier['id']}").json()
    assert refreshed["contact_status"] == "manual_authorized"
    audit = client.get("/api/audit").json()
    assert any(item["action"] == "contact_manually_recorded" for item in audit)
