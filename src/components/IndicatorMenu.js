'use client';

import { useEffect, useRef, useState } from 'react';
import { INDICATORS } from '@/lib/indicators';

/** Dropdown of checkboxes for chart indicators. */
export default function IndicatorMenu({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  const groups = [...new Set(INDICATORS.map((i) => i.group))];
  const count = value.filter((v) => v !== 'volume').length;

  return (
    <div className="menu" ref={box}>
      <button className={`btn sm ${open ? 'on' : ''}`} onClick={() => setOpen(!open)}>
        ƒx Indicators{count ? ` (${count})` : ''}
      </button>
      {open && (
        <div className="menu-pop">
          {groups.map((g) => (
            <div key={g}>
              <div className="group">{g}</div>
              {INDICATORS.filter((i) => i.group === g).map((i) => (
                <label key={i.id}>
                  <input type="checkbox" checked={value.includes(i.id)} onChange={() => toggle(i.id)} />
                  <span className="grow">{i.label}</span>
                  {i.color && <span className="swatch" style={{ background: i.color }} />}
                </label>
              ))}
            </div>
          ))}
          <div className="faint small" style={{ padding: '8px 4px 2px' }}>
            The full TradingView indicator and drawing toolkit arrives with the Advanced Charts library.
          </div>
        </div>
      )}
    </div>
  );
}
