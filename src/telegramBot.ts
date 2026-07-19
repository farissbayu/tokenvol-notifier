import { config, EDITABLE_FIELDS, getConfigValue, setConfigValue } from "./config";
import {
  sendTelegramMessage,
  sendMessageWithKeyboard,
  editMessageText,
  answerCallbackQuery,
  escapeHtml,
  type InlineKeyboard,
} from "./telegram";
import { addWatch, removeWatch, removeAllWatches, listWatches } from "./watch";
import { log } from "./logger";

// ─── Tipe Telegram API ────────────────────────────────────────────────────────

interface TelegramChat {
  id: number;
}

interface TelegramMessage {
  message_id: number;
  chat: TelegramChat;
  text?: string;
}

interface TelegramCallbackQuery {
  id: string;
  data?: string;
  message?: TelegramMessage;
  from: { id: number };
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

interface GetUpdatesResponse {
  ok: boolean;
  result: TelegramUpdate[];
}

// ─── State per chat ───────────────────────────────────────────────────────────

interface Session {
  awaitingField: string | null;
  menuMessageId: number | null;
}

const sessions = new Map<string, Session>();

function getSession(chatId: string): Session {
  if (!sessions.has(chatId)) {
    sessions.set(chatId, { awaitingField: null, menuMessageId: null });
  }
  return sessions.get(chatId)!;
}

// ─── Menu builder ─────────────────────────────────────────────────────────────

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function formatValue(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    // Format singkat untuk nilai besar
    if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
    if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}K`;
    return String(v);
  }
  return String(v);
}

function buildMenuKeyboard(): InlineKeyboard {
  const keyboard: InlineKeyboard = [];
  let currentSection = "";
  let rowBuffer: Array<{ text: string; callback_data: string }> = [];

  const flushRow = () => {
    if (rowBuffer.length > 0) {
      keyboard.push([...rowBuffer]);
      rowBuffer = [];
    }
  };

  for (const field of EDITABLE_FIELDS) {
    // Deteksi section dari path
    const section = field.path.includes(".") ? field.path.split(".")[0] : "general";

    if (section !== currentSection) {
      flushRow();
      // Header section sebagai tombol non-aktif
      const sectionLabel: Record<string, string> = {
        general: "⚙️ General",
        alert: "🔔 Alert",
        meteora: "🌊 Meteora",
        gmgn: "📊 GMGN",
        telegram: "📨 Telegram",
      };
      keyboard.push([{ text: `── ${sectionLabel[section] ?? section.toUpperCase()} ──`, callback_data: "noop" }]);
      currentSection = section;
    }

    const val = getConfigValue(field.path);
    // Ambil key pendek (tanpa prefix section)
    const shortKey = field.path.includes(".") ? field.path.split(".").slice(1).join(".") : field.path;
    const label = truncate(`${shortKey}: ${formatValue(val)}`, 30);
    const btn = { text: label, callback_data: `set:${field.path}` };

    rowBuffer.push(btn);
    if (rowBuffer.length === 2) flushRow();
  }
  flushRow();

  // Tombol close
  keyboard.push([{ text: "❌ Close Menu", callback_data: "close" }]);

  return keyboard;
}

function menuHeaderText(awaitingField: string | null): string {
  if (awaitingField) {
    const field = EDITABLE_FIELDS.find(f => f.path === awaitingField);
    const val = getConfigValue(awaitingField);
    return [
      `<b>⚙️ Config Menu</b>`,
      ``,
      `📝 Kirim nilai baru untuk <code>${escapeHtml(awaitingField)}</code>`,
      `Sekarang: <b>${escapeHtml(formatValue(val))}</b>`,
      `<i>${escapeHtml(field?.description ?? "")}</i>`,
      ``,
      `Ketik nilai atau /cancel untuk batal.`,
    ].join("\n");
  }
  return `<b>⚙️ Config Menu</b>\n\nPilih field yang ingin diubah:`;
}

// ─── Render menu (kirim baru atau edit existing) ──────────────────────────────

async function renderMenu(session: Session): Promise<void> {
  const keyboard = buildMenuKeyboard();
  const text = menuHeaderText(session.awaitingField);

  if (session.menuMessageId) {
    await editMessageText(session.menuMessageId, text, keyboard);
  } else {
    const msgId = await sendMessageWithKeyboard(text, keyboard);
    session.menuMessageId = msgId;
  }
}

// ─── Command handlers ─────────────────────────────────────────────────────────

async function handleHelp(): Promise<void> {
  const text = [
    "🤖 <b>Token Volume Notifier</b>",
    "",
    "Bot pemantau token Solana dengan volume tinggi di pool Meteora DLMM.",
    "",
    "─────────────────────",
    "⚙️ <b>Cara Kerja</b>",
    "",
    "1. Tiap interval, ambil pool trending dari Meteora DLMM discovery",
    "2. Saring berdasarkan umur token, market cap, holder, TVL, dll (bisa diatur)",
    "3. Cek <code>volume_5m</code> dari GMGN — jika ≥ threshold → kandidat alert",
    "4. Perkaya data: total TVL semua pool DLMM, rasio TVL/MCap, deteksi posisi Meteora DLMM di top-20 holder",
    "5. Kirim semua token yang lolos sebagai satu notifikasi batch di akhir siklus",
    "",
    "─────────────────────",
    "📋 <b>Daftar Command</b>",
    "",
    "<b>/help</b>",
    "  Tampilkan panduan ini.",
    "",
    "<b>/menu</b>",
    "  Buka menu interaktif untuk mengubah config.",
    "  Cara pakai: klik field yang ingin diubah → kirim nilai baru → menu otomatis",
    "  tampil kembali (loop). Klik <i>❌ Close Menu</i> untuk menutup.",
    "",
    "<b>/config</b>",
    "  Tampilkan semua nilai config saat ini dalam format teks.",
    "",
    "<b>/get &lt;field&gt;</b>",
    "  Lihat nilai satu field config beserta deskripsinya.",
    "  Contoh: <code>/get alert.volume5mThreshold</code>",
    "",
    "<b>/set &lt;field&gt; &lt;value&gt;</b>",
    "  Ubah nilai satu field config langsung tanpa membuka menu.",
    "  Gunakan <code>null</code> untuk field opsional (artinya: tanpa batas).",
    "  Contoh:",
    "  <code>/set alert.volume5mThreshold 30000</code>",
    "  <code>/set meteora.timeframe 5m</code>",
    "  <code>/set meteora.minMarketCap null</code>",
    "  <code>/set debug true</code>",
    "",
    "<b>/cancel</b>",
    "  Batalkan input nilai saat sedang menunggu di mode menu.",
    "",
    "─────────────────────",
    "👁 <b>Watch Token</b>",
    "",
    "<b>/watch &lt;tokenAddress&gt;</b>",
    "  Mulai memantau volume_5m token. Bot akan catat volume &amp; market cap saat ini,",
    "  lalu notifikasi saat volume turun ke ≤ 6.25% dari nilai awal.",
    "  Contoh: <code>/watch Ge87EtsjwRQbHaqQmKRno69RFTwh9bfSsm99XNxTpump</code>",
    "",
    "<b>/unwatch &lt;tokenAddress&gt;</b>",
    "  Hentikan pemantauan token sebelum threshold tercapai.",
    "",
    "<b>/watches</b>",
    "  Lihat semua token yang sedang dipantau beserta progres volume-nya.",
    "",
    "─────────────────────",
    "📝 <b>Catatan</b>",
    "",
    "• Perubahan config berlaku di siklus screening berikutnya.",
    "• Semua perubahan otomatis tersimpan ke <code>config.json</code>.",
    "• Gunakan <b>/config</b> untuk melihat semua field yang bisa diubah.",
    "• Daftar watch hilang jika bot di-restart (in-memory).",
  ].join("\n");
  await sendTelegramMessage(text);
}

async function handleConfig(): Promise<void> {
  const lines: string[] = ["<b>⚙️ Config saat ini:</b>", ""];
  let lastSection = "";

  for (const field of EDITABLE_FIELDS) {
    const section = field.path.includes(".") ? field.path.split(".")[0] : "root";
    if (section !== lastSection) {
      if (lastSection !== "") lines.push("");
      lines.push(`<b>[${section}]</b>`);
      lastSection = section;
    }
    const val = getConfigValue(field.path);
    const key = field.path.includes(".") ? field.path.split(".").slice(1).join(".") : field.path;
    lines.push(`<code>${escapeHtml(key)}</code> = <b>${escapeHtml(formatValue(val))}</b>`);
  }

  lines.push("");
  lines.push("<i>Gunakan /menu untuk interface interaktif.</i>");
  await sendTelegramMessage(lines.join("\n"));
}

async function handleGet(args: string[]): Promise<void> {
  if (args.length < 1) {
    await sendTelegramMessage("⚠️ Penggunaan: <code>/get &lt;field&gt;</code>");
    return;
  }
  const path = args[0];
  const field = EDITABLE_FIELDS.find(f => f.path === path);
  if (!field) {
    await sendTelegramMessage(`⚠️ Field <code>${escapeHtml(path)}</code> tidak ditemukan.\nGunakan /config untuk daftar field.`);
    return;
  }
  const val = getConfigValue(path);
  await sendTelegramMessage(
    `<b>${escapeHtml(path)}</b> = <code>${escapeHtml(formatValue(val))}</code>\n<i>${escapeHtml(field.description)}</i>`
  );
}

async function handleSet(args: string[]): Promise<void> {
  if (args.length < 2) {
    await sendTelegramMessage("⚠️ Penggunaan: <code>/set &lt;field&gt; &lt;value&gt;</code>");
    return;
  }
  const path = args[0];
  const value = args.slice(1).join(" ");
  const result = setConfigValue(path, value);
  if (result.ok) {
    await sendTelegramMessage(`${result.message}\n<i>Berlaku di siklus berikutnya.</i>`);
    log.success(`[telegramBot] Config diubah via /set: ${path} = ${value}`);
  } else {
    await sendTelegramMessage(`❌ ${escapeHtml(result.message)}`);
  }
}

async function handleWatch(args: string[]): Promise<void> {
  if (args.length < 1) {
    await sendTelegramMessage("⚠️ Penggunaan: <code>/watch &lt;tokenAddress&gt;</code>");
    return;
  }
  const mint = args[0].trim();
  if (mint.length < 32 || mint.length > 44) {
    await sendTelegramMessage("⚠️ Address tidak valid. Solana address harus 32-44 karakter.");
    return;
  }

  await sendTelegramMessage(`⏳ Mengambil data baseline untuk <code>${mint.slice(0, 8)}...</code>`);
  const result = await addWatch(mint);

  if (!result.ok) {
    await sendTelegramMessage(`❌ ${escapeHtml(result.message)}`);
    return;
  }

  const e = result.entry!;
  const stopAt = e.startVolume5m * 0.0625;
  const text = [
    `👁 <b>Watch dimulai: ${escapeHtml(e.symbol)}</b>`,
    ``,
    `<b>Mint:</b> <code>${e.mint}</code>`,
    `<b>Volume 5m awal:</b> ${fmtUsdWatch(e.startVolume5m)}`,
    `<b>Market cap awal:</b> ${fmtUsdWatch(e.startMarketCap)}`,
    ``,
    `Akan notifikasi saat volume ≤ <b>${fmtUsdWatch(stopAt)}</b> (6.25% dari awal).`,
    ``,
    `<a href="https://gmgn.ai/sol/token/${e.mint}">GMGN</a> · <a href="https://solscan.io/token/${e.mint}">Solscan</a>`,
  ].join("\n");
  await sendTelegramMessage(text);
}

async function handleUnwatch(args: string[]): Promise<void> {
  if (args.length < 1) {
    await sendTelegramMessage("⚠️ Penggunaan: <code>/unwatch &lt;tokenAddress&gt;</code>\nAtau: <code>/unwatch all</code> untuk hentikan semua.");
    return;
  }

  if (args[0].toLowerCase() === "all") {
    const count = removeAllWatches();
    if (count === 0) {
      await sendTelegramMessage("📭 Tidak ada watch yang aktif.");
    } else {
      await sendTelegramMessage(`✅ Semua watch dihentikan (<b>${count}</b> token).`);
    }
    return;
  }

  const mint = args[0].trim();
  const result = removeWatch(mint);
  if (result.ok) {
    await sendTelegramMessage(`✅ Watch untuk <b>${escapeHtml(result.symbol)}</b> dihentikan.`);
  } else {
    await sendTelegramMessage(`⚠️ Token <code>${escapeHtml(mint.slice(0, 8))}...</code> tidak ada di daftar watch.`);
  }
}

async function handleWatches(): Promise<void> {
  const watches = listWatches();
  if (watches.length === 0) {
    await sendTelegramMessage("📭 Tidak ada token yang sedang di-watch.");
    return;
  }

  const lines: string[] = [`👁 <b>Watch aktif (${watches.length})</b>`, ""];
  for (const e of watches) {
    const pct = e.startVolume5m > 0
      ? `${((e.lastVolume5m / e.startVolume5m) * 100).toFixed(1)}%`
      : "?%";
    const dur = fmtDurWatch(Date.now() - e.startTime);
    lines.push(
      `<b>${escapeHtml(e.symbol)}</b> — ${dur} berjalan`,
      `  vol awal: ${fmtUsdWatch(e.startVolume5m)} | sekarang: ${fmtUsdWatch(e.lastVolume5m)} (${pct})`,
      `  stop at: ${fmtUsdWatch(e.startVolume5m * 0.0625)}`,
      `  <code>${e.mint}</code>`,
      "",
    );
  }
  await sendTelegramMessage(lines.join("\n"));
}

function fmtUsdWatch(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(2)}K`;
  return `$${n.toFixed(2)}`;
}

