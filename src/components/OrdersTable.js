'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, useMoney, useRefreshAccount } from '@/lib/client';
import { formatLevel, timeAgo } from '@/lib/format';

function Amount({ usd, chain }) {
  return useMoney(chain).fmt(usd);
}

/** `supply` (optional) is used for orders that don't carry their own, e.g. on a token page. */
export default function OrdersTable({ orders, supply }) {
  const refresh = useRefreshAccount();
  const [err, setErr] = useState('');

  async function cancel(id) {
    setErr('');
    try {
      await api(`/api/orders/${id}`, { method: 'DELETE' });
      refresh();
    } catch (e) {
      setErr(e.message);
    }
  }

  if (!orders?.length) return <div className="empty">No open orders</div>;
  return (
    <div className="table-wrap">
      {err && <div className="error" style={{ padding: '8px 10px' }}>{err}</div>}
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th>Type</th>
            <th className="num">Amount</th>
            <th className="num">Buy at (MCap)</th>
            <th className="num">SL / TP (MCap)</th>
            <th className="num">Placed</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td><Link href={`/token/${o.chain}/${o.tokenAddress}`}><b>{o.symbol}</b> <span className="chip">{o.chain}</span></Link></td>
              <td className="up">Limit buy</td>
              <td className="num"><Amount usd={o.amountUsd} chain={o.chain} /></td>
              <td className="num">{formatLevel(o.triggerPriceUsd, o.supply ?? supply)}</td>
              <td className="num small">
                <span className="down">{o.stopLossPrice ? formatLevel(o.stopLossPrice, o.supply ?? supply) : '—'}</span> /{' '}
                <span className="up">{o.takeProfitPrice ? formatLevel(o.takeProfitPrice, o.supply ?? supply) : '—'}</span>
              </td>
              <td className="num muted">{timeAgo(o.createdAt)}</td>
              <td className="num"><button className="btn sm" onClick={() => cancel(o.id)}>Cancel</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
