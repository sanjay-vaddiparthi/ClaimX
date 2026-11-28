import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BookOpen,
  ClipboardCheck,
  FileText,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Shield,
  UploadCloud,
  X,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatLabel } from '../utils/format';

interface NavGroup {
  label: string;
  items: {
    label: string;
    to: string;
    icon: React.FC<{ className?: string }>;
    end?: boolean;
  }[];
}

const NAV_GROUPS_BY_ROLE: Record<string, NavGroup[]> = {
  PATIENT: [
    { label: 'My account', items: [
      { label: 'Home', to: '/dashboard', icon: LayoutDashboard },
      { label: 'My claims', to: '/claims', icon: FileText, end: true },
      { label: 'Ask a question', to: '/assistant', icon: MessageSquare },
    ] },
  ],
  HOSPITAL_DESK: [
    { label: 'Hospital workspace', items: [
      { label: 'Home', to: '/dashboard', icon: LayoutDashboard },
      { label: 'Claims', to: '/claims', icon: FileText, end: true },
      { label: 'Upload documents', to: '/ingestion', icon: UploadCloud, end: true },
      { label: 'Policies', to: '/reference/policies', icon: BookOpen },
      { label: 'Care guidance', to: '/reference/guidelines', icon: Activity },
      { label: 'Hospital rates', to: '/reference/tariffs', icon: IndianRupee },
      { label: 'Ask a question', to: '/assistant', icon: MessageSquare },
      { label: 'Search information', to: '/search', icon: Search },
    ] },
  ],
  CLAIMS_REVIEWER: [
    { label: 'Review workspace', items: [
      { label: 'Home', to: '/dashboard', icon: LayoutDashboard },
      { label: 'All claims', to: '/claims', icon: FileText, end: true },
      { label: 'To review', to: '/reviewer/queue', icon: ClipboardCheck },
      { label: 'Policies', to: '/reference/policies', icon: BookOpen },
      { label: 'Care guidance', to: '/reference/guidelines', icon: Activity },
      { label: 'Hospital rates', to: '/reference/tariffs', icon: IndianRupee },
      { label: 'Ask a question', to: '/assistant', icon: MessageSquare },
      { label: 'Search information', to: '/search', icon: Search },
    ] },
  ],
  ADMIN: [
    { label: 'Workspace', items: [
      { label: 'Home', to: '/dashboard', icon: LayoutDashboard },
      { label: 'Claims', to: '/claims', icon: FileText, end: true },
      { label: 'To review', to: '/reviewer/queue', icon: ClipboardCheck },
      { label: 'Upload documents', to: '/ingestion', icon: UploadCloud, end: true },
      { label: 'Team members', to: '/admin/users', icon: Users },
      { label: 'Ask a question', to: '/assistant', icon: MessageSquare },
    ] },
    { label: 'Reference information', items: [
      { label: 'Policies', to: '/reference/policies', icon: BookOpen },
      { label: 'Care guidance', to: '/reference/guidelines', icon: Activity },
      { label: 'Hospital rates', to: '/reference/tariffs', icon: IndianRupee },
      { label: 'Reference documents', to: '/ingestion/knowledge-base', icon: UploadCloud },
      { label: 'Search information', to: '/search', icon: Search },
      { label: 'System status', to: '/system-health', icon: Shield },
    ] },
  ],
};

function getTopbarTitle(pathname: string): string {
  if (pathname === '/' || pathname === '/dashboard') return 'Dashboard';
  if (pathname === '/claims') return 'Claims';
  if (pathname === '/claims/new') return 'New claim';
  if (pathname.startsWith('/claims/')) {
    if (pathname.endsWith('/documents')) return 'Claim documents';
    if (pathname.endsWith('/journey')) return 'Claim status';
    if (pathname.endsWith('/patient-update')) return 'Claim update';
    if (pathname.endsWith('/digital-twin')) return 'Preview claim changes';
    return 'Claim details';
  }
  if (pathname === '/reviewer/queue') return 'Claims to review';
  if (pathname.startsWith('/reviewer/')) return 'Review claim';
  if (pathname === '/ingestion') return 'Upload documents';
  if (pathname === '/ingestion/structured') return 'Add claim details';
  if (pathname === '/ingestion/knowledge-base') return 'Reference documents';
  if (pathname === '/reference/policies') return 'Insurance policies';
  if (pathname === '/reference/guidelines') return 'Care guidance';
  if (pathname === '/reference/tariffs') return 'Hospital rates';
  if (pathname === '/admin/users') return 'Team members';
  if (pathname === '/system-health') return 'System status';
  if (pathname === '/assistant') return 'Ask a question';
  if (pathname === '/search') return 'Search information';
  return 'ClaimX';
}

