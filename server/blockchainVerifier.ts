import crypto from 'crypto';
import type { UsdtChainId } from '../src/types/platform.ts';

export interface OnChainVerifyParams {
  chain: UsdtChainId;
  txHash: string;
  expectedRecipient: string;
  minAmountUsdt: number;
  expectedSender?: string;
}

export interface OnChainVerificationResult {
  outcome: 'verified' | 'pending' | 'mismatch' | 'failed';
  chain: UsdtChainId;
  txHash: string;
  confirmed: boolean;
  confirmations: number;
  blockNumber?: number;
  actualAmountUsdt?: number;
  actualSender?: string;
  actualRecipient?: string;
  explorerUrl: string;
  message: string;
}

interface ChainVerifierConfig {
  contract: string;
  decimals: number;
  defaultRpcUrl: string;
  envRpcVar: string;
}

export const USDT_CHAIN_CONTRACTS: Record<UsdtChainId, ChainVerifierConfig> = {
  TRC20: {
    contract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    decimals: 6,
    defaultRpcUrl: 'https://api.trongrid.io',
    envRpcVar: 'TRON_RPC_URL',
  },
  ERC20: {
    contract: '0xdac17f958d2ee523a2206206994597c13d831ec7',
    decimals: 6,
    defaultRpcUrl: 'https://ethereum-rpc.publicnode.com',
    envRpcVar: 'ETH_RPC_URL',
  },
  BEP20: {
    contract: '0x55d398326f99059ff775485246999027b3197955',
    decimals: 18,
    defaultRpcUrl: 'https://bsc-rpc.publicnode.com',
    envRpcVar: 'BSC_RPC_URL',
  },
  POLYGON: {
    contract: '0xc2132d05d31c914a87c6611c10748aeb04b58e8f',
    decimals: 6,
    defaultRpcUrl: 'https://polygon-bor-rpc.publicnode.com',
    envRpcVar: 'POLYGON_RPC_URL',
  },
  ARBITRUM: {
    contract: '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
    decimals: 6,
    defaultRpcUrl: 'https://arbitrum-one-rpc.publicnode.com',
    envRpcVar: 'ARBITRUM_RPC_URL',
  },
  SOL: {
    contract: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    decimals: 6,
    defaultRpcUrl: 'https://api.mainnet-beta.solana.com',
    envRpcVar: 'SOLANA_RPC_URL',
  },
  TON: {
    contract: 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs',
    decimals: 6,
    defaultRpcUrl: 'https://toncenter.com',
    envRpcVar: 'TON_API_URL',
  },
};

const ERC20_TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function getMinConfirmations(): number {
  const raw = Number(process.env.USDT_MIN_CONFIRMATIONS || 1);
  if (!Number.isFinite(raw) || raw < 1) return 1;
  return Math.min(64, Math.floor(raw));
}

function getSafeRpcUrl(chain: UsdtChainId): string {
  const cfg = USDT_CHAIN_CONTRACTS[chain];
  const envVal = (process.env[cfg.envRpcVar] || '').trim();
  const candidate = envVal || cfg.defaultRpcUrl;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return cfg.defaultRpcUrl;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return cfg.defaultRpcUrl;
  }
}

export function buildExplorerTxUrl(chain: UsdtChainId, txHash: string): string {
  const clean = encodeURIComponent(txHash.trim());
  switch (chain) {
    case 'TRC20':
      return `https://tronscan.org/#/transaction/${clean.replace(/^0x/i, '')}`;
    case 'ERC20':
      return `https://etherscan.io/tx/${clean}`;
    case 'BEP20':
      return `https://bscscan.com/tx/${clean}`;
    case 'POLYGON':
      return `https://polygonscan.com/tx/${clean}`;
    case 'ARBITRUM':
      return `https://arbiscan.io/tx/${clean}`;
    case 'SOL':
      return `https://solscan.io/tx/${clean}`;
    case 'TON':
      return `https://tonviewer.com/transaction/${clean}`;
  }
}

export function tokenUnitsToUsdt(rawAmount: bigint, decimals: number): number {
  if (rawAmount <= 0n) return 0;
  const divisor = 10n ** BigInt(decimals);
  const whole = rawAmount / divisor;
  const frac = rawAmount % divisor;
  // Keep 6 decimal places precision then round to cents-safe float
  const scale = 1_000_000n;
  const micro = (frac * scale) / divisor;
  return Number(whole) + Number(micro) / 1_000_000;
}

