"""Маршруты вкладки «Анализы» (MAIN_PROJECT.md §9, Спринт 3 Волна 3).

Полный цикл:
1. POST /api/labs/parse       — разбор фото/PDF строго в памяти (BytesIO) или текста -> черновик для ручной проверки.
2. POST /api/labs/demo-draft  — синтетический черновик без загрузки файла.
3. POST /api/labs/confirm     — сохранение проверенных цифр в Neon (ho_lab_results).
4. GET  /api/labs/overview    — 4 жизненные панели + свёрнутый блок «Для врача», CSS-шкалы, «Было / Стало», правила для коуча.
5. POST /api/labs/memo        — структурированная 4-блочная «Шпаргалка врачу» (RU / ҚАЗ) со сводкой за 14 дней из БД ho_*.
"""

from __future__ import annotations

import base64
from datetime import date, datetime, timedelta, timezone
import json
import re
from typing import Any
from urllib.parse import unquote

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import decode_session_token, get_current_user
from app.database import get_db
from app.demo_seed import get_user_tz
from app.models import DailyCheckin, DoctorOrder, FocusSession, LabResult, User, XPEvent
from app.services.clinical_markers import (
    CODES,
    LIFESTYLE_CODES,
    MARKERS,
    PANELS,
    build_flag_focus_rules,
    clean_values,
    compute_scale_position,
    fmt_val,
    get_clinical_sources,
    get_reference_meta,
    get_retest_weeks,
    group_title,
    marker_coach_role,
    marker_direction,
    marker_name,
    marker_panel,
    marker_range,
    marker_status,
    marker_status_code,
    marker_unit,
    normalize_gender,
    normalize_lang,
    panel_essence,
    panel_subtitle,
    panel_title,
)
from app.services.health_logic import LABS_SAVED_XP, award_xp_once_per_day, local_today
from app.services.lab_parser_service import (
    build_deterministic_clinical_notes,
    build_structured_doctor_memo,
    disclaimer_text,
    parse_lab_upload_in_memory,
    serialize_draft_markers,
)

router = APIRouter(prefix="/api/labs", tags=["labs"])

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# Синтетические демо-наборы, охватывающие все 4 жизненные панели + блок «Для врача»
DEMO_PRESETS: dict[str, dict[str, Any]] = {
    "student_deficiency": {
        "id": "student_deficiency",
        "title_ru": "Демо-бланк №1: Дефициты и стресс-ось («Было»)",
        "title_kk": "Демо-бланк №1: Тапшылықтар мен стресс осі («Бұрын»)",
        "days_offset": -60,
        "values": {
            "FERRITIN": 10.8,
            "IRON": 8.4,
            "HGB": 114.0,
            "RBC": 3.95,
            "MCV": 78.2,
            "VITD": 15.6,
            "MG": 0.61,
            "TSH": 5.2,
            "FT4": 13.4,
            "GLU": 5.4,
            "INS": 14.2,
            "CHOL": 5.5,
            "LDL": 3.3,
            "ZN": 10.1,
            "CRP": 2.4,
            "WBC": 5.8,
            "ALT": 21.0,
            "AST": 23.0,
            "CREAT": 64.0,
            "PLT": 245.0,
        },
    },
    "student_followup": {
        "id": "student_followup",
        "title_ru": "Демо-бланк №2: Контроль («Стало» — улучшение)",
        "title_kk": "Демо-бланк №2: Қайта тексеру («Қазір» — оң динамика)",
        "days_offset": 0,
        "values": {
            "FERRITIN": 34.5,
            "IRON": 16.2,
            "HGB": 128.0,
            "RBC": 4.35,
            "MCV": 85.0,
            "VITD": 33.4,
            "MG": 0.82,
            "TSH": 2.8,
            "FT4": 14.8,
            "GLU": 4.9,
            "INS": 8.6,
            "CHOL": 4.7,
            "LDL": 2.6,
            "ZN": 13.5,
            "CRP": 1.2,
            "WBC": 6.1,
            "ALT": 19.0,
            "AST": 20.0,
            "CREAT": 62.0,
            "PLT": 252.0,
        },
    },
}


