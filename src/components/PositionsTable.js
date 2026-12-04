'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';
import { api, useMoney, usePnlAt, useRefreshAccount } from '@/lib/client';
import { formatCompact, formatLevel, formatPct, formatPrice, formatQty, parseCompact, pnlClass, timeAgo } from '@/lib/format';

function Money({ usd, native, chain, sign }) {
  const money = useMoney(chain);
  return money.fmt(usd, { native: money.showNative ? native : undefined, sign });
}

/** "-£42.10 (-35%)": the P&L if this position closed at `priceUsd`. */
function PnlAt({ position, priceUsd }) {
  const money = useMoney(position.chain);
  const r = usePnlAt(position, position)(priceUsd);
  if (!r) return null;
  return <span className={pnlClass(r.pnlUsd)}>{money.fmt(r.pnlUsd, { sign: true })} ({formatPct(r.pnlPct, { digits: 1 })})</span>;
}

function LevelCell({ position, priceUsd, cls }) {
  if (!priceUsd) return <span className="faint">—</span>;
  return (
    <div>
      <b><PnlAt position={position} priceUsd={priceUsd} /></b>
      <div className={`small ${cls}`} style={{ opacity: 0.75 }}>at {formatLevel(priceUsd, position.supply)}</div>
    </div>
  );
}

function TriggerEditor({ position, onDone }) {
  // Levels are edited as market cap when supply is known, else as price.
  const supply = position.supply;
  const toInput = (price) => (price == null ? '' : supply ? formatCompact(price * supply, { symbol: '' }) : String(price));
  const toPrice = (text) => {
    if (String(text).trim() === '') return null;
    const v = parseCompact(text);
    if (!(v > 0)) throw new Error(`"${text}" is not a valid ${supply ? 'market cap' : 'price'}`);
    return supply ? v / supply : v;
  };
  const preview = (text) => {
    try { return toPrice(text); } catch { return null; }
  };
  const [sl, setSl] = useState(toInput(position.stopLossPrice));
  const [tp, setTp] = useState(toInput(position.takeProfitPrice));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useRefreshAccount();

  async function save() {
    setBusy(true);
    setErr('');
    try {
      await api(`/api/positions/${position.id}`, {
        method: 'PATCH',
        body: { stopLossPrice: toPrice(sl), takeProfitPrice: toPrice(tp) },
      });
      refresh();
      onDone();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ padding: '8px 0' }}>
      <div className="row wrap">
        <span className="small muted">{supply ? `MCap now ${formatLevel(position.priceUsd, supply)}` : `Price now ${formatPrice(position.priceUsd)}`}</span>
        <input type="text" placeholder={supply ? 'Stop loss MCap, e.g. 800K' : 'Stop loss price (USD)'} value={sl} onChange={(e) => setSl(e.target.value)} />
        <input type="text" placeholder={supply ? 'Take profit MCap, e.g. 5M' : 'Take profit price (USD)'} value={tp} onChange={(e) => setTp(e.target.value)} />
        <button className="btn sm primary" disabled={busy} onClick={save}>Save</button>
        <button className="btn sm ghost" onClick={onDone}>Cancel</button>
        <span className="small faint">Leave empty to remove</span>
      </div>
      {(preview(sl) || preview(tp)) && (
        <div className="row wrap small">
          {preview(sl) && <span>Stop loss: <PnlAt position={position} priceUsd={preview(sl)} /></span>}
          {preview(tp) && <span>Take profit: <PnlAt position={position} priceUsd={preview(tp)} /></span>}
        </div>
      )}
      {err && <div className="error">{err}</div>}
    </div>
  );
}

export default function PositionsTable({ positions, showToken = true }) {
  const [editing, setEditing] = useState(null);
  const [selling, setSelling] = useState(null);
  const [err, setErr] = useState('');
  const refresh = useRefreshAccount();

  async function sell(p, fraction) {
    setSelling(`${p.id}:${fraction}`);
    setErr('');
    try {
      await api('/api/trade/sell', { method: 'POST', body: { positionId: p.id, fraction } });
      refresh();
    } catch (e) {
      setErr(`${p.symbol}: ${e.message}`);
    } finally {
      setSelling(null);
    }
  }

  if (!positions?.length) return <div className="empty">No open positions</div>;

  return (
    <div className="table-wrap">
      {err && <div className="error" style={{ padding: '8px 10px' }}>{err}</div>}
      <table>
        <thead>
          <tr>
            {showToken && <th>Token</th>}
            <th className="num">Holding</th>
            <th className="num">Avg entry</th>
            <th className="num">Price</th>
            <th className="num">Cost</th>
            <th className="num">Value</th>
            <th className="num">Unrealized P&amp;L</th>
            <th className="num">If SL hits</th>
            <th className="num">If TP hits</th>
            <th className="num">Opened</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => (
            <Fragment key={p.id}>
              <tr>
                {showToken && (
                  <td>
                    <Link href={`/token/${p.chain}/${p.tokenAddress}`} className="row">
                      <b>{p.symbol}</b> <span className="chip">{p.chain}</span>
                    </Link>
                  </td>
                )}
                <td className="num">{formatQty(p.quantity)}</td>
                <td className="num">{formatPrice(p.avgEntryPriceUsd)}</td>
                <td className="num">{formatPrice(p.priceUsd)}</td>
                <td className="num"><Money usd={p.costBasisUsd} chain={p.chain} /></td>
                <td className="num" title={`If sold now after impact and fees: ${p.exitValueUsd?.toFixed(2)} USD`}>
                  <Money usd={p.valueUsd} chain={p.chain} />
                </td>
                <td className={`num ${pnlClass(p.unrealizedPnlUsd)}`}>
                  <Money usd={p.unrealizedPnlUsd} native={p.unrealizedPnlNative} chain={p.chain} sign /> <span className="small">({formatPct(p.unrealizedPnlPct)})</span>
                </td>
                <td className="num"><LevelCell position={p} priceUsd={p.stopLossPrice} cls="down" /></td>
                <td className="num"><LevelCell position={p} priceUsd={p.takeProfitPrice} cls="up" /></td>
                <td className="num muted">{timeAgo(p.openedAt)}</td>
                <td className="num">
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <button className="btn sm" onClick={() => setEditing(editing === p.id ? null : p.id)}>SL/TP</button>
                    {[0.25, 0.5, 1].map((f) => (
                      <button key={f} className="btn sm sell" disabled={Boolean(selling)} onClick={() => sell(p, f)}>
                        {selling === `${p.id}:${f}` ? '…' : f === 1 ? 'Close' : `${f * 100}%`}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
              {editing === p.id && (
                <tr>
                  <td colSpan={showToken ? 11 : 10}><TriggerEditor position={p} onDone={() => setEditing(null)} /></td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