function decodeBase58(input: string): Uint8Array | null {
  if (!input) return null;
  let num = 0n;
  for (const ch of input) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx === -1) return null;
    num = num * 58n + BigInt(idx);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num >>= 8n;
  }
  for (const ch of input) {
    if (ch === '1') bytes.unshift(0);
    else break;
  }
  return Uint8Array.from(bytes);
}

export function tronAddressToHex(addr: string): string | null {
  const trimmed = addr.trim();
  if (/^41[0-9a-fA-F]{40}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
    return `41${trimmed.slice(2).toLowerCase()}`;
  }
  if (!trimmed.startsWith('T')) return null;
  const decoded = decodeBase58(trimmed);
  if (!decoded || decoded.length !== 25) return null;
  const payload = decoded.slice(0, 21);
  const checksum = decoded.slice(21);
  const h1 = crypto.createHash('sha256').update(payload).digest();
  const h2 = crypto.createHash('sha256').update(h1).digest();
  for (let i = 0; i < 4; i++) {
    if (h2[i] !== checksum[i]) return null;
  }
  return Buffer.from(payload).toString('hex').toLowerCase();
}

function normalizeEvmAddressFromTopic(topic?: string): string {
  if (!topic || !/^0x[0-9a-fA-F]{64}$/.test(topic)) return '';
  return `0x${topic.slice(-40).toLowerCase()}`;
}

