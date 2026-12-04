'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { CHAINS } from '@/lib/pricing/chains';
import { formatCompact, formatPct, formatPrice, parseCompact, pnlClass, timeAgo } from '@/lib/format';
import TokenAvatar from '@/components/TokenAvatar';
import { usePersistentState } from '@/lib/usePersistentState';

const TIMEFRAMES = ['5m', '1h', '6h', '24h'];
const TF_KEY = { '5m': 'm5', '1h': 'h1', '6h': 'h6', '24h': 'h24' };
const COLUMNS = [
  { key: 'change', label: 'Change', num: true },
  { key: 'h1', label: '1h', num: true },
  { key: 'h6', label: '6h', num: true },
  { key: 'h24', label: '24h', num: true },
  { key: 'marketCapUsd', label: 'Market cap', num: true },
  { key: 'liquidityUsd', label: 'Liquidity', num: true },
  { key: 'volume24hUsd', label: 'Volume 24h', num: true },
  { key: 'createdAt', label: 'Age', num: true },
];
const FILTERS = [
  { key: 'minMarketCap', label: 'MCap ≥', hint: '1M' },
  { key: 'maxMarketCap', label: 'MCap ≤', hint: '50M' },
  { key: 'minLiquidity', label: 'Liquidity ≥', hint: '100K' },
  { key: 'maxLiquidity', label: 'Liquidity ≤', hint: '10M' },
  { key: 'minVolume', label: 'Volume 24h ≥', hint: '500K' },
  { key: 'maxVolume', label: 'Volume 24h ≤', hint: '20M' },
  { key: 'minTxns', label: 'Txns ≥', hint: '1000', plain: true },
];
const DEFAULT_FILTERS = { minLiquidity: 10_000 };

/**
 * A filter you type into: "5M", "250k", "1.5b" or a plain number. Empty means
 * no filter on that field. Applies on Enter or when you leave the box.
 */
function FilterInput({ def, value, onChange }) {
  const show = (v) => (v == null ? '' : formatCompact(v, { symbol: '' }).replace(/(\.\d*?)0+(?=[KMBT]?$)/, '$1').replace(/\.(?=[KMBT]?$)/, ''));
  const [draft, setDraft] = useState(show(value));
  const [bad, setBad] = useState(false);
  useEffect(() => { setDraft(show(value)); setBad(false); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  function commit() {
    const t = draft.trim();
    if (t === '') { setBad(false); if (value != null) onChange(undefined); return; }
    const v = parseCompact(t);
    if (!(v >= 0)) return setBad(true);
    setBad(false);
    if (v !== value) onChange(v);
    else setDraft(show(v));
  }

  return (
    <label className={`filter-input ${value != null ? 'set' : ''} ${bad ? 'bad' : ''}`} title={bad ? 'Use a number like 5M, 250K or 1.5B' : `${def.label} — leave empty for any`}>
      <span className="muted">{def.label}</span>
      {!def.plain && <span className="faint">$</span>}
      <input
        type="text"
        inputMode="decimal"
        placeholder={`Any`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(show(value)); setBad(false); } }}
      />
      {value != null && <button type="button" className="clear" onClick={() => onChange(undefined)} title="Remove this filter">×</button>}
    </label>
  );
}

function sortValue(t, key, tf) {
  if (key === 'change') return t.change?.[TF_KEY[tf]] ?? -Infinity;
  if (['h1', 'h6', 'h24'].includes(key)) return t.change?.[key] ?? -Infinity;
  if (key === 'createdAt') return t.createdAt ? -t.createdAt : -Infinity; // newest first when descending
  return t[key] ?? -Infinity;
}

