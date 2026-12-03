import type { OhlcvCandle } from "../coingecko/client.js";
import type { EquityDailyBar } from "../market/yahoo.js";
import type { CheckpointId, WeekendGapObservation } from "../metrics/engine.js";
import type { StockTokenSpec } from "../universe/tokens.js";

export interface StoredTokenRecord {
  symbol: string;
  underlying: string;
  issuer: string;
  tier: string;
  mint: string;
  poolAddress: string;
  dexId: string;
  liquidityUsd: number | null;
  lastPriceUsd: number | null;
  volume24hUsd: number | null;
  updatedAt: string;
}

export interface StoredMondayNote {
  windowId: string;
  closeDateEt: string;
  openDateEt: string;
  title: string;
  markdownBody: string;
  xThread: string[];
  metricsJson: string;
  llmGrounded: boolean;
  createdAt: string;
}

export interface SyncRunRecord {
  id: string;
  mode: string;
  startedAt: string;
  finishedAt: string;
  tokensSynced: number;
  gapsComputed: number;
  errors: string[];
}

export interface TapeStore {
  upsertToken(record: StoredTokenRecord): Promise<void>;
  listTokens(): Promise<StoredTokenRecord[]>;
  upsertTokenOhlcv(symbol: string, candles: OhlcvCandle[]): Promise<void>;
  getTokenOhlcv(symbol: string, sinceSec?: number): Promise<OhlcvCandle[]>;
  getLatestOhlcvTimestamp(symbol: string): Promise<number | null>;
  upsertEquityBars(underlying: string, bars: EquityDailyBar[]): Promise<void>;
  getEquityBars(underlying: string): Promise<EquityDailyBar[]>;
  upsertWeekendGaps(rows: WeekendGapObservation[]): Promise<void>;
  listWeekendGaps(filter?: {
    symbol?: string;
    underlying?: string;
    status?: "complete" | "missing_token_data";
    checkpoint?: CheckpointId;
  }): Promise<WeekendGapObservation[]>;
  upsertMondayNote(note: StoredMondayNote): Promise<void>;
  getMondayNote(windowId: string): Promise<StoredMondayNote | null>;
  listMondayNotes(): Promise<StoredMondayNote[]>;
  recordSyncRun(run: SyncRunRecord): Promise<void>;
  listSyncRuns(limit?: number): Promise<SyncRunRecord[]>;
}

export class MemoryTapeStore implements TapeStore {
  private readonly tokens = new Map<string, StoredTokenRecord>();
  private readonly ohlcv = new Map<string, Map<number, OhlcvCandle>>();
  private readonly equities = new Map<string, Map<string, EquityDailyBar>>();
  private readonly gaps = new Map<string, WeekendGapObservation>();
  private readonly notes = new Map<string, StoredMondayNote>();
  private readonly runs: SyncRunRecord[] = [];

  async upsertToken(record: StoredTokenRecord): Promise<void> {
    this.tokens.set(record.symbol, record);
  }

  async listTokens(): Promise<StoredTokenRecord[]> {
    return [...this.tokens.values()];
  }

  async upsertTokenOhlcv(symbol: string, candles: OhlcvCandle[]): Promise<void> {
    let bucket = this.ohlcv.get(symbol);
    if (!bucket) {
      bucket = new Map();
      this.ohlcv.set(symbol, bucket);
    }
    for (const c of candles) {
      bucket.set(c.timestampSec, c);
    }
  }

  async getTokenOhlcv(symbol: string, sinceSec = 0): Promise<OhlcvCandle[]> {
    const bucket = this.ohlcv.get(symbol);
    if (!bucket) return [];
    return [...bucket.values()]
      .filter((c) => c.timestampSec >= sinceSec)
      .sort((a, b) => a.timestampSec - b.timestampSec);
  }