class ConfirmLabsRequest(BaseModel):
    taken_at: str | None = Field(default=None, description="Дата сдачи YYYY-MM-DD")
    values: dict[str, Any] = Field(..., description="Проверенные пользователем значения маркеров")
    is_synthetic: bool = False
    lang: str | None = None


class DemoDraftRequest(BaseModel):
    preset_id: str = Field(default="student_followup")
    lang: str | None = None


class DoctorMemoRequest(BaseModel):
    lang: str | None = None
    values_override: dict[str, Any] | None = None


def _is_trend_improved(code: str, g: str, prev_v: float, curr_v: float) -> bool:
    prev_sc = marker_status_code(code, g, prev_v)
    curr_sc = marker_status_code(code, g, curr_v)
    rank = {"red": 0, "yellow": 1, "green": 2}
    if rank[curr_sc] != rank[prev_sc]:
        return rank[curr_sc] > rank[prev_sc]
    glo, ghi = MARKERS[code]["norms"][g][:2]
    mid = (glo + ghi) / 2.0
    return abs(curr_v - mid) < abs(prev_v - mid)


def _build_catalog(gender: str, lang: str) -> list[dict[str, Any]]:
    g = normalize_gender(gender)
    lk = normalize_lang(lang)
    return [
        {
            "code": c,
            "name": marker_name(c, lk),
            "unit": marker_unit(c, lk),
            "canonical_unit": MARKERS[c]["unit"],
            "range": marker_range(c, g),
            "range_f": marker_range(c, "f"),
            "range_m": marker_range(c, "m"),
            "norms": list(MARKERS[c]["norms"][g]),
            "group": MARKERS[c]["group"],
            "group_title": group_title(MARKERS[c]["group"], lk),
            "panel": marker_panel(c),
            "panel_title": panel_title(marker_panel(c), lk),
            "panel_order": PANELS[marker_panel(c)]["order"],
            "is_doctor_block": bool(PANELS[marker_panel(c)].get("is_doctor_block")),
            "coach_role": marker_coach_role(c),
            "retest_weeks": get_retest_weeks(c),
        }
        for c in CODES
    ]


def _build_panels_directory(gender: str, lang: str, saved_codes: set[str]) -> list[dict[str, Any]]:
    """Полный справочник распознаваемых маркеров, сгруппированный по 4+1 панелям."""
    catalog = _build_catalog(gender, lang)
    lk = normalize_lang(lang)
    out: list[dict[str, Any]] = []
    for p_code, p_meta in sorted(PANELS.items(), key=lambda kv: kv[1]["order"]):
        p_markers = [
            {**m, "is_submitted": m["code"] in saved_codes}
            for m in catalog
            if m["panel"] == p_code
        ]
        out.append({
            "panel": p_code,
            "title": panel_title(p_code, lk),
            "essence": panel_essence(p_code, lk),
            "subtitle": panel_subtitle(p_code, lk),
            "order": p_meta["order"],
            "is_doctor_block": bool(p_meta.get("is_doctor_block")),
            "collapsed_by_default": bool(p_meta.get("collapsed_by_default")),
            "markers": p_markers,
        })
    return out


async def _load_latest_and_prev_by_marker(
    db: AsyncSession,
    user_id: int,
) -> tuple[dict[str, LabResult], dict[str, LabResult], int]:
    rows = list(
        (
            await db.scalars(
                select(LabResult)
                .where(LabResult.user_id == user_id)
                .order_by(LabResult.taken_at.desc(), LabResult.id.desc())
            )
        ).all()
    )
    latest: dict[str, LabResult] = {}
    previous: dict[str, LabResult] = {}
    distinct_dates: set[str] = set()
    for row in rows:
        c = row.marker_code
        if c not in MARKERS:
            continue
        distinct_dates.add(row.taken_at)
        if c not in latest:
            latest[c] = row
        elif c not in previous and row.taken_at != latest[c].taken_at:
            previous[c] = row
    return latest, previous, len(distinct_dates)


