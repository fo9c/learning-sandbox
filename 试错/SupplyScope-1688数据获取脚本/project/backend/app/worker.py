from __future__ import annotations

import argparse
import asyncio
import json
from datetime import timedelta
from threading import Event

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.adapters import AdapterBlocked, DemoAdapter, GenericBrowserAdapter, LoginRequired
from app.adapters.base import PlatformAdapter, ProductRecord
from app.config import settings
from app.db import SessionLocal, init_db
from app.models import Task, TaskRun, utcnow
from app.services import add_audit, add_task_log, refresh_task_counters, upsert_product


class TaskPaused(Exception):
    pass


class TaskCancelled(Exception):
    pass


def claim_task(db: Session) -> tuple[Task, TaskRun] | None:
    now = utcnow()
    statement = (
        select(Task)
        .where(
            Task.status.in_(["pending", "scheduled"]),
            or_(Task.next_run_at.is_(None), Task.next_run_at <= now),
        )
        .order_by(Task.next_run_at.asc().nullsfirst(), Task.created_at.asc())
        .limit(1)
    )
    if db.bind and db.bind.dialect.name == "postgresql":
        statement = statement.with_for_update(skip_locked=True)
    task = db.scalar(statement)
    if not task:
        return None
    task.status = "running"
    task.started_at = now
    task.completed_at = None
    task.error_message = None
    task.progress_current = 0
    task.progress_total = task.max_items
    run = TaskRun(task_id=task.id, status="running")
    db.add(run)
    db.flush()
    add_task_log(db, task.id, "Worker 已开始执行任务", run_id=run.id)
    add_audit(db, "task_run_started", "task", task.id, {"run_id": run.id})
    db.commit()
    return task, run


def make_adapter(task: Task) -> PlatformAdapter:
    if task.adapter_kind == "demo":
        return DemoAdapter()
    if task.adapter_kind in {"generic_browser", "alibaba_1688_api"}:
        # Compatibility for tasks created by the retired AK-based prototype.
        # No Open Platform request is made; the signed-in browser profile is used.
        return GenericBrowserAdapter(task.platform, task.min_interval_seconds)
    raise ValueError(f"Unsupported adapter kind: {task.adapter_kind}")


def record_matches(task: Task, record: ProductRecord) -> bool:
    if task.min_sales is not None and (record.sales_lower_bound or 0) < task.min_sales:
        return False
    if task.min_price is not None and (record.price_value is None or record.price_value < task.min_price):
        return False
    if task.max_price is not None and (record.price_value is None or record.price_value > task.max_price):
        return False
    if task.region and task.region not in (record.ship_from or ""):
        return False
    if task.factory_only:
        if not record.supplier or record.supplier.factory_status != "platform_verified":
            return False
    return True


def check_control_flags(db: Session, task: Task, stop_event: Event | None = None) -> None:
    db.refresh(task, attribute_names=["pause_requested", "cancel_requested", "status"])
    if stop_event and stop_event.is_set():
        raise TaskPaused
    if task.cancel_requested:
        raise TaskCancelled
    if task.pause_requested:
        raise TaskPaused


async def execute_task(db: Session, task: Task, run: TaskRun, stop_event: Event | None = None) -> None:
    adapter = make_adapter(task)
    processed = 0
    accepted = 0
    try:
        async for record in adapter.collect(task):
            check_control_flags(db, task, stop_event)
            processed += 1
            task.progress_current = min(processed, task.max_items)
            if record_matches(task, record):
                upsert_product(db, task, record)
                accepted += 1
                add_task_log(
                    db,
                    task.id,
                    f"已保存商品 {accepted}：{record.title[:80]}",
                    run_id=run.id,
                )
            else:
                add_task_log(db, task.id, f"筛选排除：{record.title[:80]}", "debug", run.id)
            refresh_task_counters(db, task)
            db.commit()

        task.progress_current = processed
        task.completed_at = utcnow()
        task.pause_requested = False
        task.cancel_requested = False
        if task.schedule_mode == "daily":
            task.status = "scheduled"
            task.next_run_at = utcnow() + timedelta(days=1)
        else:
            task.status = "completed"
            task.next_run_at = None
        run.status = "completed"
        run.finished_at = utcnow()
        run.summary_json = json.dumps(
            {"processed": processed, "accepted": accepted, "products": task.products_found},
            ensure_ascii=False,
        )
        add_task_log(db, task.id, f"任务完成：读取 {processed} 个，保留 {accepted} 个", run_id=run.id)
        add_audit(db, "task_run_completed", "task", task.id, {"run_id": run.id, "accepted": accepted})
    except TaskPaused:
        task.status = "paused"
        run.status = "paused"
        run.finished_at = utcnow()
        add_task_log(db, task.id, "任务已在安全节点暂停", "warning", run.id)
    except TaskCancelled:
        task.status = "cancelled"
        task.completed_at = utcnow()
        run.status = "cancelled"
        run.finished_at = utcnow()
        add_task_log(db, task.id, "任务已取消", "warning", run.id)
    except LoginRequired as exc:
        task.status = "waiting_for_login"
        task.error_message = str(exc)
        run.status = "waiting_for_login"
        run.finished_at = utcnow()
        add_task_log(db, task.id, f"登录状态失效：{exc}", "warning", run.id)
    except AdapterBlocked as exc:
        task.status = "blocked"
        task.error_message = str(exc)
        run.status = "blocked"
        run.finished_at = utcnow()
        add_task_log(db, task.id, f"安全停机：{exc}", "warning", run.id)
    except Exception as exc:
        task.status = "failed"
        task.error_message = f"{type(exc).__name__}: {exc}"
        run.status = "failed"
        run.finished_at = utcnow()
        add_task_log(db, task.id, f"执行失败：{task.error_message}", "error", run.id)
    finally:
        await adapter.close()
        refresh_task_counters(db, task)
        db.commit()


async def worker_loop(once: bool = False, stop_event: Event | None = None) -> None:
    init_db()
    while not (stop_event and stop_event.is_set()):
        with SessionLocal() as db:
            claimed = claim_task(db)
            if claimed:
                await execute_task(db, *claimed, stop_event=stop_event)
            elif once:
                return
        if once:
            return
        if stop_event:
            await asyncio.to_thread(stop_event.wait, settings.worker_poll_seconds)
        else:
            await asyncio.sleep(settings.worker_poll_seconds)


def main() -> None:
    parser = argparse.ArgumentParser(description="SupplyScope task worker")
    parser.add_argument("--once", action="store_true", help="Process one queued task and exit")
    args = parser.parse_args()
    asyncio.run(worker_loop(once=args.once))


if __name__ == "__main__":
    main()
