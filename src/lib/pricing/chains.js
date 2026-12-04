// Supported chains. Adding a chain is one entry here, as long as DexScreener
// and GeckoTerminal cover it.

export const CHAINS = {
  solana: {
    id: 'solana',
    name: 'Solana',
    native: 'SOL',
    wrappedNative: 'So11111111111111111111111111111111111111112',
    dexscreener: 'solana',
    gecko: 'solana',
    explorer: (a) => `https://solscan.io/token/${a}`,
  },
  ethereum: {
    id: 'ethereum',
    name: 'Ethereum',
    native: 'ETH',
    wrappedNative: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    dexscreener: 'ethereum',
    gecko: 'eth',
    explorer: (a) => `https://etherscan.io/token/${a}`,
  },
  base: {
    id: 'base',
    name: 'Base',
    native: 'ETH',
    wrappedNative: '0x4200000000000000000000000000000000000006',
    dexscreener: 'base',
    gecko: 'base',
    explorer: (a) => `https://basescan.org/token/${a}`,
  },
  bsc: {
    id: 'bsc',
    name: 'BNB Chain',
    native: 'BNB',
    wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    dexscreener: 'bsc',
    gecko: 'bsc',
    explorer: (a) => `https://bscscan.com/token/${a}`,
  },
};

export const CHAIN_IDS = Object.keys(CHAINS);

export function getChain(id) {
  const c = CHAINS[id];
  if (!c) throw new Error(`Unsupported chain: ${id}`);
  return c;
}

export const isSolanaAddress = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
export const isEvmAddress = (s) => /^0x[0-9a-fA-F]{40}$/.test(s);

/** Candle timeframes (see intervals.js). */
export { INTERVALS, INTERVAL_DEFS } from './intervals.js';

/** Only Solana Tracker has second-level candles; GeckoTerminal starts at 1 minute. */
export const hasSecondCandles = (chain) => chain === 'solana';
