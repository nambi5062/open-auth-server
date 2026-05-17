#!/bin/sh
set -e
# node:22-bookworm-slim has no curl by default; use node's built-in fetch.
node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3004)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
