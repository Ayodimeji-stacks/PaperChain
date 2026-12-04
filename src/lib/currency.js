// Display currency for the user's own money (balance, P&L, buy amounts, fees).
// Market data (token price, market cap, liquidity, charts) always stays in USD.

import { cached, fetchJson } from './pricing/http.js';
import { getNativePriceUsd, getChain } from './pricing/index.js';

export const FIATS = ['USD', 'GBP', 'EUR'];
export const FIAT_SYMBOL = { USD: '$', GBP: '£', EUR: '€' };

// Used only if the rates service is down.
const FALLBACK_RATES = { USD: 1, GBP: 0.79, EUR: 0.92 };

/** Units of each fiat per 1 USD, from the ECB via frankfurter.app. Cached for an hour. */
export async function getFiatRates() {
  return cached('fiat-rates', 3_600_000, async () => {
    try {
      const data = await fetchJson('https://api.frankfurter.app/latest?from=USD&to=GBP,EUR', { timeoutMs: 5000 });
      return { USD: 1, GBP: data.rates.GBP, EUR: data.rates.EUR };
    } catch (err) {
      console.warn('[currency] using fallback fiat rates:', err.message);
      return FALLBACK_RATES;
    }
  });
}

/**
 * Convert an amount in `unit` to USD. `unit` is USD, GBP, EUR or NATIVE
 * (the native coin of `chain`).
 */
export async function toUsd(amount, unit, chain) {
  if (unit === 'NATIVE') return amount * (await getNativePriceUsd(chain));
  const rates = await getFiatRates();
  if (!rates[unit]) throw new Error(`Unsupported currency: ${unit}`);
  return amount / rates[unit];
}

/** Everything the browser needs to display the user's money in any unit. */
export async function getDisplayRates(chain = 'solana') {
  const [fiat, nativeUsd] = await Promise.all([getFiatRates(), getNativePriceUsd(chain).catch(() => null)]);
  return { fiat, native: { symbol: getChain(chain).native, priceUsd: nativeUsd, chain } };
}
