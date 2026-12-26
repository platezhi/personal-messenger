#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
pids=()
trap 'for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; wait || true' EXIT
for n in a b c; do
 .venv/bin/python -m synapse.app.homeserver --config-path "$n/homeserver.yaml" > "$n/ui-server.log" 2>&1 & pids+=("$!")
done
export LAB_A_PID="${pids[0]}"
for port in 18008 18009 18010; do
 ready=false
 for i in $(seq 1 45); do if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/_matrix/client/versions" >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
 "$ready" || exit 1
done
for n in a b c; do
 if [ ! -s "$n/web-password" ]; then .venv/bin/python -c 'import secrets;print(secrets.token_hex(24))' > "$n/web-password"; fi
 case "$n" in a) user=webalice; port=18008; ui=18108;; b) user=webbob; port=18009; ui=18109;; c) user=webclara; port=18010; ui=18110;; esac
 .venv/bin/register_new_matrix_user -c "$n/homeserver.yaml" -u "$user" --password-file "$n/web-password" --no-admin --exists-ok "http://127.0.0.1:$port" > "$n/web-register.log" 2>&1
 UI_ROOT="ui-$n" MATRIX_CLIENT_PORT=$port UI_PORT=$ui node node_modules/vite/bin/vite.js --config vite.config.mjs > "$n/vite.log" 2>&1 & pids+=("$!")
done
for port in 18108 18109 18110; do
 ready=false
 for i in $(seq 1 45); do if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/" >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
 "$ready" || exit 1
done
node test-ui.mjs > browser-test.log 2>&1 || { tail -70 browser-test.log; exit 1; }
cat browser-test.log
