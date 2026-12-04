'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { api, useMe } from '@/lib/client';

export default function AuthForm({ mode }) {
  const router = useRouter();
  const params = useSearchParams();
  const { mutate } = useMe();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isLogin = mode === 'login';

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/api/auth/${mode}`, { method: 'POST', body: { email, password } });
      await mutate();
      const next = params.get('next');
      router.push(next && next.startsWith('/') && !next.startsWith('//') ? next : isLogin ? '/' : '/portfolio');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="auth panel pad stack lg" onSubmit={submit}>
      <div>
        <h1>{isLogin ? 'Log in' : 'Create an account'}</h1>
        <p className="muted">{isLogin ? 'Welcome back.' : 'You start with $10,000 in simulated funds.'}</p>
      </div>
      <label className="stack">
        <span className="small muted">Email</span>
        <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="stack">
        <span className="small muted">Password</span>
        <input type="password" autoComplete={isLogin ? 'current-password' : 'new-password'} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <div className="error">{error}</div>}
      <button className="btn primary block" disabled={busy}>{busy ? 'Please wait…' : isLogin ? 'Log in' : 'Sign up'}</button>
      <p className="muted small">
        {isLogin ? <>No account? <Link className="up" href="/register">Sign up</Link></> : <>Have an account? <Link className="up" href="/login">Log in</Link></>}
      </p>
    </form>
  );
}
