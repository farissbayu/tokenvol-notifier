import { config } from "./config";
import { log } from "./logger";
import { escapeHtml } from "./telegram";
import type { MeteoraPool, GmgnTokenInfo, TokenEnrichment, TopHoldersResult } from "./types";

// cooldown per mint: Map<mint, lastAlertTimestamp>
const cooldownMap = new Map<string, number>();

function fmt(n: number, decimals = 2): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function fmtUsd(n: number): string {
  if (n >= 1_000_000) return `$${fmt(n / 1_000_000)}M`;
  if (n >= 1_000) return `$${fmt(n / 1_000)}K`;
  return `$${fmt(n)}`;
}

function fmtAge(createdAtSeconds: number): string {
  const diffMs = Date.now() - createdAtSeconds * 1000;
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ${diffMin % 60}m`;
  return `${Math.floor(diffHr / 24)}d ${diffHr % 24}h`;
}

function fmtUsdSimple(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(2)}K`;
  return `$${n.toFixed(2)}`;
}

type AlertCheck = { pass: true } | { pass: false; reason: string };

/**
 * Cek apakah token lolos kriteria alert (threshold volume + cooldown).
 * Read-only — tidak mengubah cooldown. Mengembalikan alasan jika gagal.
 */
export function passesAlertCriteria(pool: MeteoraPool, gmgn: GmgnTokenInfo): AlertCheck {
  const mint = pool.token_x.address;
  const vol5m = gmgn.price?.volume_5m ?? 0;

  if (vol5m < config.alert.volume5mThreshold) {
    return {
      pass: false,
      reason: `volume_5m ${fmtUsdSimple(vol5m)} < threshold ${fmtUsdSimple(config.alert.volume5mThreshold)}`,
    };
  }

  const lastAlert = cooldownMap.get(mint) ?? 0;
  const remaining = config.alert.cooldownMs - (Date.now() - lastAlert);
  if (remaining > 0) {
    const sisaMenit = Math.ceil(remaining / 60_000);
    return {
      pass: false,
      reason: `cooldown aktif (${sisaMenit}m lagi)`,
    };
  }

  return { pass: true };
}

/**
 * Cetak alert ke terminal, set cooldown, dan return HTML untuk Telegram.
 * Dipanggil hanya setelah passesAlertCriteria() = true dan enrichment selesai.
 */
export function emitAlert(
  pool: MeteoraPool,
  gmgn: GmgnTokenInfo,
  enrichment: TokenEnrichment | null,
  topHolders: TopHoldersResult | null
): string {
  const mint = pool.token_x.address;
  const vol5m = gmgn.price?.volume_5m ?? 0;

  // Set cooldown
  cooldownMap.set(mint, Date.now());

  const symbol = pool.token_x.symbol || gmgn.symbol || mint.slice(0, 8);
  const age = gmgn.creation_timestamp ? fmtAge(gmgn.creation_timestamp) : "?";
  const priceChange = pool.pool_price_change_pct;
  const changeStr = priceChange >= 0 ? `+${fmt(priceChange)}%` : `${fmt(priceChange)}%`;

  // Enrichment TVL/MCap
  const tvlLine = enrichment ? `${fmtUsd(enrichment.totalTvl)} (${enrichment.poolCount} pool)` : "?";
  const tvlMcapLine = enrichment ? `${fmt(enrichment.tvlMcapRatio * 100)}%` : "?";

  // Top holders — deteksi Meteora DLMM
  let meteoraDlmmLine: string;
  if (topHolders === null) {
    meteoraDlmmLine = "? (gagal fetch)";
  } else if (topHolders.hasMeteoraDlmm) {
    meteoraDlmmLine = `YES (${topHolders.meteoraRanks.map((r) => `#${r}`).join(", ")})`;
  } else {
    meteoraDlmmLine = "NO (tidak di top 20)";
  }

  // ─── Terminal output ──────────────────────────────────────────────────────
  const lines = [
    `ALERT: ${symbol}  |  vol_5m: ${fmtUsd(vol5m)}`,
    ``,
    `  Mint      : ${mint}`,
    `  Age       : ${age}`,
    `  Price chg : ${changeStr} (5m pool)`,
    `  Buys/Sells: ${gmgn.price?.buys_5m ?? "?"} / ${gmgn.price?.sells_5m ?? "?"} (5m)`,
    `  Buy vol   : ${fmtUsd(gmgn.price?.buy_volume_5m ?? 0)}  |  Sell vol: ${fmtUsd(gmgn.price?.sell_volume_5m ?? 0)}`,
    `  Market cap: ${fmtUsd(pool.token_x.market_cap)}`,
    `  Holders   : ${(gmgn.holder_count ?? pool.token_x.holders).toLocaleString()}`,
    `  Liquidity : ${fmtUsd(gmgn.liquidity ?? 0)}`,
    `  TVL pool  : ${fmtUsd(pool.tvl)}  |  Active TVL: ${fmtUsd(pool.active_tvl)}`,
    `  Total TVL : ${tvlLine}`,
    `  TVL/MCap  : ${tvlMcapLine}`,
    `  DLMM top20: ${meteoraDlmmLine}`,
    `  Top10 hold: ${fmt((gmgn.stat?.top_10_holder_rate ?? 0) * 100)}%`,
    `  Bot/degen : ${fmt((gmgn.stat?.bot_degen_rate ?? 0) * 100)}%`,
    ``,
    `  GMGN  : https://gmgn.ai/sol/token/${mint}`,
    `  Solscan: https://solscan.io/token/${mint}`,
  ];
  log.alert(lines);

  // ─── HTML untuk Telegram ──────────────────────────────────────────────────
  const sym = escapeHtml(symbol);
  const html = [
    `🚨 <b>${sym}</b> — vol_5m <b>${fmtUsd(vol5m)}</b>`,
    ``,
    `<b>Mint:</b> <code>${mint}</code>`,
    `<b>Age:</b> ${age} | <b>Price 5m:</b> ${escapeHtml(changeStr)}`,
    `<b>Buys/Sells:</b> ${gmgn.price?.buys_5m ?? "?"}/${gmgn.price?.sells_5m ?? "?"} | Buy ${fmtUsd(gmgn.price?.buy_volume_5m ?? 0)} · Sell ${fmtUsd(gmgn.price?.sell_volume_5m ?? 0)}`,
    `<b>MCap:</b> ${fmtUsd(pool.token_x.market_cap)} | <b>Holders:</b> ${(gmgn.holder_count ?? pool.token_x.holders).toLocaleString()}`,
    `<b>Liquidity:</b> ${fmtUsd(gmgn.liquidity ?? 0)}`,
    `<b>Total TVL:</b> ${tvlLine} | <b>TVL/MCap:</b> ${tvlMcapLine}`,
    `<b>DLMM top20:</b> ${meteoraDlmmLine}`,
    `<b>Top10 hold:</b> ${fmt((gmgn.stat?.top_10_holder_rate ?? 0) * 100)}% | <b>Bot/degen:</b> ${fmt((gmgn.stat?.bot_degen_rate ?? 0) * 100)}%`,
    ``,
    `<a href="https://gmgn.ai/sol/token/${mint}">GMGN</a> · <a href="https://solscan.io/token/${mint}">Solscan</a>`,
  ].join("\n");

  return html;
}
