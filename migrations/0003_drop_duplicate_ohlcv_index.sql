-- The primary key (symbol, ts) already indexes these columns; the extra index only doubled
-- the rows written for every candle.
DROP INDEX IF EXISTS idx_token_ohlcv_sym_ts;
