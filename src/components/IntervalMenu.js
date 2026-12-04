'use client';

import { useEffect, useRef, useState } from 'react';
import { INTERVAL_DEFS } from '@/lib/pricing/intervals';

const DEF = Object.fromEntries(INTERVAL_DEFS.map((d) => [d.id, d]));
const bySize = (a, b) => DEF[a].secs - DEF[b].secs;

/**
 * Timeframe picker: starred timeframes sit in the toolbar, and a menu lists
 * every timeframe with a star to add or remove it from the toolbar.
 * `seconds` says whether second-level candles exist for this chain.
 */
export default function IntervalMenu({ value, onChange, favourites, onFavourites, seconds = true }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const favs = favourites.filter((id) => DEF[id]).sort(bySize);
  // The selected timeframe is always visible, starred or not.
  const shown = favs.includes(value) ? favs : [...favs, value].sort(bySize);
  const toggleStar = (id) => onFavourites(favs.includes(id) ? favs.filter((f) => f !== id) : [...favs, id].sort(bySize));
  const groups = [...new Set(INTERVAL_DEFS.map((d) => d.group))];

  return (
    <div className="row" style={{ gap: 4 }}>
      <div className="tabs">
        {shown.map((id) => (
          <button key={id} className={value === id ? 'on' : ''} onClick={() => onChange(id)} title={DEF[id].label}>
            {DEF[id].short}
          </button>
        ))}
      </div>
      <div className="menu" ref={box}>
        <button className={`btn sm ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} title="All timeframes">▾</button>
        {open && (
          <div className="menu-pop interval-pop" style={{ left: 0, right: 'auto' }}>
            {groups.map((g) => (
              <div key={g}>
                <div className="group">{g}</div>
                {INTERVAL_DEFS.filter((d) => d.group === g).map((d) => {
                  const unavailable = d.secondsOnly && !seconds;
                  const starred = favs.includes(d.id);
                  return (
                    <div key={d.id} className={`interval-row ${value === d.id ? 'on' : ''} ${unavailable ? 'off' : ''}`}>
                      <button
                        className="pick"
                        disabled={unavailable}
                        onClick={() => { onChange(d.id); setOpen(false); }}
                        title={unavailable ? 'Second candles are only available for Solana tokens' : `Show ${d.label} candles`}
                      >
                        {d.label}
                      </button>
                      <button
                        className={`star ${starred ? 'on' : ''}`}
                        onClick={() => toggleStar(d.id)}
                        title={starred ? 'Remove from the toolbar' : 'Add to the toolbar'}
                        aria-label={starred ? `Unstar ${d.label}` : `Star ${d.label}`}
                      >
                        {starred ? '★' : '☆'}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
            <div className="faint small" style={{ padding: '8px 4px 2px' }}>
              ★ a timeframe to keep it in the toolbar.{!seconds && ' Second candles are Solana-only.'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
