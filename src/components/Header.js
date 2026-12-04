'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, useMe, useMoney } from '@/lib/client';
import { formatPrice } from '@/lib/format';
import TokenAvatar from './TokenAvatar';
import CurrencyControls from './CurrencyControls';

/**
 * Header navigation. These are buttons, not links, on purpose: like the token
 * rows on Discover, a tap or click changes the page in this tab, and there's
 * no link for the browser or an extension to open in a new tab instead.
 */
function NavLink({ href, children, className = '' }) {
  const router = useRouter();
  return (
    <button type="button" className={`navlink ${className}`} onClick={() => router.push(href)} onMouseEnter={() => router.prefetch(href)}>
      {children}
    </button>
  );
}

function Search() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return setResults(null);
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const { tokens } = await api(`/api/tokens/search?q=${encodeURIComponent(term)}`);
        setResults(tokens);
        // A pasted address that resolves to exactly one token goes straight to it.
        if (tokens.length === 1 && term.length >= 32 && !term.includes(' ')) go(tokens[0]);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setResults(null);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  function go(t) {
    setResults(null);
    setQ('');
    router.push(`/token/${t.chain}/${t.address}`);
  }

  return (
    <div className="search" ref={box}>
      <input type="text" placeholder="Search a token or paste a contract address" value={q} onChange={(e) => setQ(e.target.value)} />
      {(results || loading) && (
        <div className="search-results">
          {loading && !results && <div className="empty">Searching…</div>}
          {results?.length === 0 && <div className="empty">No tokens found</div>}
          {results?.slice(0, 15).map((t) => (
            <a key={`${t.chain}:${t.address}`} href={`/token/${t.chain}/${t.address}`} onClick={(e) => { e.preventDefault(); go(t); }}>
              <TokenAvatar token={t} />
              <div className="grow">
                <div className="row"><b>{t.symbol}</b><span className="chip">{t.chain}</span></div>
                <div className="muted small">{t.name}</div>
              </div>
              <div className="mono small">{formatPrice(t.priceUsd)}</div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Header() {
  const path = usePathname();
  const router = useRouter();
  const { user, mutate } = useMe();
  const money = useMoney('solana');
  const headerRef = useRef(null);

  // Publish the header's height as --header-h so pinned table headings sit just below it.
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty('--header-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    await mutate();
    router.push('/login');
  }

  const nav = [
    ['/', 'Discover'],
    ['/portfolio', 'Portfolio'],
    ['/settings', 'Settings'],
  ];

  return (
    <header className="header" ref={headerRef}>
      <div className="header-inner">
        <NavLink href="/" className="brand">Paper<span>Chain</span></NavLink>
        <nav className="nav">
          {nav.map(([href, label]) => (
            <NavLink key={href} href={href} className={path === href ? 'active' : ''}>{label}</NavLink>
          ))}
        </nav>
        <Search />
        <div className="grow" />
        <span className="sim-badge" title="All trades use virtual funds">SIMULATED FUNDS</span>
        {user ? (
          <>
            <CurrencyControls />
            <div className="mono" title="Available balance">{money.fmt(user.balanceUsd)}</div>
            <button className="btn sm ghost" onClick={logout}>Log out</button>
          </>
        ) : (
          <>
            <NavLink className="btn sm" href="/login">Log in</NavLink>
            <NavLink className="btn sm primary" href="/register">Sign up</NavLink>
          </>
        )}
      </div>
    </header>
  );
}
