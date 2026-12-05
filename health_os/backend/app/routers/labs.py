"""Маршруты вкладки «Анализы» (Проверка организма — MAIN_PROJECT.md §9).

Полный цикл:
1. POST /api/labs/parse       — разбор фото/PDF строго в памяти (BytesIO) или текста -> черновик для ручной проверки.
2. POST /api/labs/demo-draft  — синтетический черновик (запасной путь без загрузки файла для демо).
3. POST /api/labs/confirm     — сохранение проверенных и отредактированных пользователем цифр в Neon (ho_lab_results).
4. GET  /api/labs/overview    — светофор по группам (отклонения сверху, норма сворачивается), «Было / Стало», правила для коуча.
5. POST /api/labs/memo        — генерация 4-пунктной «Шпаргалки врачу» (RU / ҚАЗ с мкХБ/мл и ББҚ).
"""

from __future__ import annotations

import base64
from datetime import date, timedelta
import re
from typing import Any
from urllib.parse import unquote

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import LabResult, User
from app.services.clinical_markers import (
    CODES,
    GROUPS,
    MARKERS,
    build_flag_focus_rules,
    clean_values,
    fmt_val,
    get_retest_weeks,
    group_title,
    marker_direction,
    marker_name,
    marker_range,
    marker_status,
    marker_status_code,
    marker_unit,
    normalize_gender,
    normalize_lang,
)
from app.services.health_logic import award_xp_once_per_day, local_today
from app.services.lab_parser_service import (
    build_deterministic_clinical_notes,
    disclaimer_text,
    generate_doctor_memo,
    parse_lab_upload_in_memory,
    serialize_draft_markers,
)