function normalizeTonAddress(addr: string): string {
  return addr.trim().replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function fetchJsonWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export interface EvmReceiptLog {
  address?: string;
  topics?: string[];
  data?: string;
}

export interface EvmReceiptPayload {
  status?: string;
  blockNumber?: string;
  from?: string;
  logs?: EvmReceiptLog[];
}

export function evaluateEvmReceipt(params: {
  chain: Extract<UsdtChainId, 'ERC20' | 'BEP20' | 'POLYGON' | 'ARBITRUM'>;
  txHash: string;
  expectedRecipient: string;
  minAmountUsdt: number;
  expectedSender?: string;
  receipt: EvmReceiptPayload | null;
  latestBlockHex: string | null;
  minConfirmations: number;
}): OnChainVerificationResult {
  const {
    chain,
    txHash,
    expectedRecipient,
    minAmountUsdt,
    expectedSender,
    receipt,
    latestBlockHex,
    minConfirmations,
  } = params;
  const explorerUrl = buildExplorerTxUrl(chain, txHash);

  if (!receipt) {
    return {
      outcome: 'pending',
      chain,
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: `Transaction not yet indexed on ${chain}. It may still be confirming.`,
    };
  }

  if (receipt.status !== '0x1') {
    return {
      outcome: 'failed',
      chain,
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: `Transaction reverted or failed on ${chain}.`,
    };
  }

  const txBlock = receipt.blockNumber ? Number.parseInt(receipt.blockNumber, 16) : 0;
  const latestBlock = latestBlockHex ? Number.parseInt(latestBlockHex, 16) : txBlock;
  const confirmations =
    txBlock > 0 && latestBlock >= txBlock ? latestBlock - txBlock + 1 : 1;

  const cfg = USDT_CHAIN_CONTRACTS[chain];
  const targetContract = cfg.contract.toLowerCase();
  const targetRecipient = expectedRecipient.trim().toLowerCase();

  let matchedUnits = 0n;
  let actualSender = receipt.from?.toLowerCase();
  let observedOtherRecipient = '';
  let observedOtherAmount = 0;

  for (const log of receipt.logs || []) {
    if ((log.address || '').toLowerCase() !== targetContract) continue;
    const topics = log.topics || [];
    if (topics.length < 3 || (topics[0] || '').toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;
    const fromAddr = normalizeEvmAddressFromTopic(topics[1]);
    const toAddr = normalizeEvmAddressFromTopic(topics[2]);
    let rawVal = 0n;
    try {
      rawVal = BigInt(log.data || '0x0');
    } catch {
      rawVal = 0n;
    }
    if (toAddr === targetRecipient) {
      matchedUnits += rawVal;
      if (fromAddr) actualSender = fromAddr;
    } else if (rawVal > 0n) {
      observedOtherRecipient = toAddr;
      observedOtherAmount = tokenUnitsToUsdt(rawVal, cfg.decimals);
    }
  }

  if (matchedUnits === 0n) {
    return {
      outcome: 'mismatch',
      chain,
      txHash,
      confirmed: confirmations >= minConfirmations,
      confirmations,
      blockNumber: txBlock || undefined,
      actualRecipient: observedOtherRecipient || undefined,
      actualAmountUsdt: observedOtherAmount || undefined,
      actualSender,
      explorerUrl,
      message: observedOtherRecipient
        ? `On-chain USDT transfer went to ${observedOtherRecipient}, not ${expectedRecipient}.`
        : `No ${chain} USDT transfer to ${expectedRecipient} was found in this transaction.`,
    };
  }

  const actualAmountUsdt = tokenUnitsToUsdt(matchedUnits, cfg.decimals);
  if (actualAmountUsdt + 0.001 < minAmountUsdt) {
    return {
      outcome: 'mismatch',
      chain,
      txHash,
      confirmed: confirmations >= minConfirmations,
      confirmations,
      blockNumber: txBlock || undefined,
      actualAmountUsdt,
      actualRecipient: targetRecipient,
      actualSender,
      explorerUrl,
      message: `On-chain transfer amount (${actualAmountUsdt.toFixed(2)} USDT) is less than required (${minAmountUsdt.toFixed(2)} USDT).`,
    };
  }

  if (
    expectedSender &&
    /^0x[0-9a-fA-F]{40}$/.test(expectedSender.trim()) &&
    actualSender &&
    expectedSender.trim().toLowerCase() !== actualSender.toLowerCase()
  ) {
    return {
      outcome: 'mismatch',
      chain,
      txHash,
      confirmed: confirmations >= minConfirmations,
      confirmations,
      blockNumber: txBlock || undefined,
      actualAmountUsdt,
      actualRecipient: targetRecipient,
      actualSender,
      explorerUrl,
      message: `Sender address (${actualSender}) does not match expected sender (${expectedSender.trim()}).`,
    };
  }

  if (confirmations < minConfirmations) {
    return {
      outcome: 'pending',
      chain,
      txHash,
      confirmed: false,
      confirmations,
      blockNumber: txBlock || undefined,
      actualAmountUsdt,
      actualRecipient: targetRecipient,
      actualSender,
      explorerUrl,
      message: `Found ${actualAmountUsdt.toFixed(2)} USDT on ${chain} (${confirmations}/${minConfirmations} confirmations).`,
    };
  }

  return {
    outcome: 'verified',
    chain,
    txHash,
    confirmed: true,
    confirmations,
    blockNumber: txBlock || undefined,
    actualAmountUsdt,
    actualRecipient: targetRecipient,
    actualSender,
    explorerUrl,
    message: `Verified ${actualAmountUsdt.toFixed(2)} USDT on ${chain} (${confirmations} confirmation${confirmations === 1 ? '' : 's'}).`,
  };
}

async function verifyEvmOnChain(
  chain: Extract<UsdtChainId, 'ERC20' | 'BEP20' | 'POLYGON' | 'ARBITRUM'>,
  params: OnChainVerifyParams
): Promise<OnChainVerificationResult> {
  const rawHash = params.txHash.trim();
  const txHash = rawHash.startsWith('0x') ? rawHash.toLowerCase() : `0x${rawHash.toLowerCase()}`;
  const explorerUrl = buildExplorerTxUrl(chain, txHash);

  if (!/^0x[0-9a-f]{64}$/.test(txHash)) {
    return {
      outcome: 'mismatch',
      chain,
      txHash: rawHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: `${chain} transaction hash must be a 66-character 0x-prefixed hex hash.`,
    };
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(params.expectedRecipient.trim())) {
    return {
      outcome: 'mismatch',
      chain,
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: `Configured ${chain} recipient wallet address is not a valid 0x EVM address.`,
    };
  }

  const rpcUrl = getSafeRpcUrl(chain);
  const minConfirmations = getMinConfirmations();
  const [receiptResp, blockResp] = await Promise.all([
    fetchJsonWithTimeout(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getTransactionReceipt',
        params: [txHash],
      }),
    }),
    fetchJsonWithTimeout(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'eth_blockNumber',
        params: [],
      }),
    }),
  ]);

  if (!receiptResp.ok || !receiptResp.data || typeof receiptResp.data !== 'object') {
    return {
      outcome: 'pending',
      chain,
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: `${chain} RPC node unavailable right now; saved as pending for re-verification.`,
    };
  }

  const receipt = ((receiptResp.data as { result?: EvmReceiptPayload | null }).result ?? null);
  const latestBlockHex =
    blockResp.ok && blockResp.data && typeof blockResp.data === 'object'
      ? ((blockResp.data as { result?: string | null }).result ?? null)
      : null;

  return evaluateEvmReceipt({
    chain,
    txHash,
    expectedRecipient: params.expectedRecipient,
    minAmountUsdt: params.minAmountUsdt,
    expectedSender: params.expectedSender,
    receipt,
    latestBlockHex,
    minConfirmations,
  });
}

