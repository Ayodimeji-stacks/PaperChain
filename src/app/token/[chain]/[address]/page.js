'use client';

import { useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import useSWR from 'swr';
import { api, useMe, useMoney, usePnlAt } from '@/lib/client';
import { CHAINS, INTERVALS, hasSecondCandles } from '@/lib/pricing/chains';
import { DEFAULT_FAVOURITE_INTERVALS, INTERVAL_DEFS, bucketStart, nextStart } from '@/lib/pricing/intervals';
import { formatCompact, formatLevel, formatPct, formatPrice, formatQty, pnlClass, shortAddr, timeAgo } from '@/lib/format';
import TokenAvatar from '@/components/TokenAvatar';
import TradePanel from '@/components/TradePanel';
import PositionsTable from '@/components/PositionsTable';
import OrdersTable from '@/components/OrdersTable';
import IndicatorMenu from '@/components/IndicatorMenu';
import IntervalMenu from '@/components/IntervalMenu';
import { usePersistentState } from '@/lib/usePersistentState';

const PriceChart = dynamic(() => import('@/components/PriceChart'), { ssr: false });

function Stat({ label, children, cls = '' }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className={`value ${cls}`}>{children}</div>
    </div>
  );
}

/** Keep the last candle in step with the live price between candle refreshes. */
function withLivePrice(candles, price, interval) {
  if (!candles?.length || !price) return candles || [];
  const now = Math.floor(Date.now() / 1000);
  const out = candles.slice();
  const last = out.at(-1);
  // Extend the provider's last candle while it's still open (its own alignment,
  // e.g. Sunday-start weeks), otherwise start the next one.
  if (now < nextStart(interval, last.time)) {
    out[out.length - 1] = { ...last, close: price, high: Math.max(last.high, price), low: Math.min(last.low, price) };
  } else {
    const time = Math.max(bucketStart(interval, now), nextStart(interval, last.time));
    if (time <= now) out.push({ time, open: last.close, high: Math.max(last.close, price), low: Math.min(last.close, price), close: price, volume: 0 });
  }
  return out;
}

