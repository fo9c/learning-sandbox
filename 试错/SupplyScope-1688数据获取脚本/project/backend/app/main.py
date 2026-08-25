from __future__ import annotations

import json
import subprocess
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from .config import settings
from .db import get_db, init_db
from .models import AuditLog, FieldEvidence, Product, Supplier, SupplierContact, Task, TaskLog, TaskProduct, utcnow
from .schemas import (
    AuditOut,
    ContactCreate,
    ContactOut,
    DashboardOut,
    ProductOut,
    RevealOut,
    RevealRequest,
    SupplierSummary,
    TaskCreate,
    TaskLogOut,
    TaskOut,
)
from .services import add_audit, add_task_log, mask_contact


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_login_processes: dict[str, subprocess.Popen] = {}


def _login_status_path(platform_key: str) -> Path:
    return settings.runtime_dir / f"login-{platform_key}.json"


def _write_login_status(platform_key: str, state: str, message: str, pid: int | None = None) -> dict:
    settings.runtime_dir.mkdir(parents=True, exist_ok=True)
    payload = {
        "platform": platform_key,
        "state": state,
        "message": message,
        "pid": pid,
        "updated_at": utcnow().isoformat(),
    }
    path = _login_status_path(platform_key)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    temporary.replace(path)
    return payload


def _read_login_status(platform_key: str) -> dict:
    path = _login_status_path(platform_key)
    if not path.exists():
        return {
            "platform": platform_key,
            "state": "idle",
            "message": "尚未打开登录窗口",
            "pid": None,
            "updated_at": None,
        }
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {
            "platform": platform_key,
            "state": "unknown",
            "message": "登录状态文件暂时不可读，可重新打开登录窗口",
            "pid": None,
            "updated_at": None,
        }


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "service": settings.app_name, "time": utcnow().isoformat()}


@app.get("/api/dashboard", response_model=DashboardOut)
def dashboard(db: Session = Depends(get_db)) -> DashboardOut:
    task_total = db.scalar(select(func.count()).select_from(Task)) or 0
    task_running = db.scalar(select(func.count()).select_from(Task).where(Task.status == "running")) or 0
    task_attention = db.scalar(
        select(func.count()).select_from(Task).where(Task.status.in_(["waiting_for_login", "blocked", "failed", "partial"]))
    ) or 0
    return DashboardOut(
        task_total=task_total,
        task_running=task_running,
        task_attention=task_attention,
        product_total=db.scalar(select(func.count()).select_from(Product)) or 0,
        supplier_total=db.scalar(select(func.count()).select_from(Supplier)) or 0,
        contact_total=db.scalar(select(func.count()).select_from(SupplierContact)) or 0,
        verified_factory_total=db.scalar(
            select(func.count()).select_from(Supplier).where(Supplier.factory_status == "platform_verified")
        ) or 0,
    )


@app.get("/api/tasks", response_model=list[TaskOut])
def list_tasks(status: str | None = None, db: Session = Depends(get_db)):
    query = select(Task).order_by(Task.created_at.desc())
    if status:
        query = query.where(Task.status == status)
    return db.scalars(query).all()


@app.post("/api/tasks", response_model=TaskOut, status_code=201)
def create_task(payload: TaskCreate, db: Session = Depends(get_db)):
    task = Task(**payload.model_dump(exclude={"run_now"}))
    task.status = "pending" if payload.run_now else "draft"
    task.next_run_at = utcnow() if payload.run_now else None
    db.add(task)
    db.flush()
    add_task_log(db, task.id, "任务已创建，等待执行" if payload.run_now else "任务草稿已创建")
    add_audit(db, "task_created", "task", task.id, {"keyword": task.keyword, "platform": task.platform})
    db.commit()
    db.refresh(task)
    return task


@app.get("/api/tasks/{task_id}", response_model=TaskOut)
def get_task(task_id: int, db: Session = Depends(get_db)):
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404, "任务不存在")
    return task


def _task_action(task_id: int, action: str, db: Session) -> Task:
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404, "任务不存在")
    if action == "start":
        if task.status == "running":
            raise HTTPException(409, "任务正在运行")
        task.status = "pending"
        task.pause_requested = False
        task.cancel_requested = False
        task.error_message = None
        task.next_run_at = utcnow()
        message = "任务已进入执行队列"
    elif action == "pause":
        if task.status not in {"running", "pending"}:
            raise HTTPException(409, "当前状态不能暂停")
        task.pause_requested = True
        if task.status == "pending":
            task.status = "paused"
        message = "已请求暂停，Worker将在安全节点停止"
    elif action == "resume":
        task.pause_requested = False
        task.cancel_requested = False
        task.status = "pending"
        task.next_run_at = utcnow()
        message = "任务已恢复并进入执行队列"
    elif action == "cancel":
        task.cancel_requested = True
        if task.status != "running":
            task.status = "cancelled"
        message = "已请求取消任务"
    else:
        raise HTTPException(400, "未知操作")
    add_task_log(db, task.id, message, "warning" if action in {"pause", "cancel"} else "info")
    add_audit(db, f"task_{action}", "task", task.id)
    db.commit()
    db.refresh(task)
    return task


