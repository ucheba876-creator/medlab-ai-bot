#!/usr/bin/env bash
set -o errexit

echo "==> [1/2] Building React Mini App (health_os/frontend)..."
cd frontend
npm install
npm run build
cd ..

echo "==> [2/2] Installing lightweight FastAPI dependencies (health_os/backend)..."
pip install --upgrade pip
pip install -r backend/requirements.txt

echo "==> Build completed successfully."