export const Layout: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [quickClaim, setQuickClaim] = useState('');
  const navGroups = NAV_GROUPS_BY_ROLE[user?.role || ''] || [];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleQuickJump = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickClaim.trim();
    if (cleaned) {
      navigate(`/claims/${encodeURIComponent(cleaned)}`);
      setQuickClaim('');
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-gradient-to-b from-[#2563EB] to-[#1D4ED8] text-[#FFFFFF] shadow-2xl">
      {/* Brand header */}
      <div
        className={`flex items-center justify-between border-b border-[#2563EB]/35 px-5 py-4 ${
          sidebarCollapsed ? 'lg:w-full lg:justify-center lg:px-0' : ''
        }`}
      >
        <Link
          to="/dashboard"
          className={`flex items-center gap-3 ${sidebarCollapsed ? 'lg:justify-center' : ''}`}
          onClick={() => setSidebarOpen(false)}
          title={sidebarCollapsed ? 'ClaimX home' : undefined}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-slate-900 shadow-lg ring-1 ring-white/70">
            <Shield className="h-5 w-5" />
          </div>
          <div className={sidebarCollapsed ? 'lg:hidden' : ''}>
            <p className="text-sm font-extrabold tracking-tight text-[#FFFFFF]">ClaimX</p>
            <p className="text-[11px] font-medium text-[#FFFFFF]">Health insurance claims</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1.5 text-[#FFFFFF] hover:bg-[#FFFFFF]/30 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Nav links */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => (
          <div key={group.label}>
            <p
              className={`mb-1.5 px-3 text-[10px] font-bold uppercase tracking-widest text-[#FFFFFF] ${
                sidebarCollapsed ? 'lg:hidden' : ''
              }`}
            >
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setSidebarOpen(false)}
                    className={({ isActive }) => {
                      const sectionActive =
                        (item.to === '/claims' &&
                          location.pathname.startsWith('/claims/') &&
                          location.pathname !== '/claims/new') ||
                        (item.to === '/reviewer/queue' &&
                          location.pathname.startsWith('/reviewer/')) ||
                        (item.to === '/ingestion' &&
                          location.pathname.startsWith('/ingestion/') &&
                          location.pathname !== '/ingestion/knowledge-base');
                      return `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all ${
                        isActive || sectionActive
                          ? 'bg-white text-slate-900 shadow-md ring-1 ring-white/70'
                          : 'text-white hover:bg-white/15 hover:text-white'
                      } ${sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''}`
                    }}
                    title={sidebarCollapsed ? item.label : undefined}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className={`truncate ${sidebarCollapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Logged-in user card */}
      <div className={`border-t border-white/25 p-4 ${sidebarCollapsed ? 'lg:w-full lg:px-2' : ''}`}>
        <div
          className={`mb-3 rounded-xl border border-white/20 bg-white/10 p-3 shadow-inner ${sidebarCollapsed ? 'lg:flex lg:justify-center lg:px-0' : ''}`}
          title={sidebarCollapsed ? `${user?.full_name || 'Signed-in user'} · ${formatLabel(user?.role)}` : undefined}
        >
          <span
            className={`hidden h-9 w-9 items-center justify-center rounded-full bg-white text-sm font-bold text-slate-900 shadow-sm ${
              sidebarCollapsed ? 'lg:inline-flex' : ''
            }`}
          >
            {user?.full_name?.trim().charAt(0).toUpperCase() || 'U'}
          </span>
          <div className={sidebarCollapsed ? 'lg:hidden' : ''}>
            <p className="truncate text-sm font-semibold text-[#FFFFFF]">
              {user?.full_name || 'Signed-in user'}
            </p>
            <p className="truncate text-xs text-[#FFFFFF]">{user?.email}</p>
            <span className="mt-1.5 inline-block rounded-md border border-white/25 bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              {formatLabel(user?.role)}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className={`flex w-full items-center justify-center gap-2 rounded-lg border border-white/35 px-3 py-2 text-xs font-semibold text-white transition-all hover:bg-white hover:text-slate-900 hover:shadow-md ${
            sidebarCollapsed ? 'lg:px-0' : ''
          }`}
          title={sidebarCollapsed ? 'Sign out' : undefined}
        >
          <LogOut className="h-3.5 w-3.5" />
          <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-100 text-slate-900">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 transition-[width] duration-200 lg:fixed lg:inset-y-0 lg:left-0 lg:block ${
          sidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#2563EB]/60 backdrop-blur-xs"
            onClick={() => setSidebarOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw]">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Shell */}
      <div
        className={`flex min-w-0 flex-1 flex-col transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'
        }`}
      >
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#2563EB]/15 bg-white/95 px-4 shadow-sm backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-[#2563EB]/15 p-2 text-slate-900 hover:bg-[#FFFFFF] lg:hidden"
              aria-label="Open navigation"
              aria-expanded={sidebarOpen}
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              className="hidden rounded-lg border border-blue-200 p-2 text-blue-700 transition-colors hover:bg-blue-50 lg:inline-flex"
              aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
              title={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
              aria-expanded={!sidebarCollapsed}
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="text-sm font-semibold text-slate-800">{getTopbarTitle(location.pathname)}</p>
          </div>

          <div className="flex items-center gap-3">
            <form
              role="search"
              aria-label="Find a claim"
              onSubmit={handleQuickJump}
              className="relative hidden md:block"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
              <input
                aria-label="Claim number"
                type="text"
                value={quickClaim}
                onChange={(e) => setQuickClaim(e.target.value)}
                placeholder="Find claim number"
                className="w-64 rounded-lg border border-blue-200 bg-slate-50 py-1.5 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-500 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </form>
          </div>
        </header>

        {/* Page Body */}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