async function verifyTronOnChain(params: OnChainVerifyParams): Promise<OnChainVerificationResult> {
  const txHash = params.txHash.trim().replace(/^0x/i, '').toLowerCase();
  const explorerUrl = buildExplorerTxUrl('TRC20', txHash);

  if (!/^[0-9a-f]{64}$/.test(txHash)) {
    return {
      outcome: 'mismatch',
      chain: 'TRC20',
      txHash: params.txHash.trim(),
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'TRC20 transaction hash must be a 64-character hexadecimal string.',
    };
  }

  const expectedRecipientHex = tronAddressToHex(params.expectedRecipient);
  const contractHex = tronAddressToHex(USDT_CHAIN_CONTRACTS.TRC20.contract);
  if (!expectedRecipientHex || !contractHex) {
    return {
      outcome: 'mismatch',
      chain: 'TRC20',
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'Configured TRC20 recipient wallet address is not a valid Tron address.',
    };
  }

  const baseUrl = getSafeRpcUrl('TRC20');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = (process.env.TRONGRID_API_KEY || '').trim();
  if (apiKey) headers['TRON-PRO-API-KEY'] = apiKey;

  const [infoResp, nowBlockResp, eventsResp] = await Promise.all([
    fetchJsonWithTimeout(`${baseUrl}/wallet/gettransactioninfobyid`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ value: txHash }),
    }),
    fetchJsonWithTimeout(`${baseUrl}/wallet/getnowblock`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    }),
    fetchJsonWithTimeout(`${baseUrl}/v1/transactions/${txHash}/events`, {
      method: 'GET',
      headers,
    }),
  ]);

  if (!infoResp.ok && !eventsResp.ok) {
    return {
      outcome: 'pending',
      chain: 'TRC20',
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'TronGrid API unreachable right now; saved as pending for re-verification.',
    };
  }

  const info = (infoResp.data || {}) as {
    id?: string;
    blockNumber?: number;
    receipt?: { result?: string };
    log?: { address?: string; topics?: string[]; data?: string }[];
  };
  const nowBlock = (nowBlockResp.data || {}) as {
    block_header?: { raw_data?: { number?: number } };
  };

  if (!info.id && !Array.isArray((eventsResp.data as { data?: unknown[] } | null)?.data)) {
    return {
      outcome: 'pending',
      chain: 'TRC20',
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'TRC20 transaction not found on-chain yet. It may still be confirming.',
    };
  }

  if (info.receipt?.result && info.receipt.result !== 'SUCCESS') {
    return {
      outcome: 'failed',
      chain: 'TRC20',
      txHash,
      confirmed: false,
      confirmations: 0,
      blockNumber: info.blockNumber,
      explorerUrl,
      message: `TRC20 transaction failed on-chain (${info.receipt.result}).`,
    };
  }

  const latestBlock = nowBlock.block_header?.raw_data?.number || info.blockNumber || 0;
  const confirmations =
    info.blockNumber && latestBlock >= info.blockNumber ? latestBlock - info.blockNumber + 1 : 1;
  const minConfirmations = getMinConfirmations();

  let matchedUnits = 0n;
  let actualSender = '';
  const targetEvmTail = expectedRecipientHex.slice(2).toLowerCase();
  const contractEvmTail = contractHex.slice(2).toLowerCase();
  const transferTopicNoPrefix = ERC20_TRANSFER_TOPIC.slice(2);

  // Check decoded TronGrid v1 events first
  const eventsData = ((eventsResp.data as { data?: Array<{
    contract_address?: string;
    event_name?: string;
    result?: { from?: string; to?: string; value?: string };
  }> } | null)?.data) || [];

  for (const ev of eventsData) {
    if (ev.event_name !== 'Transfer') continue;
    const evContractHex = ev.contract_address ? tronAddressToHex(ev.contract_address) : null;
    if (evContractHex !== contractHex) continue;
    const toHex = ev.result?.to ? tronAddressToHex(ev.result.to) : null;
    const fromHex = ev.result?.from ? tronAddressToHex(ev.result.from) : null;
    if (toHex === expectedRecipientHex) {
      try {
        matchedUnits += BigInt(ev.result?.value || '0');
        if (ev.result?.from) actualSender = ev.result.from;
        else if (fromHex) actualSender = fromHex;
      } catch {
        // ignore parse issue
      }
    }
  }

  // Fallback to raw receipt logs from gettransactioninfobyid
  if (matchedUnits === 0n && Array.isArray(info.log)) {
    for (const log of info.log) {
      const logContract = (log.address || '').replace(/^41/, '').toLowerCase();
      if (logContract !== contractEvmTail) continue;
      const topics = log.topics || [];
      if (topics.length < 3 || (topics[0] || '').toLowerCase() !== transferTopicNoPrefix) continue;
      const toTail = (topics[2] || '').slice(-40).toLowerCase();
      if (toTail === targetEvmTail) {
        try {
          matchedUnits += BigInt(`0x${log.data || '0'}`);
          actualSender = `41${(topics[1] || '').slice(-40).toLowerCase()}`;
        } catch {
          // ignore
        }
      }
    }
  }

  if (matchedUnits === 0n) {
    return {
      outcome: 'mismatch',
      chain: 'TRC20',
      txHash,
      confirmed: confirmations >= minConfirmations,
      confirmations,
      blockNumber: info.blockNumber,
      actualSender: actualSender || undefined,
      explorerUrl,
      message: `No TRC20 USDT transfer to ${params.expectedRecipient} found in this transaction.`,
    };
  }

  const actualAmountUsdt = tokenUnitsToUsdt(matchedUnits, 6);
  if (actualAmountUsdt + 0.001 < params.minAmountUsdt) {
    return {
      outcome: 'mismatch',
      chain: 'TRC20',
      txHash,
      confirmed: confirmations >= minConfirmations,
      confirmations,
      blockNumber: info.blockNumber,
      actualAmountUsdt,
      actualRecipient: params.expectedRecipient,
      actualSender: actualSender || undefined,
      explorerUrl,
      message: `On-chain TRC20 transfer (${actualAmountUsdt.toFixed(2)} USDT) is below required ${params.minAmountUsdt.toFixed(2)} USDT.`,
    };
  }

  if (confirmations < minConfirmations) {
    return {
      outcome: 'pending',
      chain: 'TRC20',
      txHash,
      confirmed: false,
      confirmations,
      blockNumber: info.blockNumber,
      actualAmountUsdt,
      actualRecipient: params.expectedRecipient,
      actualSender: actualSender || undefined,
      explorerUrl,
      message: `Found ${actualAmountUsdt.toFixed(2)} USDT on TRC20 (${confirmations}/${minConfirmations} confirmations).`,
    };
  }

  return {
    outcome: 'verified',
    chain: 'TRC20',
    txHash,
    confirmed: true,
    confirmations,
    blockNumber: info.blockNumber,
    actualAmountUsdt,
    actualRecipient: params.expectedRecipient,
    actualSender: actualSender || undefined,
    explorerUrl,
    message: `Verified ${actualAmountUsdt.toFixed(2)} USDT on TRC20 (${confirmations} confirmation${confirmations === 1 ? '' : 's'}).`,
  };
}

