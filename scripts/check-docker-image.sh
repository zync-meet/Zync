#!/usr/bin/env bash
# Starts the server's image against the MongoDB on this machine, waits until it
# says that Zync works, and checks that it stops cleanly.
set -euo pipefail
image=$1
name=zync-check
secret() { head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
trap 'docker logs $name 2>&1 | tail -40; docker rm -f $name >/dev/null' EXIT

docker run -d --name $name --network host \
  -e PORT=5077 -e MONGO_URI=mongodb://127.0.0.1:27017/zync_check \
  -e MASTER_ENCRYPTION_KEY="$(secret)" -e ENCRYPTION_KEY="$(secret)" "$image" >/dev/null

for _ in $(seq 60); do
  curl -sf -m 5 http://127.0.0.1:5077/health && break
  [ "$(docker inspect -f '{{.State.Running}}' $name)" = true ] || break
  sleep 1
done
curl -sf -m 5 http://127.0.0.1:5077/health >/dev/null

docker stop -t 20 $name >/dev/null
code=$(docker inspect -f '{{.State.ExitCode}}' $name)
[ "$code" = 0 ] || { echo "It stopped with code $code"; exit 1; }
echo 'The image works.'
