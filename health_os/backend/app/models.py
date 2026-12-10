from datetime import datetime, timezone

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "ho_users"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    telegram_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    auth_source: Mapped[str] = mapped_column(String(24), default="local")  # telegram | local | demo
    username: Mapped[str] = mapped_column(String(128), default="")
    first_name: Mapped[str] = mapped_column(String(128), default="Гость")
    lang: Mapped[str] = mapped_column(String(8), default="ru")
    gender: Mapped[str] = mapped_column(String(8), default="f")
    age: Mapped[int] = mapped_column(Integer, default=22)
    height_cm: Mapped[float | None] = mapped_column(Float, nullable=True)
    weight_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    daily_rhythm: Mapped[str] = mapped_column(String(24), default="standard")  # gentle | standard | intensive
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Almaty")
    allergies: Mapped[str] = mapped_column(Text, default="")
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    notify_orders: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_retest: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_evening_checkin: Mapped[bool] = mapped_column(Boolean, default=False)
    evening_checkin_time: Mapped[str] = mapped_column(String(5), default="20:30")
    last_evening_notified_date: Mapped[str | None] = mapped_column(String(10), nullable=True)
    last_notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DailyCheckin(Base):
    __tablename__ = "ho_daily_checkins"
    __table_args__ = (
        UniqueConstraint("user_id", "date", name="uq_ho_checkin_user_date"),
        Index("ix_ho_checkin_user_date", "user_id", "date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("ho_users.id", ondelete="CASCADE"))
    date: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD в часовом поясе пользователя
    sleep_bedtime: Mapped[str | None] = mapped_column(String(32), nullable=True)
    sleep_waketime: Mapped[str | None] = mapped_column(String(32), nullable=True)
    sleep_hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    sleep_quality: Mapped[str] = mapped_column(String(24), default="")  # refreshed | normal | groggy | ""
    sleep_note: Mapped[str] = mapped_column(Text, default="")
    stress_level: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 1..5 (legacy/ML sync)
    stress_state: Mapped[str] = mapped_column(String(24), default="")  # calm | tension | high_stress | exhaustion | ""
    stress_reason: Mapped[str] = mapped_column(String(128), default="")
    stress_note: Mapped[str] = mapped_column(Text, default="")
    meals_tags_json: Mapped[str] = mapped_column(Text, default="[]")  # JSON-список меток питания
    nutrition_entries_json: Mapped[str] = mapped_column(Text, default="[]")  # JSON-список приёмов пищи за день
    nutrition_text: Mapped[str] = mapped_column(Text, default="")
    hydration_level: Mapped[str] = mapped_column(String(24), default="")  # under_1l | 1_2l | 2_3l | 3l_plus | ""
    water_glasses: Mapped[int] = mapped_column(Integer, default=0)
    activity_done: Mapped[bool] = mapped_column(Boolean, default=False)
    activity_level: Mapped[str] = mapped_column(String(24), default="")  # minimal | short_walk | active_day | workout | ""
    activity_intensity: Mapped[str] = mapped_column(String(16), default="")  # light | moderate | high | ""
    activity_minutes: Mapped[int] = mapped_column(Integer, default=0)
    activity_steps: Mapped[int] = mapped_column(Integer, default=0)
    activity_title: Mapped[str] = mapped_column(String(128), default="")
    activity_note: Mapped[str] = mapped_column(Text, default="")
    nlp_flags_json: Mapped[str] = mapped_column(Text, default="{}")
    daily_goal_text: Mapped[str] = mapped_column(String(255), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class XPEvent(Base):
    """События дисциплины (MAIN_PROJECT.md §5): сумма за скользящее окно 14 дней, без списаний."""

    __tablename__ = "ho_xp_events"
    __table_args__ = (Index("ix_ho_xp_user_date", "user_id", "date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("ho_users.id", ondelete="CASCADE"))
    date: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD
    xp: Mapped[int] = mapped_column(Integer)
    type: Mapped[str] = mapped_column(String(32))  # sleep | stress | nutrition | activity | coach_done | focus_bonus | focus_preset
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DoctorOrder(Base):
    """Назначения врача, вносимые самим пользователем (MAIN_PROJECT.md §6)."""

    __tablename__ = "ho_doctor_orders"
    __table_args__ = (Index("ix_ho_orders_user", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("ho_users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))  # restriction | regular
    title: Mapped[str] = mapped_column(String(255))
    interval_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    remind_time: Mapped[str] = mapped_column(String(5), default="09:00")
    remind_telegram: Mapped[bool] = mapped_column(Boolean, default=True)
    last_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FocusSession(Base):
    """Сессии умного таймера фокуса (MAIN_PROJECT.md §6)."""

    __tablename__ = "ho_focus_sessions"
    __table_args__ = (Index("ix_ho_focus_user_started", "user_id", "started_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("ho_users.id", ondelete="CASCADE"))
    preset_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    doctor_order_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_seconds: Mapped[int] = mapped_column(Integer)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    active_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    xp_awarded: Mapped[int] = mapped_column(Integer, default=0)


class LabResult(Base):
    """Результаты анализов по маркерам (MAIN_PROJECT.md §9): светофор считается кодом при показе."""

    __tablename__ = "ho_lab_results"
    __table_args__ = (Index("ix_ho_labs_user_marker_date", "user_id", "marker_code", "taken_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("ho_users.id", ondelete="CASCADE"))
    taken_at: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD
    marker_code: Mapped[str] = mapped_column(String(32))
    value: Mapped[float] = mapped_column(Float)
    unit: Mapped[str] = mapped_column(String(32))
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RetestOverride(Base):
    """Ручная дата контрольной пересдачи, назначенная врачом (перезаписывает справочный retest_weeks)."""

    __tablename__ = "ho_retest_overrides"
    __table_args__ = (
        UniqueConstraint("user_id", "marker_code", name="uq_ho_retest_user_marker"),
        Index("ix_ho_retest_user", "user_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("ho_users.id", ondelete="CASCADE"))
    marker_code: Mapped[str] = mapped_column(String(32))  # код маркера или "ALL"
    doctor_retest_date: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD
    note: Mapped[str] = mapped_column(String(255), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class CoachMessage(Base):
    """История диалога с ИИ-Ассистентом MedLab."""

    __tablename__ = "ho_coach_messages"
    __table_args__ = (Index("ix_ho_coach_msg_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("ho_users.id", ondelete="CASCADE"))
    role: Mapped[str] = mapped_column(String(16))  # user | assistant
    craving_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    content: Mapped[str] = mapped_column(Text)
    payload_json: Mapped[str] = mapped_column(Text, default="{}")
    action_done: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class NotificationLog(Base):
    """Журнал отправленных Telegram-уведомлений для дедупликации при перезапуске Render."""

    __tablename__ = "ho_notification_logs"
    __table_args__ = (
        UniqueConstraint("user_id", "dedupe_key", name="uq_ho_notif_user_dedupe"),
        Index("ix_ho_notif_user_sent", "user_id", "sent_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("ho_users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(32))  # order | retest_3d | retest_0d | evening_checkin | test
    dedupe_key: Mapped[str] = mapped_column(String(128))
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