async function verifySolanaOnChain(params: OnChainVerifyParams): Promise<OnChainVerificationResult> {
  const txHash = params.txHash.trim();
  const explorerUrl = buildExplorerTxUrl('SOL', txHash);
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(txHash)) {
    return {
      outcome: 'mismatch',
      chain: 'SOL',
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'Solana transaction signature must be a valid Base58 signature.',
    };
  }

  const rpcUrl = getSafeRpcUrl('SOL');
  const resp = await fetchJsonWithTimeout(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getTransaction',
      params: [txHash, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }],
    }),
  });

  if (!resp.ok || !resp.data || typeof resp.data !== 'object') {
    return {
      outcome: 'pending',
      chain: 'SOL',
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'Solana RPC unreachable right now; saved as pending for re-verification.',
    };
  }

  const result = (resp.data as {
    result?: {
      slot?: number;
      meta?: {
        err: unknown;
        preTokenBalances?: Array<{ accountIndex: number; mint: string; owner?: string; uiTokenAmount?: { amount?: string } }>;
        postTokenBalances?: Array<{ accountIndex: number; mint: string; owner?: string; uiTokenAmount?: { amount?: string } }>;
      };
    } | null;
  }).result;

  if (!result) {
    return {
      outcome: 'pending',
      chain: 'SOL',
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'Solana transaction not confirmed yet.',
    };
  }

  if (result.meta?.err !== null && result.meta?.err !== undefined) {
    return {
      outcome: 'failed',
      chain: 'SOL',
      txHash,
      confirmed: false,
      confirmations: 0,
      blockNumber: result.slot,
      explorerUrl,
      message: 'Solana transaction failed on-chain.',
    };
  }

  const usdtMint = USDT_CHAIN_CONTRACTS.SOL.contract;
  const recipient = params.expectedRecipient.trim();
  const preByIndex = new Map<number, bigint>();
  for (const b of result.meta?.preTokenBalances || []) {
    if (b.mint === usdtMint && b.owner === recipient) {
      preByIndex.set(b.accountIndex, BigInt(b.uiTokenAmount?.amount || '0'));
    }
  }
  let deltaUnits = 0n;
  for (const b of result.meta?.postTokenBalances || []) {
    if (b.mint === usdtMint && b.owner === recipient) {
      const post = BigInt(b.uiTokenAmount?.amount || '0');
      const pre = preByIndex.get(b.accountIndex) ?? 0n;
      if (post > pre) deltaUnits += post - pre;
    }
  }

  if (deltaUnits === 0n) {
    return {
      outcome: 'mismatch',
      chain: 'SOL',
      txHash,
      confirmed: true,
      confirmations: 1,
      blockNumber: result.slot,
      explorerUrl,
      message: `No SPL USDT transfer to ${recipient} found in this Solana transaction.`,
    };
  }

  const actualAmountUsdt = tokenUnitsToUsdt(deltaUnits, 6);
  if (actualAmountUsdt + 0.001 < params.minAmountUsdt) {
    return {
      outcome: 'mismatch',
      chain: 'SOL',
      txHash,
      confirmed: true,
      confirmations: 1,
      blockNumber: result.slot,
      actualAmountUsdt,
      actualRecipient: recipient,
      explorerUrl,
      message: `On-chain SOL USDT amount (${actualAmountUsdt.toFixed(2)}) is below required ${params.minAmountUsdt.toFixed(2)} USDT.`,
    };
  }

  return {
    outcome: 'verified',
    chain: 'SOL',
    txHash,
    confirmed: true,
    confirmations: 1,
    blockNumber: result.slot,
    actualAmountUsdt,
    actualRecipient: recipient,
    explorerUrl,
    message: `Verified ${actualAmountUsdt.toFixed(2)} USDT on Solana (slot ${result.slot ?? 'confirmed'}).`,
  };
}

