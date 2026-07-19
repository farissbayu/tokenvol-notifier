import { readFileSync, existsSync } from "fs";
import { resolve } from "path";

// ─── Secret dari .env (Bun baca otomatis) ────────────────────────────────────

function requireEnv(key: string): string {
  const val = process.env[key];
  if (!val)
    throw new Error(`Environment variable "${key}" wajib diisi. Lihat .env.example`);
  return val;
}

// ─── Baca config.jsonc ───────────────────────────────────────────────────────

const CONFIG_PATH = resolve(import.meta.dir, "../config.jsonc");
const EXAMPLE_PATH = resolve(import.meta.dir, "../config.example.jsonc");

function stripJsoncComments(src: string): string {
  // Hapus komentar // (single-line) dan /* */ (multi-line)
  // lalu hapus trailing comma sebelum } atau ] (tidak valid di JSON standar)
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "")
    .replace(/,(\s*[}\]])/g, "$1");
}

function loadJsonc(path: string): unknown {
  const raw = readFileSync(path, "utf-8");
  return JSON.parse(stripJsoncComments(raw));
}

let raw: unknown;
if (existsSync(CONFIG_PATH)) {
  raw = loadJsonc(CONFIG_PATH);
} else if (existsSync(EXAMPLE_PATH)) {
  console.warn(
    "[config] config.jsonc tidak ditemukan — menggunakan config.example.jsonc sebagai fallback.\n" +
    "         Salin config.example.jsonc ke config.jsonc untuk kustomisasi."
  );
  raw = loadJsonc(EXAMPLE_PATH);
} else {
  throw new Error(
    "config.jsonc tidak ditemukan. Salin config.example.jsonc ke config.jsonc dan sesuaikan."
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getNum(obj: Record<string, unknown>, key: string, def: number): number {
  const v = obj[key];
  if (v === undefined || v === null) return def;
  const n = Number(v);
  if (isNaN(n)) throw new Error(`config.jsonc: "${key}" harus berupa angka`);
  return n;
}

function getOptNum(obj: Record<string, unknown>, key: string): number | null {
  const v = obj[key];
  if (v === undefined || v === null) return null;
  const n = Number(v);
  if (isNaN(n)) throw new Error(`config.jsonc: "${key}" harus berupa angka atau null`);
  return n;
}

function getStr(obj: Record<string, unknown>, key: string, def: string): string {
  const v = obj[key];
  if (v === undefined || v === null) return def;
  if (typeof v !== "string") throw new Error(`config.jsonc: "${key}" harus berupa string`);
  return v;
}

function getStrArr(obj: Record<string, unknown>, key: string, def: string[]): string[] {
  const v = obj[key];
  if (v === undefined || v === null) return def;
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
    throw new Error(`config.jsonc: "${key}" harus berupa array of string`);
  return v as string[];
}

function getBool(obj: Record<string, unknown>, key: string, def: boolean): boolean {
  const v = obj[key];
  if (v === undefined || v === null) return def;
  if (typeof v !== "boolean") throw new Error(`config.jsonc: "${key}" harus berupa boolean`);
  return v;
}

function getObj(obj: Record<string, unknown>, key: string): Record<string, unknown> {
  const v = obj[key];
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error(`config.jsonc: "${key}" harus berupa object`);
  return v as Record<string, unknown>;
}

// ─── Parse ───────────────────────────────────────────────────────────────────

const cfg = raw as Record<string, unknown>;
const alertCfg = getObj(cfg, "alert");
const meteoraCfg = getObj(cfg, "meteora");
const gmgnCfg = getObj(cfg, "gmgn");
const telegramCfg = cfg["telegram"] && typeof cfg["telegram"] === "object" && !Array.isArray(cfg["telegram"])
  ? cfg["telegram"] as Record<string, unknown>
  : {} as Record<string, unknown>;

// ─── Konstanta hardcoded ─────────────────────────────────────────────────────

const METEORA_DLMM_PROGRAM_ID = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
const heliusApiKey = requireEnv("HELIUS_API_KEY");

// ─── Config object (bentuk identik dengan sebelumnya) ────────────────────────

export const config = {
  debug: getBool(cfg, "debug", false),

  gmgnApiKey: requireEnv("GMGN_API_KEY"),

  pollIntervalMs: getNum(cfg, "pollIntervalMs", 60_000),

  volume5mThreshold: getNum(alertCfg, "volume5mThreshold", 50_000),
  alertCooldownMs: getNum(alertCfg, "cooldownMs", 900_000),

  helius: {
    rpcUrl: `https://mainnet.helius-rpc.com/?api-key=${heliusApiKey}`,
    meteoraDlmmProgramId: METEORA_DLMM_PROGRAM_ID,
    knownPrograms: {
      [METEORA_DLMM_PROGRAM_ID]: "Meteora DLMM",
    } as Record<string, string>,
  },

  meteora: {
    baseUrl: "https://pool-discovery-api.datapi.meteora.ag/pools",
    pageSize: getNum(meteoraCfg, "pageSize", 50),
    timeframe: getStr(meteoraCfg, "timeframe", "5m"),
    category: getStr(meteoraCfg, "category", "trending"),
    minTokenAgeH: getOptNum(meteoraCfg, "minTokenAgeH"),
    maxTokenAgeH: getOptNum(meteoraCfg, "maxTokenAgeH"),
    minMarketCap: getOptNum(meteoraCfg, "minMarketCap"),
    maxMarketCap: getOptNum(meteoraCfg, "maxMarketCap"),
    minHolders: getOptNum(meteoraCfg, "minHolders"),
    maxHolders: getOptNum(meteoraCfg, "maxHolders"),
    minVolume: getOptNum(meteoraCfg, "minVolume"),
    maxVolume: getOptNum(meteoraCfg, "maxVolume"),
    minTvl: getOptNum(meteoraCfg, "minTvl"),
    maxTvl: getOptNum(meteoraCfg, "maxTvl"),
    minBinStep: getOptNum(meteoraCfg, "minBinStep"),
    maxBinStep: getOptNum(meteoraCfg, "maxBinStep"),
    minFeeActiveTvlRatio: getOptNum(meteoraCfg, "minFeeActiveTvlRatio"),
    maxFeeActiveTvlRatio: getOptNum(meteoraCfg, "maxFeeActiveTvlRatio"),
    minBaseOrganicScore: getOptNum(meteoraCfg, "minBaseOrganicScore"),
    maxBaseOrganicScore: getOptNum(meteoraCfg, "maxBaseOrganicScore"),
    minQuoteOrganicScore: getOptNum(meteoraCfg, "minQuoteOrganicScore"),
    maxQuoteOrganicScore: getOptNum(meteoraCfg, "maxQuoteOrganicScore"),
    filters: getStrArr(meteoraCfg, "filters", [
      "base_token_has_critical_warnings=false",
      "quote_token_has_critical_warnings=false",
      "base_token_has_high_single_ownership=false",
      "pool_type=dlmm",
    ]),
  },

  gmgn: {
    baseUrl: "https://openapi.gmgn.ai/v1/token/info",
    chain: "sol",
    requestDelayMs: getNum(gmgnCfg, "requestDelayMs", 2_500),
  },

  // Telegram — token/chat_id dari .env, enabled dari config.jsonc
  telegram: (() => {
    const enabled = getBool(telegramCfg, "enabled", false);
    const botToken = process.env["TELEGRAM_BOT_TOKEN"] ?? null;
    const chatId = process.env["TELEGRAM_CHAT_ID"] ?? null;

    if (enabled && (!botToken || !chatId)) {
      console.warn(
        "[config] telegram.enabled=true tapi TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID kosong di .env.\n" +
        "         Telegram dinonaktifkan otomatis."
      );
      return { enabled: false, botToken: null, chatId: null };
    }

    return { enabled, botToken, chatId };
  })(),
} as const;
