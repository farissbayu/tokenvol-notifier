import { readFileSync, writeFileSync, existsSync } from "fs";
import { resolve } from "path";

// ─── Secret dari .env (Bun baca otomatis) ────────────────────────────────────

function requireEnv(key: string): string {
  const val = process.env[key];
  if (!val)
    throw new Error(`Environment variable "${key}" wajib diisi. Lihat .env.example`);
  return val;
}

// ─── Baca config.json ────────────────────────────────────────────────────────

const CONFIG_PATH = resolve(import.meta.dir, "../config.json");
const EXAMPLE_PATH = resolve(import.meta.dir, "../config.example.json");

function loadJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf-8"));
}

let raw: unknown;
if (existsSync(CONFIG_PATH)) {
  raw = loadJson(CONFIG_PATH);
} else if (existsSync(EXAMPLE_PATH)) {
  console.warn(
    "[config] config.json tidak ditemukan — menggunakan config.example.json sebagai fallback.\n" +
    "         Salin config.example.json ke config.json untuk kustomisasi."
  );
  raw = loadJson(EXAMPLE_PATH);
} else {
  throw new Error(
    "config.json tidak ditemukan. Salin config.example.json ke config.json dan sesuaikan."
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getNum(obj: Record<string, unknown>, key: string, def: number): number {
  const v = obj[key];
  if (v === undefined || v === null) return def;
  const n = Number(v);
  if (isNaN(n)) throw new Error(`config.json: "${key}" harus berupa angka`);
  return n;
}

function getOptNum(obj: Record<string, unknown>, key: string): number | null {
  const v = obj[key];
  if (v === undefined || v === null) return null;
  const n = Number(v);
  if (isNaN(n)) throw new Error(`config.json: "${key}" harus berupa angka atau null`);
  return n;
}

function getStr(obj: Record<string, unknown>, key: string, def: string): string {
  const v = obj[key];
  if (v === undefined || v === null) return def;
  if (typeof v !== "string") throw new Error(`config.json: "${key}" harus berupa string`);
  return v;
}

function getStrArr(obj: Record<string, unknown>, key: string, def: string[]): string[] {
  const v = obj[key];
  if (v === undefined || v === null) return def;
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
    throw new Error(`config.json: "${key}" harus berupa array of string`);
  return v as string[];
}

function getBool(obj: Record<string, unknown>, key: string, def: boolean): boolean {
  const v = obj[key];
  if (v === undefined || v === null) return def;
  if (typeof v !== "boolean") throw new Error(`config.json: "${key}" harus berupa boolean`);
  return v;
}

function getObj(obj: Record<string, unknown>, key: string): Record<string, unknown> {
  const v = obj[key];
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error(`config.json: "${key}" harus berupa object`);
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

// ─── Registry field editable via Telegram ────────────────────────────────────

type FieldType = "number" | "optNum" | "string" | "bool";

export interface EditableField {
  path: string;          // dotted path, mis. "meteora.minMarketCap"
  type: FieldType;
  description: string;
  validate?: (v: number | string | boolean | null) => string | null; // null = ok, string = error msg
}

const TIMEFRAME_VALUES = ["1m", "5m", "15m", "30m", "1h", "6h", "24h"];
const CATEGORY_VALUES = ["trending", "new"];

export const EDITABLE_FIELDS: EditableField[] = [
  { path: "debug",                         type: "bool",   description: "Log timing detail" },
  { path: "pollIntervalMs",                type: "number", description: "Jeda antar siklus (ms)", validate: v => Number(v) < 5000 ? "Minimal 5000ms" : null },
  { path: "alert.volume5mThreshold",       type: "number", description: "Volume 5m minimum untuk alert (USD)", validate: v => Number(v) < 0 ? "Harus >= 0" : null },
  { path: "alert.cooldownMs",              type: "number", description: "Cooldown per token (ms)", validate: v => Number(v) < 0 ? "Harus >= 0" : null },
  { path: "meteora.timeframe",             type: "string", description: `Timeframe discovery (${TIMEFRAME_VALUES.join("/")})`, validate: v => !TIMEFRAME_VALUES.includes(String(v)) ? `Harus salah satu: ${TIMEFRAME_VALUES.join(", ")}` : null },
  { path: "meteora.category",              type: "string", description: `Kategori discovery (${CATEGORY_VALUES.join("/")})`, validate: v => !CATEGORY_VALUES.includes(String(v)) ? `Harus salah satu: ${CATEGORY_VALUES.join(", ")}` : null },
  { path: "meteora.pageSize",              type: "number", description: "Jumlah pool per halaman (max 50)", validate: v => (Number(v) < 1 || Number(v) > 50) ? "Harus 1–50" : null },
  { path: "meteora.minTokenAgeH",          type: "optNum", description: "Umur token minimum (jam, null=bebas)" },
  { path: "meteora.maxTokenAgeH",          type: "optNum", description: "Umur token maksimum (jam, null=bebas)" },
  { path: "meteora.minMarketCap",          type: "optNum", description: "Market cap minimum (USD, null=bebas)" },
  { path: "meteora.maxMarketCap",          type: "optNum", description: "Market cap maksimum (USD, null=bebas)" },
  { path: "meteora.minHolders",            type: "optNum", description: "Holder minimum (null=bebas)" },
  { path: "meteora.maxHolders",            type: "optNum", description: "Holder maksimum (null=bebas)" },
  { path: "meteora.minVolume",             type: "optNum", description: "Volume pool minimum (USD, null=bebas)" },
  { path: "meteora.maxVolume",             type: "optNum", description: "Volume pool maksimum (USD, null=bebas)" },
  { path: "meteora.minTvl",                type: "optNum", description: "TVL pool minimum (USD, null=bebas)" },
  { path: "meteora.maxTvl",                type: "optNum", description: "TVL pool maksimum (USD, null=bebas)" },
  { path: "meteora.minBinStep",            type: "optNum", description: "Bin step minimum (null=bebas)" },
  { path: "meteora.maxBinStep",            type: "optNum", description: "Bin step maksimum (null=bebas)" },
  { path: "meteora.minFeeActiveTvlRatio",  type: "optNum", description: "Fee/ActiveTVL ratio minimum (null=bebas)" },
  { path: "meteora.maxFeeActiveTvlRatio",  type: "optNum", description: "Fee/ActiveTVL ratio maksimum (null=bebas)" },
  { path: "meteora.minBaseOrganicScore",   type: "optNum", description: "Organic score base token minimum (null=bebas)" },
  { path: "meteora.maxBaseOrganicScore",   type: "optNum", description: "Organic score base token maksimum (null=bebas)" },
  { path: "meteora.minQuoteOrganicScore",  type: "optNum", description: "Organic score quote token minimum (null=bebas)" },
  { path: "meteora.maxQuoteOrganicScore",  type: "optNum", description: "Organic score quote token maksimum (null=bebas)" },
  { path: "gmgn.requestDelayMs",           type: "number", description: "Jeda minimum antar request GMGN (ms)", validate: v => Number(v) < 2500 ? "Minimal 2500ms" : null },
  { path: "telegram.enabled",             type: "bool",   description: "Aktifkan notifikasi Telegram" },
];

// ─── Set/Get value by dotted path ─────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getByPath(obj: any, path: string): unknown {
  return path.split(".").reduce((o, k) => o?.[k], obj);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function setByPath(obj: any, path: string, value: unknown): void {
  const keys = path.split(".");
  const last = keys.pop()!;
  const target = keys.reduce((o, k) => o[k], obj);
  target[last] = value;
}

export function getConfigValue(path: string): unknown {
  return getByPath(config, path);
}

export function setConfigValue(path: string, rawValue: string): { ok: boolean; message: string } {
  const field = EDITABLE_FIELDS.find(f => f.path === path);
  if (!field) return { ok: false, message: `Field "${path}" tidak ditemukan. Gunakan /config untuk daftar field.` };

  let parsed: number | string | boolean | null;

  if (field.type === "bool") {
    if (rawValue === "true") parsed = true;
    else if (rawValue === "false") parsed = false;
    else return { ok: false, message: `Field "${path}" harus true atau false.` };
  } else if (field.type === "optNum") {
    if (rawValue === "null") {
      parsed = null;
    } else {
      const n = parseFloat(rawValue);
      if (isNaN(n)) return { ok: false, message: `Field "${path}" harus angka atau null.` };
      parsed = n;
    }
  } else if (field.type === "number") {
    const n = parseFloat(rawValue);
    if (isNaN(n)) return { ok: false, message: `Field "${path}" harus berupa angka.` };
    parsed = n;
  } else {
    parsed = rawValue;
  }

  // Validasi tambahan
  if (field.validate) {
    const err = field.validate(parsed);
    if (err) return { ok: false, message: `Validasi gagal: ${err}` };
  }

  // Mutasi in-memory
  setByPath(config, path, parsed);

  // Persist ke config.json
  try {
    persistConfig();
  } catch (err) {
    return { ok: false, message: `Nilai diupdate di memori tapi gagal simpan ke file: ${String(err)}` };
  }

  return { ok: true, message: `✅ ${path} = ${JSON.stringify(parsed)}` };
}

export function persistConfig(): void {
  const data = {
    debug: config.debug,
    pollIntervalMs: config.pollIntervalMs,
    watchIntervalMs: config.watchIntervalMs,
    alert: {
      volume5mThreshold: config.alert.volume5mThreshold,
      cooldownMs: config.alert.cooldownMs,
    },
    meteora: {
      pageSize: config.meteora.pageSize,
      timeframe: config.meteora.timeframe,
      category: config.meteora.category,
      minTokenAgeH: config.meteora.minTokenAgeH,
      maxTokenAgeH: config.meteora.maxTokenAgeH,
      minMarketCap: config.meteora.minMarketCap,
      maxMarketCap: config.meteora.maxMarketCap,
      minHolders: config.meteora.minHolders,
      maxHolders: config.meteora.maxHolders,
      minVolume: config.meteora.minVolume,
      maxVolume: config.meteora.maxVolume,
      minTvl: config.meteora.minTvl,
      maxTvl: config.meteora.maxTvl,
      minBinStep: config.meteora.minBinStep,
      maxBinStep: config.meteora.maxBinStep,
      minFeeActiveTvlRatio: config.meteora.minFeeActiveTvlRatio,
      maxFeeActiveTvlRatio: config.meteora.maxFeeActiveTvlRatio,
      minBaseOrganicScore: config.meteora.minBaseOrganicScore,
      maxBaseOrganicScore: config.meteora.maxBaseOrganicScore,
      minQuoteOrganicScore: config.meteora.minQuoteOrganicScore,
      maxQuoteOrganicScore: config.meteora.maxQuoteOrganicScore,
      filters: [...config.meteora.filters],
    },
    gmgn: {
      requestDelayMs: config.gmgn.requestDelayMs,
    },
    telegram: {
      enabled: config.telegram.enabled,
    },
  };
  writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2), "utf-8");
}

// ─── Config object (mutable) ──────────────────────────────────────────────────

const telegramEnabled = getBool(telegramCfg, "enabled", false);
const telegramBotToken = process.env["TELEGRAM_BOT_TOKEN"] ?? null;
const telegramChatId = process.env["TELEGRAM_CHAT_ID"] ?? null;

let telegramResolved: { enabled: boolean; botToken: string | null; chatId: string | null };
if (telegramEnabled && (!telegramBotToken || !telegramChatId)) {
  console.warn(
    "[config] telegram.enabled=true tapi TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID kosong di .env.\n" +
    "         Telegram dinonaktifkan otomatis."
  );
  telegramResolved = { enabled: false, botToken: null, chatId: null };
} else {
  telegramResolved = { enabled: telegramEnabled, botToken: telegramBotToken, chatId: telegramChatId };
}

export const config = {
  debug: getBool(cfg, "debug", false),

  gmgnApiKey: requireEnv("GMGN_API_KEY"),

  pollIntervalMs: getNum(cfg, "pollIntervalMs", 60_000),
  watchIntervalMs: getNum(cfg, "watchIntervalMs", 300_000),

  alert: {
    volume5mThreshold: getNum(alertCfg, "volume5mThreshold", 50_000),
    cooldownMs: getNum(alertCfg, "cooldownMs", 900_000),
  },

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

  telegram: telegramResolved,
};
