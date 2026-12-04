'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { createChart, BaselineSeries, ColorType } from 'lightweight-charts';
import { useMoney } from '@/lib/client';
import { duration, formatPct, pnlClass, timeAgo } from '@/lib/format';
import PositionsTable from '@/components/PositionsTable';
import OrdersTable from '@/components/OrdersTable';

const RANGES = { '1d': 1, '7d': 7, '30d': 30, Max: Infinity };

function PnlCurve({ points, money }) {
  const el = useRef(null);
  const [range, setRange] = useState('Max');
  const data = useMemo(() => {
    const cutoff = Date.now() - RANGES[range] * 86_400_000;
    const seen = new Map();
    for (const p of points) {
      const t = Math.floor(new Date(p.time).getTime() / 1000);
      if (t * 1000 >= cutoff) seen.set(t, money.fromUsd(p.pnlUsd, money.preferredUnit) ?? p.pnlUsd); // one point per second
    }
    return [...seen].map(([time, value]) => ({ time, value }));
  }, [points, range, money.preferredUnit]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!data.length) return;
    const chart = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8a93a6' },
      grid: { vertLines: { visible: false }, horzLines: { color: '#1a2030' } },
      rightPriceScale: { borderColor: '#1f2633' },
      timeScale: { borderColor: '#1f2633', timeVisible: true },
    });
    const s = chart.addSeries(BaselineSeries, {
      baseValue: { type: 'price', price: 0 },
      topLineColor: '#16c784', topFillColor1: 'rgba(22,199,132,.25)', topFillColor2: 'rgba(22,199,132,0)',
      bottomLineColor: '#ea3943', bottomFillColor1: 'rgba(234,57,67,0)', bottomFillColor2: 'rgba(234,57,67,.25)',
    });
    s.setData(data);
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [data]);

  return (
    <div className="panel pad stack">
      <div className="row between">
        <h3>Realized P&amp;L</h3>
        <div className="tabs">
          {Object.keys(RANGES).map((r) => <button key={r} className={range === r ? 'on' : ''} onClick={() => setRange(r)}>{r}</button>)}
        </div>
      </div>
      <div style={{ height: 200, position: 'relative' }}>
        {data.length ? <div ref={el} style={{ position: 'absolute', inset: 0 }} /> : <div className="empty">Close a trade to see your P&amp;L curve</div>}
      </div>
    </div>
  );
}

