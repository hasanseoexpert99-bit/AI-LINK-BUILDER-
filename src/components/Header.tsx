import { Bell } from 'lucide-react';
import type { Page } from '../lib/types';
import { useAuth } from '../lib/auth';

interface HeaderProps { currentPage: Page; }

const PAGE_TITLES: Record<Page, string> = {
  dashboard:     'Dashboard',
  conversations: 'Conversations',
  contacts:      'Contacts',
  review:        'Human Review',
  negotiations:  'Negotiations',
  settings:      'Settings',
};

export default function Header({ currentPage }: HeaderProps) {
  const { user } = useAuth();
  const initials = user?.email?.[0]?.toUpperCase() || 'U';

  return (
    <header className="sticky top-0 z-20 bg-white/80 backdrop-blur-md border-b border-slate-200">
      <div className="flex items-center justify-between h-16 px-6">
        <h2 className="text-xl font-semibold text-slate-900">{PAGE_TITLES[currentPage]}</h2>
        <div className="flex items-center gap-3">
          <button className="relative p-2 rounded-lg hover:bg-slate-100 transition-colors" aria-label="Notifications">
            <Bell className="w-5 h-5 text-slate-500" />
          </button>
          <div
            className="w-8 h-8 rounded-full bg-primary-600 flex items-center justify-center text-white text-sm font-semibold"
            title={user?.email}
          >
            {initials}
          </div>
        </div>
      </div>
    </header>
  );
}
