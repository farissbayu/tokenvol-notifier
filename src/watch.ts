import { fetchTokenInfo } from "./gmgn";
import { log } from "./logger";
import type { WatchEntry } from "./types";

// Volume harus turun ke ≤ 6.25% dari baseline untuk trigger notif
const WATCH_STOP_RATIO = 0.0625;

// State in-memory: Map<mint, WatchEntry>
const watchMap = new Map<string, WatchEntry>();

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtUsd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(2)}K`;
  return `$${n.toFixed(2)}`;
}

function fmtDuration(ms: number): string {
  const totalMin = Math.floor(ms / 60_000);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h < 24) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh > 0 ? `${d}d ${rh}h` : `${d}d`;
}

function pct(current: number, start: number): string {
  if (start === 0) return "?%";
  return `${((current / start) * 100).toFixed(1)}%`;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface AddWatchResult {
  ok: boolean;
  message: string;
  entry?: WatchEntry;
}

/**
 * Tambahkan token ke watch list.
 * Fetch baseline dari GMGN saat ini (fresh).
 */
export async function addWatch(mint: string): Promise<AddWatchResult> {
  if (watchMap.has(mint)) {
    const e = watchMap.get(mint)!;
    return {
      ok: false,
      message: `${e.symbol || mint.slice(0, 8)} sudah di-watch sejak ${fmtDuration(Date.now() - e.startTime)} lalu.`,
    };
  }

  const gmgn = await fetchTokenInfo(mint);
  if (!gmgn) {
    return { ok: false, message: "Gagal ambil data GMGN untuk address ini. Cek apakah address valid." };
  }

  const vol5m = gmgn.price.volume_5m;
  if (vol5m <= 0) {
    return { ok: false, message: `${gmgn.symbol || mint.slice(0, 8)} volume_5m = 0. Tidak ada yang dipantau.` };
  }

  const entry: WatchEntry = {
    mint,
    symbol: gmgn.symbol || mint.slice(0, 8),
    startVolume5m: vol5m,
    startMarketCap: gmgn.marketCap,
    startPrice: gmgn.price.price_5m,
    startTime: Date.now(),
    lastVolume5m: vol5m,
    lastMarketCap: gmgn.marketCap,
  };

  watchMap.set(mint, entry);
  log.success(`[watch] Mulai memantau ${entry.symbol} — baseline vol_5m ${fmtUsd(vol5m)}, stop threshold ${fmtUsd(vol5m * WATCH_STOP_RATIO)}`);

  return { ok: true, message: "", entry };
}

/**
 * Hentikan watch untuk token tertentu.
 */
export function removeWatch(mint: string): { ok: boolean; symbol: string } {
  const entry = watchMap.get(mint);
  if (!entry) return { ok: false, symbol: mint.slice(0, 8) };
  watchMap.delete(mint);
  return { ok: true, symbol: entry.symbol };
}

/**
 * Hentikan semua watch sekaligus.
 */
export function removeAllWatches(): number {
  const count = watchMap.size;
  watchMap.clear();
  return count;
}

/**
 * Daftar semua watch aktif.
 */
export function listWatches(): WatchEntry[] {
  return Array.from(watchMap.values());
}

/**
 * Cek semua token yang sedang di-watch.
 * Dipanggil tiap siklus dari index.ts.
 * Return array HTML string (satu per token yang mencapai threshold).
 */
export async function checkWatches(): Promise<string[]> {
  if (watchMap.size === 0) return [];

  const triggered: string[] = [];

  for (const [mint, entry] of watchMap.entries()) {
    const gmgn = await fetchTokenInfo(mint);
    if (!gmgn) {
      log.warn(`[watch] Gagal fetch ${entry.symbol} (${mint.slice(0, 8)}...) — skip siklus ini`);
      continue;
    }

    const vol5m = gmgn.price.volume_5m;
    const mcap = gmgn.marketCap;

    // Update last values
    entry.lastVolume5m = vol5m;
    entry.lastMarketCap = mcap;

    const threshold = entry.startVolume5m * WATCH_STOP_RATIO;
    log.debug(`[watch] ${entry.symbol} vol_5m ${fmtUsd(vol5m)} / threshold ${fmtUsd(threshold)} (${pct(vol5m, entry.startVolume5m)})`);

    if (vol5m <= threshold) {
      const duration = Date.now() - entry.startTime;
      log.success(`[watch] ${entry.symbol} mencapai threshold — ${fmtUsd(entry.startVolume5m)} → ${fmtUsd(vol5m)}`);

      const html = buildWatchTriggeredHtml(entry, vol5m, mcap, duration);
      triggered.push(html);
      watchMap.delete(mint);
    }
  }

  return triggered;
}

function buildWatchTriggeredHtml(
  entry: WatchEntry,
  finalVol: number,
  finalMcap: number,
  durationMs: number
): string {
  const sym = entry.symbol;
  const volPct = pct(finalVol, entry.startVolume5m);
  const mcapChange = finalMcap > 0 && entry.startMarketCap > 0
    ? ((finalMcap - entry.startMarketCap) / entry.startMarketCap * 100).toFixed(1)
    : null;
  const mcapChangeStr = mcapChange !== null
    ? ` (${Number(mcapChange) >= 0 ? "+" : ""}${mcapChange}%)`
    : "";

  return [
    `📉 <b>Watch selesai: ${sym}</b>`,
    ``,
    `<b>Mint:</b> <code>${entry.mint}</code>`,
    ``,
    `<b>Volume 5m:</b> ${fmtUsd(entry.startVolume5m)} → <b>${fmtUsd(finalVol)}</b> (${volPct} dari awal)`,
    `<b>Market Cap:</b> ${fmtUsd(entry.startMarketCap)} → <b>${fmtUsd(finalMcap)}</b>${mcapChangeStr}`,
    `<b>Durasi watch:</b> ${fmtDuration(durationMs)}`,
    ``,
    `<a href="https://gmgn.ai/sol/token/${entry.mint}">GMGN</a> · <a href="https://solscan.io/token/${entry.mint}">Solscan</a>`,
  ].join("\n");
}
