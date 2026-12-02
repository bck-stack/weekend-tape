// Official NYSE Holidays & Early Closes source:
// https://www.nyse.com/markets/hours-calendars

export const NYSE_CALENDAR_SOURCE_URL = "https://www.nyse.com/markets/hours-calendars";

export const NYSE_HOLIDAYS: Readonly<Record<string, string>> = {
  // 2025
  "2025-01-01": "New Year's Day",
  "2025-01-09": "National Day of Mourning (President Jimmy Carter)",
  "2025-01-20": "Martin Luther King, Jr. Day",
  "2025-02-17": "Washington's Birthday",
  "2025-04-18": "Good Friday",
  "2025-05-26": "Memorial Day",
  "2025-06-19": "Juneteenth National Independence Day",
  "2025-07-04": "Independence Day",
  "2025-09-01": "Labor Day",
  "2025-11-27": "Thanksgiving Day",
  "2025-12-25": "Christmas Day",
  // 2026
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King, Jr. Day",
  "2026-02-16": "Washington's Birthday",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth National Independence Day",
  "2026-07-03": "Independence Day (Observed)",
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving Day",
  "2026-12-25": "Christmas Day",
};

export const NYSE_EARLY_CLOSES: Readonly<Record<string, string>> = {
  // 2025 (13:00 ET close)
  "2025-07-03": "Day before Independence Day (13:00 ET)",
  "2025-11-28": "Day after Thanksgiving (13:00 ET)",
  "2025-12-24": "Christmas Eve (13:00 ET)",
  // 2026 (13:00 ET close)
  "2026-11-27": "Day after Thanksgiving (13:00 ET)",
  "2026-12-24": "Christmas Eve (13:00 ET)",
};

export interface WeekendWindow {
  id: string;
  closeDateEt: string;
  openDateEt: string;
  closeUtcMs: number;
  openUtcMs: number;
  durationHours: number;
  isEarlyClose: boolean;
  isExtendedHoliday: boolean;
  holidayNote: string | null;
}

const etWallFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function getEtWallParts(utcMs: number): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = etWallFormatter.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = Number(part.value);
    }
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

export function formatUtcMsToEtDate(utcMs: number): string {
  const p = getEtWallParts(utcMs);
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function etDateTimeToUtcMs(dateStr: string, hour: number, minute = 0): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  const desiredWallMs = Date.UTC(y, m - 1, d, hour, minute, 0);
  // Start with standard ET offset estimate (-5h) and refine twice against IANA tzdb
  let guessUtcMs = desiredWallMs + 5 * 3600 * 1000;
  for (let i = 0; i < 2; i += 1) {
    const obs = getEtWallParts(guessUtcMs);
    const obsWallMs = Date.UTC(obs.year, obs.month - 1, obs.day, obs.hour, obs.minute, obs.second);
    guessUtcMs += desiredWallMs - obsWallMs;
  }
  return guessUtcMs;
}

