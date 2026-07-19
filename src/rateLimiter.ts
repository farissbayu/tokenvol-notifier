import { config } from "./config";
import { log } from "./logger";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Waktu terakhir request GMGN selesai
let lastRequestTime = 0;

/**
 * Jalankan fn() dengan:
 * - jeda minimum antara request (2500ms)
 * - retry otomatis pada 429 atau "temporarily banned"
 */
export async function rateLimitedRequest<T>(
  fn: () => Promise<Response>,
  parseJson: (res: Response) => Promise<T>,
  label: string
): Promise<T | null> {
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // Enforce jeda minimum sejak request terakhir
    const now = Date.now();
    const elapsed = now - lastRequestTime;
    const delay = config.gmgn.requestDelayMs - elapsed;
    if (delay > 0) {
      log.debug(`[rateLimiter] "${label}" tunggu jeda ${delay}ms (elapsed: ${elapsed}ms)`);
      await sleep(delay);
    } else {
      log.debug(`[rateLimiter] "${label}" tidak perlu jeda (elapsed: ${elapsed}ms)`);
    }

    lastRequestTime = Date.now();

    let res: Response;
    const tReq = Date.now();
    try {
      log.debug(`[rateLimiter] "${label}" kirim request...`);
      res = await fn();
    } catch (err) {
      const ms = Date.now() - tReq;
      log.error(`[rateLimiter] Network error pada "${label}" setelah ${ms}ms`, err);
      const backoff = Math.min(30_000, 3_000 * Math.pow(2, attempt));
      log.warn(`[rateLimiter] Retry ${attempt + 1}/${maxAttempts} setelah ${backoff}ms`);
      await sleep(backoff);
      continue;
    }

    const reqMs = Date.now() - tReq;
    log.debug(`[rateLimiter] "${label}" HTTP ${res.status} dalam ${reqMs}ms`);

    // Handle 429
    if (res.status === 429) {
      const backoff = Math.min(30_000, 3_000 * Math.pow(2, attempt));
      log.warn(`[rateLimiter] 429 pada "${label}" (${reqMs}ms). Backoff ${backoff}ms (attempt ${attempt + 1}/${maxAttempts})`);
      await sleep(backoff);
      continue;
    }

    // Handle non-OK lainnya
    if (!res.ok) {
      log.error(`[rateLimiter] HTTP ${res.status} pada "${label}" (${reqMs}ms)`);
      return null;
    }

    // Parse JSON
    let data: T;
    const tParse = Date.now();
    try {
      data = await parseJson(res);
    } catch (err) {
      log.error(`[rateLimiter] Gagal parse JSON untuk "${label}"`, err);
      return null;
    }
    log.debug(`[rateLimiter] "${label}" parse JSON ${Date.now() - tParse}ms`);

    // Cek "temporarily banned" di body (GMGN kadang return 200 tapi dengan pesan ban)
    const raw = data as Record<string, unknown>;
    const msg = (raw?.msg ?? raw?.message ?? "") as string;
    if (typeof msg === "string" && msg.toLowerCase().includes("temporarily banned")) {
      log.warn(`[rateLimiter] Temporarily banned untuk "${label}". Tunggu 60s...`);
      await sleep(60_000);
      continue;
    }

    return data;
  }

  log.error(`[rateLimiter] Semua ${maxAttempts} attempt gagal untuk "${label}"`);
  return null;
}