function History({ history }) {
  const [q, setQ] = useState('');
  const rows = history.filter((h) => !q || `${h.symbol} ${h.name} ${h.tokenAddress}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="panel">
      <div className="row between" style={{ padding: 12 }}>
        <h3>Trade history</h3>
        <input type="text" placeholder="Search by token" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!rows.length ? <div className="empty">No closed trades yet</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Token</th><th className="num">Bought</th><th className="num">Sold</th><th className="num">P&amp;L</th><th>Exit</th><th className="num">Held</th><th className="num">Closed</th></tr>
            </thead>
            <tbody>
              {rows.map((h) => <HistoryRow key={h.id} h={h} />)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function HistoryRow({ h }) {
  const money = useMoney(h.chain);
  const n = (usd, native) => money.fmt(usd, { native: money.showNative ? native : undefined });
  return (
    <tr>
      <td><Link href={`/token/${h.chain}/${h.tokenAddress}`}><b>{h.symbol}</b> <span className="chip">{h.chain}</span></Link></td>
      <td className="num">{money.fmt(h.boughtUsd)}</td>
      <td className="num">{money.fmt(h.soldUsd)}</td>
      <td className={`num ${pnlClass(h.realizedPnlUsd)}`}>{money.fmt(h.realizedPnlUsd, { sign: true, native: money.showNative ? h.realizedPnlNative : undefined })} <span className="small">({formatPct(h.realizedPnlPct)})</span></td>
      <td className="small muted">{h.exitTrigger === 'MANUAL' ? 'Manual' : h.exitTrigger === 'STOP_LOSS' ? <span className="down">Stop loss</span> : <span className="up">Take profit</span>}</td>
      <td className="num muted">{duration(h.openedAt, h.closedAt)}</td>
      <td className="num muted">{timeAgo(h.closedAt)} ago</td>
    </tr>
  );
}

export default function Portfolio() {
  const { data, error, isLoading } = useSWR('/api/portfolio', { refreshInterval: 10_000 });
  const money = useMoney('solana');

  if (isLoading) return <div className="empty">Loading portfolio…</div>;
  if (error) return <div className="empty error">{error.message}</div>;

  const s = data.stats;
  const totalPnl = data.realizedPnlUsd + data.unrealizedPnlUsd;
  const maxBucket = Math.max(1, ...Object.values(s.holdBuckets));

  return (
    <div className="stack lg">
      <div className="row between">
        <h1 className="page-title">Portfolio</h1>
        <span className="small muted">Simulated funds · showing in {money.showNative ? `${money.nativeSymbol} (P&L per position uses its own chain's coin)` : money.currency}</span>
      </div>

      <div className="cards">
        <div className="card"><div className="label">Available balance</div><div className="value">{money.fmt(data.balanceUsd)}</div>{data.reservedUsd > 0 && <div className="sub">+ {money.fmt(data.reservedUsd)} in open orders</div>}</div>
        <div className="card"><div className="label">Total equity</div><div className="value">{money.fmt(data.equityUsd)}</div><div className={`sub ${pnlClass(data.equityUsd - data.startingBalanceUsd)}`}>{formatPct(((data.equityUsd - data.startingBalanceUsd) / data.startingBalanceUsd) * 100)} since start</div></div>
        <div className="card"><div className="label">Total P&amp;L</div><div className={`value ${pnlClass(totalPnl)}`}>{money.fmt(totalPnl, { sign: true })}</div><div className="sub">Realized {money.fmt(data.realizedPnlUsd, { sign: true })} · Open {money.fmt(data.unrealizedPnlUsd, { sign: true })}</div></div>
        <div className="card"><div className="label">Win rate</div><div className="value">{formatPct(s.winRatePct, { sign: false, digits: 1 })}</div><div className="sub"><span className="up">{s.wins}W</span> / <span className="down">{s.losses}L</span> of {s.trades} trades</div></div>
        <div className="card"><div className="label">Profit factor</div><div className="value">{Number.isFinite(s.profitFactor) ? s.profitFactor.toFixed(2) : '∞'}</div><div className="sub">Gross wins ÷ gross losses</div></div>
        <div className="card"><div className="label">Payoff ratio</div><div className="value">{s.payoffRatio ? s.payoffRatio.toFixed(2) : '—'}</div><div className="sub">Median win ÷ median loss</div></div>
        <div className="card"><div className="label">Avg win / loss</div><div className="value" style={{ fontSize: 16 }}><span className="up">{money.fmt(s.avgWinUsd)}</span> / <span className="down">{money.fmt(s.avgLossUsd)}</span></div></div>
        <div className="card"><div className="label">Best / worst trade</div><div className="value" style={{ fontSize: 16 }}><span className="up">{money.fmt(s.bestTradeUsd, { sign: true })}</span> / <span className="down">{money.fmt(s.worstTradeUsd)}</span></div></div>
        <div className="card"><div className="label">Max drawdown</div><div className="value down">{money.fmt(-s.maxDrawdownUsd)}</div><div className="sub">On realized P&amp;L</div></div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)' }}>
        <PnlCurve points={s.pnlCurve} money={money} />
        <div className="panel pad stack">
          <h3>Hold time</h3>
          <div className="bars" style={{ flex: 1 }}>
            {Object.entries(s.holdBuckets).map(([k, v]) => (
              <div key={k} className="bar">
                <span>{v}</span>
                <div className="fill" style={{ height: `${(v / maxBucket) * 100}%` }} />
                <span>{k}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="panel">
        <div style={{ padding: 12 }}><h3>Open positions</h3></div>
        <PositionsTable positions={data.openPositions} />
      </div>

      {data.orders.length > 0 && (
        <div className="panel">
          <div style={{ padding: 12 }}><h3>Open orders</h3></div>
          <OrdersTable orders={data.orders} />
        </div>
      )}

      <History history={data.history} />
    </div>
  );
}
