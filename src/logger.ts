// ANSI color codes — tanpa dependensi eksternal
const R = "\x1b[0m";   // reset
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const MAGENTA = "\x1b[35m";
const WHITE = "\x1b[37m";

function timestamp(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

export const log = {
  info(msg: string) {
    console.log(`${DIM}[${timestamp()}]${R} ${WHITE}${msg}${R}`);
  },

  success(msg: string) {
    console.log(`${DIM}[${timestamp()}]${R} ${GREEN}${msg}${R}`);
  },

  warn(msg: string) {
    console.warn(`${DIM}[${timestamp()}]${R} ${YELLOW}⚠ ${msg}${R}`);
  },

  error(msg: string, err?: unknown) {
    const detail = err instanceof Error ? ` — ${err.message}` : err ? ` — ${String(err)}` : "";
    console.error(`${DIM}[${timestamp()}]${R} ${RED}✖ ${msg}${detail}${R}`);
  },

  alert(lines: string[]) {
    const border = `${MAGENTA}${"─".repeat(60)}${R}`;
    console.log(`\n${border}`);
    for (const line of lines) {
      console.log(`${BOLD}${CYAN}  ${line}${R}`);
    }
    console.log(`${border}\n`);
  },

  section(msg: string) {
    console.log(`\n${BOLD}${YELLOW}▶ ${msg}${R}`);
  },
};