@app.post("/api/tasks/{task_id}/{action}", response_model=TaskOut)
def task_action(task_id: int, action: str, db: Session = Depends(get_db)):
    return _task_action(task_id, action, db)


@app.delete("/api/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, db: Session = Depends(get_db)):
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404, "任务不存在")
    if task.status == "running":
        raise HTTPException(409, "运行中的任务不能删除，请先取消")
    add_audit(db, "task_deleted", "task", task.id, {"name": task.name})
    db.delete(task)
    db.commit()
    return Response(status_code=204)


@app.get("/api/tasks/{task_id}/logs", response_model=list[TaskLogOut])
def task_logs(task_id: int, after_id: int = 0, db: Session = Depends(get_db)):
    return db.scalars(
        select(TaskLog)
        .where(TaskLog.task_id == task_id, TaskLog.id > after_id)
        .order_by(TaskLog.id.asc())
        .limit(500)
    ).all()


@app.get("/api/products", response_model=list[ProductOut])
def list_products(
    task_id: int | None = None,
    query: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    statement = select(Product).options(selectinload(Product.suppliers).selectinload(Supplier.contacts))
    if task_id:
        statement = statement.join(TaskProduct).where(TaskProduct.task_id == task_id)
    if query:
        statement = statement.where(Product.title.ilike(f"%{query}%"))
    products = db.scalars(statement.order_by(Product.observed_at.desc()).offset(offset).limit(limit)).unique().all()
    return [_product_to_out(product) for product in products]


@app.get("/api/suppliers", response_model=list[SupplierSummary])
def list_suppliers(
    query: str | None = None,
    factory_status: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    statement = select(Supplier).options(selectinload(Supplier.contacts), selectinload(Supplier.products))
    if query:
        statement = statement.where(or_(Supplier.name.ilike(f"%{query}%"), Supplier.region.ilike(f"%{query}%")))
    if factory_status:
        statement = statement.where(Supplier.factory_status == factory_status)
    suppliers = db.scalars(statement.order_by(Supplier.observed_at.desc()).limit(limit)).unique().all()
    return [_supplier_to_out(supplier) for supplier in suppliers]


@app.get("/api/suppliers/{supplier_id}", response_model=SupplierSummary)
def get_supplier(supplier_id: int, db: Session = Depends(get_db)):
    supplier = db.scalar(
        select(Supplier)
        .where(Supplier.id == supplier_id)
        .options(selectinload(Supplier.contacts), selectinload(Supplier.products))
    )
    if not supplier:
        raise HTTPException(404, "供应商不存在")
    return _supplier_to_out(supplier)


@app.post("/api/suppliers/{supplier_id}/contacts", response_model=ContactOut, status_code=201)
def create_authorized_contact(supplier_id: int, payload: ContactCreate, db: Session = Depends(get_db)):
    supplier = db.get(Supplier, supplier_id)
    if not supplier:
        raise HTTPException(404, "供应商不存在")
    contact = db.scalar(
        select(SupplierContact).where(
            SupplierContact.supplier_id == supplier_id,
            SupplierContact.contact_type == payload.contact_type,
            SupplierContact.value == payload.value,
        )
    )
    if contact is None:
        contact = SupplierContact(
            supplier_id=supplier_id,
            contact_type=payload.contact_type,
            value=payload.value,
            masked_value=mask_contact(payload.value, payload.contact_type),
            is_personal=payload.is_personal,
            visibility="manual_authorized",
            source_url=payload.source_url,
        )
        db.add(contact)
        db.flush()
        db.add(
            FieldEvidence(
                supplier_id=supplier_id,
                contact_id=contact.id,
                field_name=payload.contact_type,
                value_preview=contact.masked_value,
                source_url=payload.source_url,
                evidence_kind="manual_authorized",
            )
        )
    else:
        contact.is_personal = payload.is_personal
        contact.source_url = payload.source_url
        contact.observed_at = utcnow()
    supplier.contact_status = "manual_authorized"
    add_audit(
        db,
        "contact_manually_recorded",
        "supplier_contact",
        contact.id,
        {"supplier_id": supplier_id, "reason": payload.reason, "type": payload.contact_type},
        operator=payload.operator,
    )
    db.commit()
    db.refresh(contact)
    return contact


@app.post("/api/contacts/{contact_id}/reveal", response_model=RevealOut)
def reveal_contact(contact_id: int, payload: RevealRequest, db: Session = Depends(get_db)):
    contact = db.get(SupplierContact, contact_id)
    if not contact:
        raise HTTPException(404, "联系方式不存在")
    audit = add_audit(
        db,
        "contact_revealed",
        "supplier_contact",
        contact.id,
        {"supplier_id": contact.supplier_id, "reason": payload.reason, "type": contact.contact_type},
        operator=payload.operator,
    )
    db.commit()
    db.refresh(audit)
    return RevealOut(
        id=contact.id,
        value=contact.value,
        contact_type=contact.contact_type,
        supplier_id=contact.supplier_id,
        audited_at=audit.created_at,
    )


@app.get("/api/audit", response_model=list[AuditOut])
def list_audit(limit: int = Query(default=100, ge=1, le=500), db: Session = Depends(get_db)):
    return db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit)).all()


