#!/bin/zsh
set -e
CAVALIER_ROOT="${0:A:h}"
cd "$CAVALIER_ROOT"
export CAVALIER_HOST=127.0.0.1
export CAVALIER_PORT=3210
(sleep 2; open "http://127.0.0.1:${CAVALIER_PORT}") &
exec node --no-warnings server.mjs