async def _compute_14d_regime_summary(db: AsyncSession, user: User) -> dict[str, Any]:
    """Считает реальную 14-дневную сводку режима из таблиц ho_* (сон, стресс, % назначений врача)."""
    tz = get_user_tz(user.timezone)
    today = local_today(user.timezone)
    since_date = today - timedelta(days=13)
    since_iso = since_date.isoformat()
    since_dt_utc = datetime.combine(since_date, datetime.min.time(), tzinfo=tz).astimezone(timezone.utc)

    checkins = list(
        (
            await db.scalars(
                select(DailyCheckin)
                .where(DailyCheckin.user_id == user.id, DailyCheckin.date >= since_iso)
                .order_by(DailyCheckin.date.desc())
            )
        ).all()
    )

    sleep_vals = [float(c.sleep_hours) for c in checkins if c.sleep_hours is not None]
    stress_vals = [int(c.stress_level) for c in checkins if c.stress_level is not None]
    activity_days = sum(1 for c in checkins if c.activity_done or (c.activity_minutes or 0) > 0)

    avg_sleep = round(sum(sleep_vals) / len(sleep_vals), 1) if sleep_vals else None
    avg_stress = round(sum(stress_vals) / len(stress_vals), 1) if stress_vals else None

    active_orders = list(
        (
            await db.scalars(
                select(DoctorOrder)
                .where(DoctorOrder.user_id == user.id, DoctorOrder.active.is_(True))
                .order_by(DoctorOrder.id.asc())
            )
        ).all()
    )

    xp_order_rows = list(
        (
            await db.scalars(
                select(XPEvent).where(
                    XPEvent.user_id == user.id,
                    XPEvent.date >= since_iso,
                    XPEvent.type.like("order_%"),
                )
            )
        ).all()
    )
    focus_order_rows = list(
        (
            await db.scalars(
                select(FocusSession).where(
                    FocusSession.user_id == user.id,
                    FocusSession.doctor_order_id.is_not(None),
                    FocusSession.completed_at.is_not(None),
                    FocusSession.started_at >= since_dt_utc,
                )
            )
        ).all()
    )

    adherence_scores: list[float] = []
    for order in active_orders:
        if order.kind == "regular":
            interval = max(1, int(order.interval_days or 1))
            created_local_date = (
                order.created_at.astimezone(tz).date()
                if order.created_at and order.created_at.tzinfo
                else today
            )
            span_days = max(len(checkins), (today - created_local_date).days + 1, interval)
            span_days = min(14, span_days)
            expected = max(1, span_days // interval)

            done_dates: set[str] = {
                x.date for x in xp_order_rows if x.type == f"order_{order.id}"
            }
            for fs in focus_order_rows:
                if fs.doctor_order_id == order.id and fs.completed_at is not None:
                    fs_dt = fs.completed_at if fs.completed_at.tzinfo else fs.completed_at.replace(tzinfo=timezone.utc)
                    done_dates.add(fs_dt.astimezone(tz).date().isoformat())
            if order.last_done_at is not None:
                ld = order.last_done_at if order.last_done_at.tzinfo else order.last_done_at.replace(tzinfo=timezone.utc)
                ld_local = ld.astimezone(tz).date()
                if ld_local >= since_date:
                    done_dates.add(ld_local.isoformat())

            adherence_scores.append(min(1.0, len(done_dates) / float(expected)))
        else:
            # Для ограничений (restriction) сверяем соблюдение по тегам питания чек-инов за 14 дней
            low_title = (order.title or "").lower()
            if not checkins:
                adherence_scores.append(1.0)
            else:
                compliant_days = 0
                for c in checkins:
                    try:
                        tags = set(json.loads(c.meals_tags_json or "[]"))
                    except Exception:
                        tags = set()
                    violated = False
                    if any(w in low_title for w in ("сахар", "сладк", "қант", "тәтті")) and (
                        tags & {"sweet", "soda"}
                    ):
                        violated = True
                    elif any(w in low_title for w in ("фастфуд", "жарен", "қуырыл")) and (
                        "fastfood" in tags
                    ):
                        violated = True
                    if not violated:
                        compliant_days += 1
                adherence_scores.append(compliant_days / float(len(checkins)))

    orders_pct = (
        round((sum(adherence_scores) / len(adherence_scores)) * 100)
        if adherence_scores
        else None
    )

    return {
        "checkin_days": len(checkins),
        "avg_sleep_hours": avg_sleep,
        "avg_stress_level": avg_stress,
        "orders_adherence_pct": orders_pct,
        "orders_total": len(active_orders),
        "activity_days": activity_days,
    }


def _build_before_after_list(marker_cards: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "code": m["code"],
            "name": m["name"],
            "unit": m["unit"],
            "range": m["range"],
            "panel": m["panel"],
            "coach_role": m["coach_role"],
            "prev_value": m["prev"]["value"],
            "prev_value_fmt": m["prev"]["value_fmt"],
            "prev_date": m["prev"]["taken_at"],
            "prev_status_code": m["prev"]["status_code"],
            "curr_value": m["value"],
            "curr_value_fmt": m["value_fmt"],
            "curr_date": m["taken_at"],
            "curr_status_code": m["status_code"],
            "arrow": m["prev"]["arrow"],
            "delta": m["prev"]["delta"],
            "improved": m["prev"]["improved"],
        }
        for m in marker_cards
        if m["prev"] is not None
    ]


