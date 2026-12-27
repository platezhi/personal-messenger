#!/usr/bin/env bash
# Laboratory ONLY. Refuses reuse of existing state. All processes bind loopback.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
for path in a b c tls; do [ ! -e "$path" ] || { echo "Use a fresh lab directory; existing state is preserved."; exit 1; }; done
test -x .venv/bin/python || { echo "Create the virtualenv and install requirements.txt first"; exit 1; }
mkdir tls a b c
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=Svyaz lab CA' -keyout tls/ca.key -out tls/ca.crt >/dev/null 2>&1
printf 'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' > tls/ext.cnf
for n in a b c; do
 openssl req -newkey rsa:2048 -nodes -subj "/CN=local-$n" -keyout "$n/tls.key" -out "$n/tls.csr" >/dev/null 2>&1
 openssl x509 -req -in "$n/tls.csr" -CA tls/ca.crt -CAkey tls/ca.key -CAcreateserial -days 2 -extfile tls/ext.cnf -out "$n/tls.crt" >/dev/null 2>&1
done
.venv/bin/python - <<'PY'
from pathlib import Path
import secrets,json,ipaddress
root=Path.cwd()
blocked=[str(x) for x in ipaddress.IPv4Network('0.0.0.0/0').address_exclude(ipaddress.IPv4Network('127.0.0.1/32'))]+['::/0']
for n,cp,fp in [('a',18408,18848),('b',18409,18849),('c',18410,18850)]:
 d=root/n
 config={
 'server_name':f'127.0.0.1:{fp}',
 'public_baseurl':f'http://127.0.0.1:{cp}/',
 'pid_file':str(d/'synapse.pid'),
 'listeners':[{'port':cp,'tls':False,'bind_addresses':['127.0.0.1'],'type':'http','resources':[{'names':['client']}]},{'port':fp,'tls':True,'bind_addresses':['127.0.0.1'],'type':'http','resources':[{'names':['federation']}]}],
 'database':{'name':'sqlite3','args':{'database':str(d/'homeserver.db')}},
 'media_store_path':str(d/'media'),
 'signing_key_path':str(d/'signing.key'),
 'tls_certificate_path':str(d/'tls.crt'),
 'tls_private_key_path':str(d/'tls.key'),
 'federation_custom_ca_list':[str(root/'tls/ca.crt')],
 'federation_verify_certificates':True,
 'federation_domain_whitelist':['127.0.0.1:18848','127.0.0.1:18849','127.0.0.1:18850','127.0.0.1'],
 'ip_range_blacklist':blocked,
 'ip_range_whitelist':['127.0.0.1/32'],
 'trusted_key_servers':[], 'suppress_key_server_warning':True,
 'report_stats':False, 'enable_registration':False,
 'registration_shared_secret':secrets.token_hex(32),
 'macaroon_secret_key':secrets.token_hex(32), 'form_secret':secrets.token_hex(32),
 'url_preview_enabled':False,
 'experimental_features':{},
 'federation':{'destination_min_retry_interval':'1s','destination_max_retry_interval':'10s','max_short_retry_delay':'1s','max_long_retry_delay':'2s'},
 }
 (d/'homeserver.yaml').write_text(json.dumps(config,indent=2))
PY
for n in a b c; do .venv/bin/python -m synapse.app.homeserver --config-path "$n/homeserver.yaml" --generate-keys > "$n/keygen.log" 2>&1; done
