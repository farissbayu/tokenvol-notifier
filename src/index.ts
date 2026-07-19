import { config } from "./config";
import { log } from "./logger";
import { fetchPools } from "./meteora";
import { fetchTokenInfo } from "./gmgn";
import { fetchTokenTotalTvl } from "./dlmmPools";
import { fetchTopHolders } from "./holders";
import { passesAlertCriteria, emitAlert } from "./alert";
import { sendBatchedAlerts, sendTelegramMessage } from "./telegram";
import { startTelegramBot } from "./telegramBot";
import { checkWatches } from "./watch";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runCycle(): Promise<void> {
  log.section("Memulai siklus polling...");

  // 1. Ambil pool dari Meteora discovery
  const pools = await fetchPools();
  if (pools.length === 0) {
    log.warn("Tidak ada pool ditemukan, skip siklus ini");
    return;
  }

  // Deduplikasi token — satu mint bisa muncul di beberapa pool
  const seen = new Set<string>();
  const uniquePools = pools.filter((p) => {
    const mint = p.token_x?.address;
    if (!mint || seen.has(mint)) return false;
    seen.add(mint);
    return true;
  });

  // Filter age token berdasarkan token_x.created_at (unix ms)
  const { minTokenAgeH, maxTokenAgeH } = config.meteora;
  const now = Date.now();
  const filteredPools = uniquePools.filter((p) => {
    const createdAt = p.token_x?.created_at;
    if (!createdAt) return true; // lewati jika data tidak ada
    const ageH = (now - createdAt) / 3_600_000;
    if (minTokenAgeH !== null && ageH < minTokenAgeH) {
      log.info(`[index] Skip ${p.token_x.symbol} — terlalu muda (${ageH.toFixed(1)}h < ${minTokenAgeH}h)`);
      return false;
    }
    if (maxTokenAgeH !== null && ageH > maxTokenAgeH) {
      log.info(`[index] Skip ${p.token_x.symbol} — terlalu tua (${ageH.toFixed(1)}h > ${maxTokenAgeH}h)`);
      return false;
    }
    return true;
  });

  log.info(`[index] ${filteredPools.length} token lolos filter age dari ${uniquePools.length} unik (${pools.length} pool total)`);

  // 2. Untuk tiap token unik, ambil info GMGN dan evaluasi
  const telegramBlocks: string[] = [];
  const tCycle = Date.now();

  for (let i = 0; i < filteredPools.length; i++) {
    const pool = filteredPools[i];
    const mint = pool.token_x.address;
    const symbol = pool.token_x.symbol || mint.slice(0, 8);
    const tToken = Date.now();

    log.info(`[index] (${i + 1}/${filteredPools.length}) Cek ${symbol} — ${mint}`);

    const tGmgn = Date.now();
    const gmgn = await fetchTokenInfo(mint);
    log.debug(`[index] ${symbol} gmgn selesai dalam ${Date.now() - tGmgn}ms`);

    if (!gmgn) {
      log.warn(`[index] Lewati ${symbol} — gagal ambil data GMGN`);
      continue;
    }

    // Gate: enrichment hanya untuk token yang akan di-notify
    const check = passesAlertCriteria(pool, gmgn);
    if (!check.pass) {
      log.info(`[index] Skip ${symbol} — ${check.reason}`);
      log.debug(`[index] ${symbol} total (skip) ${Date.now() - tToken}ms`);
      continue;
    }

    // Enrichment: total TVL semua pool DLMM (hanya jika lolos)
    const tDlmm = Date.now();
    const enrichment = await fetchTokenTotalTvl(mint, pool.token_x.market_cap);
    log.debug(`[index] ${symbol} dlmm selesai dalam ${Date.now() - tDlmm}ms`);

    // Enrichment: top 20 holders + deteksi Meteora DLMM via pool address set (2 RPC call)
    const tHolders = Date.now();
    const poolAddressSet = new Set(enrichment?.poolAddresses ?? []);
    const topHolders = await fetchTopHolders(mint, poolAddressSet);
    log.debug(`[index] ${symbol} holders selesai dalam ${Date.now() - tHolders}ms`);

    log.debug(`[index] ${symbol} total (alert) ${Date.now() - tToken}ms`);

    // Cetak ke terminal + kumpulkan HTML untuk Telegram
    const html = emitAlert(pool, gmgn, enrichment, topHolders);
    telegramBlocks.push(html);
  }

  const cycleMs = Date.now() - tCycle;
  log.success(`[index] Siklus selesai. ${filteredPools.length} token dicek, ${telegramBlocks.length} alert.`);
  log.debug(`[index] Total waktu siklus: ${cycleMs}ms`);

  // 3. Kirim batch Telegram di akhir siklus (kalau ada yang lolos)
  if (telegramBlocks.length > 0) {
    const header = `🚨 <b>${telegramBlocks.length} token memenuhi kriteria</b>`;
    await sendBatchedAlerts(header, telegramBlocks);
  }
}

