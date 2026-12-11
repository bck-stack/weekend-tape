/**
 * Gives every outbound request a deadline. Without one, a single upstream socket that never
 * answers (CoinGecko, Yahoo, the Solana RPC or Turso) holds the whole refresh until Vercel kills
 * the function at 60 s: that happened on 10 Dec 21:15 UTC and 11 Dec 19:45 UTC, with no error
 * and no record of which host stalled. With a deadline the stalled request fails, the client's
 * own retry runs, and the host is reported.
 */
export const OUTBOUND_DEADLINE_MS = 20_000;

type Report = (message: string, host: string) => void;

function hostOf(input: RequestInfo | URL): string {
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return new URL(raw).host;
  } catch {
    return "unknown";
  }
}

export function withDeadline(
  baseFetch: typeof fetch,
  report: Report,
  deadlineMs = OUTBOUND_DEADLINE_MS
): typeof fetch {
  return async (input, init) => {
    const deadline = AbortSignal.timeout(deadlineMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
    try {
      return await baseFetch(input, { ...init, signal });
    } catch (caught) {
      if (deadline.aborted && !init?.signal?.aborted) {
        const host = hostOf(input);
        report(`Outbound request to ${host} gave no answer within ${deadlineMs / 1000} s`, host);
      }
      throw caught;
    }
  };
}
