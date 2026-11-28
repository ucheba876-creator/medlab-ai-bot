import json
import logging
import sqlite3
from contextlib import closing
from datetime import date, datetime, timezone

log = logging.getLogger("medlab.db")
DB_PATH = "medlab.db"


def q(sql, args=()):
    try:
        with closing(sqlite3.connect(DB_PATH, timeout=30.0)) as c:
            c.row_factory = sqlite3.Row
            rows = c.execute(sql, args).fetchall()
            c.commit()
            return rows
    except sqlite3.Error:
        log.exception("SQLite error on query: %s", sql)
        raise


def _has_column(table, col):
    cols = q(f"PRAGMA table_info({table})")
    return any(r["name"] == col for r in cols)


def init_db():
    with closing(sqlite3.connect(DB_PATH, timeout=30.0)) as c:
        c.execute("PRAGMA journal_mode=WAL;")
        c.commit()

    q("""CREATE TABLE IF NOT EXISTS users(
         user_id INTEGER PRIMARY KEY,
         lang TEXT,
         gender TEXT,
         age INTEGER,
         offtopic_count INTEGER DEFAULT 0,
         daily_count INTEGER DEFAULT 0,
         last_date TEXT,
         pending_fb_id INTEGER DEFAULT NULL
    )""")
    if not _has_column("users", "pending_fb_id"):
        q("ALTER TABLE users ADD COLUMN pending_fb_id INTEGER DEFAULT NULL")

    q("""CREATE TABLE IF NOT EXISTS analyses(
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         user_id INTEGER,
         created_at TEXT,
         values_json TEXT,
         source_type TEXT DEFAULT 'lab',
         raw_summary TEXT DEFAULT ''
    )""")
    if not _has_column("analyses", "source_type"):
        q("ALTER TABLE analyses ADD COLUMN source_type TEXT DEFAULT 'lab'")
    if not _has_column("analyses", "raw_summary"):
        q("ALTER TABLE analyses ADD COLUMN raw_summary TEXT DEFAULT ''")

    q("""CREATE TABLE IF NOT EXISTS feedback(
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         user_id INTEGER,
         vote TEXT,
         comment TEXT DEFAULT '',
         analysis_id INTEGER DEFAULT NULL,
         created_at TEXT DEFAULT ''
    )""")
    if not _has_column("feedback", "comment"):
        q("ALTER TABLE feedback ADD COLUMN comment TEXT DEFAULT ''")
    if not _has_column("feedback", "analysis_id"):
        q("ALTER TABLE feedback ADD COLUMN analysis_id INTEGER DEFAULT NULL")
    if not _has_column("feedback", "created_at"):
        q("ALTER TABLE feedback ADD COLUMN created_at TEXT DEFAULT ''")

    q("""CREATE TABLE IF NOT EXISTS symptoms(
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         user_id INTEGER,
         created_at TEXT,
         raw_text TEXT,
         symptom_name TEXT,
         duration TEXT,
         severity TEXT,
         ai_note TEXT
    )""")
    q("CREATE INDEX IF NOT EXISTS idx_symptoms_user ON symptoms(user_id, created_at)")

    q("""CREATE TABLE IF NOT EXISTS reminders(
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         user_id INTEGER,
         created_at TEXT,
         remind_at TEXT,
         markers_text TEXT,
         weeks INTEGER,
         sent INTEGER DEFAULT 0
    )""")
    q("CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(sent, remind_at)")
    q("CREATE INDEX IF NOT EXISTS idx_analyses_user ON analyses(user_id, created_at)")


def get_user(uid):
    r = q("SELECT * FROM users WHERE user_id=?", (uid,))
    return dict(r[0]) if r else None


def ensure_user(uid):
    q("INSERT OR IGNORE INTO users(user_id, offtopic_count, daily_count, last_date) VALUES(?,0,0,'')", (uid,))


def ready(u):
    return bool(u and u["lang"] and u["gender"] and u["age"])


def has_quota(uid, daily_limit):
    u = get_user(uid)
    today = date.today().isoformat()
    n = u["daily_count"] if u and u["last_date"] == today else 0
    return n < daily_limit


def add_quota(uid):
    u = get_user(uid)
    today = date.today().isoformat()
    n = u["daily_count"] if u and u["last_date"] == today else 0
    q("UPDATE users SET daily_count=?, last_date=? WHERE user_id=?", (n + 1, today, uid))


def last_analysis(uid):
    r = q("SELECT * FROM analyses WHERE user_id=? ORDER BY id DESC LIMIT 1", (uid,))
    return dict(r[0]) if r else None


def save_analysis(uid, vals, source_type="lab", raw_summary=""):
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with closing(sqlite3.connect(DB_PATH, timeout=30.0)) as c:
        cur = c.execute(
            "INSERT INTO analyses(user_id, created_at, values_json, source_type, raw_summary) VALUES(?,?,?,?,?)",
            (uid, now, json.dumps(vals, ensure_ascii=False), source_type, raw_summary[:1000]),
        )
        c.commit()
        return cur.lastrowid


def load_vals(row):
    try:
        return json.loads(row["values_json"]) if row else {}
    except Exception:
        return {}


