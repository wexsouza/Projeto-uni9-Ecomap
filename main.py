"""Vercel entrypoint for the Flask application stored under Wall-E/."""

import sys
from pathlib import Path


backend_dir = Path(__file__).resolve().parent / "Wall-E"
sys.path.insert(0, str(backend_dir))

from app import app