async def build_labs_overview(db: AsyncSession, user: User, lang_override: str | None = None) -> dict[str, Any]:
    g = normalize_gender(user.gender)
    lk = normalize_lang(lang_override or user.lang)
    today_str = local_today(user.timezone).isoformat()

    latest_rows, prev_rows, distinct_dates_count = await _load_latest_and_prev_by_marker(db, user.id)
    latest_vals = {c: float(r.value) for c, r in latest_rows.items()}

    counts = {"red": 0, "yellow": 0, "green": 0, "total": len(latest_vals)}
    marker_cards: list[dict[str, Any]] = []

    for c in CODES:
        if c not in latest_rows:
            continue
        row = latest_rows[c]
        val = float(row.value)
        sc = marker_status_code(c, g, val)
        counts[sc] += 1
        grp = MARKERS[c]["group"]
        pnl = marker_panel(c)
        role = marker_coach_role(c)
        prev_r = prev_rows.get(c)

        card: dict[str, Any] = {
            "code": c,
            "name": marker_name(c, lk),
            "value": val,
            "value_fmt": fmt_val(val),
            "unit": marker_unit(c, lk),
            "range": marker_range(c, g),
            "norms": list(MARKERS[c]["norms"][g]),
            "scale": compute_scale_position(c, g, val),
            "status_code": sc,
            "status_label": marker_status(c, g, val),
            "direction": marker_direction(c, g, val),
            "taken_at": row.taken_at,
            "is_synthetic": row.is_synthetic,
            "group": grp,
            "group_title": group_title(grp, lk),
            "panel": pnl,
            "panel_title": panel_title(pnl, lk),
            "coach_role": role,
            "retest_weeks": get_retest_weeks(c),
            "prev": None,
        }
        if prev_r is not None:
            pv = float(prev_r.value)
            arrow = "↑" if val > pv else ("↓" if val < pv else "=")
            card["prev"] = {
                "value": pv,
                "value_fmt": fmt_val(pv),
                "taken_at": prev_r.taken_at,
                "status_code": marker_status_code(c, g, pv),
                "arrow": arrow,
                "delta": round(val - pv, 2),
                "improved": _is_trend_improved(c, g, pv, val),
            }
        marker_cards.append(card)

    priority = {"red": 0, "yellow": 1, "green": 2}
    traffic_light = sorted(
        marker_cards,
        key=lambda x: (priority.get(x["status_code"], 3), CODES.index(x["code"])),
    )

    # 4 жизненные панели + 1 свёрнутый по умолчанию блок «Базовый чекап (для врача)»
    panels_out: list[dict[str, Any]] = []
    panels_summary: list[dict[str, Any]] = []

    for p_code, p_meta in sorted(PANELS.items(), key=lambda kv: kv[1]["order"]):
        total_in_panel = sum(1 for c in CODES if marker_panel(c) == p_code)
        p_items = [m for m in traffic_light if m["panel"] == p_code]
        deviations = [m for m in p_items if m["status_code"] != "green"]
        normals = [m for m in p_items if m["status_code"] == "green"]

        if any(m["status_code"] == "red" for m in p_items):
            p_status = "red"
        elif any(m["status_code"] == "yellow" for m in p_items):
            p_status = "yellow"
        elif p_items:
            p_status = "green"
        else:
            p_status = "empty"

        is_doc_block = bool(p_meta.get("is_doctor_block"))
        panel_obj = {
            "panel": p_code,
            "group": p_code,
            "title": panel_title(p_code, lk),
            "essence": panel_essence(p_code, lk),
            "subtitle": panel_subtitle(p_code, lk),
            "order": p_meta["order"],
            "is_doctor_block": is_doc_block,
            "collapsed_by_default": bool(p_meta.get("collapsed_by_default")),
            "status_code": p_status,
            "total_markers_count": total_in_panel,
            "submitted_count": len(p_items),
            "deviations_count": len(deviations),
            "normals_count": len(normals),
            "deviations": deviations,
            "normals": normals,
        }
        panels_out.append(panel_obj)

        if not is_doc_block:
            panels_summary.append({
                "panel": p_code,
                "title": panel_title(p_code, lk),
                "essence": panel_essence(p_code, lk),
                "subtitle": panel_subtitle(p_code, lk),
                "order": p_meta["order"],
                "status_code": p_status,
                "submitted_count": len(p_items),
                "total_markers_count": total_in_panel,
                "deviations_count": len(deviations),
                "normals_count": len(normals),
            })

    before_after = _build_before_after_list(traffic_light)
    latest_date = max((r.taken_at for r in latest_rows.values()), default=None)
    clinical_summary = build_deterministic_clinical_notes(latest_vals, g, lk)
    coach_rules = build_flag_focus_rules(latest_vals, g, lk)

    demo_list = [
        {
            "id": p["id"],
            "title": p["title_kk"] if lk == "kk" else p["title_ru"],
            "markers_count": len(p["values"]),
        }
        for p in DEMO_PRESETS.values()
    ]

    return {
        "lang": lk,
        "gender": g,
        "age": user.age,
        "today": today_str,
        "latest_taken_at": latest_date,
        "distinct_dates_count": distinct_dates_count,
        "total_supported_markers": len(CODES),
        "lifestyle_supported_count": len(LIFESTYLE_CODES),
        "clinical_only_supported_count": len(CODES) - len(LIFESTYLE_CODES),
        "counts": counts,
        "panels_summary": panels_summary,
        "panels": panels_out,
        "grouped": [p for p in panels_out if p["submitted_count"] > 0],
        "traffic_light": traffic_light,
        "before_after": before_after,
        "clinical_summary": clinical_summary,
        "coach_rules": coach_rules,
        "reference_meta": get_reference_meta(lk),
        "clinical_sources": get_clinical_sources(lk),
        "markers_catalog": _build_catalog(g, lk),
        "panels_directory": _build_panels_directory(g, lk, set(latest_vals.keys())),
        "demo_presets": demo_list,
        "disclaimer": disclaimer_text(lk),
    }


