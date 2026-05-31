/**
 * Shared context for the Human Review badge count.
 * Prevents double-fetching between App.tsx and HumanReview page.
 */
import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { ReactNode } from 'react';
import { supabase } from './supabase';
import { useAuth } from './auth';

interface ReviewCountContextType {
  reviewCount: number;
  refresh: () => Promise<void>;
}

const ReviewCountContext = createContext<ReviewCountContextType>({
  reviewCount: 0,
  refresh: async () => {},
});

export function ReviewCountProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [reviewCount, setReviewCount] = useState(0);

  const refresh = useCallback(async () => {
    if (!user) { setReviewCount(0); return; }
    try {
      const [{ count: escalated }, { count: lowConf }, { count: humanReview }] = await Promise.all([
        supabase.from('negotiations').select('*', { count: 'exact', head: true }).eq('status', 'escalated'),
        supabase.from('negotiations').select('*', { count: 'exact', head: true }).lt('confidence_score', 60),
        supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('label', 'human_review'),
      ]);
      setReviewCount((escalated ?? 0) + (lowConf ?? 0) + (humanReview ?? 0));
    } catch { /* silent */ }
  }, [user]);

  useEffect(() => { refresh(); }, [refresh]);

  return (
    <ReviewCountContext.Provider value={{ reviewCount, refresh }}>
      {children}
    </ReviewCountContext.Provider>
  );
}

export function useReviewCount() {
  return useContext(ReviewCountContext);
}
