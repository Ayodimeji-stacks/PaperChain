'use client';

import { useEffect, useState } from 'react';

/** useState that is saved to localStorage under `key` (loaded after mount to avoid hydration mismatches). */
export function usePersistentState(key, initial) {
  const [value, setValue] = useState(initial);
  const [loadedKey, setLoadedKey] = useState(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      setValue(raw != null ? JSON.parse(raw) : initial);
    } catch {
      setValue(initial);
    }
    setLoadedKey(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (loadedKey === key) localStorage.setItem(key, JSON.stringify(value));
  }, [key, loadedKey, value]);

  return [value, setValue];
}
