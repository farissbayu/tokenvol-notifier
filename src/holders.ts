import { log } from "./logger";
import type { HolderInfo, TopHoldersResult } from "./types";
import { config } from "./config";

interface RpcResponse<T> {
  jsonrpc: string;
  id: number;
  result?: T;
  error?: { code: number; message: string };
}

async function rpcCall<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(config.helius.rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const data = (await res.json()) as RpcResponse<T>;
  if (data.error) throw new Error(`RPC error: ${data.error.message}`);
  if (data.result === undefined) throw new Error("RPC result undefined");

  return data.result;
}

/**
 * Ambil top 20 holders dan deteksi Meteora DLMM via pencocokan pool address.
 * Hanya 2 RPC call (tanpa call ke-3 untuk cek program owner).
 *
 * Dasar: owner wallet posisi LP DLMM = pool.address itu sendiri (PDA).
 * Terbukti dari pengujian 7 token, 0 mismatch vs metode program-owner check.
 */
export async function fetchTopHolders(
  mint: string,
  poolAddresses: Set<string>
): Promise<TopHoldersResult | null> {
  const tStart = Date.now();
  log.debug(`[holders] ${mint.slice(0, 8)}... fetchTopHolders mulai`);

  try {
    // 1. Ambil 20 token account terbesar
    const t1 = Date.now();
    const largestResult = await rpcCall<{
      value: Array<{
        address: string;
        uiAmount: number;
        decimals: number;
        amount: string;
        uiAmountString: string;
      }>;
    }>("getTokenLargestAccounts", [mint]);
    log.debug(`[holders] ${mint.slice(0, 8)}... getTokenLargestAccounts ${Date.now() - t1}ms`);

    const largest = largestResult.value;
    if (!largest || largest.length === 0) {
      log.warn(`[holders] Tidak ada holder untuk mint ${mint}`);
      return null;
    }

    const tokenAccounts = largest.map((a) => a.address);

    // 2. Resolve owner wallet untuk tiap token account
    const t2 = Date.now();
    const accountsInfo = await rpcCall<{
      value: Array<{
        data?: { parsed?: { info?: { owner?: string } } };
      } | null>;
    }>("getMultipleAccounts", [tokenAccounts, { encoding: "jsonParsed" }]);
    log.debug(`[holders] ${mint.slice(0, 8)}... getMultipleAccounts (owners) ${Date.now() - t2}ms`);

    const owners: (string | null)[] = accountsInfo.value.map((info) => {
      return info?.data?.parsed?.info?.owner ?? null;
    });

    // 3. Susun hasil — cocokkan owner wallet dengan pool address set (tanpa RPC ke-3)
    const holders: HolderInfo[] = largest.map((acc, idx) => {
      const owner = owners[idx] ?? null;
      const label = owner && poolAddresses.has(owner) ? "Meteora DLMM" : null;
      return {
        rank: idx + 1,
        tokenAccount: acc.address,
        ownerWallet: owner,
        amount: acc.uiAmountString,
        label,
      };
    });

    const meteoraRanks = holders
      .filter((h) => h.label === "Meteora DLMM")
      .map((h) => h.rank);

    const totalMs = Date.now() - tStart;
    log.info(
      `[holders] ${mint.slice(0, 8)}... — Meteora DLMM di top20: ${
        meteoraRanks.length > 0
          ? meteoraRanks.map((r) => `#${r}`).join(", ")
          : "tidak ada"
      }`
    );
    log.debug(`[holders] ${mint.slice(0, 8)}... selesai dalam ${totalMs}ms (2 RPC call)`);

    return {
      hasMeteoraDlmm: meteoraRanks.length > 0,
      meteoraRanks,
      holders,
    };
  } catch (err) {
    log.error(`[holders] Gagal fetch top holders untuk ${mint}`, err);
    return null;
  }
}