function fmtDurWatch(ms: number): string {
  const totalMin = Math.floor(ms / 60_000);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

// ─── Callback query handler ───────────────────────────────────────────────────

async function handleCallbackQuery(
  cbq: TelegramCallbackQuery,
  chatId: string
): Promise<void> {
  const data = cbq.data ?? "";
  const session = getSession(chatId);

  if (data === "noop") {
    await answerCallbackQuery(cbq.id);
    return;
  }

  if (data === "close") {
    const targetMsgId = cbq.message?.message_id ?? session.menuMessageId;
    session.awaitingField = null;
    if (targetMsgId) {
      await editMessageText(targetMsgId, "✅ Menu ditutup.");
    }
    session.menuMessageId = null;
    await answerCallbackQuery(cbq.id, "Menu ditutup");
    return;
  }

  if (data.startsWith("set:")) {
    const path = data.slice(4);
    const field = EDITABLE_FIELDS.find(f => f.path === path);
    if (!field) {
      await answerCallbackQuery(cbq.id, "Field tidak valid");
      return;
    }

    // Selalu sinkronkan menuMessageId dari pesan callback
    if (cbq.message?.message_id) {
      session.menuMessageId = cbq.message.message_id;
    }

    // Alihkan target (bisa menimpa field lama)
    session.awaitingField = path;
    await renderMenu(session);
    await answerCallbackQuery(cbq.id);
    return;
  }

  await answerCallbackQuery(cbq.id);
}

// ─── Message handler ──────────────────────────────────────────────────────────

async function handleMessage(msg: TelegramMessage, chatId: string): Promise<void> {
  const text = msg.text?.trim() ?? "";
  const session = getSession(chatId);

  // Cek apakah sedang menunggu input nilai
  if (session.awaitingField && !text.startsWith("/")) {
    const field = session.awaitingField;
    const result = setConfigValue(field, text);

    if (result.ok) {
      log.success(`[telegramBot] Config diubah via menu: ${field} = ${text}`);
      await sendTelegramMessage(`${result.message}\n<i>Berlaku di siklus berikutnya.</i>`);
    } else {
      await sendTelegramMessage(`❌ ${escapeHtml(result.message)}`);
    }

    // Reset awaiting dan render ulang menu (loop)
    session.awaitingField = null;
    await renderMenu(session);
    return;
  }

  // Hapus @botname dari command
  const normalized = text.replace(/@\w+/, "");
  const parts = normalized.split(/\s+/).filter(Boolean);
  const command = parts[0]?.toLowerCase();
  const args = parts.slice(1);

  if (!command) return;

  log.info(`[telegramBot] Command dari ${chatId}: ${text}`);

  if (command === "/menu") {
    // Reset session menu baru
    session.awaitingField = null;
    session.menuMessageId = null;
    await renderMenu(session);
  } else if (command === "/cancel") {
    if (session.awaitingField) {
      session.awaitingField = null;
      await renderMenu(session);
    } else {
      await sendTelegramMessage("Tidak ada operasi yang dibatalkan.");
    }
  } else if (command === "/help") {
    await handleHelp();
  } else if (command === "/config") {
    await handleConfig();
  } else if (command === "/get") {
    await handleGet(args);
  } else if (command === "/set") {
    await handleSet(args);
  } else if (command === "/watch") {
    await handleWatch(args);
  } else if (command === "/unwatch") {
    await handleUnwatch(args);
  } else if (command === "/watches") {
    await handleWatches();
  } else {
    await sendTelegramMessage(`❓ Command tidak dikenal: <code>${escapeHtml(command)}</code>\nGunakan /help atau /menu.`);
  }
}

// ─── Long-polling loop ────────────────────────────────────────────────────────

export async function startTelegramBot(): Promise<void> {
  if (!config.telegram.enabled || !config.telegram.botToken || !config.telegram.chatId) {
    log.info("[telegramBot] Telegram tidak aktif, bot command tidak dijalankan.");
    return;
  }

  const botToken = config.telegram.botToken;
  const allowedChatId = String(config.telegram.chatId);

  log.success("[telegramBot] Bot command aktif, mendengarkan pesan...");

  let offset = 0;

  while (true) {
    try {
      const url =
        `https://api.telegram.org/bot${botToken}/getUpdates` +
        `?offset=${offset}&timeout=30&allowed_updates=["message","callback_query"]`;

      const res = await fetch(url, { signal: AbortSignal.timeout(40_000) });

      if (!res.ok) {
        log.warn(`[telegramBot] getUpdates HTTP ${res.status}, retry...`);
        await new Promise(r => setTimeout(r, 5_000));
        continue;
      }

      const data = (await res.json()) as GetUpdatesResponse;
      if (!data.ok || !data.result.length) continue;

      for (const update of data.result) {
        offset = update.update_id + 1;

        // Handle callback_query (klik tombol)
        if (update.callback_query) {
          const cbq = update.callback_query;
          const chatId = String(cbq.message?.chat.id ?? cbq.from.id);
          if (chatId !== allowedChatId) {
            await answerCallbackQuery(cbq.id);
            continue;
          }
          await handleCallbackQuery(cbq, chatId);
          continue;
        }

        // Handle message
        const msg = update.message;
        if (!msg?.text) continue;

        const chatId = String(msg.chat.id);
        if (chatId !== allowedChatId) continue;

        await handleMessage(msg, chatId);
      }
    } catch (err) {
      log.error("[telegramBot] Error saat polling", err);
      await new Promise(r => setTimeout(r, 5_000));
    }
  }
}
