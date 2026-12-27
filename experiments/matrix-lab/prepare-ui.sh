#!/usr/bin/env bash
# A copy of Svyaz's existing shell, not a replacement for the real application.
set -euo pipefail
cd "$(dirname "$0")"
src=${1:-../../public}
[ -f "$src/index.html" ] && [ -f "$src/style.css" ] || { echo "Provide the Svyaz public directory"; exit 1; }
for p in ui ui-a ui-b ui-c; do [ ! -e "$p" ] || { echo "Use a fresh laboratory directory; generated UI exists"; exit 1; }; done
mkdir ui
cp "$src/index.html" "$src/style.css" "$src/ui-assets.css" "$src/ui-assets.js" "$src/ui-avatar-glyphs-v1.svg" "$src/manifest.webmanifest" "$src/"*.png "$src/"*.jpeg ui/
cp matrix-ui.mjs demo-ui.css strict-policy.mjs strict-sas.mjs session-recovery.mjs attachment-ui.mjs ui/
python3 - <<'PY_UI'
from pathlib import Path
import re
p=Path('ui/index.html')
s=p.read_text().replace('</head>','<link rel="stylesheet" href="/demo-ui.css"></head>')
s,n=re.subn(r'/app\.js\?v=[^"]+', '/matrix-ui.mjs',s,count=1)
assert n==1
s=s.replace('Ключ OWNER_KEY','Пароль тестового аккаунта').replace('<label for="key">Личный ключ</label>','<label for="matrix-user">Тестовый пользователь</label><input id="matrix-user" required autocomplete="username" value="alice"><label for="key">Пароль Matrix</label>').replace('Твой личный сервер сообщений.','Лаборатория Matrix · только вымышленные данные.')
assert 'id="matrix-user"' in s
p.write_text(s)
PY_UI
cp -a ui ui-a
cp -a ui ui-b
cp -a ui ui-c
