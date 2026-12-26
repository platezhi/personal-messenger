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
for port in 18008 18009 18010; do
 ready=false
 for i in $(seq 1 35); do if curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/_matrix/client/versions" >/dev/null 2>&1; then ready=true; break; fi; sleep 1; done
 "$ready" || { echo "server $port failed"; exit 1; }
done
for port in 18448 18449 18450; do curl --noproxy '*' --cacert tls/ca.crt -fsS "https://127.0.0.1:$port/_matrix/federation/v1/version" >/dev/null; done
echo 'PASS three independent federation TLS listeners validated with private test CA'
for n in a b; do
 if [ ! -s "$n/password" ]; then .venv/bin/python -c 'import secrets;print(secrets.token_hex(24))' > "$n/password"; fi
 if [ "$n" = a ]; then user=alice; port=18008; else user=bob; port=18009; fi
 .venv/bin/register_new_matrix_user -c "$n/homeserver.yaml" -u "$user" --password-file "$n/password" --no-admin --exists-ok "http://127.0.0.1:$port" > "$n/register.log" 2>&1
done
node experiment.mjs > test.log 2>&1 || { tail -30 test.log; exit 1; }
grep -E 'CHECKPOINT|PASS' test.log
.venv/bin/python - <<'PY'
import sqlite3,json
e=json.load(open('evidence.json'))
for n in 'ab':
 con=sqlite3.connect(f'{n}/homeserver.db')
 rows=con.execute('select json from event_json where room_id=?',(e['secureRoom'],)).fetchall()
 mark=e['marker']
 assert len(rows)>2
 assert all(mark not in r[0] for r in rows)
 assert len([r for r in rows if json.loads(r[0]).get('type')=='m.room.encrypted'])>=2
 print('PASS encrypted event store',n,'no test cleartext',len(rows),'events')
PY

if [ ! -s c/password ]; then .venv/bin/python -c 'import secrets;print(secrets.token_hex(24))' > c/password; fi
.venv/bin/register_new_matrix_user -c c/homeserver.yaml -u labagent --password-file c/password --no-admin --exists-ok http://127.0.0.1:18010 > c/register.log 2>&1
export LAB_A_PID="${pids[0]}"
node group-agent-three.mjs > group-three-test.log 2>&1 || { tail -35 group-three-test.log; exit 1; }
grep -E 'CHECKPOINT|PASS' group-three-test.log

.venv/bin/python - <<'PY_GROUP'
import sqlite3,json
e=json.load(open('group-evidence.json'))
for n in 'abc':
 con=sqlite3.connect(f'{n}/homeserver.db')
 rows=con.execute('select json from event_json where room_id=?',(e['room'],)).fetchall()
 assert len(rows)>2
 assert all(e['marker'] not in r[0] for r in rows)
 count=sum(json.loads(r[0]).get('type')=='m.room.encrypted' for r in rows)
 assert count>=3
 print('PASS group encrypted event store',n,count,'encrypted events; no test cleartext')
PY_GROUP
