import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildExplorerTxUrl,
  tokenUnitsToUsdt,
  verifyUsdtTransactionOnChain,
} from '../server/blockchainVerifier.ts';
import {
  getSupabaseSyncDiagnostics,
  isSupabaseConfigured,
} from '../server/supabaseSync.ts';

describe('Blockchain USDT on-chain verifier', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('converts token base units accurately for 6 and 18 decimals', () => {
    expect(tokenUnitsToUsdt(25_500_000n, 6)).toBe(25.5);
    expect(tokenUnitsToUsdt(12_340_000_000_000_000_000n, 18)).toBe(12.34);
    expect(tokenUnitsToUsdt(0n, 6)).toBe(0);
  });

  it('builds valid blockchain explorer URLs for all 7 supported chains', () => {
    expect(buildExplorerTxUrl('TRC20', 'abc123')).toContain('tronscan.org/#/transaction/abc123');
    expect(buildExplorerTxUrl('ERC20', '0xdef')).toContain('etherscan.io/tx/0xdef');
    expect(buildExplorerTxUrl('BEP20', '0xdef')).toContain('bscscan.com/tx/0xdef');
    expect(buildExplorerTxUrl('POLYGON', '0xdef')).toContain('polygonscan.com/tx/0xdef');
    expect(buildExplorerTxUrl('ARBITRUM', '0xdef')).toContain('arbiscan.io/tx/0xdef');
    expect(buildExplorerTxUrl('SOL', '5solsig')).toContain('solscan.io/tx/5solsig');
    expect(buildExplorerTxUrl('TON', 'tonhash')).toContain('tonviewer.com/transaction/tonhash');
  });

  it('rejects malformed tx hashes cleanly as mismatch before making RPC calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const evmRes = await verifyUsdtTransactionOnChain({
      chain: 'ERC20',
      txHash: 'not-a-valid-evm-hash',
      expectedRecipient: '0x1234567890123456789012345678901234567890',
      minAmountUsdt: 10,
    });
    expect(evmRes.outcome).toBe('mismatch');
    expect(evmRes.confirmed).toBe(false);

    const tronRes = await verifyUsdtTransactionOnChain({
      chain: 'TRC20',
      txHash: 'short',
      expectedRecipient: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',
      minAmountUsdt: 10,
    });
    expect(tronRes.outcome).toBe('mismatch');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('verifies a confirmed ERC20 USDT Transfer log matching recipient and amount', async () => {
    const recipient = '0x1111111111111111111111111111111111111111';
    const sender = '0x2222222222222222222222222222222222222222';
    const txHash = `0x${'a'.repeat(64)}`;
    const paddedSender = `0x000000000000000000000000${sender.slice(2)}`;
    const paddedRecipient = `0x000000000000000000000000${recipient.slice(2)}`;
    // 15.00 USDT = 15_000_000 = 0xe4e1c0
    const amountHex = `0x${(15_000_000n).toString(16).padStart(64, '0')}`;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.method === 'eth_getTransactionReceipt') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              status: '0x1',
              blockNumber: '0x10',
              logs: [
                {
                  address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
                  topics: [
                    '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
                    paddedSender,
                    paddedRecipient,
                  ],
                  data: amountHex,
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (body.method === 'eth_blockNumber') {
        return new Response(
          JSON.stringify({ jsonrpc: '2.0', id: body.id, result: '0x15' }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const result = await verifyUsdtTransactionOnChain({
      chain: 'ERC20',
      txHash,
      expectedRecipient: recipient,
      minAmountUsdt: 15,
    });

    expect(result.outcome).toBe('verified');
    expect(result.confirmed).toBe(true);
    expect(result.confirmations).toBe(6); // 0x15 - 0x10 + 1 = 21 - 16 + 1 = 6
    expect(result.actualAmountUsdt).toBe(15);
    expect(result.actualRecipient?.toLowerCase()).toBe(recipient);
  });
});

describe('Supabase sync diagnostics', () => {
  it('reports diagnostics cleanly without throwing when env vars are missing or present', () => {
    const diag = getSupabaseSyncDiagnostics();
    expect(typeof diag.configured).toBe('boolean');
    expect(diag.configured).toBe(isSupabaseConfigured());
  });
});