  async getLatestOhlcvTimestamp(symbol: string): Promise<number | null> {
    const bucket = this.ohlcv.get(symbol);
    if (!bucket || bucket.size === 0) return null;
    let maxTs = 0;
    for (const ts of bucket.keys()) {
      if (ts > maxTs) maxTs = ts;
    }
    return maxTs;
  }

  async upsertEquityBars(underlying: string, bars: EquityDailyBar[]): Promise<void> {
    let bucket = this.equities.get(underlying);
    if (!bucket) {
      bucket = new Map();
      this.equities.set(underlying, bucket);
    }
    for (const b of bars) {
      bucket.set(b.dateEt, b);
    }
  }

  async getEquityBars(underlying: string): Promise<EquityDailyBar[]> {
    const bucket = this.equities.get(underlying);
    if (!bucket) return [];
    return [...bucket.values()].sort((a, b) => a.dateEt.localeCompare(b.dateEt));
  }

  async upsertWeekendGaps(rows: WeekendGapObservation[]): Promise<void> {
    for (const r of rows) {
      this.gaps.set(`${r.symbol}:${r.windowId}:${r.checkpoint}`, r);
    }
  }

  async listWeekendGaps(filter?: {
    symbol?: string;
    underlying?: string;
    status?: "complete" | "missing_token_data";
    checkpoint?: CheckpointId;
  }): Promise<WeekendGapObservation[]> {
    return [...this.gaps.values()]
      .filter((g) => {
        if (filter?.symbol && g.symbol !== filter.symbol) return false;
        if (filter?.underlying && g.underlying !== filter.underlying) return false;
        if (filter?.status && g.dataStatus !== filter.status) return false;
        if (filter?.checkpoint && g.checkpoint !== filter.checkpoint) return false;
        return true;
      })
      .sort((a, b) => b.closeDateEt.localeCompare(a.closeDateEt));
  }

  async upsertMondayNote(note: StoredMondayNote): Promise<void> {
    this.notes.set(note.windowId, note);
  }

  async getMondayNote(windowId: string): Promise<StoredMondayNote | null> {
    return this.notes.get(windowId) ?? null;
  }

  async listMondayNotes(): Promise<StoredMondayNote[]> {
    return [...this.notes.values()].sort((a, b) => b.openDateEt.localeCompare(a.openDateEt));
  }

  async recordSyncRun(run: SyncRunRecord): Promise<void> {
    this.runs.unshift(run);
  }

  async listSyncRuns(limit = 10): Promise<SyncRunRecord[]> {
    return this.runs.slice(0, limit);
  }
}

export class D1TapeStore implements TapeStore {
  constructor(private readonly db: D1Database) {}

