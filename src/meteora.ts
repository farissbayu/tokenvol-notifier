import { config } from "./config";
import { log } from "./logger";
import type { MeteoraPool, MeteoraResponse } from "./types";

export async function fetchPools(): Promise<MeteoraPool[]> {
  const m = config.meteora;

  // Bangun filter dinamis — semua field nullable, hanya ditambahkan jika ada nilai
  const dynamicFilters: string[] = [...m.filters];

  if (m.minMarketCap !== null)         dynamicFilters.push(`base_token_market_cap>=${m.minMarketCap}`);
  if (m.maxMarketCap !== null)         dynamicFilters.push(`base_token_market_cap<=${m.maxMarketCap}`);
  if (m.minHolders !== null)           dynamicFilters.push(`base_token_holders>=${m.minHolders}`);
  if (m.maxHolders !== null)           dynamicFilters.push(`base_token_holders<=${m.maxHolders}`);
  if (m.minVolume !== null)            dynamicFilters.push(`volume>=${m.minVolume}`);
  if (m.maxVolume !== null)            dynamicFilters.push(`volume<=${m.maxVolume}`);
  if (m.minTvl !== null)               dynamicFilters.push(`tvl>=${m.minTvl}`);
  if (m.maxTvl !== null)               dynamicFilters.push(`tvl<=${m.maxTvl}`);
  if (m.minBinStep !== null)           dynamicFilters.push(`dlmm_bin_step>=${m.minBinStep}`);
  if (m.maxBinStep !== null)           dynamicFilters.push(`dlmm_bin_step<=${m.maxBinStep}`);
  if (m.minFeeActiveTvlRatio !== null) dynamicFilters.push(`fee_active_tvl_ratio>=${m.minFeeActiveTvlRatio}`);
  if (m.maxFeeActiveTvlRatio !== null) dynamicFilters.push(`fee_active_tvl_ratio<=${m.maxFeeActiveTvlRatio}`);
  if (m.minBaseOrganicScore !== null)  dynamicFilters.push(`base_token_organic_score>=${m.minBaseOrganicScore}`);
  if (m.maxBaseOrganicScore !== null)  dynamicFilters.push(`base_token_organic_score<=${m.maxBaseOrganicScore}`);
  if (m.minQuoteOrganicScore !== null) dynamicFilters.push(`quote_token_organic_score>=${m.minQuoteOrganicScore}`);
  if (m.maxQuoteOrganicScore !== null) dynamicFilters.push(`quote_token_organic_score<=${m.maxQuoteOrganicScore}`);

  const filterStr = encodeURIComponent(dynamicFilters.join("&&"));
  const url = `${m.baseUrl}?page_size=${m.pageSize}&timeframe=${m.timeframe}&category=${m.category}&filter_by=${filterStr}`;

  log.info(`[meteora] Fetching pools (timeframe=${m.timeframe}, page_size=${m.pageSize})...`);

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    log.error("[meteora] Network error saat fetch pools", err);
    return [];
  }

  if (!res.ok) {
    log.error(`[meteora] HTTP ${res.status} dari discovery API`);
    return [];
  }

  let json: MeteoraResponse;
  try {
    json = (await res.json()) as MeteoraResponse;
  } catch (err) {
    log.error("[meteora] Gagal parse JSON response", err);
    return [];
  }

  const pools = json?.data;
  if (!Array.isArray(pools)) {
    log.warn("[meteora] Response tidak mengandung field data array");
    return [];
  }

  log.success(`[meteora] Ditemukan ${pools.length} pool`);
  return pools;
}
