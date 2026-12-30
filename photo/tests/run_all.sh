#!/bin/sh
# Photo Studio test suite. First run `python3 -m http.server 8765` in the app folder.
# Needs: pip install playwright pillow pillow-heif, and exiftool.
cd "$(dirname "$0")"
for t in smoke.py t_core.py t_light.py t_tools.py t_i18n.py t_mobile.py t_templates.py t_cutout.py; do
  echo "== $t"; timeout 900 python3 $t 2>&1 | tail -4
done
