#!/bin/bash

cd "$(dirname "$0")"

ADEPT_PORT=8080

cat > adept-blocklist-test.conf <<EOF
events {}

http {
    server {
        listen 80;

        location /adept/ {
            if (\$uri ~ ^/adept/api/v1/(reset|restore|save|autosave)$) {
                return 404;
            }
            proxy_pass http://host.docker.internal:$ADEPT_PORT/;
        }

        location /adept_phase1/ {
            if (\$uri ~ ^/adept_phase1/api/v1/(reset|restore|save|autosave)$) {
                return 404;
            }
            proxy_pass http://host.docker.internal:$ADEPT_PORT/;
        }
    }
}
EOF

CONF="$(pwd -W 2>/dev/null || pwd)/adept-blocklist-test.conf"
docker run --rm -d --name adept-test -p 8088:80 --add-host=host.docker.internal:host-gateway \
    -v "$CONF:/etc/nginx/nginx.conf:ro" nginx:latest > /dev/null
sleep 2

failed=0

check() {
    expected=$1
    method=$2
    url=$3
    actual=$(curl -s -o /dev/null -w '%{http_code}' -X "$method" "$url")
    if [ "$actual" = "$expected" ]; then
        echo "PASS $actual $method $url"
    else
        echo "FAIL $actual $method $url (expected $expected)"
        failed=1
    fi
}

echo "Through nginx, allowed:"
check 400 GET http://localhost:8088/adept/api/v1/alignment/compare_sessions
check 400 GET http://localhost:8088/adept/api/v1/alignment/compare_sessions_midpoint
check 400 GET http://localhost:8088/adept/api/v1/alignment/probe
check 400 GET http://localhost:8088/adept/api/v1/alignment/probe_midpoint
check 400 GET http://localhost:8088/adept/api/v1/alignment/session
check 400 GET http://localhost:8088/adept/api/v1/alignment/session_midpoint
check 400 GET http://localhost:8088/adept/api/v1/alignment/oracle_session
check 200 GET http://localhost:8088/adept/api/v1/alignment_target/ADEPT-June2025-affiliation-0.6
check 400 GET http://localhost:8088/adept/api/v1/computed_kdma_profile_midpoint
check 400 GET http://localhost:8088/adept/api/v1/get_ordered_alignment_midpoint
check 400 POST http://localhost:8088/adept/api/v1/response
check 400 POST http://localhost:8088/adept/api/v1/responses
check 200 GET http://localhost:8088/adept/api/v1
check 200 GET http://localhost:8088/adept/api/v1/alignment_target_ids
check 200 GET http://localhost:8088/adept/api/v1/alignment_target_distribution_ids
check 200 POST http://localhost:8088/adept/api/v1/new_session
check 200 GET http://localhost:8088/adept_phase1/api/v1/alignment_target_ids

echo
echo "Through nginx, blocked:"
check 404 GET http://localhost:8088/adept/api/v1/reset
check 404 GET http://localhost:8088/adept/api/v1/restore
check 404 GET http://localhost:8088/adept/api/v1/save
check 404 GET http://localhost:8088/adept/api/v1/autosave
check 404 GET http://localhost:8088/adept_phase1/api/v1/reset

docker stop adept-test > /dev/null
rm adept-blocklist-test.conf

if [ "$failed" = 1 ]; then
    echo
    echo "Some checks failed"
    exit 1
fi
echo
echo "All checks passed"