@router.get("/markers")
async def get_supported_markers_catalog(
    lang: str | None = None,
    gender: str | None = None,
    authorization: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Возвращает полный справочник 37 маркеров (взрослые нормы 18–50 лет с учётом пола) и клинические источники."""
    user: User | None = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        try:
            payload = decode_session_token(token)
            user = await db.get(User, int(payload["uid"]))
        except Exception:
            user = None

    g = normalize_gender(gender or (user.gender if user else "f"))
    lk = normalize_lang(lang or (user.lang if user else "ru"))
    saved_codes: set[str] = set()
    if user:
        latest_rows, _, _ = await _load_latest_and_prev_by_marker(db, user.id)
        saved_codes = set(latest_rows.keys())

    return {
        "lang": lk,
        "gender": g,
        "total_supported_markers": len(CODES),
        "lifestyle_supported_count": len(LIFESTYLE_CODES),
        "clinical_only_supported_count": len(CODES) - len(LIFESTYLE_CODES),
        "reference_meta": get_reference_meta(lk),
        "clinical_sources": get_clinical_sources(lk),
        "panels_directory": _build_panels_directory(g, lk, saved_codes),
        "markers": _build_catalog(g, lk),
        "disclaimer": disclaimer_text(lk),
    }


@router.get("/overview")
async def get_labs_overview(
    lang: str | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await build_labs_overview(db, user, lang_override=lang)


@router.post("/parse")
async def parse_lab_blank(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Принимает JSON (base64 в RAM без единого файла на диске) либо multipart/form-data."""
    ct_header = (request.headers.get("content-type") or "").lower()
    file_bytes: bytes | None = None
    filename: str | None = None
    file_ct: str | None = None
    raw_text_input: str | None = None
    lang_override: str | None = None

    if "application/json" in ct_header:
        body = await request.json()
        filename = unquote(str(body.get("filename") or "")) or None
        file_ct = str(body.get("content_type") or "") or None
        raw_text_input = str(body.get("text_input") or "") or None
        lang_override = str(body.get("lang") or "") or None
        b64_str = body.get("file_base64")
        if b64_str:
            if "," in b64_str and b64_str.strip().startswith("data:"):
                b64_str = b64_str.split(",", 1)[1]
            try:
                file_bytes = base64.b64decode(b64_str)
            except Exception as exc:
                raise HTTPException(status_code=400, detail="Некорректный base64-файл.") from exc
    elif "multipart/form-data" in ct_header:
        form = await request.form()
        up_file = form.get("file")
        if up_file is not None and hasattr(up_file, "read"):
            file_bytes = await up_file.read()
            filename = getattr(up_file, "filename", None)
            file_ct = getattr(up_file, "content_type", None)
            await up_file.close()
        raw_text_input = str(form.get("text_input") or "") or None
        lang_override = str(form.get("lang") or "") or None
    else:
        raise HTTPException(
            status_code=415,
            detail="Используйте application/json (file_base64 / text_input) или multipart/form-data.",
        )

    lk = normalize_lang(lang_override or user.lang)
    latest_rows, _, _ = await _load_latest_and_prev_by_marker(db, user.id)
    prev_vals = {c: float(r.value) for c, r in latest_rows.items()}

    try:
        draft = await parse_lab_upload_in_memory(
            file_bytes=file_bytes,
            filename=filename,
            content_type=file_ct,
            raw_text_input=raw_text_input,
            gender=user.gender,
            age=user.age,
            lang=lk,
            prev_vals=prev_vals,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    draft["suggested_taken_at"] = local_today(user.timezone).isoformat()
    draft["is_synthetic"] = False
    draft["total_supported_markers"] = len(CODES)
    draft["markers_catalog"] = _build_catalog(user.gender, lk)
    return draft


@router.post("/demo-draft")
async def create_demo_draft(
    payload: DemoDraftRequest,
    user: User = Depends(get_current_user),
):
    """Возвращает готовый синтетический черновик в экран ручной проверки (без загрузки файла)."""
    preset = DEMO_PRESETS.get(payload.preset_id) or DEMO_PRESETS["student_followup"]
    lk = normalize_lang(payload.lang or user.lang)
    g = normalize_gender(user.gender)
    vals = dict(preset["values"])
    notes = build_deterministic_clinical_notes(vals, g, lk)
    suggested_date = (local_today(user.timezone) + timedelta(days=int(preset["days_offset"]))).isoformat()

    return {
        "is_lab_report": True,
        "source_type": "demo",
        "values": vals,
        "recognized_markers": serialize_draft_markers(vals, g, lk),
        "extra_markers": [],
        "unreadable_markers": [],
        "notice": (
            "Синтетикалық демо-жиынтық: кез келген санды тексеріп, өзгертіп, сақтап көріңіз."
            if lk == "kk"
            else "Синтетический демо-набор: вы можете поправить любые цифры вручную и сохранить их для проверки."
        ),
        **notes,
        "coach_rules": build_flag_focus_rules(vals, g, lk),
        "disclaimer": disclaimer_text(lk),
        "suggested_taken_at": suggested_date,
        "is_synthetic": True,
        "total_supported_markers": len(CODES),
        "markers_catalog": _build_catalog(g, lk),
    }


@router.post("/confirm")
async def confirm_and_save_labs(
    payload: ConfirmLabsRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Сохраняет проверенные пользователем показатели в таблицу ho_lab_results (Neon PostgreSQL)."""
    vals = clean_values(payload.values)
    if not vals:
        raise HTTPException(
            status_code=400,
            detail="Не выбрано ни одного корректного числового показателя для сохранения.",
        )

    today_date = local_today(user.timezone)
    taken_at = (payload.taken_at or "").strip() or today_date.isoformat()
    if not DATE_RE.match(taken_at):
        raise HTTPException(status_code=400, detail="Некорректный формат даты taken_at (ожидается YYYY-MM-DD).")
    try:
        date.fromisoformat(taken_at)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Несуществующая календарная дата taken_at.") from exc

    existing_rows = list(
        (
            await db.scalars(
                select(LabResult).where(
                    LabResult.user_id == user.id,
                    LabResult.taken_at == taken_at,
                )
            )
        ).all()
    )
    existing_by_code = {r.marker_code: r for r in existing_rows}

    for code, val in vals.items():
        canonical_unit = MARKERS[code]["unit"]
        if code in existing_by_code:
            row = existing_by_code[code]
            row.value = val
            row.unit = canonical_unit
            row.is_synthetic = bool(payload.is_synthetic or user.is_demo)
        else:
            db.add(
                LabResult(
                    user_id=user.id,
                    taken_at=taken_at,
                    marker_code=code,
                    value=val,
                    unit=canonical_unit,
                    is_synthetic=bool(payload.is_synthetic or user.is_demo),
                )
            )

    xp_gained = await award_xp_once_per_day(db, user.id, today_date.isoformat(), "labs_saved", LABS_SAVED_XP)
    await db.commit()

    lk = normalize_lang(payload.lang or user.lang)
    overview = await build_labs_overview(db, user, lang_override=lk)
    return {
        "saved_count": len(vals),
        "taken_at": taken_at,
        "xp_gained": xp_gained,
        "overview": overview,
    }


@router.post("/memo")
async def create_doctor_memo(
    payload: DoctorMemoRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Формирует 4-блочную «Шпаргалку врачу» (RU / ҚАЗ) по анализам и 14-дневному режиму из БД ho_*."""
    lk = normalize_lang(payload.lang or user.lang)
    overview = await build_labs_overview(db, user, lang_override=lk)

    if payload.values_override:
        vals = clean_values(payload.values_override)
        before_after: list[dict[str, Any]] = []
        distinct_dates_count = 1
        latest_date = overview.get("today")
    else:
        vals = {m["code"]: float(m["value"]) for m in overview["traffic_light"]}
        before_after = overview["before_after"]
        distinct_dates_count = int(overview["distinct_dates_count"])
        latest_date = overview.get("latest_taken_at")

    if not vals:
        raise HTTPException(
            status_code=400,
            detail="Сначала загрузите и сохраните хотя бы один бланк анализов, чтобы собрать шпаргалку врачу.",
        )

    regime_14d = await _compute_14d_regime_summary(db, user)
    return build_structured_doctor_memo(
        vals=vals,
        before_after=before_after,
        distinct_dates_count=distinct_dates_count,
        latest_date=latest_date,
        regime_14d=regime_14d,
        gender=user.gender,
        age=user.age,
        lang=lk,
    )
