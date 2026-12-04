'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, makePnlAt, useMe, useMoney, useRefreshAccount } from '@/lib/client';
import { formatCompact, formatLevel, formatPct, formatPrice, formatQty, parseCompact } from '@/lib/format';

const NATIVE_PRESETS = { SOL: [0.1, 0.5, 1, 5], ETH: [0.01, 0.05, 0.1, 0.5], BNB: [0.05, 0.1, 0.5, 1] };
const FIAT_PRESETS = [10, 50, 100, 500];
const SELL_PRESETS = [0.25, 0.5, 1];
const SLIPPAGE_PRESETS = [1, 5, 10, 20];

function useDebounced(value, ms) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const num = (s) => {
  const n = parseFloat(String(s).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export default function TradePanel({ chain, token, position, onTraded }) {
  const { user, mutate: mutateMe } = useMe();
  const money = useMoney(chain);
  const refresh = useRefreshAccount();

  const [side, setSide] = useState('BUY');
  const [orderType, setOrderType] = useState('MARKET');
  const [unit, setUnit] = useState(money.preferredUnit);
  const [amount, setAmount] = useState('');
  const [fraction, setFraction] = useState(0.5);
  const [adv, setAdv] = useState(false);
  // Stop loss, take profit and limit levels are typed as market cap (e.g. "5M").
  // They're converted to a token price for the server, which triggers on price.
  const [slLevel, setSlLevel] = useState('');
  const [tpLevel, setTpLevel] = useState('');
  const [limitLevel, setLimitLevel] = useState('');
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  // Follow the header's currency / native setting, converting what's typed.
  const prevUnit = useRef(unit);
  useEffect(() => {
    const next = money.preferredUnit;
    if (next === prevUnit.current) return;
    convertAmount(prevUnit.current, next);
    prevUnit.current = next;
    setUnit(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [money.preferredUnit]);

  function convertAmount(from, to) {
    const a = num(amount);
    if (!a) return;
    const usd = money.toUsd(a, from);
    const v = usd != null ? money.fromUsd(usd, to) : null;
    if (v != null) setAmount(String(+v.toPrecision(6)));
  }

  async function toggleUnit() {
    const next = unit === 'NATIVE' ? money.currency : 'NATIVE';
    convertAmount(unit, next);
    prevUnit.current = next;
    setUnit(next);
    // Keep the header toggle in sync: it's the same account setting.
    const patch = { showNative: next === 'NATIVE' };
    await mutateMe({ user: { ...user, ...patch } }, { revalidate: false });
    await mutateMe(api('/api/settings', { method: 'PATCH', body: patch }), { revalidate: false });
  }

  async function setSlippage(v) {
    await mutateMe(api('/api/settings', { method: 'PATCH', body: { slippageTolerancePct: v } }), { revalidate: false });
  }

  // Live quote preview.
  const dAmount = useDebounced(amount, 400);
  useEffect(() => {
    setQuote(null);
    if (!user) return;
    let body;
    if (side === 'BUY' && orderType === 'MARKET' && num(dAmount) > 0) body = { side, chain, address: token.address, amount: num(dAmount), unit };
    else if (side === 'SELL' && position) body = { side, positionId: position.id, fraction };
    if (!body) return;
    let cancelled = false;
    api('/api/trade/quote', { method: 'POST', body })
      .then((r) => !cancelled && setQuote(r.quote))
      .catch((e) => !cancelled && setQuote({ ok: false, reason: e.message }));
    return () => { cancelled = true; };
    // Re-quote only when these change, not on every position refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, side, orderType, dAmount, unit, fraction, position?.id, position?.quantity, chain, token.address, user?.slippageTolerancePct, user?.feePct]);

  if (!user) {
    return (
      <div className="panel pad stack lg">
        <h3>Trade {token.symbol}</h3>
        <p className="muted">Log in to trade with your simulated balance.</p>
        <Link className="btn primary block" href={`/login?next=/token/${chain}/${token.address}`} style={{ textAlign: 'center' }}>Log in</Link>
      </div>
    );
  }

  // supply converts market cap <-> price. Without it, levels are plain prices.
  const supply = token.marketCapUsd && token.priceUsd ? token.marketCapUsd / token.priceUsd : null;
  const levelName = supply ? 'market cap' : 'price';
  const toPrice = (text) => {
    const v = parseCompact(text);
    return v > 0 ? (supply ? v / supply : v) : null;
  };
  const showLevel = (price) => formatLevel(price, supply);
  const levelInput = (price) => (supply ? formatCompact(price * supply, { symbol: '' }) : String(+price.toPrecision(6)));
  const limitPrice = orderType === 'LIMIT' ? toPrice(limitLevel) : null;
  const basePrice = orderType === 'LIMIT' ? limitPrice : token.priceUsd;
  const slPrice = adv ? toPrice(slLevel) : null;
  const tpPrice = adv ? toPrice(tpLevel) : null;
  const pctFromBase = (p) => (p && basePrice ? formatPct((p / basePrice - 1) * 100) : '');
  const presets = unit === 'NATIVE' ? NATIVE_PRESETS[money.nativeSymbol] || NATIVE_PRESETS.SOL : FIAT_PRESETS;
  const amountUsd = num(amount) ? money.toUsd(num(amount), unit) : 0;

  // The holding this buy would create, to show the P&L at the SL / TP levels.
  const holding =
    orderType === 'MARKET'
      ? quote?.ok ? { quantity: quote.quantity, costBasisUsd: quote.amountUsd } : null
      : amountUsd > 0 && limitPrice > 0 ? { quantity: (amountUsd * (1 - (user.feePct ?? 1) / 100)) / limitPrice, costBasisUsd: amountUsd } : null;
  const pnlAt = makePnlAt(user, holding || {}, token);
  const levelHint = (p) => {
    if (!p) return ' ';
    const r = pnlAt(p);
    return r ? `${money.fmt(r.pnlUsd, { sign: true })} (${formatPct(r.pnlPct, { digits: 1 })}) at ${showLevel(p)}` : `${showLevel(p)} · ${pctFromBase(p)}`;
  };

  async function submit() {
    setBusy(true);
    setMsg(null);
    try {
      if (side === 'BUY') {
        const payload = { chain, address: token.address, amount: num(amount), unit, stopLossPrice: slPrice, takeProfitPrice: tpPrice };
        if (orderType === 'LIMIT') {
          await api('/api/orders', { method: 'POST', body: { ...payload, triggerPriceUsd: limitPrice } });
          setMsg({ ok: true, text: `Limit order placed at ${showLevel(limitPrice)} ${supply ? 'MCap' : ''}` });
        } else {
          const r = await api('/api/trade/buy', { method: 'POST', body: payload });
          setMsg({ ok: true, text: `Bought ${formatQty(r.quote.quantity)} ${token.symbol} at ${formatPrice(r.quote.execPriceUsd)}` });
        }
        setAmount('');
      } else {
        const r = await api('/api/trade/sell', { method: 'POST', body: { positionId: position.id, fraction } });
        setMsg({ ok: true, text: `Sold for ${money.fmt(r.quote.amountUsd)} · P&L ${money.fmt(r.realizedPnlUsd, { sign: true })}` });
      }
      refresh();
      onTraded?.();
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }

  const canSubmit =
    !busy &&
    (side === 'SELL'
      ? Boolean(position) && quote?.ok
      : num(amount) > 0 && (orderType === 'LIMIT' ? limitPrice > 0 : quote?.ok));

  return (
    <div className="panel pad stack lg">
      <div className="tabs full buy-sell">
        <button className={`buy ${side === 'BUY' ? 'on' : ''}`} onClick={() => setSide('BUY')}>Buy</button>
        <button className={`sell ${side === 'SELL' ? 'on' : ''}`} onClick={() => setSide('SELL')}>Sell</button>
      </div>

      {side === 'BUY' && (
        <>
          <div className="row between">
            <div className="tabs">
              <button className={orderType === 'MARKET' ? 'on' : ''} onClick={() => setOrderType('MARKET')}>Market</button>
              <button className={orderType === 'LIMIT' ? 'on' : ''} onClick={() => setOrderType('LIMIT')}>Limit</button>
            </div>
            <span className="small muted">Balance {money.fmt(user.balanceUsd)}</span>
          </div>

          <div className="stack">
            <div className="amount-box">
              <input inputMode="decimal" placeholder={`Amount in ${money.unitLabel(unit)}`} value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button className="unit" onClick={toggleUnit} title="Switch between your currency and the native coin">
                {money.unitLabel(unit)} ⇄
              </button>
            </div>
            <div className="preset-row">
              {presets.map((p) => (
                <button key={p} className="btn" onClick={() => setAmount(String(p))}>
                  {unit === 'NATIVE' ? p : `${money.unitSymbol(unit)}${p}`}
                </button>
              ))}
            </div>
            {unit !== 'USD' && amountUsd > 0 && <div className="kv"><span>≈ in USD</span><b>${amountUsd.toFixed(2)}</b></div>}
          </div>

          {orderType === 'LIMIT' && (
            <label className="stack">
              <span className="small muted">Buy when {levelName} falls to (USD)</span>
              <input type="text" placeholder={`now ${levelInput(token.priceUsd)}${supply ? ' (e.g. 500K, 2M)' : ''}`} value={limitLevel} onChange={(e) => setLimitLevel(e.target.value)} />
              <div className="row wrap">
                {[-10, -25, -50].map((p) => <button key={p} className="btn sm" onClick={() => setLimitLevel(levelInput(token.priceUsd * (1 + p / 100)))}>{p}%</button>)}
                {limitPrice > 0 && <span className="small muted">{showLevel(limitPrice)} · {formatPct((limitPrice / token.priceUsd - 1) * 100)} from now</span>}
              </div>
            </label>
          )}

          <label className="toggle small"><input type="checkbox" checked={adv} onChange={(e) => setAdv(e.target.checked)} /> Stop loss / take profit</label>
          {adv && !holding && <span className="small faint">Enter an amount to see what you’d make or lose at each level.</span>}
          {adv && (
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="stack">
                <span className="small muted">Stop loss {supply ? 'MCap' : 'price'}</span>
                <input type="text" placeholder={basePrice ? levelInput(basePrice * 0.8) : ''} value={slLevel} onChange={(e) => setSlLevel(e.target.value)} />
                <div className="row wrap" style={{ gap: 4 }}>
                  {[-10, -25, -50].map((p) => <button key={p} className="btn sm" disabled={!basePrice} onClick={() => setSlLevel(levelInput(basePrice * (1 + p / 100)))}>{p}%</button>)}
                </div>
                <span className="small down">{levelHint(slPrice)}</span>
              </div>
              <div className="stack">
                <span className="small muted">Take profit {supply ? 'MCap' : 'price'}</span>
                <input type="text" placeholder={basePrice ? levelInput(basePrice * 1.5) : ''} value={tpLevel} onChange={(e) => setTpLevel(e.target.value)} />
                <div className="row wrap" style={{ gap: 4 }}>
                  {[25, 50, 100].map((p) => <button key={p} className="btn sm" disabled={!basePrice} onClick={() => setTpLevel(levelInput(basePrice * (1 + p / 100)))}>+{p}%</button>)}
                </div>
                <span className="small up">{levelHint(tpPrice)}</span>
              </div>
            </div>
          )}
        </>
      )}

      {side === 'SELL' && (
        position ? (
          <div className="stack">
            <div className="kv"><span>Holding</span><b>{formatQty(position.quantity)} {token.symbol}</b></div>
            <div className="kv"><span>Value</span><b>{money.fmt(position.valueUsd)}</b></div>
            <div className="preset-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              {SELL_PRESETS.map((f) => (
                <button key={f} className={`btn ${fraction === f ? 'primary' : ''}`} onClick={() => setFraction(f)}>{f * 100}%</button>
              ))}
            </div>
          </div>
        ) : (
          <p className="muted">You don&apos;t hold any {token.symbol}.</p>
        )
      )}

      {quote && (
        <div className="stack">
          {quote.ok === false && <div className="error">{quote.reason}</div>}
          {quote.quantity != null && (
            <>
              {side === 'BUY' ? (
                <div className="kv"><span>You receive ≈</span><b>{formatQty(quote.quantity)} {token.symbol}</b></div>
              ) : (
                <div className="kv"><span>You receive ≈</span><b>{money.fmt(quote.amountUsd)}</b></div>
              )}
              <div className="kv"><span>Fill price</span><b>{formatPrice(quote.execPriceUsd)}</b></div>
              <div className="kv">
                <span>Price impact</span>
                <b className={quote.priceImpactPct > 5 ? 'down' : quote.priceImpactPct > 1 ? 'warn' : ''}>{formatPct(quote.priceImpactPct, { sign: false })}</b>
              </div>
              <div className="kv"><span>Fee ({user.feePct}%)</span><b>{money.fmt(quote.feeUsd)}</b></div>
            </>
          )}
        </div>
      )}

      <div className="row between small muted">
        <span>Slippage tolerance</span>
        <div className="tabs">
          {SLIPPAGE_PRESETS.map((v) => (
            <button key={v} className={user.slippageTolerancePct === v ? 'on' : ''} onClick={() => setSlippage(v)}>{v}%</button>
          ))}
        </div>
      </div>

      <button className={`btn block ${side === 'BUY' ? 'buy' : 'sell'}`} disabled={!canSubmit} onClick={submit}>
        {busy ? 'Executing…' : side === 'BUY' ? (orderType === 'LIMIT' ? `Place limit buy` : `Buy ${token.symbol}`) : `Sell ${fraction * 100}%`}
      </button>
      {msg && <div className={msg.ok ? 'up small' : 'error'}>{msg.text}</div>}
      {!user.realismMode && <div className="faint small">Realism mode is off: no price impact is simulated.</div>}
    </div>
  );
}
