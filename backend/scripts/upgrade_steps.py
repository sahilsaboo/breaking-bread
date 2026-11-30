"""Rewrite old steps in the committed demo fixtures to the current steps prompt.

Usage: cd backend && .venv/bin/python scripts/upgrade_steps.py [--dry-run]

One Claude call per out-of-date fixture (needs ANTHROPIC_API_KEY in .env).
Shared Supabase recipes are upgraded by the backend itself on startup
(app/step_upgrade.py), so this only covers the files in the repo.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv  # noqa: E402

load_dotenv()

from app.cache import DEMO_DIR  # noqa: E402
from app.step_upgrade import needs_upgrade, upgrade_data  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="List out-of-date fixtures without changing them")
    args = parser.parse_args()

    for path in sorted(DEMO_DIR.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        if not needs_upgrade(data):
            print(f"{path.name}: up to date")
            continue
        if args.dry_run:
            print(f"{path.name}: needs upgrade ({len(data['steps'])} steps)")
            continue
        new = upgrade_data(data)
        path.write_text(json.dumps(new, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"{path.name}: {len(data['steps'])} -> {len(new['steps'])} steps")


if __name__ == "__main__":
    main()
