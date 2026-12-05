#!/bin/sh
# Sends one Sentry error event (project weekend-tape) for a failed VM refresh, with the last log lines.
LOG="$(journalctl -u weekend-tape-refresh.service -n 6 --no-pager -o cat 2>&1 | tail -c 800)"
export LOG
exec /home/bck-stack/night-shift/.venv/bin/python - <<'PY'
import os
import sentry_sdk

sentry_sdk.init(dsn=os.environ["WT_SENTRY_DSN"], environment="production", release="weekend-tape@0.1.0")
sentry_sdk.set_tag("caught_at", "vm:weekend-tape-refresh")
sentry_sdk.set_extra("log", os.environ.get("LOG", ""))
sentry_sdk.capture_message("Weekend Tape refresh request failed on the VM timer", level="error")
sentry_sdk.flush(10)
PY
