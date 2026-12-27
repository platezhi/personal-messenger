#!/usr/bin/env bash
# Separate local synthetic accounts and ports. Never use an existing user DB.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
pids=()
trap 'for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; wait || true' EXIT
for n in a b; do
 test ! -e "$n/web-password" || { echo 'Use a fresh fixture (setup-strict.sh) for recovery UI tests'; exit 1; }
 .venv/bin/python -m synapse.app.homeserver --config-path "$n/homeserver.yaml" > "$n/recovery-server.log" 2>&1 & pids+=("$!")
done
for port in 18508 18509; do
 ready=false
 for i in $(seq 1 45); do if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/_matrix/client/versions" >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
 "$ready" || exit 1
done
for port in 18948 18949; do curl --noproxy '*' --cacert tls/ca.crt -fsS "https://127.0.0.1:$port/_matrix/federation/v1/version" >/dev/null; done
echo 'PASS recovery UI fixture: two independent locally trusted TLS federation listeners'
for n in a b; do
 .venv/bin/python -c 'import secrets;print(secrets.token_hex(24))' > "$n/web-password"
 case "$n" in a) user=webalice; port=18508; ui=18518;; b) user=webbob; port=18509; ui=18519;; esac
 .venv/bin/register_new_matrix_user -c "$n/homeserver.yaml" -u "$user" --password-file "$n/web-password" --no-admin "http://127.0.0.1:$port" > "$n/recovery-register.log" 2>&1
 UI_ROOT="ui-$n" MATRIX_CLIENT_PORT=$port UI_PORT=$ui node node_modules/vite/bin/vite.js --config vite.config.mjs > "$n/recovery-vite.log" 2>&1 & pids+=("$!")
done
for port in 18518 18519; do
 ready=false
 for i in $(seq 1 45); do if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/" >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
 "$ready" || exit 1
done
.venv/bin/python -c 'from PIL import Image; Image.new("RGB",(48,32),(24,108,178)).save("synthetic.jpg",format="JPEG")'
node test-attachment-ui.mjs > attachment-ui-test.log 2>&1 || { grep -E '^(PASS|FAIL|CHECKPOINT)' attachment-ui-test.log; exit 1; }
grep -E '^(PASS|CHECKPOINT)' attachment-ui-test.log