function MyTrades({ position, symbol, chain }) {
  const money = useMoney(chain);
  const fills = position?.fills || [];
  if (!fills.length) return <div className="empty">No trades in your open position. Closed trades are on the Portfolio page.</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Side</th><th>Trigger</th><th className="num">Amount</th><th className="num">{symbol}</th><th className="num">Fill price</th><th className="num">Impact</th><th className="num">Fee</th><th className="num">Time</th></tr>
        </thead>
        <tbody>
          {[...fills].reverse().map((f) => (
            <tr key={f.id}>
              <td className={f.side === 'BUY' ? 'up' : 'down'}>{f.side}</td>
              <td className="muted small">{f.trigger.replace('_', ' ').toLowerCase()}</td>
              <td className="num">{money.fmt(f.amountUsd, { native: money.showNative ? f.amountUsd / f.nativePriceUsd : undefined })}</td>
              <td className="num">{formatQty(f.quantity)}</td>
              <td className="num">{formatPrice(f.execPriceUsd)}</td>
              <td className="num">{formatPct(f.priceImpactPct, { sign: false })}</td>
              <td className="num">{money.fmt(f.feeUsd)}</td>
              <td className="num muted">{timeAgo(f.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarketTrades({ chain, address }) {
  const { data, isLoading } = useSWR(`/api/tokens/${chain}/${address}/trades`, { refreshInterval: 10_000 });
  if (chain !== 'solana') return <div className="empty">Live market trades are available for Solana tokens.</div>;
  if (isLoading) return <div className="empty">Loading…</div>;
  if (!data?.trades?.length) return <div className="empty">No recent trades</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Type</th><th className="num">USD</th><th className="num">Amount</th><th className="num">Price</th><th>Wallet</th><th className="num">Age</th></tr></thead>
        <tbody>
          {data.trades.map((t) => (
            <tr key={t.tx + t.wallet + t.time}>
              <td className={t.type === 'buy' ? 'up' : 'down'}>{t.type}</td>
              <td className="num">{formatCompact(t.volumeUsd)}</td>
              <td className="num">{formatQty(t.amount)}</td>
              <td className="num">{formatPrice(t.priceUsd)}</td>
              <td className="mono small muted">{shortAddr(t.wallet)}</td>
              <td className="num muted">{timeAgo(t.time)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function TokenPage() {
  const { chain, address } = useParams();
  const { user } = useMe();
  const [savedInterval, setIv] = usePersistentState('pc.chart.interval', '15m');
  const [favIntervals, setFavIntervals] = usePersistentState('pc.chart.favIntervals', DEFAULT_FAVOURITE_INTERVALS);
  const [tab, setTab] = useState('positions');
  const [indicators, setIndicators] = usePersistentState('pc.chart.indicators', ['volume']);
  const [mode, setMode] = usePersistentState('pc.chart.mode', 'price');
  const [drawn, setDrawn] = usePersistentState(`pc.chart.lines.${chain}:${address}`, []);
  const [drawing, setDrawing] = useState(false);
  const [override, setOverride] = useState({}); // optimistic SL/TP while a drag is being saved
  const [chartMsg, setChartMsg] = useState(null);
  const c = CHAINS[chain];
  // A saved timeframe this chain can't serve (seconds outside Solana) falls back to 1 minute.
  const interval = INTERVALS[savedInterval] ? (INTERVALS[savedInterval] < 60 && !hasSecondCandles(chain) ? '1m' : savedInterval) : '15m';

  const { data: tokenData, error } = useSWR(c ? `/api/tokens/${chain}/${address}` : null, { refreshInterval: 5000 });
  const ivShort = INTERVAL_DEFS.find((d) => d.id === interval)?.short ?? interval;
  const { data: candleData, isLoading: candlesLoading } = useSWR(c ? `/api/tokens/${chain}/${address}/candles?interval=${interval}` : null, { refreshInterval: 30_000 });
  const money = useMoney(chain);
  const { data: posData, mutate: mutatePos } = useSWR(user ? `/api/positions?chain=${chain}&address=${address}` : null, { refreshInterval: 5000 });
  const { data: orderData } = useSWR(user ? '/api/orders' : null, { refreshInterval: 10_000 });

  const token = tokenData?.token;
  const position = posData?.positions?.[0] || null;
  const orders = (orderData?.orders || []).filter((o) => o.status === 'PENDING' && o.chain === chain && o.tokenAddress.toLowerCase() === address.toLowerCase());
  // Market-cap mode: every price on the chart is multiplied by circulating supply.
  const supply = token?.marketCapUsd && token?.priceUsd ? token.marketCapUsd / token.priceUsd : null;
  const chartMode = mode === 'mcap' && supply ? 'mcap' : 'price';
  const scale = chartMode === 'mcap' ? supply : 1;
  // Chart value of a USD price (x supply in market-cap mode), and back.
  const toChart = (usd) => usd * scale;
  const fromChart = (v) => v / scale;

  const candles = useMemo(() => {
    const live = withLivePrice(candleData?.candles, token?.priceUsd, interval);
    if (scale === 1) return live;
    return live.map((k) => ({ ...k, open: k.open * scale, high: k.high * scale, low: k.low * scale, close: k.close * scale }));
  }, [candleData, token?.priceUsd, interval, scale]);

  const sl = 'sl' in override ? override.sl : position?.stopLossPrice;
  const tp = 'tp' in override ? override.tp : position?.takeProfitPrice;

  // What the position would make or lose if SL / TP fired, in the user's money.
  const pnlAt = usePnlAt(position || {}, token || {});
  const pnlText = (priceUsd) => {
    const r = pnlAt(priceUsd);
    return r ? `${money.fmt(r.pnlUsd, { sign: true })} (${formatPct(r.pnlPct)})` : '';
  };
  const lineLabel = (kind, priceUsd) =>
    [kind.toUpperCase(), supply && priceUsd ? formatLevel(priceUsd, supply) : '', priceUsd ? pnlText(priceUsd) : ''].filter(Boolean).join(' · ');
  const fromChartRef = useRef(fromChart);
  fromChartRef.current = fromChart;
  const labelRef = useRef(lineLabel);
  labelRef.current = lineLabel; // read by the chart while dragging, so it never goes stale
  const slLabel = lineLabel('sl', sl);
  const tpLabel = lineLabel('tp', tp);

  const lines = useMemo(() => {
    const out = drawn.map((p, i) => ({ id: `draw:${i}`, price: toChart(p), label: '', color: '#94a3b8', style: 0, draggable: true }));
    if (position) {
      out.push(
        { id: 'entry', price: toChart(position.avgEntryPriceUsd), label: 'Entry', color: '#7c8cff' },
        { id: 'sl', price: toChart(sl || 0), label: slLabel, dragLabel: (p) => labelRef.current('sl', fromChartRef.current(p)), color: '#ea3943', draggable: true },
        { id: 'tp', price: toChart(tp || 0), label: tpLabel, dragLabel: (p) => labelRef.current('tp', fromChartRef.current(p)), color: '#16c784', draggable: true },
      );
    }
    return out;
  }, [drawn, scale, position?.avgEntryPriceUsd, sl, tp, slLabel, tpLabel]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Save a stop loss / take profit price (USD). null removes it. */
  async function saveTrigger(kind, priceUsd) {
    if (!position) return;
    setChartMsg(null);
    setOverride((o) => ({ ...o, [kind]: priceUsd }));
    try {
      await api(`/api/positions/${position.id}`, {
        method: 'PATCH',
        body: kind === 'sl' ? { stopLossPrice: priceUsd } : { takeProfitPrice: priceUsd },
      });
      await mutatePos();
      if (priceUsd != null) {
        const pnl = pnlText(priceUsd);
        setChartMsg({ ok: true, text: `${kind === 'sl' ? 'Stop loss' : 'Take profit'} set at ${formatLevel(priceUsd, supply)}${supply ? ' MCap' : ''}${pnl ? `: ${kind === 'sl' ? 'you’d lose' : 'you’d make'} ${pnl}` : ''}` });
      }
    } catch (e) {
      setChartMsg({ ok: false, text: e.message });
    } finally {
      setOverride((o) => {
        const { [kind]: _, ...rest } = o;
        return rest;
      });
    }
  }

  function onLineMove(id, chartValue) {
    const price = fromChart(chartValue);
    if (id === 'sl' || id === 'tp') return saveTrigger(id, price);
    if (id.startsWith('draw:')) {
      const i = Number(id.slice(5));
      setDrawn((d) => d.map((p, j) => (j === i ? price : p)));
    }
  }

  if (!c) return <div className="empty">Unsupported chain “{chain}”.</div>;
  if (error) return <div className="empty error">{error.message}</div>;
  if (!token) return <div className="empty">Loading token…</div>;

  const ath = candleData?.candles?.length ? Math.max(...candleData.candles.map((x) => x.high)) : null;

  return (
    <div className="stack lg">
      <div className="panel pad stack">
        <div className="row wrap" style={{ gap: 16 }}>
          <TokenAvatar token={token} size="lg" />
          <div>
            <div className="row"><b style={{ fontSize: 18 }}>{token.symbol}</b><span className="muted">{token.name}</span><span className="chip">{c.name}</span>{token.dex && <span className="chip">{token.dex}</span>}</div>
            <div className="row small muted">
              <span className="mono">{shortAddr(token.address)}</span>
              <button className="btn sm ghost" onClick={() => navigator.clipboard.writeText(token.address)}>Copy</button>
              <a className="btn sm ghost" href={c.explorer(token.address)} target="_blank" rel="noreferrer">Explorer ↗</a>
            </div>
          </div>
          <div style={{ marginLeft: 8 }}>
            <div className="mono" style={{ fontSize: 24, fontWeight: 700 }}>{formatPrice(token.priceUsd)}</div>
            <div className={`small ${pnlClass(token.change?.h24)}`}>{formatPct(token.change?.h24)} 24h</div>
          </div>
          <div className="grow" />
          <div className="stat-strip">
            <Stat label="Market cap">{formatCompact(token.marketCapUsd)}</Stat>
            <Stat label="Liquidity">{formatCompact(token.liquidityUsd)}</Stat>
            <Stat label="Volume 24h">{formatCompact(token.volume24hUsd)}</Stat>
            <Stat label="5m" cls={pnlClass(token.change?.m5)}>{formatPct(token.change?.m5)}</Stat>
            <Stat label="1h" cls={pnlClass(token.change?.h1)}>{formatPct(token.change?.h1)}</Stat>
            <Stat label="6h" cls={pnlClass(token.change?.h6)}>{formatPct(token.change?.h6)}</Stat>
            <Stat label="Supply">{formatCompact(token.supply, { symbol: '' })}</Stat>
            {token.holders != null && <Stat label="Holders">{formatCompact(token.holders, { symbol: '' })}</Stat>}
            {ath && <Stat label={`High (${ivShort} chart)`}>{formatPrice(ath)}</Stat>}
            {token.createdAt && <Stat label="Age">{timeAgo(token.createdAt)}</Stat>}
            {token.risk && <Stat label="Risk score" cls={token.risk.score >= 5 ? 'down' : ''}>{token.risk.score}/10{token.risk.rugged ? ' · RUGGED' : ''}</Stat>}
          </div>
        </div>
      </div>

      <div className="token-layout">
        <div className="stack lg">
          <div className="panel">
            <div className="row between wrap" style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
              <IntervalMenu value={interval} onChange={setIv} favourites={favIntervals} onFavourites={setFavIntervals} seconds={hasSecondCandles(chain)} />
              <div className="row small">
                <div className="tabs" title="Show the chart as token price or market cap">
                  <button className={chartMode === 'price' ? 'on' : ''} onClick={() => setMode('price')}>Price</button>
                  <button className={chartMode === 'mcap' ? 'on' : ''} disabled={!supply} onClick={() => setMode('mcap')}>MCap</button>
                </div>
                <IndicatorMenu value={indicators} onChange={setIndicators} />
                <button className={`btn sm ${drawing ? 'on' : ''}`} onClick={() => setDrawing(!drawing)} title="Click the chart to place a horizontal line">
                  {drawing ? 'Click chart…' : '― Line'}
                </button>
                {drawn.length > 0 && <button className="btn sm ghost" onClick={() => setDrawn([])}>Clear lines</button>}
                {position && !sl && <button className="btn sm" style={{ color: 'var(--down)' }} onClick={() => saveTrigger('sl', token.priceUsd * 0.9)} title="Adds a stop loss 10% below the price; drag the line to adjust">+ SL</button>}
                {position && !tp && <button className="btn sm" style={{ color: 'var(--up)' }} onClick={() => saveTrigger('tp', token.priceUsd * 1.2)} title="Adds a take profit 20% above the price; drag the line to adjust">+ TP</button>}
                {position && sl && <button className="btn sm ghost" onClick={() => saveTrigger('sl', null)}>Remove SL</button>}
                {position && tp && <button className="btn sm ghost" onClick={() => saveTrigger('tp', null)}>Remove TP</button>}
              </div>
            </div>
            <div className="chart-box">
              <PriceChart
                candles={candles}
                mode={chartMode}
                legend={{ symbol: token.symbol, name: token.name, interval: ivShort, chain: c.name, pair: c.native }}
                indicators={indicators}
                lines={lines}
                drawing={drawing}
                onPick={(p) => { setDrawn((d) => [...d, fromChart(p)]); setDrawing(false); }}
                onLineMove={onLineMove}
              />
              {candlesLoading && <div className="chart-overlay">Loading chart…</div>}
              {!candlesLoading && !candles.length && <div className="chart-overlay">No chart data yet for this token</div>}
            </div>
            {chartMsg && <div className={`small ${chartMsg.ok ? 'up' : 'error'}`} style={{ padding: '6px 10px' }}>{chartMsg.text}</div>}
            {position && (sl || tp) && !chartMsg && <div className="small faint" style={{ padding: '6px 10px' }}>Drag the SL / TP lines on the chart to move them.</div>}
            {candleData?.source === 'ticks' && <div className="small faint" style={{ padding: '6px 10px' }}>Chart built from prices PaperChain has recorded since this token was first traded here.</div>}
          </div>

          <div className="panel">
            <div className="underline-tabs" style={{ padding: '0 12px' }}>
              {[['positions', `Position${position ? ' (1)' : ''}`], ['orders', `Orders${orders.length ? ` (${orders.length})` : ''}`], ['mine', 'My trades'], ['market', 'Market trades']].map(([k, label]) => (
                <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
              ))}
            </div>
            {tab === 'positions' && (user ? <PositionsTable positions={position ? [position] : []} showToken={false} /> : <div className="empty">Log in to see your positions</div>)}
            {tab === 'orders' && (user ? <OrdersTable orders={orders} supply={supply} /> : <div className="empty">Log in to see your orders</div>)}
            {tab === 'mine' && <MyTrades position={position} symbol={token.symbol} chain={chain} />}
            {tab === 'market' && <MarketTrades chain={chain} address={address} />}
          </div>
        </div>

        <div className="stack lg">
          <TradePanel chain={chain} token={token} position={position} onTraded={() => mutatePos()} />
          {position && (
            <div className="panel pad stack">
              <h3>Your position</h3>
              <PositionSummary position={position} chain={chain} sl={sl} tp={tp} pnlAt={pnlAt} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PositionSummary({ position: p, chain, sl, tp, pnlAt }) {
  const money = useMoney(chain);
  const levelRow = (kind, priceUsd) => {
    const r = priceUsd ? pnlAt(priceUsd) : null;
    return (
      <div className="stack" style={{ gap: 2 }}>
        <div className="kv">
          <span>{kind === 'sl' ? 'If stop loss hits' : 'If take profit hits'}</span>
          <b className={r ? pnlClass(r.pnlUsd) : ''}>{r ? `${money.fmt(r.pnlUsd, { sign: true })} (${formatPct(r.pnlPct)})` : '—'}</b>
        </div>
        {priceUsd ? <div className="small faint" style={{ textAlign: 'right' }}>at {formatLevel(priceUsd, p.supply)}{p.supply ? ' MCap' : ''} · you’d get back {money.fmt(r?.exitUsd)}</div> : null}
      </div>
    );
  };
  return (
    <>
      <div className="kv"><span>Holding</span><b>{formatQty(p.quantity)}</b></div>
      <div className="kv"><span>Avg entry</span><b>{formatPrice(p.avgEntryPriceUsd)}</b></div>
      <div className="kv"><span>Cost</span><b>{money.fmt(p.costBasisUsd)}</b></div>
      <div className="kv"><span>Value</span><b>{money.fmt(p.valueUsd)}</b></div>
      <div className="kv"><span>If sold now (after impact + fee)</span><b>{money.fmt(p.exitValueUsd)}</b></div>
      <div className="kv">
        <span>Unrealized P&amp;L</span>
        <b className={pnlClass(p.unrealizedPnlUsd)}>{money.fmt(p.unrealizedPnlUsd, { sign: true, native: money.showNative ? p.unrealizedPnlNative : undefined })} ({formatPct(p.unrealizedPnlPct)})</b>
      </div>
      {levelRow('sl', sl)}
      {levelRow('tp', tp)}
      {p.realizedPnlUsd !== 0 && (
        <div className="kv"><span>Realized (partial sells)</span><b className={pnlClass(p.realizedPnlUsd)}>{money.fmt(p.realizedPnlUsd, { sign: true, native: money.showNative ? p.realizedPnlNative : undefined })}</b></div>
      )}
    </>
  );
}
