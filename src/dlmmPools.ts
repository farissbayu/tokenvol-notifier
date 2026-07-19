import { log } from "./logger";
import type { DlmmPool, DlmmPoolsResponse, TokenEnrichment } from "./types";

const DLMM_BASE_URL = "https://dlmm.datapi.meteora.ag/pools";
const PAGE_SIZE = 1000;

function getAddress(token: DlmmPool["token_x"]): string {
  return typeof token === "string" ? token : token.address;
}

async function fetchPage(mint: string, page: number): Promise<DlmmPoolsResponse | null> {
  const url = `${DLMM_BASE_URL}?page=${page}&page_size=${PAGE_SIZE}&query=${mint}`;

  const tStart = Date.now();
  log.debug(`[dlmmPools] ${mint.slice(0, 8)}... fetch page ${page}`);

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    log.error(`[dlmmPools] Network error (page=${page})`, err);
    return null;
  }

  log.debug(`[dlmmPools] ${mint.slice(0, 8)}... page ${page} HTTP ${res.status} dalam ${Date.now() - tStart}ms`);

  if (!res.ok) {
    log.error(`[dlmmPools] HTTP ${res.status} untuk mint ${mint} (page=${page})`);
    return null;
  }

  try {
    return (await res.json()) as DlmmPoolsResponse;
  } catch (err) {
    log.error(`[dlmmPools] Gagal parse JSON (page=${page})`, err);
    return null;
  }
}

/**
 * Ambil semua pool DLMM Meteora untuk mint tertentu,
 * jumlahkan TVL seluruh pool, dan kembalikan enrichment data.
 */
export async function fetchTokenTotalTvl(
  mint: string,
  marketCap: number
): Promise<TokenEnrichment | null> {
  const tStart = Date.now();
  log.debug(`[dlmmPools] ${mint.slice(0, 8)}... fetchTokenTotalTvl mulai`);

  const first = await fetchPage(mint, 1);
  if (!first) return null;

  const allPools: DlmmPool[] = [...first.data];

  // Ambil halaman selanjutnya jika ada
  if (first.pages > 1) {
    for (let p = 2; p <= first.pages; p++) {
      const page = await fetchPage(mint, p);
      if (!page) break;
      allPools.push(...page.data);
    }
  }

  // Validasi — hanya pool yang benar-benar mengandung mint ini
  const matched = allPools.filter((pool) => {
    const xa = getAddress(pool.token_x);
    const ya = getAddress(pool.token_y);
    return xa === mint || ya === mint;
  });

  const totalTvl = matched.reduce((sum, pool) => {
    return sum + (typeof pool.tvl === "string" ? parseFloat(pool.tvl) || 0 : pool.tvl || 0);
  }, 0);

  const tvlMcapRatio = marketCap > 0 ? totalTvl / marketCap : 0;
  const totalMs = Date.now() - tStart;

  log.info(
    `[dlmmPools] ${mint.slice(0, 8)}... — ${matched.length} pool, TVL total $${totalTvl.toFixed(2)}, rasio ${(tvlMcapRatio * 100).toFixed(2)}%`
  );
  log.debug(`[dlmmPools] ${mint.slice(0, 8)}... selesai dalam ${totalMs}ms (${first.pages} halaman, ${allPools.length} pool raw, ${matched.length} match)`);

  return {
    totalTvl,
    poolCount: matched.length,
    tvlMcapRatio,
    poolAddresses: matched.map((p) => p.address),
  };
}