@app.get("/api/platforms")
def list_platforms() -> list[dict]:
    profiles = [
        {
            "key": "demo",
            "name": "离线演示平台",
            "adapter_kind": "demo",
            "ready": True,
            "description": "无需外部访问，验证完整任务和数据闭环",
            "setup_url": None,
            "action_label": "无需配置",
        }
    ]
    for path in sorted(settings.platform_dir.glob("*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            profiles.append(
                {
                    "key": data.get("key", path.stem),
                    "name": data.get("name", path.stem),
                    "adapter_kind": "generic_browser",
                    "ready": bool(data.get("enabled", False)),
                    "description": data.get("description", "可配置浏览器平台"),
                    "setup_url": None,
                    "action_label": "打开登录/验证窗口",
                }
            )
        except (OSError, json.JSONDecodeError):
            continue
    return profiles


@app.post("/api/platforms/{platform_key}/open-login")
def open_login(platform_key: str):
    config_path = settings.platform_dir / f"{platform_key}.json"
    if not config_path.exists():
        raise HTTPException(404, "平台配置不存在")
    existing = _login_processes.get(platform_key)
    if existing and existing.poll() is None:
        raise HTTPException(409, "登录窗口已经打开，请切换到该浏览器完成登录或验证")

    settings.runtime_dir.mkdir(parents=True, exist_ok=True)
    log_path = settings.runtime_dir / f"login-{platform_key}.log"
    creationflags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(
        subprocess, "CREATE_NO_WINDOW", 0
    )
    try:
        with log_path.open("a", encoding="utf-8") as log_file:
            process = subprocess.Popen(
                [sys.executable, "-m", "app.browser_login", platform_key],
                cwd=str(settings.frontend_dist.parent.parent / "backend"),
                stdout=log_file,
                stderr=subprocess.STDOUT,
                creationflags=creationflags,
            )
    except OSError as exc:
        _write_login_status(platform_key, "failed", f"浏览器进程启动失败：{exc}")
        raise HTTPException(500, f"无法启动登录浏览器：{exc}") from exc
    _login_processes[platform_key] = process
    return _write_login_status(
        platform_key,
        "starting",
        "登录浏览器正在打开。请在浏览器中手动登录和验证，完成后关闭该浏览器窗口。",
        process.pid,
    )


@app.get("/api/platforms/{platform_key}/login-status")
def login_status(platform_key: str):
    if not (settings.platform_dir / f"{platform_key}.json").exists():
        raise HTTPException(404, "平台配置不存在")
    process = _login_processes.get(platform_key)
    status = _read_login_status(platform_key)
    if process and process.poll() is not None and status.get("state") in {"starting", "waiting_for_user"}:
        status = _write_login_status(
            platform_key,
            "failed",
            f"登录浏览器已异常退出（代码 {process.returncode}）。详情见 {settings.runtime_dir / f'login-{platform_key}.log'}",
            process.pid,
        )
    return status


@app.get("/api/assets/demo-product/{asset_id}.svg")
def demo_product_asset(asset_id: int):
    palettes = [
        ("#D6C6AA", "#8B5E3C"),
        ("#C7D2C4", "#526A56"),
        ("#D7C9C1", "#7B5145"),
        ("#C9D4DE", "#4B6174"),
        ("#DDCEB4", "#9A6A34"),
        ("#CFCCC5", "#665F56"),
    ]
    bg, fg = palettes[(asset_id - 1) % len(palettes)]
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
      <rect width="640" height="480" fill="{bg}"/>
      <rect x="140" y="160" width="360" height="170" rx="18" fill="{fg}" opacity=".92"/>
      <rect x="175" y="125" width="290" height="55" rx="12" fill="{fg}"/>
      <rect x="178" y="320" width="34" height="82" rx="8" fill="{fg}"/>
      <rect x="428" y="320" width="34" height="82" rx="8" fill="{fg}"/>
      <circle cx="320" cy="243" r="36" fill="none" stroke="{bg}" stroke-width="8" opacity=".8"/>
      <text x="320" y="445" text-anchor="middle" fill="{fg}" font-family="sans-serif" font-size="24">SUPPLYSCOPE DEMO</text>
    </svg>'''
    return Response(content=svg, media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})


def _supplier_to_out(supplier: Supplier) -> SupplierSummary:
    return SupplierSummary.model_validate(
        {
            **{column.name: getattr(supplier, column.name) for column in Supplier.__table__.columns},
            "contacts": supplier.contacts,
            "product_count": len(supplier.products),
        }
    )


def _product_to_out(product: Product) -> ProductOut:
    return ProductOut.model_validate(
        {
            **{column.name: getattr(product, column.name) for column in Product.__table__.columns},
            "suppliers": [_supplier_to_out(supplier) for supplier in product.suppliers],
        }
    )


if settings.frontend_dist.exists():
    app.mount("/", StaticFiles(directory=settings.frontend_dist, html=True), name="frontend")
