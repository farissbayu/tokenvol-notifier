import { config } from "./config";
import { log } from "./logger";
import { rateLimitedRequest } from "./rateLimiter";
import type { GmgnTokenInfo, GmgnResponse } from "./types";

// Konversi string|number ke number (parseFloat, fallback 0)
function toNum(v: string | number | undefined | null): number {
  if (v === undefined || v === null) return 0;
  const n = typeof v === "string" ? parseFloat(v) : v;
  return isNaN(n) ? 0 : n;
}

export async function fetchTokenInfo(
  mint: string,
): Promise<GmgnTokenInfo | null> {
  const { baseUrl, chain } = config.gmgn;
  const timestamp = Math.floor(Date.now() / 1000);
  const clientId = crypto.randomUUID();

  const url = `${baseUrl}?chain=${chain}&address=${mint}&timestamp=${timestamp}&client_id=${clientId}`;

  const tStart = Date.now();
  log.debug(`[gmgn] fetchTokenInfo mulai untuk ${mint.slice(0, 8)}...`);

  const result = await rateLimitedRequest<GmgnResponse>(
    () =>
      fetch(url, {
        headers: {
          "X-APIKEY": config.gmgnApiKey,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(5_000),
      }),
    (res) => res.json() as Promise<GmgnResponse>,
    mint,
  );

  log.debug(
    `[gmgn] fetchTokenInfo selesai dalam ${Date.now() - tStart}ms untuk ${mint.slice(0, 8)}...`,
  );

  if (!result) return null;

  // Body asli: { code, message, data: { ...token info... } }
  // Bukan double-nested — langsung result.data
  const raw = result?.data;
  if (!raw) {
    log.warn(`[gmgn] data kosong untuk mint ${mint}`);
    return null;
  }

  const p = raw.price ?? {};
  const s = raw.stat ?? {};

  // Hitung market cap: circulating_supply × current price
  const circulatingSupply = toNum(raw.circulating_supply as string | number | undefined);
  const currentPrice = toNum(p["price"]);
  const marketCap = circulatingSupply > 0 && currentPrice > 0
    ? circulatingSupply * currentPrice
    : 0;

  // Normalisasi: semua field numerik yang datang sebagai string di-parseFloat
  const tokenInfo: GmgnTokenInfo = {
    address: raw.address ?? mint,
    symbol: raw.symbol ?? "",
    name: raw.name ?? "",
    holder_count: toNum(raw.holder_count),
    liquidity: toNum(raw.liquidity),
    ath_price: toNum(raw.ath_price),
    trade_fee: toNum(raw.trade_fee),
    total_fee: toNum(raw.total_fee),
    creation_timestamp: raw.creation_timestamp ?? 0,
    sniper_count: toNum(raw.sniper_count),
    marketCap,
    price: {
      volume_1m: toNum(p["volume_1m"]),
      volume_5m: toNum(p["volume_5m"]),
      volume_1h: toNum(p["volume_1h"]),
      volume_6h: toNum(p["volume_6h"]),
      volume_24h: toNum(p["volume_24h"]),
      buys_5m: toNum(p["buys_5m"]),
      sells_5m: toNum(p["sells_5m"]),
      swaps_5m: toNum(p["swaps_5m"]),
      buy_volume_5m: toNum(p["buy_volume_5m"]),
      sell_volume_5m: toNum(p["sell_volume_5m"]),
      price_1m: toNum(p["price_1m"]),
      price_5m: toNum(p["price_5m"]),
      price_1h: toNum(p["price_1h"]),
    },
    stat: {
      top_10_holder_rate: toNum(s["top_10_holder_rate"]),
      dev_team_hold_rate: toNum(s["dev_team_hold_rate"]),
      bot_degen_rate: toNum(s["bot_degen_rate"]),
      fresh_wallet_rate: toNum(s["fresh_wallet_rate"]),
      bundler_trader_amount_rate: toNum(
        s["bundler_trader_amount_rate"] ?? s["top_bundler_trader_percentage"],
      ),
      rat_trader_amount_rate: toNum(
        s["rat_trader_amount_rate"] ?? s["top_rat_trader_percentage"],
      ),
    },
  };

  return tokenInfo;
}
