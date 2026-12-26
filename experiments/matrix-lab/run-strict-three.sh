#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
pids=()
trap 'for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; wait || true' EXIT
for n in a b c; do
 .venv/bin/python -m synapse.app.homeserver --config-path "$n/homeserver.yaml" > "$n/server.log" 2>&1 & pids+=("$!")
done
for port in 18208 18209 18210; do
 ready=false
 for i in $(seq 1 35); do if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/_matrix/client/versions" >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
 "$ready" || { echo "server $port failed"; exit 1; }
done
for port in 18648 18649 18650; do curl --noproxy '*' --cacert tls/ca.crt -fsS "https://127.0.0.1:$port/_matrix/federation/v1/version" >/dev/null; done
echo 'PASS three isolated TLS federation listeners'
# Every invocation uses fresh synthetic accounts, no existing-owner state.
suffix=$(date +%s)-$RANDOM
for n in a b c; do
 .venv/bin/python -c 'import secrets;print(secrets.token_hex(24))' > "$n/strict-password"
 if [ "$n" = a ]; then user="strictalice-$suffix"; port=18208; elif [ "$n" = b ]; then user="strictbob-$suffix"; port=18209; else user="strictcarol-$suffix"; port=18210; fi
 printf '%s\n' "$user" > "$n/strict-user"
 .venv/bin/register_new_matrix_user -c "$n/homeserver.yaml" -u "$user" --password-file "$n/strict-password" --no-admin "http://127.0.0.1:$port" > "$n/register-strict.log" 2>&1
done
node strict-three-trust.mjs > strict-three-test.log 2>&1 || { grep -E 'CHECKPOINT|PASS|FAIL' strict-three-test.log; exit 1; }
grep -E 'CHECKPOINT|PASS' strict-three-test.log