def save_feedback(uid, vote, analysis_id=None):
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with closing(sqlite3.connect(DB_PATH, timeout=30.0)) as c:
        cur = c.execute(
            "INSERT INTO feedback(user_id, vote, comment, analysis_id, created_at) VALUES(?,?,?,?,?)",
            (uid, vote, "", analysis_id, now),
        )
        c.commit()
        return cur.lastrowid


def set_pending_feedback(uid, fb_id):
    q("UPDATE users SET pending_fb_id=? WHERE user_id=?", (fb_id, uid))


def save_feedback_comment(uid, fb_id, comment_text):
    q("UPDATE feedback SET comment=? WHERE id=? AND user_id=?", (comment_text[:1000], fb_id, uid))
    q("UPDATE users SET pending_fb_id=NULL WHERE user_id=?", (uid,))


def get_recent_feedback(limit=8):
    rows = q(
        """SELECT f.id, f.vote, f.comment, f.analysis_id, f.created_at, a.source_type
           FROM feedback f
           LEFT JOIN analyses a ON a.id = f.analysis_id
           ORDER BY f.id DESC
           LIMIT ?""",
        (limit,),
    )
    return [dict(r) for r in rows]


def delete_user_data(uid):
    # Удаляем профиль и все персональные медицинские данные пользователя,
    # сохраняя обезличенные агрегатные счётчики для статистики
    q("DELETE FROM users WHERE user_id=?", (uid,))
    q("DELETE FROM symptoms WHERE user_id=?", (uid,))
    q("DELETE FROM reminders WHERE user_id=?", (uid,))
    q("UPDATE analyses SET user_id=NULL, values_json='{}', raw_summary='' WHERE user_id=?", (uid,))
    q("UPDATE feedback SET user_id=NULL WHERE user_id=?", (uid,))


def reset_all_stats():
    q("DELETE FROM analyses")
    q("DELETE FROM feedback")
    q("UPDATE users SET offtopic_count=0, daily_count=0")


def get_quality_stats():
    users_total = q("SELECT COUNT(*) c FROM users")[0]["c"]
    users_ready = q("SELECT COUNT(*) c FROM users WHERE age IS NOT NULL")[0]["c"]
    lang_kk = q("SELECT COUNT(*) c FROM users WHERE lang='kk'")[0]["c"]
    lang_ru = q("SELECT COUNT(*) c FROM users WHERE lang='ru'")[0]["c"]
    gen_m = q("SELECT COUNT(*) c FROM users WHERE gender='m'")[0]["c"]
    gen_f = q("SELECT COUNT(*) c FROM users WHERE gender='f'")[0]["c"]

    analyses_total = q("SELECT COUNT(*) c FROM analyses")[0]["c"]
    src_rows = q("SELECT COALESCE(source_type, 'lab') s, COUNT(*) c FROM analyses GROUP BY COALESCE(source_type, 'lab')")
    sources_map = {r["s"]: r["c"] for r in src_rows}

    blocked_total = q("SELECT COUNT(*) c FROM users WHERE offtopic_count>=3")[0]["c"]
    daily_sum = q("SELECT COALESCE(SUM(daily_count), 0) c FROM users")[0]["c"]

    fb_up = q("SELECT COUNT(*) c FROM feedback WHERE vote='up'")[0]["c"]
    fb_down = q("SELECT COUNT(*) c FROM feedback WHERE vote='down'")[0]["c"]
    fb_tot = q("SELECT COUNT(*) c FROM feedback")[0]["c"]
    fb_comments = q("SELECT COUNT(*) c FROM feedback WHERE TRIM(COALESCE(comment, '')) != ''")[0]["c"]
    like_pct = f"{round(fb_up * 100 / fb_tot)}%" if fb_tot else "—"
    dislike_pct = f"{round(fb_down * 100 / fb_tot)}%" if fb_tot else "—"

    users_with_an = q("SELECT COUNT(DISTINCT user_id) c FROM analyses WHERE user_id IS NOT NULL")[0]["c"]
    repeat_users = q(
        "SELECT COUNT(*) c FROM (SELECT user_id FROM analyses WHERE user_id IS NOT NULL GROUP BY user_id HAVING COUNT(*) >= 2)"
    )[0]["c"]
    repeat_pct = f"{round(repeat_users * 100 / users_with_an)}%" if users_with_an else "—"
    avg_per_user = f"{(analyses_total / users_with_an):.1f}" if users_with_an else "0"

    return {
        "users_total": users_total,
        "users_ready": users_ready,
        "lang_kk": lang_kk,
        "lang_ru": lang_ru,
        "gen_m": gen_m,
        "gen_f": gen_f,
        "analyses_total": analyses_total,
        "sources_map": sources_map,
        "blocked_total": blocked_total,
        "daily_sum": daily_sum,
        "fb_up": fb_up,
        "fb_down": fb_down,
        "fb_tot": fb_tot,
        "fb_comments": fb_comments,
        "like_pct": like_pct,
        "dislike_pct": dislike_pct,
        "repeat_pct": repeat_pct,
        "avg_per_user": avg_per_user,
    }