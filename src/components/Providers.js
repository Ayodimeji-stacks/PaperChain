'use client';

import { SWRConfig } from 'swr';
import { fetcher } from '@/lib/client';

export default function Providers({ children }) {
  return <SWRConfig value={{ fetcher, revalidateOnFocus: true, dedupingInterval: 2000 }}>{children}</SWRConfig>;
}