async function main(): Promise<void> {
  // Validasi config — config.ts sudah throw kalau GMGN_API_KEY kosong,
  // tapi kita tangkap di sini supaya pesan error lebih jelas
  try {
    // Akses config untuk trigger validasi
    void config.gmgnApiKey;
  } catch (err) {
    log.error("Konfigurasi tidak valid", err);
    process.exit(1);
  }

  const { minTokenAgeH, maxTokenAgeH, minMarketCap, maxMarketCap } = config.meteora;
  const ageRange =
    minTokenAgeH !== null || maxTokenAgeH !== null
      ? `${minTokenAgeH ?? "∞"} – ${maxTokenAgeH ?? "∞"} jam`
      : "tidak dibatasi";
  const mcRange =
    minMarketCap !== null || maxMarketCap !== null
      ? `$${(minMarketCap ?? 0).toLocaleString()} – $${maxMarketCap !== null ? maxMarketCap.toLocaleString() : "∞"}`
      : "tidak dibatasi";

  log.section(
    `Token Volume Notifier aktif` +
    `\n  threshold volume_5m : $${config.alert.volume5mThreshold.toLocaleString()}` +
    `\n  poll interval       : ${config.pollIntervalMs / 1000}s` +
    `\n  watch interval      : ${config.watchIntervalMs / 1000}s` +
    `\n  alert cooldown      : ${config.alert.cooldownMs / 60_000}m` +
    `\n  timeframe Meteora   : ${config.meteora.timeframe}` +
    `\n  token age range     : ${ageRange}` +
    `\n  market cap range    : ${mcRange}`
  );

  // Graceful shutdown
  process.on("SIGINT", () => {
    log.info("\n[index] SIGINT diterima. Berhenti...");
    process.exit(0);
  });

  // Jalankan bot command Telegram paralel (fire-and-forget)
  startTelegramBot().catch(err => log.error("[index] telegramBot crash", err));

  // Watch loop — terpisah dari screening, interval sendiri
  const watchLoop = async () => {
    while (true) {
      await sleep(config.watchIntervalMs);
      try {
        const watchMsgs = await checkWatches();
        for (const msg of watchMsgs) {
          await sendTelegramMessage(msg);
          log.success(`[watch] Notifikasi terkirim`);
        }
        if (watchMsgs.length === 0) {
          log.debug(`[watch] Cek selesai, tidak ada yang mencapai threshold`);
        }
      } catch (err) {
        log.error("[watch] Error saat checkWatches", err);
      }
    }
  };
  watchLoop().catch(err => log.error("[index] watchLoop crash", err));

  // Main loop — interval dihitung dari AKHIR siklus
  while (true) {
    try {
      await runCycle();
    } catch (err) {
      log.error("[index] Error tidak tertangani dalam siklus", err);
    }

    log.info(`[index] Menunggu ${config.pollIntervalMs / 1000}s sebelum siklus berikutnya...`);
    await sleep(config.pollIntervalMs);
  }
}

main();