export default function Discover() {
  const router = useRouter();
  const [chain, setChain] = useState('solana');
  const [tf, setTf] = useState('1h');
  const [sort, setSort] = useState({ key: 'volume24hUsd', dir: -1 });
  const [filters, setFilters] = usePersistentState('pc.discover.filters', DEFAULT_FILTERS);
  const [onlyGainers, setOnlyGainers] = useState(false);

  const qs = new URLSearchParams({ chain, timeframe: tf });
  for (const [k, v] of Object.entries(filters)) if (v != null) qs.set(k, String(v));
  const { data, error, isLoading } = useSWR(`/api/tokens?${qs}`, { refreshInterval: 60_000, keepPreviousData: true });
  const setFilter = (k, v) => setFilters((f) => {
    const { [k]: _, ...rest } = f;
    return v == null ? rest : { ...rest, [k]: v };
  });
  const activeCount = Object.values(filters).filter((v) => v != null).length;

  const tokens = useMemo(() => {
    let list = (data?.tokens || []).filter((t) => t.priceUsd);
    if (onlyGainers) list = list.filter((t) => (t.change?.[TF_KEY[tf]] ?? 0) > 0);
    return [...list].sort((a, b) => (sortValue(a, sort.key, tf) - sortValue(b, sort.key, tf)) * sort.dir);
  }, [data, sort, tf, onlyGainers]);

  const header = (c) => (
    <th key={c.key} className={`sortable ${c.num ? 'num' : ''}`} title={c.key === 'createdAt' ? '↑ newest first, ↓ oldest first' : '↑ highest first, ↓ lowest first. Click to switch.'} onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? -s.dir : -1 }))}>
      {c.key === 'change' ? `${tf} change` : c.label}
      {/* ↑ = highest at the top (biggest winners), ↓ = lowest at the top (biggest losers) */}
      {sort.key === c.key ? (sort.dir === -1 ? ' ↑' : ' ↓') : ''}
    </th>
  );

  return (
    <div className="stack lg">
      <div className="row between wrap">
        <h1 className="page-title">Discover</h1>
        <div className="tabs">
          {Object.values(CHAINS).map((c) => (
            <button key={c.id} className={chain === c.id ? 'on' : ''} onClick={() => setChain(c.id)}>{c.name}</button>
          ))}
        </div>
      </div>

      <div className="row wrap">
        <div className="tabs">
          {TIMEFRAMES.map((t) => (
            <button key={t} className={tf === t ? 'on' : ''} onClick={() => setTf(t)}>{t}</button>
          ))}
        </div>
        <label className="toggle small"><input type="checkbox" checked={onlyGainers} onChange={(e) => setOnlyGainers(e.target.checked)} /> Gainers only</label>
        <div className="grow" />
        <span className="muted small">
          {chain === 'solana'
            ? data?.filtered ? 'All Solana tokens matching your filters, by volume' : 'Trending on Solana Tracker'
            : 'Trending and top-volume pools on GeckoTerminal'} · refreshes every minute
        </span>
      </div>

      <div className="panel pad row wrap" style={{ gap: 14 }}>
        {FILTERS.map((d) => <FilterInput key={d.key} def={d} value={filters[d.key] ?? undefined} onChange={(v) => setFilter(d.key, v)} />)}
        {activeCount > 0 && <button className="btn sm ghost" onClick={() => setFilters({})}>Clear filters</button>}
        {filters.minMarketCap && filters.maxMarketCap && filters.minMarketCap > filters.maxMarketCap && <span className="warn">MCap min is above max</span>}
        {filters.minLiquidity && filters.maxLiquidity && filters.minLiquidity > filters.maxLiquidity && <span className="warn">Liquidity min is above max</span>}
        {filters.minVolume && filters.maxVolume && filters.minVolume > filters.maxVolume && <span className="warn">Volume min is above max</span>}
        <span className="small faint">Type amounts like 5M, 250K or 1.5B. Empty = any.</span>
      </div>

      <div className="panel table-wrap sticky-head">
        <table>
          <thead>
            <tr>
              <th>Token</th>
              <th className="num">Price</th>
              {COLUMNS.map(header)}
              <th className="num">Txns 24h</th>
            </tr>
          </thead>
          <tbody>
            {tokens.map((t) => (
              <tr key={t.address} className="link" onClick={() => router.push(`/token/${t.chain}/${t.address}`)}>
                <td>
                  <div className="token-cell">
                    <TokenAvatar token={t} />
                    <div>
                      <div className="sym">{t.symbol}</div>
                      <div className="nm">{t.name}</div>
                    </div>
                  </div>
                </td>
                <td className="num">{formatPrice(t.priceUsd)}</td>
                <td className={`num ${pnlClass(t.change?.[TF_KEY[tf]])}`}>{formatPct(t.change?.[TF_KEY[tf]])}</td>
                <td className={`num ${pnlClass(t.change?.h1)}`}>{formatPct(t.change?.h1)}</td>
                <td className={`num ${pnlClass(t.change?.h6)}`}>{formatPct(t.change?.h6)}</td>
                <td className={`num ${pnlClass(t.change?.h24)}`}>{formatPct(t.change?.h24)}</td>
                <td className="num">{formatCompact(t.marketCapUsd)}</td>
                <td className="num">{formatCompact(t.liquidityUsd)}</td>
                <td className="num">{formatCompact(t.volume24hUsd)}</td>
                <td className="num muted">{timeAgo(t.createdAt)}</td>
                <td className="num muted">
                  {t.buys != null ? <><span className="up">{formatCompact(t.buys, { symbol: '' })}</span> / <span className="down">{formatCompact(t.sells, { symbol: '' })}</span></> : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isLoading && <div className="empty">Loading tokens…</div>}
        {error && <div className="empty error">{error.message}</div>}
        {!isLoading && !error && !tokens.length && <div className="empty">No tokens match these filters</div>}
      </div>
    </div>
  );
}