export function addCalendarDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export function diffCalendarDays(startDateStr: string, endDateStr: string): number {
  const [y1, m1, d1] = startDateStr.split("-").map(Number);
  const [y2, m2, d2] = endDateStr.split("-").map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

export function getDayOfWeekUtc(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

export function isTradingDay(dateStr: string): boolean {
  const dow = getDayOfWeekUtc(dateStr);
  if (dow === 0 || dow === 6) return false;
  return !(dateStr in NYSE_HOLIDAYS);
}

export function isEarlyCloseDay(dateStr: string): boolean {
  return isTradingDay(dateStr) && dateStr in NYSE_EARLY_CLOSES;
}

export function marketOpenUtcMs(dateStr: string): number {
  if (!isTradingDay(dateStr)) {
    throw new Error(`${dateStr} is not an NYSE trading day`);
  }
  return etDateTimeToUtcMs(dateStr, 9, 30);
}

export function marketCloseUtcMs(dateStr: string): number {
  if (!isTradingDay(dateStr)) {
    throw new Error(`${dateStr} is not an NYSE trading day`);
  }
  const closeHour = isEarlyCloseDay(dateStr) ? 13 : 16;
  return etDateTimeToUtcMs(dateStr, closeHour, 0);
}

export function listTradingDays(startDateStr: string, endDateStr: string): string[] {
  const out: string[] = [];
  let cur = startDateStr;
  while (cur <= endDateStr) {
    if (isTradingDay(cur)) {
      out.push(cur);
    }
    cur = addCalendarDays(cur, 1);
  }
  return out;
}

export function buildWeekendWindows(startDateStr: string, endDateStr: string): WeekendWindow[] {
  const days = listTradingDays(startDateStr, endDateStr);
  const windows: WeekendWindow[] = [];

  for (let i = 0; i < days.length - 1; i += 1) {
    const prev = days[i];
    const next = days[i + 1];
    const gapDays = diffCalendarDays(prev, next);
    if (gapDays < 3) continue;

    const closeUtcMs = marketCloseUtcMs(prev);
    const openUtcMs = marketOpenUtcMs(next);
    const durationHours = Number(((openUtcMs - closeUtcMs) / 3_600_000).toFixed(2));
    const earlyNote = NYSE_EARLY_CLOSES[prev] ?? null;

    const holidayReasons: string[] = [];
    let check = addCalendarDays(prev, 1);
    while (check < next) {
      if (check in NYSE_HOLIDAYS) {
        holidayReasons.push(`${check}: ${NYSE_HOLIDAYS[check]}`);
      }
      check = addCalendarDays(check, 1);
    }
    const isEarlyClose = earlyNote !== null;
    const isExtendedHoliday = holidayReasons.length > 0;
    const holidayNoteParts = [earlyNote, ...holidayReasons].filter(Boolean);

    windows.push({
      id: `${prev}_to_${next}`,
      closeDateEt: prev,
      openDateEt: next,
      closeUtcMs,
      openUtcMs,
      durationHours,
      isEarlyClose,
      isExtendedHoliday,
      holidayNote: holidayNoteParts.length > 0 ? holidayNoteParts.join("; ") : null,
    });
  }

  return windows;
}

/**
 * Builds weekday overnight market-closure windows between adjacent NYSE trading days
 * (gapDays < 3, e.g. Mon->Tue, Tue->Wed, Wed->Thu, Thu->Fri).
 */
export function buildOvernightWindows(startDateStr: string, endDateStr: string): WeekendWindow[] {
  const days = listTradingDays(startDateStr, endDateStr);
  const windows: WeekendWindow[] = [];

  for (let i = 0; i < days.length - 1; i += 1) {
    const prev = days[i];
    const next = days[i + 1];
    const gapDays = diffCalendarDays(prev, next);
    if (gapDays >= 3) continue;

    const closeUtcMs = marketCloseUtcMs(prev);
    const openUtcMs = marketOpenUtcMs(next);
    const durationHours = Number(((openUtcMs - closeUtcMs) / 3_600_000).toFixed(2));
    const earlyNote = NYSE_EARLY_CLOSES[prev] ?? null;

    windows.push({
      id: `${prev}_overnight_${next}`,
      closeDateEt: prev,
      openDateEt: next,
      closeUtcMs,
      openUtcMs,
      durationHours,
      isEarlyClose: earlyNote !== null,
      isExtendedHoliday: gapDays === 2,
      holidayNote: earlyNote,
    });
  }

  return windows;
}

export function getActiveOrUpcomingWeekendWindow(nowMs = Date.now()): {
  status: "open_market" | "weekend_live";
  currentWindow: WeekendWindow;
} {
  const todayEt = formatUtcMsToEtDate(nowMs);
  const start = addCalendarDays(todayEt, -14);
  const end = addCalendarDays(todayEt, 14);
  const windows = buildWeekendWindows(start, end);

  const live = windows.find((w) => nowMs >= w.closeUtcMs && nowMs < w.openUtcMs);
  if (live) {
    return { status: "weekend_live", currentWindow: live };
  }

  const upcoming = windows.find((w) => w.closeUtcMs > nowMs) ?? windows[windows.length - 1];
  return { status: "open_market", currentWindow: upcoming };
}