async function verifyTonOnChain(params: OnChainVerifyParams): Promise<OnChainVerificationResult> {
  const txHash = params.txHash.trim();
  const explorerUrl = buildExplorerTxUrl('TON', txHash);
  if (!/^[A-Za-z0-9+/_=-]{40,128}$/.test(txHash)) {
    return {
      outcome: 'mismatch',
      chain: 'TON',
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'TON transaction hash format is invalid.',
    };
  }

  const baseUrl = getSafeRpcUrl('TON');
  const headers: Record<string, string> = {};
  const apiKey = (process.env.TONCENTER_API_KEY || '').trim();
  if (apiKey) headers['X-API-Key'] = apiKey;

  const url = `${baseUrl}/api/v3/jetton/transfers?transaction_hash=${encodeURIComponent(txHash)}&limit=20`;
  const resp = await fetchJsonWithTimeout(url, { method: 'GET', headers });
  if (!resp.ok || !resp.data || typeof resp.data !== 'object') {
    return {
      outcome: 'pending',
      chain: 'TON',
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'TON Center API unreachable right now; saved as pending for re-verification.',
    };
  }

  const transfers =
    (resp.data as {
      jetton_transfers?: Array<{
        jetton_master?: string;
        destination?: string;
        source?: string;
        amount?: string;
        transaction_aborted?: boolean;
      }>;
    }).jetton_transfers || [];

  if (transfers.length === 0) {
    return {
      outcome: 'pending',
      chain: 'TON',
      txHash,
      confirmed: false,
      confirmations: 0,
      explorerUrl,
      message: 'TON Jetton transfer not indexed yet.',
    };
  }

  const expectedMaster = normalizeTonAddress(USDT_CHAIN_CONTRACTS.TON.contract);
  const expectedDest = normalizeTonAddress(params.expectedRecipient);
  let matchedUnits = 0n;
  let actualSender = '';

  for (const jt of transfers) {
    if (jt.transaction_aborted) continue;
    const master = normalizeTonAddress(jt.jetton_master || '');
    const dest = normalizeTonAddress(jt.destination || '');
    if (master === expectedMaster && dest === expectedDest) {
      try {
        matchedUnits += BigInt(jt.amount || '0');
        if (jt.source) actualSender = jt.source;
      } catch {
        // ignore
      }
    }
  }

  if (matchedUnits === 0n) {
    return {
      outcome: 'mismatch',
      chain: 'TON',
      txHash,
      confirmed: true,
      confirmations: 1,
      explorerUrl,
      message: `No TON USDT Jetton transfer to ${params.expectedRecipient} found in this transaction.`,
    };
  }

  const actualAmountUsdt = tokenUnitsToUsdt(matchedUnits, 6);
  if (actualAmountUsdt + 0.001 < params.minAmountUsdt) {
    return {
      outcome: 'mismatch',
      chain: 'TON',
      txHash,
      confirmed: true,
      confirmations: 1,
      actualAmountUsdt,
      actualRecipient: params.expectedRecipient,
      actualSender: actualSender || undefined,
      explorerUrl,
      message: `On-chain TON USDT amount (${actualAmountUsdt.toFixed(2)}) is below required ${params.minAmountUsdt.toFixed(2)} USDT.`,
    };
  }

  return {
    outcome: 'verified',
    chain: 'TON',
    txHash,
    confirmed: true,
    confirmations: 1,
    actualAmountUsdt,
    actualRecipient: params.expectedRecipient,
    actualSender: actualSender || undefined,
    explorerUrl,
    message: `Verified ${actualAmountUsdt.toFixed(2)} USDT on TON.`,
  };
}

export async function verifyUsdtTransactionOnChain(
  params: OnChainVerifyParams
): Promise<OnChainVerificationResult> {
  try {
    switch (params.chain) {
      case 'TRC20':
        return await verifyTronOnChain(params);
      case 'ERC20':
      case 'BEP20':
      case 'POLYGON':
      case 'ARBITRUM':
        return await verifyEvmOnChain(params.chain, params);
      case 'SOL':
        return await verifySolanaOnChain(params);
      case 'TON':
        return await verifyTonOnChain(params);
    }
  } catch (err) {
    return {
      outcome: 'pending',
      chain: params.chain,
      txHash: params.txHash.trim(),
      confirmed: false,
      confirmations: 0,
      explorerUrl: buildExplorerTxUrl(params.chain, params.txHash),
      message:
        err instanceof Error && err.name === 'AbortError'
          ? `Blockchain RPC timed out for ${params.chain}; saved as pending for re-verification.`
          : `Could not reach ${params.chain} blockchain node right now; saved as pending.`,
    };
  }
}
