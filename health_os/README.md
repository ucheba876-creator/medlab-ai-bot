# MedLab Health OS — изолированное рабочее пространство Спринта 2

Вся разработка **MedLab Health OS** ведётся строго внутри папки `health_os/` в ветке `sprint-2-health-os`. Файлы действующего бота КТ 3–КТ 4 в корне (`bot.py`, `clinical_data.py`, `db.py`, `requirements.txt`, `norms.txt`), ветка `main` и основной сервис на Render остаются полностью нетронутыми.

## Структура
- `backend/` — FastAPI-сервис (`app/main.py`, `app/models.py`, `app/auth.py`, `app/demo_seed.py`), подключение к Neon PostgreSQL (`asyncpg`, `ssl=require`) с локальным SQLite-фолбэком, проверка Telegram `initData`, демо-вход и раздача статики SPA. В `backend/requirements.txt` только лёгкие зависимости под лимит Render Free (512 МБ RAM) — **без CatBoost**.
- `frontend/` — Telegram Mini App + браузерная версия из одной сборки (`React` + `Vite` + `Tailwind` + `HapticFeedback`).
- `ml/` — локальное обучение моделей на `../nhanes_data/` (`requirements-ml.txt`: `pandas`, `pyreadstat`, `scikit-learn`, `catboost` для сравнения, `shap`).
- `build.sh` — единый скрипт сборки для отдельного тестового сервиса на Render.

## Настройки отдельного тестового сервиса на Render (Free)
- **Repository:** `ucheba876-creator/medlab-ai-bot`
- **Branch:** `sprint-2-health-os`
- **Root Directory:** `health_os`
- **Runtime:** `Python 3` (Render также предоставляет `node`/`npm` в окружении сборки)
- **Build Command:** `bash build.sh`
- **Start Command:** `cd backend && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Environment Variables:** `DATABASE_URL` (Neon), `DEV_BOT_TOKEN` (отдельный dev-бот!), `APP_SECRET_KEY`, `PYTHON_VERSION=3.12.7`.
