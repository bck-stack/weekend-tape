# External six-hour refresh

Vercel Hobby allows one cron a day, so an always-on Linux host calls `GET /api/cron/sync` every 6 hours (see docs/ARCHITECTURE.md).

- `weekend-tape-refresh.timer` (00:15, 06:15, 12:15 and 18:15 UTC) runs `weekend-tape-refresh.service`: one `curl` with two retries for short network breaks.
- If the request still fails, `weekend-tape-refresh-alert.service` sends an error event to Sentry (project `weekend-tape`) with the last log lines.
- If the timer stops altogether, the app notices on the next sync it receives (including Vercel's daily 12:00 UTC fallback): a gap of more than 7 hours since the previous sync is reported to Sentry as `Data refresh gap`.

`report-refresh-failure.sh` is installed to `/usr/local/lib/weekend-tape/`. `/etc/weekend-tape-refresh.env` holds `CRON_SECRET`, `WT_SENTRY_DSN` and `SENTRY_PYTHON` (a Python with `sentry-sdk` installed; defaults to `python3`).
