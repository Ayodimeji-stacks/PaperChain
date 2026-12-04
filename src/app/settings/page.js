'use client';

import { useState } from 'react';
import { api, useMe, useRefreshAccount } from '@/lib/client';

function Row({ title, hint, children }) {
  return (
    <div className="row between wrap" style={{ padding: '14px 0', borderBottom: '1px solid var(--border)' }}>
      <div style={{ maxWidth: 520 }}>
        <div>{title}</div>
        <div className="small muted">{hint}</div>
      </div>
      {children}
    </div>
  );
}

export default function Settings() {
  const { user, mutate } = useMe();
  const refresh = useRefreshAccount();
  const [msg, setMsg] = useState(null);

  if (!user) return <div className="empty">Loading…</div>;

  async function save(patch) {
    setMsg(null);
    try {
      await mutate(api('/api/settings', { method: 'PATCH', body: patch }), { revalidate: false });
      setMsg({ ok: true, text: 'Saved' });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    }
  }

  async function reset() {
    if (!confirm('Reset your account? All positions, orders and trade history will be deleted and your balance restored.')) return;
    try {
      await api('/api/account/reset', { method: 'POST' });
      refresh();
      setMsg({ ok: true, text: 'Account reset' });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    }
  }

  return (
    <div className="stack lg" style={{ maxWidth: 820 }}>
      <h1 className="page-title">Settings</h1>

      <div className="panel pad">
        <h3>Display</h3>
        <Row title="Preferred currency" hint="Your balance, P&L, buy amounts and fees are shown in this currency. Token prices, market caps and charts always stay in USD.">
          <select value={user.currency} onChange={(e) => save({ currency: e.target.value })}>
            <option value="USD">US dollar ($)</option>
            <option value="GBP">British pound (£)</option>
            <option value="EUR">Euro (€)</option>
          </select>
        </Row>
        <Row title="Show in native coin by default" hint="Show your money in SOL, ETH or BNB depending on the chain. You can also flip this from the header or the buy box.">
          <label className="toggle"><input type="checkbox" checked={user.showNative} onChange={(e) => save({ showNative: e.target.checked })} /> {user.showNative ? 'On' : 'Off'}</label>
        </Row>
      </div>

      <div className="panel pad">
        <h3>Trading</h3>
        <Row title="Slippage tolerance" hint="Trades whose price impact is above this are rejected. Stop losses and take profits always execute.">
          <div className="row">
            <input type="number" min="0.1" max="50" step="0.5" defaultValue={user.slippageTolerancePct} style={{ width: 90 }} onBlur={(e) => save({ slippageTolerancePct: Number(e.target.value) })} /> %
          </div>
        </Row>
        <Row title="Trading fee" hint="Taken from every buy and sell, like a DEX or bot fee.">
          <div className="row">
            <input type="number" min="0" max="10" step="0.1" defaultValue={user.feePct} style={{ width: 90 }} onBlur={(e) => save({ feePct: Number(e.target.value) })} /> %
          </div>
        </Row>
        <Row title="Realism mode" hint="Simulate price impact from the pool's liquidity: big buys into small tokens fill at worse prices, and big positions can't be sold at the quoted price.">
          <label className="toggle"><input type="checkbox" checked={user.realismMode} onChange={(e) => save({ realismMode: e.target.checked })} /> {user.realismMode ? 'On' : 'Off'}</label>
        </Row>
      </div>

      <div className="panel pad">
        <h3>Account</h3>
        <Row title={user.email} hint={`Starting balance $${user.startingBalanceUsd.toLocaleString()}. Resetting clears all trades and restores it (once per day).`}>
          <button className="btn sell" onClick={reset}>Reset account</button>
        </Row>
      </div>

      {msg && <div className={msg.ok ? 'up' : 'error'}>{msg.text}</div>}
    </div>
  );
}
