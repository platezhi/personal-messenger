#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
pids=()
trap 'for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; wait || true' EXIT
for n in a b; do
 .venv/bin/python -m synapse.app.homeserver --config-path "$n/homeserver.yaml" > "$n/server.log" 2>&1 & pids+=("$!")
done
for port in 18208 18209; do
 ready=false
 for i in $(seq 1 35); do if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/_matrix/client/versions" >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
 "$ready" || { echo "server $port failed"; exit 1; }
done
for port in 18648 18649; do curl --noproxy '*' --cacert tls/ca.crt -fsS "https://127.0.0.1:$port/_matrix/federation/v1/version" >/dev/null; done
echo 'PASS two isolated TLS federation listeners'
# Every invocation uses fresh synthetic accounts, no existing-owner state.
suffix=$(date +%s)-$RANDOM
for n in a b; do
 .venv/bin/python -c 'import secrets;print(secrets.token_hex(24))' > "$n/strict-password"
 if [ "$n" = a ]; then user="strictalice-$suffix"; port=18208; else user="strictbob-$suffix"; port=18209; fi
 printf '%s\n' "$user" > "$n/strict-user"
 .venv/bin/register_new_matrix_user -c "$n/homeserver.yaml" -u "$user" --password-file "$n/strict-password" --no-admin "http://127.0.0.1:$port" > "$n/register-strict.log" 2>&1
done

for n in a b; do
 if [ "$n" = a ]; then port=18208; ui=18308; else port=18209; ui=18309; fi
 UI_ROOT=strict-browser MATRIX_CLIENT_PORT=$port UI_PORT=$ui node node_modules/vite/bin/vite.js --config strict-vite.config.mjs > "$n/strict-vite.log" 2>&1 & pids+=("$!")
done
for port in 18308 18309; do
 ready=false
 for i in $(seq 1 35); do if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/" >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
 "$ready" || exit 1
done
node test-strict-browser.mjs > strict-browser-test.log 2>&1 || { grep -E 'CHECKPOINT|PASS|FAIL' strict-browser-test.log; exit 1; }
grep -E 'CHECKPOINT|PASS' strict-browser-test.log
