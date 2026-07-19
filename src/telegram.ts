import { config } from "./config";
import { log } from "./logger";

const MAX_LENGTH = 4000; // batas aman di bawah limit Telegram 4096

export type InlineKeyboard = Array<Array<{ text: string; callback_data: string }>>;

/**
 * Escape karakter HTML khusus untuk nilai dinamis dalam pesan.
 */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Kirim satu pesan HTML ke Telegram.
 * Error di-catch dan di-log — tidak melempar.
 */
export async function sendTelegramMessage(html: string): Promise<void> {
  const { botToken, chatId } = config.telegram;
  if (!botToken || !chatId) return;

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: html,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(10_000),
      }
    );

    if (!res.ok) {
      const body = await res.text();
      log.error(`[telegram] HTTP ${res.status}: ${body}`);
    }
  } catch (err) {
    log.error("[telegram] Gagal kirim pesan", err);
  }
}

/**
 * Kirim pesan HTML dengan inline keyboard.
 * Return message_id agar bisa di-edit nanti. Null jika gagal.
 */
export async function sendMessageWithKeyboard(
  html: string,
  keyboard: InlineKeyboard
): Promise<number | null> {
  const { botToken, chatId } = config.telegram;
  if (!botToken || !chatId) return null;

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: html,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          reply_markup: { inline_keyboard: keyboard },
        }),
        signal: AbortSignal.timeout(10_000),
      }
    );

    if (!res.ok) {
      const body = await res.text();
      log.error(`[telegram] sendMessageWithKeyboard HTTP ${res.status}: ${body}`);
      return null;
    }

    const data = (await res.json()) as { result?: { message_id?: number } };
    return data.result?.message_id ?? null;
  } catch (err) {
    log.error("[telegram] Gagal kirim pesan dengan keyboard", err);
    return null;
  }
}

/**
 * Edit pesan yang sudah ada (in-place). Opsional ganti keyboard.
 */
export async function editMessageText(
  messageId: number,
  html: string,
  keyboard?: InlineKeyboard
): Promise<void> {
  const { botToken, chatId } = config.telegram;
  if (!botToken || !chatId) return;

  try {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      message_id: messageId,
      text: html,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };
    if (keyboard !== undefined) {
      body["reply_markup"] = { inline_keyboard: keyboard };
    } else {
      body["reply_markup"] = { inline_keyboard: [] };
    }

    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/editMessageText`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      }
    );

    if (!res.ok) {
      const text = await res.text();
      // Abaikan "message is not modified" — bukan error nyata
      if (!text.includes("message is not modified")) {
        log.error(`[telegram] editMessageText HTTP ${res.status}: ${text}`);
      }
    }
  } catch (err) {
    log.error("[telegram] Gagal edit pesan", err);
  }
}

/**
 * Jawab callback query supaya spinner tombol hilang.
 */
export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<void> {
  const { botToken } = config.telegram;
  if (!botToken) return;

  try {
    await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    log.error("[telegram] Gagal answerCallbackQuery", err);
  }
}

/**
 * Kirim daftar blok pesan ke Telegram.
 * Blok digabung per chunk ≤ MAX_LENGTH karakter.
 */
export async function sendBatchedAlerts(
  header: string,
  tokenBlocks: string[]
): Promise<void> {
  if (!config.telegram.enabled) return;
  if (tokenBlocks.length === 0) return;

  const separator = "\n\n─────────────────────\n\n";
  const chunks: string[] = [];
  let current = header;

  for (const block of tokenBlocks) {
    const addition = (current === header ? "\n\n" : separator) + block;
    if ((current + addition).length > MAX_LENGTH) {
      chunks.push(current);
      current = block;
    } else {
      current += addition;
    }
  }
  if (current) chunks.push(current);

  for (const chunk of chunks) {
    await sendTelegramMessage(chunk);
  }

  log.success(`[telegram] ${tokenBlocks.length} token dikirim (${chunks.length} pesan)`);
}

