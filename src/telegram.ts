import { config } from "./config";
import { log } from "./logger";

const MAX_LENGTH = 4000; // batas aman di bawah limit Telegram 4096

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
async function sendMessage(html: string): Promise<void> {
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
 * Kirim daftar blok pesan ke Telegram.
 * Blok digabung per chunk ≤ MAX_LENGTH karakter.
 * Kalau Telegram tidak diaktifkan, tidak melakukan apa-apa.
 */
export async function sendBatchedAlerts(
  header: string,
  tokenBlocks: string[]
): Promise<void> {
  if (!config.telegram.enabled) return;
  if (tokenBlocks.length === 0) return;

  // Gabung semua blok dengan separator, lalu chunk per MAX_LENGTH
  const separator = "\n\n─────────────────────\n\n";
  const chunks: string[] = [];
  let current = header;

  for (const block of tokenBlocks) {
    const addition = (current === header ? "\n\n" : separator) + block;
    if ((current + addition).length > MAX_LENGTH) {
      // Simpan chunk saat ini, mulai chunk baru tanpa header
      chunks.push(current);
      current = block;
    } else {
      current += addition;
    }
  }
  if (current) chunks.push(current);

  for (const chunk of chunks) {
    await sendMessage(chunk);
  }

  log.success(`[telegram] ${tokenBlocks.length} token dikirim (${chunks.length} pesan)`);
}
