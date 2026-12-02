CREATE TABLE IF NOT EXISTS tokens (
  symbol TEXT PRIMARY KEY,
  underlying TEXT NOT NULL,
  issuer TEXT NOT NULL,
  tier TEXT NOT NULL,
  mint TEXT NOT NULL,
  pool_address TEXT NOT NULL,
  dex_id TEXT NOT NULL,
  liquidity_usd REAL,
  last_price_usd REAL,
  volume_24h_usd REAL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS token_ohlcv (
  symbol TEXT NOT NULL,
  ts INTEGER NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume_usd REAL NOT NULL,
  PRIMARY KEY (symbol, ts)
);

CREATE INDEX IF NOT EXISTS idx_token_ohlcv_sym_ts ON token_ohlcv(symbol, ts);

CREATE TABLE IF NOT EXISTS equity_bars (
  underlying TEXT NOT NULL,
  date_et TEXT NOT NULL,
  ts INTEGER NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume REAL NOT NULL,
  PRIMARY KEY (underlying, date_et)
);

CREATE TABLE IF NOT EXISTS weekend_gaps (
  checkpoint TEXT NOT NULL DEFAULT 'mon_pre_open',
  checkpoint_utc_ms INTEGER NOT NULL DEFAULT 0,
  symbol TEXT NOT NULL,
  window_id TEXT NOT NULL,
  underlying TEXT NOT NULL,
  issuer TEXT NOT NULL,
  close_date_et TEXT NOT NULL,
  open_date_et TEXT NOT NULL,
  close_utc_ms INTEGER NOT NULL,
  open_utc_ms INTEGER NOT NULL,
  duration_hours REAL NOT NULL,
  is_early_close INTEGER NOT NULL,
  is_extended_holiday INTEGER NOT NULL,
  holiday_note TEXT,
  stock_close REAL NOT NULL,
  stock_open REAL NOT NULL,
  token_fri_close REAL NOT NULL,
  friday_premium_pct REAL NOT NULL,
  pre_open_vwap REAL NOT NULL,
  pre_open_vwap_hours INTEGER NOT NULL,
  pre_open_volume_usd REAL NOT NULL,
  last_trade_price REAL NOT NULL,
  raw_token_gap_pct REAL NOT NULL,
  implied_open_price REAL NOT NULL,
  implied_gap_pct REAL NOT NULL,
  last_trade_implied_gap_pct REAL NOT NULL,
  actual_gap_pct REAL NOT NULL,
  abs_error_pct REAL NOT NULL,
  zero_baseline_abs_error_pct REAL NOT NULL,
  beats_zero_baseline INTEGER NOT NULL,
  direction_hit INTEGER NOT NULL,
  weekend_volume_usd REAL NOT NULL,
  weekend_candle_count INTEGER NOT NULL,
  pool_liquidity_usd REAL,
  low_liquidity_warning INTEGER NOT NULL,
  data_status TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (symbol, window_id, checkpoint)
);

CREATE INDEX IF NOT EXISTS idx_weekend_gaps_cp ON weekend_gaps(checkpoint, symbol);

CREATE TABLE IF NOT EXISTS monday_notes (
  window_id TEXT PRIMARY KEY,
  close_date_et TEXT NOT NULL,
  open_date_et TEXT NOT NULL,
  title TEXT NOT NULL,
  markdown_body TEXT NOT NULL,
  x_thread TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  llm_grounded INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  tokens_synced INTEGER NOT NULL,
  gaps_computed INTEGER NOT NULL,
  errors_json TEXT NOT NULL
);
