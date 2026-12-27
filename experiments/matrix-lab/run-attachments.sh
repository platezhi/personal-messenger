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
for port in 18408 18409 18410; do
 ready=false
 for i in $(seq 1 35); do if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/_matrix/client/versions" >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
 "$ready" || { echo "server $port failed"; exit 1; }
done
for port in 18848 18849 18850; do curl --noproxy '*' --cacert tls/ca.crt -fsS "https://127.0.0.1:$port/_matrix/federation/v1/version" >/dev/null; done
echo 'PASS three isolated TLS federation listeners'
# Every invocation uses fresh synthetic accounts, no existing-owner state.
suffix=$(date +%s)-$RANDOM
for n in a b c; do
 .venv/bin/python -c 'import secrets;print(secrets.token_hex(24))' > "$n/strict-password"
 if [ "$n" = a ]; then user="mediaalice-$suffix"; port=18408; elif [ "$n" = b ]; then user="mediabob-$suffix"; port=18409; else user="mediacarol-$suffix"; port=18410; fi
 printf '%s\n' "$user" > "$n/strict-user"
 .venv/bin/register_new_matrix_user -c "$n/homeserver.yaml" -u "$user" --password-file "$n/strict-password" --no-admin "http://127.0.0.1:$port" > "$n/register-strict.log" 2>&1
done
.venv/bin/python -c 'from PIL import Image; Image.new("RGB",(48,32),(24,108,178)).save("synthetic.jpg",format="JPEG")'
node attachment-trust.mjs > attachment-test.log 2>&1 || { grep -E 'CHECKPOINT|PASS|FAIL' attachment-test.log; exit 1; }
grep -E 'CHECKPOINT|PASS' attachment-test.log
