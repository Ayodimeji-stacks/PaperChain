'use client';

import { useState } from 'react';

export default function TokenAvatar({ token, size }) {
  const [broken, setBroken] = useState(false);
  const cls = `avatar${size === 'lg' ? ' lg' : ''}`;
  if (!token?.image || broken) return <div className={cls}>{(token?.symbol || '?').slice(0, 3)}</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={cls} src={token.image} alt="" loading="lazy" onError={() => setBroken(true)} />;
}
