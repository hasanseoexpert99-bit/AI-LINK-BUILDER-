import { useEffect } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import LoginPage from './components/LoginPage';
import Dashboard from './pages/Dashboard';
import Conversations from './pages/Conversations';
import Contacts from './pages/Contacts';
import HumanReview from './pages/HumanReview';
import Negotiations from './pages/Negotiations';
import Settings from './pages/Settings';
import { AuthProvider, useAuth } from './lib/auth';
import { RouterProvider, useRouter } from './lib/router';
import { ReviewCountProvider, useReviewCount } from './lib/reviewCount';

function AppContent() {
  const { user, loading: authLoading } = useAuth();
  const { currentPage, navigate } = useRouter();
  const { reviewCount } = useReviewCount();

  // Redirect to login hash-state cleanup
  useEffect(() => {
    if (!authLoading && !user && window.location.hash !== '') {
      window.location.hash = '';
    }
  }, [user, authLoading]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary-600 flex items-center justify-center">
            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          </div>
          <p className="text-sm text-slate-500">Loading…</p>
        </div>
      </div>
    );
  }

  if (!user) return <LoginPage />;

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':     return <Dashboard />;
      case 'conversations': return <Conversations />;
      case 'contacts':      return <Contacts />;
      case 'review':        return <HumanReview />;
      case 'negotiations':  return <Negotiations />;
      case 'settings':      return <Settings />;
      default:              return <Dashboard />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar currentPage={currentPage} onNavigate={navigate} reviewCount={reviewCount} />
      <div className="pl-64">
        <Header currentPage={currentPage} />
        <main>{renderPage()}</main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider>
        <ReviewCountProvider>
          <AppContent />
        </ReviewCountProvider>
      </RouterProvider>
    </AuthProvider>
  );
}
