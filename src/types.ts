// ─── Meteora ─────────────────────────────────────────────────────────────────

export interface MeteoraToken {
  address: string;
  symbol: string;
  market_cap: number;
  holders: number;
  created_at: number; // unix ms
  organic_score: number;
}

export interface MeteoraPool {
  pool_address: string;
  token_x: MeteoraToken;
  volume: number;
  fee: number;
  tvl: number;
  active_tvl: number;
  fee_active_tvl_ratio: number;
  volatility: number;
  dlmm_params: {
    bin_step: number;
  };
  pool_price: number;
  pool_price_change_pct: number;
}

export interface MeteoraResponse {
  total: number;
  page_size: number;
  data: MeteoraPool[];
  after_key: string | null;
  has_more: boolean;
}

// ─── GMGN ─────────────────────────────────────────────────────────────────────

export interface GmgnPrice {
  volume_1m: number;
  volume_5m: number;
  volume_1h: number;
  volume_6h: number;
  volume_24h: number;
  buys_5m: number;
  sells_5m: number;
  swaps_5m: number;
  buy_volume_5m: number;
  sell_volume_5m: number;
  price_1m: number;
  price_5m: number;
  price_1h: number;
}

export interface GmgnStat {
  top_10_holder_rate: number;
  dev_team_hold_rate: number;
  bot_degen_rate: number;
  fresh_wallet_rate: number;
  bundler_trader_amount_rate: number;
  rat_trader_amount_rate: number;
}

export interface GmgnTokenInfo {
  address: string;
  symbol: string;
  name: string;
  holder_count: number;
  liquidity: number;
  ath_price: number;
  trade_fee: number;
  total_fee: number;
  creation_timestamp: number; // unix seconds
  sniper_count: number;
  marketCap: number;          // dihitung: circulating_supply × price.price
  price: GmgnPrice;
  stat: GmgnStat;
}

// ─── Watch ────────────────────────────────────────────────────────────────────

export interface WatchEntry {
  mint: string;
  symbol: string;
  startVolume5m: number;
  startMarketCap: number;
  startPrice: number;
  startTime: number;       // Date.now() saat /watch dimulai
  lastVolume5m: number;
  lastMarketCap: number;
}

// ─── DLMM Pools (enrichment TVL) ────────────────────────────────────────────

export interface DlmmPoolToken {
  address: string;
  symbol?: string;
}

export interface DlmmPool {
  address: string;
  token_x: DlmmPoolToken | string;
  token_y: DlmmPoolToken | string;
  tvl: number | string;
  is_blacklisted: boolean;
}

export interface DlmmPoolsResponse {
  total: number;
  pages: number;
  current_page: number;
  page_size: number;
  data: DlmmPool[];
}

export interface TokenEnrichment {
  totalTvl: number;
  poolCount: number;
  tvlMcapRatio: number; // totalTvl / marketCap
  poolAddresses: string[]; // address semua pool DLMM yang match mint (untuk deteksi holder)
}

// ─── Top Holders ─────────────────────────────────────────────────────────────

export interface HolderInfo {
  rank: number;           // 1-based
  tokenAccount: string;
  ownerWallet: string | null;
  amount: string;         // uiAmountString
  label: string | null;   // mis. "Meteora DLMM" atau null
}

export interface TopHoldersResult {
  hasMeteoraDlmm: boolean;
  meteoraRanks: number[];  // posisi (1-based) di mana Meteora DLMM muncul
  holders: HolderInfo[];
}

// ─── GMGN ────────────────────────────────────────────────────────────────────

// Response mentah dari GMGN via fetch().json()
// Banyak field numerik datang sebagai string — normalisasi dilakukan di gmgn.ts
export interface GmgnResponse {
  code: number;
  message: string;
  reason: string;
  data: {
    address?: string;
    symbol?: string;
    name?: string;
    holder_count?: number;
    liquidity?: string | number;
    ath_price?: string | number;
    trade_fee?: string | number;
    total_fee?: string | number;
    creation_timestamp?: number;
    sniper_count?: number;
    circulating_supply?: string | number;
    price?: Record<string, string | number>;
    stat?: Record<string, string | number>;
  } | null;
}
