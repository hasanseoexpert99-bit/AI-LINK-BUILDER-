import { LayoutDashboard, MessagesSquare, Users, AlertCircle, Handshake, Link2, Settings } from 'lucide-react';
import type { Page } from '../lib/types';

interface SidebarProps {
  currentPage: Page;
  onNavigate: (page: Page) => void;
  reviewCount: number;
}

const NAV_ITEMS: { page: Page; icon: typeof LayoutDashboard; label: string }[] = [
  { page: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { page: 'conversations', icon: MessagesSquare, label: 'Conversations' },
  { page: 'contacts', icon: Users, label: 'Contacts' },
  { page: 'review', icon: AlertCircle, label: 'Human Review' },
  { page: 'negotiations', icon: Handshake, label: 'Negotiations' },
];

export default function Sidebar({ currentPage, onNavigate, reviewCount }: SidebarProps) {
  return (
    <aside className="fixed left-0 top-0 bottom-0 w-64 bg-white border-r border-slate-200 flex flex-col z-30">
      <div className="px-6 py-5 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-primary-600 flex items-center justify-center">
            <Link2 className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900 leading-tight">LinkBuilder</h1>
            <p className="text-[11px] text-slate-500 font-medium">AI Negotiation Assistant</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto scrollbar-thin">
        {NAV_ITEMS.map(({ page, icon: Icon, label }) => (
          <button
            key={page}
            onClick={() => onNavigate(page)}
            className={`w-full ${currentPage === page ? 'sidebar-item-active' : 'sidebar-item'}`}
          >
            <Icon className="w-[18px] h-[18px] flex-shrink-0" />
            <span className="flex-1 text-left">{label}</span>
            {page === 'review' && reviewCount > 0 && (
              <span className="bg-red-500 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center">
                {reviewCount}
              </span>
            )}
          </button>
        ))}
      </nav>

      <div className="px-3 py-4 border-t border-slate-100">
        <button
          onClick={() => onNavigate('settings')}
          className={`w-full ${currentPage === 'settings' ? 'sidebar-item-active' : 'sidebar-item'}`}
        >
          <Settings className="w-[18px] h-[18px] flex-shrink-0" />
          <span className="flex-1 text-left">Settings</span>
        </button>
      </div>
    </aside>
  );
}
