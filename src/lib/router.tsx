/**
 * Minimal hash-based router so the app gets deep-linkable URLs
 * without needing react-router-dom.
 * URL format: /#/dashboard  /#/conversations  etc.
 */
import { useState, useEffect, createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { Page } from './types';

const PAGE_MAP: Record<string, Page> = {
  'dashboard':     'dashboard',
  'conversations': 'conversations',
  'contacts':      'contacts',
  'review':        'review',
  'negotiations':  'negotiations',
  'settings':      'settings',
};

function hashToPage(): Page {
  const hash = window.location.hash.replace('#/', '').split('?')[0];
  return PAGE_MAP[hash] ?? 'dashboard';
}

interface RouterContextType {
  currentPage: Page;
  navigate: (page: Page) => void;
}

const RouterContext = createContext<RouterContextType>({
  currentPage: 'dashboard',
  navigate: () => {},
});

export function RouterProvider({ children }: { children: ReactNode }) {
  const [currentPage, setCurrentPage] = useState<Page>(hashToPage);

  useEffect(() => {
    const onHash = () => setCurrentPage(hashToPage());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  function navigate(page: Page) {
    window.location.hash = `/${page}`;
    setCurrentPage(page);
  }

  return (
    <RouterContext.Provider value={{ currentPage, navigate }}>
      {children}
    </RouterContext.Provider>
  );
}

export function useRouter() {
  return useContext(RouterContext);
}