router = APIRouter(prefix="/api/labs", tags=["labs"])

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# Синтетические демо-наборы для быстрой проверки экрана ручной правки и динамики «Было / Стало»
DEMO_PRESETS: dict[str, dict[str, Any]] = {
    "student_deficiency": {
        "id": "student_deficiency",
        "title_ru": "Демо-бланк №1: Дефицит железа / вит. D + ТТГ",
        "title_kk": "Демо-бланк №1: Темір / D дәрумені тапшылығы + ТТГ",
        "days_offset": -60,
        "values": {
            "HGB": 114.0,
            "RBC": 3.95,
            "MCV": 78.2,
            "WBC": 5.8,
            "PLT": 245.0,
            "FERRITIN": 10.8,
            "IRON": 8.4,
            "VITD": 15.6,
            "GLU": 5.4,
            "CHOL": 5.5,
            "LDL": 3.3,
            "ALT": 21.0,
            "AST": 23.0,
            "TSH": 5.2,
            "FT4": 13.4,
        },
    },
    "student_followup": {
        "id": "student_followup",
        "title_ru": "Демо-бланк №2: Контроль («Стало» — улучшение)",
        "title_kk": "Демо-бланк №2: Қайта тексеру («Қазір» — оң динамика)",
        "days_offset": 0,
        "values": {
            "HGB": 128.0,
            "RBC": 4.35,
            "MCV": 85.0,
            "WBC": 6.1,
            "PLT": 252.0,
            "FERRITIN": 34.5,
            "IRON": 16.2,
            "VITD": 33.4,
            "GLU": 4.9,
            "CHOL": 4.7,
            "LDL": 2.6,
            "ALT": 19.0,
            "AST": 20.0,
            "TSH": 2.8,
            "FT4": 14.8,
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
            "norms": list(MARKERS[c]["norms"][g]),
            "group": MARKERS[c]["group"],
            "group_title": group_title(MARKERS[c]["group"], lk),
            "retest_weeks": get_retest_weeks(c),
        }
        for c in CODES
    ]


async def _load_latest_and_prev_by_marker(
    db: AsyncSession,
    user_id: int,
) -> tuple[dict[str, LabResult], dict[str, LabResult]]:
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
    for row in rows:
        c = row.marker_code
        if c not in MARKERS:
            continue
        if c not in latest:
            latest[c] = row
        elif c not in previous and row.taken_at != latest[c].taken_at:
            previous[c] = row
    return latest, previous


async def build_labs_overview(db: AsyncSession, user: User, lang_override: str | None = None) -> dict[str, Any]:
    g = normalize_gender(user.gender)
    lk = normalize_lang(lang_override or user.lang)
    today_str = local_today(user.timezone).isoformat()

    latest_rows, prev_rows = await _load_latest_and_prev_by_marker(db, user.id)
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
        prev_r = prev_rows.get(c)

        card: dict[str, Any] = {
            "code": c,
            "name": marker_name(c, lk),
            "value": val,
            "value_fmt": fmt_val(val),
            "unit": marker_unit(c, lk),
            "range": marker_range(c, g),
            "status_code": sc,
            "status_emoji": marker_status(c, g, val),
            "direction": marker_direction(c, g, val),
            "taken_at": row.taken_at,
            "is_synthetic": row.is_synthetic,
            "group": grp,
            "group_title": group_title(grp, lk),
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
                "status_emoji": marker_status(c, g, pv),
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

    # Группировка по системам органов: группы с отклонениями выше, внутри — отклонения сверху, норма сворачивается
    grouped: list[dict[str, Any]] = []
    for grp_code, grp_meta in sorted(GROUPS.items(), key=lambda kv: kv[1]["order"]):
        grp_items = [m for m in traffic_light if m["group"] == grp_code]
        if not grp_items:
            continue
        deviations = [m for m in grp_items if m["status_code"] != "green"]
        normals = [m for m in grp_items if m["status_code"] == "green"]
        grouped.append({
            "group": grp_code,
            "title": group_title(grp_code, lk),
            "order": grp_meta["order"],
            "deviations_count": len(deviations),
            "normals_count": len(normals),
            "deviations": deviations,
            "normals": normals,
        })
    grouped.sort(key=lambda grp: (0 if grp["deviations_count"] > 0 else 1, grp["order"]))

    # Блок динамики «Было / Стало» по двум последним датам каждого маркера
    before_after = [
        {
            "code": m["code"],
            "name": m["name"],
            "unit": m["unit"],
            "range": m["range"],
            "prev_value": m["prev"]["value"],
            "prev_value_fmt": m["prev"]["value_fmt"],
            "prev_date": m["prev"]["taken_at"],
            "prev_status_code": m["prev"]["status_code"],
            "prev_status_emoji": m["prev"]["status_emoji"],
            "curr_value": m["value"],
            "curr_value_fmt": m["value_fmt"],
            "curr_date": m["taken_at"],
            "curr_status_code": m["status_code"],
            "curr_status_emoji": m["status_emoji"],
            "arrow": m["prev"]["arrow"],
            "delta": m["prev"]["delta"],
            "improved": m["prev"]["improved"],
        }
        for m in traffic_light
        if m["prev"] is not None
    ]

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
        "counts": counts,
        "traffic_light": traffic_light,
        "grouped": grouped,
        "before_after": before_after,
        "clinical_summary": clinical_summary,
        "coach_rules": coach_rules,
        "markers_catalog": _build_catalog(g, lk),
        "demo_presets": demo_list,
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
            # Срезаем префикс data:...;base64, если передан Data URL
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
    latest_rows, _ = await _load_latest_and_prev_by_marker(db, user.id)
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
        "provider": f"synthetic-demo ({preset['id']})",
        "source_type": "synthetic_demo",
        "values": vals,
        "recognized_markers": serialize_draft_markers(vals, g, lk),
        "extra_markers": [],
        "unreadable_markers": [],
        "notice": (
            "🧪 Синтетикалық демо-жиынтық: сандарды тексеріп, өзгертіп, Neon дерекқорына сақтап көріңіз."
            if lk == "kk"
            else "🧪 Синтетический демо-набор: вы можете поправить любые цифры вручную и сохранить их в Neon."
        ),
        **notes,
        "coach_rules": build_flag_focus_rules(vals, g, lk),
        "disclaimer": disclaimer_text(lk),
        "suggested_taken_at": suggested_date,
        "is_synthetic": True,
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

    # Upsert по (user_id, marker_code, taken_at): одна дата обновляется, разные даты дают историю «Было / Стало»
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

    xp_gained = await award_xp_once_per_day(db, user.id, today_date.isoformat(), "labs_saved", 25)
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
    """Генерирует «Шпаргалку врачу» по сохранённым анализам пользователя (RU / ҚАЗ)."""
    if payload.values_override:
        vals = clean_values(payload.values_override)
    else:
        latest_rows, _ = await _load_latest_and_prev_by_marker(db, user.id)
        vals = {c: float(r.value) for c, r in latest_rows.items()}

    if not vals:
        raise HTTPException(
            status_code=400,
            detail="Сначала загрузите и сохраните результаты анализов, чтобы составить шпаргалку врачу.",
        )

    lk = normalize_lang(payload.lang or user.lang)
    memo_res = await generate_doctor_memo(
        vals=vals,
        gender=user.gender,
        age=user.age,
        lang=lk,
    )
    memo_res["markers_count"] = len(vals)
    return memo_res
