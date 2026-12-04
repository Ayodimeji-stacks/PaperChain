'use client';

import { api, useMe } from '@/lib/client';

/** Header controls: preferred currency + "show in native coin" toggle. Saved to the account. */
export default function CurrencyControls() {
  const { user, mutate } = useMe();
  if (!user) return null;

  async function save(patch) {
    await mutate({ user: { ...user, ...patch } }, { revalidate: false }); // instant UI
    await mutate(api('/api/settings', { method: 'PATCH', body: patch }), { revalidate: false });
  }

  return (
    <div className="row">
      <select value={user.currency} onChange={(e) => save({ currency: e.target.value })} title="Preferred currency">
        <option value="USD">USD $</option>
        <option value="GBP">GBP £</option>
        <option value="EUR">EUR €</option>
      </select>
      <div className="tabs" title="Show your money in your currency or the chain's native coin">
        <button className={!user.showNative ? 'on' : ''} onClick={() => save({ showNative: false })}>{user.currency}</button>
        <button className={user.showNative ? 'on' : ''} onClick={() => save({ showNative: true })}>Native</button>
      </div>
    </div>
  );
}