  async upsertToken(record: StoredTokenRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO tokens (symbol, underlying, issuer, tier, mint, pool_address, dex_id, liquidity_usd, last_price_usd, volume_24h_usd, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(symbol) DO UPDATE SET
           liquidity_usd = excluded.liquidity_usd,
           last_price_usd = excluded.last_price_usd,
           volume_24h_usd = excluded.volume_24h_usd,
           updated_at = excluded.updated_at`
      )
      .bind(
        record.symbol,
        record.underlying,
        record.issuer,
        record.tier,
        record.mint,
        record.poolAddress,
        record.dexId,
        record.liquidityUsd,
        record.lastPriceUsd,
        record.volume24hUsd,
        record.updatedAt
      )
      .run();
  }

  async listTokens(): Promise<StoredTokenRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT symbol, underlying, issuer, tier, mint, pool_address, dex_id, liquidity_usd, last_price_usd, volume_24h_usd, updated_at
         FROM tokens ORDER BY COALESCE(liquidity_usd, 0) DESC`
      )
      .all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => ({
      symbol: String(r.symbol),
      underlying: String(r.underlying),
      issuer: String(r.issuer),
      tier: String(r.tier),
      mint: String(r.mint),
      poolAddress: String(r.pool_address),
      dexId: String(r.dex_id),
      liquidityUsd: r.liquidity_usd == null ? null : Number(r.liquidity_usd),
      lastPriceUsd: r.last_price_usd == null ? null : Number(r.last_price_usd),
      volume24hUsd: r.volume_24h_usd == null ? null : Number(r.volume_24h_usd),
      updatedAt: String(r.updated_at),
    }));
  }

  async upsertTokenOhlcv(symbol: string, candles: OhlcvCandle[]): Promise<void> {
    if (candles.length === 0) return;
    const stmt = this.db.prepare(
      `INSERT INTO token_ohlcv (symbol, ts, open, high, low, close, volume_usd)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(symbol, ts) DO UPDATE SET
         open = excluded.open,
         high = excluded.high,
         low = excluded.low,
         close = excluded.close,
         volume_usd = excluded.volume_usd
       WHERE token_ohlcv.open IS NOT excluded.open
          OR token_ohlcv.high IS NOT excluded.high
          OR token_ohlcv.low IS NOT excluded.low
          OR token_ohlcv.close IS NOT excluded.close
          OR token_ohlcv.volume_usd IS NOT excluded.volume_usd`
    );
    const chunkSize = 50;
    for (let i = 0; i < candles.length; i += chunkSize) {
      const slice = candles.slice(i, i + chunkSize);
      await this.db.batch(
        slice.map((c) => stmt.bind(symbol, c.timestampSec, c.open, c.high, c.low, c.close, c.volumeUsd))
      );
    }
  }

  async getTokenOhlcv(symbol: string, sinceSec = 0): Promise<OhlcvCandle[]> {
    const res = await this.db
      .prepare(
        `SELECT ts, open, high, low, close, volume_usd FROM token_ohlcv
         WHERE symbol = ?1 AND ts >= ?2 ORDER BY ts ASC`
      )
      .bind(symbol, sinceSec)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => ({
      timestampSec: Number(r.ts),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volumeUsd: Number(r.volume_usd),
    }));
  }

  async getLatestOhlcvTimestamp(symbol: string): Promise<number | null> {
    const row = await this.db
      .prepare(`SELECT MAX(ts) AS max_ts FROM token_ohlcv WHERE symbol = ?1`)
      .bind(symbol)
      .first<{ max_ts: number | null }>();
    return row?.max_ts ?? null;
  }

  async upsertEquityBars(underlying: string, bars: EquityDailyBar[]): Promise<void> {
    if (bars.length === 0) return;
    const stmt = this.db.prepare(
      `INSERT INTO equity_bars (underlying, date_et, ts, open, high, low, close, volume)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(underlying, date_et) DO UPDATE SET
         ts = excluded.ts,
         open = excluded.open,
         high = excluded.high,
         low = excluded.low,
         close = excluded.close,
         volume = excluded.volume
       WHERE equity_bars.open IS NOT excluded.open
          OR equity_bars.high IS NOT excluded.high
          OR equity_bars.low IS NOT excluded.low
          OR equity_bars.close IS NOT excluded.close
          OR equity_bars.volume IS NOT excluded.volume`
    );
    const chunkSize = 50;
    for (let i = 0; i < bars.length; i += chunkSize) {
      const slice = bars.slice(i, i + chunkSize);
      await this.db.batch(
        slice.map((b) =>
          stmt.bind(underlying, b.dateEt, b.timestampSec, b.open, b.high, b.low, b.close, b.volume)
        )
      );
    }
  }

  async getEquityBars(underlying: string): Promise<EquityDailyBar[]> {
    const res = await this.db
      .prepare(
        `SELECT underlying, date_et, ts, open, high, low, close, volume
         FROM equity_bars WHERE underlying = ?1 ORDER BY date_et ASC`
      )
      .bind(underlying)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => ({
      symbol: String(r.underlying),
      dateEt: String(r.date_et),
      timestampSec: Number(r.ts),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: Number(r.volume),
    }));
  }

  async upsertWeekendGaps(rows: WeekendGapObservation[]): Promise<void> {
    if (rows.length === 0) return;
    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT INTO weekend_gaps (
         checkpoint, checkpoint_utc_ms,
         symbol, window_id, underlying, issuer, close_date_et, open_date_et,
         close_utc_ms, open_utc_ms, duration_hours, is_early_close, is_extended_holiday, holiday_note,
         stock_close, stock_open, token_fri_close, friday_premium_pct, pre_open_vwap,
         pre_open_vwap_hours, pre_open_volume_usd, last_trade_price, raw_token_gap_pct,
         implied_open_price, implied_gap_pct, last_trade_implied_gap_pct, actual_gap_pct,
         abs_error_pct, zero_baseline_abs_error_pct, beats_zero_baseline, direction_hit,
         weekend_volume_usd, weekend_candle_count, pool_liquidity_usd, low_liquidity_warning,
         data_status, updated_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?32, ?33, ?34, ?35, ?36, ?37)
       ON CONFLICT(symbol, window_id, checkpoint) DO UPDATE SET
         checkpoint_utc_ms = excluded.checkpoint_utc_ms,
         stock_close = excluded.stock_close,
         stock_open = excluded.stock_open,
         token_fri_close = excluded.token_fri_close,
         friday_premium_pct = excluded.friday_premium_pct,
         pre_open_vwap = excluded.pre_open_vwap,
         pre_open_vwap_hours = excluded.pre_open_vwap_hours,
         pre_open_volume_usd = excluded.pre_open_volume_usd,
         last_trade_price = excluded.last_trade_price,
         raw_token_gap_pct = excluded.raw_token_gap_pct,
         implied_open_price = excluded.implied_open_price,
         implied_gap_pct = excluded.implied_gap_pct,
         last_trade_implied_gap_pct = excluded.last_trade_implied_gap_pct,
         actual_gap_pct = excluded.actual_gap_pct,
         abs_error_pct = excluded.abs_error_pct,
         zero_baseline_abs_error_pct = excluded.zero_baseline_abs_error_pct,
         beats_zero_baseline = excluded.beats_zero_baseline,
         direction_hit = excluded.direction_hit,
         weekend_volume_usd = excluded.weekend_volume_usd,
         weekend_candle_count = excluded.weekend_candle_count,
         pool_liquidity_usd = excluded.pool_liquidity_usd,
         low_liquidity_warning = excluded.low_liquidity_warning,
         data_status = excluded.data_status,
         updated_at = excluded.updated_at
       WHERE weekend_gaps.data_status IS NOT excluded.data_status
          OR weekend_gaps.stock_close IS NOT excluded.stock_close
          OR weekend_gaps.stock_open IS NOT excluded.stock_open
          OR weekend_gaps.token_fri_close IS NOT excluded.token_fri_close
          OR weekend_gaps.pre_open_vwap IS NOT excluded.pre_open_vwap
          OR weekend_gaps.pre_open_volume_usd IS NOT excluded.pre_open_volume_usd
          OR weekend_gaps.last_trade_price IS NOT excluded.last_trade_price
          OR weekend_gaps.weekend_volume_usd IS NOT excluded.weekend_volume_usd
          OR weekend_gaps.weekend_candle_count IS NOT excluded.weekend_candle_count`
    );
    const chunkSize = 25;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const slice = rows.slice(i, i + chunkSize);
      await this.db.batch(
        slice.map((r) =>
          stmt.bind(
            r.checkpoint,
            r.checkpointUtcMs,
            r.symbol,
            r.windowId,
            r.underlying,
            r.issuer,
            r.closeDateEt,
            r.openDateEt,
            r.closeUtcMs,
            r.openUtcMs,
            r.durationHours,
            r.isEarlyClose ? 1 : 0,
            r.isExtendedHoliday ? 1 : 0,
            r.holidayNote,
            r.stockClosePrice,
            r.stockOpenPrice,
            r.tokenFriClosePrice,
            r.fridayPremiumPct,
            r.preOpenVwap,
            r.preOpenVwapHours,
            r.preOpenVolumeUsd,
            r.lastTradePrice,
            r.rawTokenGapPct,
            r.impliedOpenPrice,
            r.impliedGapPct,
            r.lastTradeImpliedGapPct,
            r.actualGapPct,
            r.absErrorPct,
            r.zeroBaselineAbsErrorPct,
            r.beatsZeroBaseline ? 1 : 0,
            r.directionHit ? 1 : 0,
            r.weekendVolumeUsd,
            r.weekendCandleCount,
            r.poolLiquidityUsd,
            r.lowLiquidityWarning ? 1 : 0,
            r.dataStatus,
            nowIso
          )
        )
      );
    }
  }

  async listWeekendGaps(filter?: {
    symbol?: string;
    underlying?: string;
    status?: "complete" | "missing_token_data";
    checkpoint?: CheckpointId;
  }): Promise<WeekendGapObservation[]> {
    const clauses: string[] = [];
    const binds: unknown[] = [];
    if (filter?.symbol) {
      binds.push(filter.symbol);
      clauses.push(`symbol = ?${binds.length}`);
    }
    if (filter?.underlying) {
      binds.push(filter.underlying);
      clauses.push(`underlying = ?${binds.length}`);
    }
    if (filter?.status) {
      binds.push(filter.status);
      clauses.push(`data_status = ?${binds.length}`);
    }
    if (filter?.checkpoint) {
      binds.push(filter.checkpoint);
      clauses.push(`checkpoint = ?${binds.length}`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const stmt = this.db.prepare(
      `SELECT * FROM weekend_gaps ${whereSql} ORDER BY close_date_et DESC`
    );
    const res = await (binds.length > 0 ? stmt.bind(...binds) : stmt).all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => ({
      checkpoint: (r.checkpoint as CheckpointId) ?? "mon_pre_open",
      checkpointUtcMs: Number(r.checkpoint_utc_ms ?? 0),
      symbol: String(r.symbol),
      windowId: String(r.window_id),
      underlying: String(r.underlying),
      issuer: String(r.issuer),
      closeDateEt: String(r.close_date_et),
      openDateEt: String(r.open_date_et),
      closeUtcMs: Number(r.close_utc_ms),
      openUtcMs: Number(r.open_utc_ms),
      durationHours: Number(r.duration_hours),
      isEarlyClose: Boolean(r.is_early_close),
      isExtendedHoliday: Boolean(r.is_extended_holiday),
      holidayNote: r.holiday_note == null ? null : String(r.holiday_note),
      stockClosePrice: Number(r.stock_close),
      stockOpenPrice: Number(r.stock_open),
      tokenFriClosePrice: Number(r.token_fri_close),
      fridayPremiumPct: Number(r.friday_premium_pct),
      preOpenVwap: Number(r.pre_open_vwap),
      preOpenVwapHours: Number(r.pre_open_vwap_hours),
      preOpenVolumeUsd: Number(r.pre_open_volume_usd),
      lastTradePrice: Number(r.last_trade_price),
      rawTokenGapPct: Number(r.raw_token_gap_pct),
      impliedOpenPrice: Number(r.implied_open_price),
      impliedGapPct: Number(r.implied_gap_pct),
      lastTradeImpliedGapPct: Number(r.last_trade_implied_gap_pct),
      actualGapPct: Number(r.actual_gap_pct),
      absErrorPct: Number(r.abs_error_pct),
      zeroBaselineAbsErrorPct: Number(r.zero_baseline_abs_error_pct),
      beatsZeroBaseline: Boolean(r.beats_zero_baseline),
      directionHit: Boolean(r.direction_hit),
      weekendVolumeUsd: Number(r.weekend_volume_usd),
      weekendCandleCount: Number(r.weekend_candle_count),
      poolLiquidityUsd: r.pool_liquidity_usd == null ? null : Number(r.pool_liquidity_usd),
      lowLiquidityWarning: Boolean(r.low_liquidity_warning),
      dataStatus: r.data_status as "complete" | "missing_token_data" | "implausible_basis",
    }));
  }

  async upsertMondayNote(note: StoredMondayNote): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO monday_notes (window_id, close_date_et, open_date_et, title, markdown_body, x_thread, metrics_json, llm_grounded, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(window_id) DO UPDATE SET
           title = excluded.title,
           markdown_body = excluded.markdown_body,
           x_thread = excluded.x_thread,
           metrics_json = excluded.metrics_json,
           llm_grounded = excluded.llm_grounded,
           created_at = excluded.created_at
         WHERE monday_notes.metrics_json IS NOT excluded.metrics_json
            OR monday_notes.markdown_body IS NOT excluded.markdown_body`
      )
      .bind(
        note.windowId,
        note.closeDateEt,
        note.openDateEt,
        note.title,
        note.markdownBody,
        JSON.stringify(note.xThread),
        note.metricsJson,
        note.llmGrounded ? 1 : 0,
        note.createdAt
      )
      .run();
  }

  async getMondayNote(windowId: string): Promise<StoredMondayNote | null> {
    const r = await this.db
      .prepare(`SELECT * FROM monday_notes WHERE window_id = ?1`)
      .bind(windowId)
      .first<Record<string, unknown>>();
    if (!r) return null;
    return {
      windowId: String(r.window_id),
      closeDateEt: String(r.close_date_et),
      openDateEt: String(r.open_date_et),
      title: String(r.title),
      markdownBody: String(r.markdown_body),
      xThread: JSON.parse(String(r.x_thread)) as string[],
      metricsJson: String(r.metrics_json),
      llmGrounded: Boolean(r.llm_grounded),
      createdAt: String(r.created_at),
    };
  }

  async listMondayNotes(): Promise<StoredMondayNote[]> {
    const res = await this.db
      .prepare(`SELECT * FROM monday_notes ORDER BY open_date_et DESC`)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => ({
      windowId: String(r.window_id),
      closeDateEt: String(r.close_date_et),
      openDateEt: String(r.open_date_et),
      title: String(r.title),
      markdownBody: String(r.markdown_body),
      xThread: JSON.parse(String(r.x_thread)) as string[],
      metricsJson: String(r.metrics_json),
      llmGrounded: Boolean(r.llm_grounded),
      createdAt: String(r.created_at),
    }));
  }

  async recordSyncRun(run: SyncRunRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO sync_runs (id, mode, started_at, finished_at, tokens_synced, gaps_computed, errors_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
      )
      .bind(
        run.id,
        run.mode,
        run.startedAt,
        run.finishedAt,
        run.tokensSynced,
        run.gapsComputed,
        JSON.stringify(run.errors)
      )
      .run();
  }

  async listSyncRuns(limit = 10): Promise<SyncRunRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM sync_runs ORDER BY finished_at DESC LIMIT ?1`)
      .bind(limit)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => ({
      id: String(r.id),
      mode: String(r.mode),
      startedAt: String(r.started_at),
      finishedAt: String(r.finished_at),
      tokensSynced: Number(r.tokens_synced),
      gapsComputed: Number(r.gaps_computed),
      errors: JSON.parse(String(r.errors_json)) as string[],
    }));
  }
}

const fallbackMemoryStore = new MemoryTapeStore();

export function createTapeStore(db?: D1Database): TapeStore {
  return db ? new D1TapeStore(db) : fallbackMemoryStore;
}

export function buildInitialTokenRecord(spec: StockTokenSpec): StoredTokenRecord {
  return {
    symbol: spec.symbol,
    underlying: spec.underlying,
    issuer: spec.issuer,
    tier: spec.tier,
    mint: spec.mint,
    poolAddress: spec.poolAddress,
    dexId: spec.dexId,
    liquidityUsd: spec.observedLiquidityUsd,
    lastPriceUsd: null,
    volume24hUsd: null,
    updatedAt: new Date().toISOString(),
  };
}
