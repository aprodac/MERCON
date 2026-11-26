import { createContext, useContext, useState, type ReactNode } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, History, KeyRound, LogOut, Menu, Rocket, Users, X } from 'lucide-react';
import { api, token, type Staff } from './api';
import { cn } from './ui';
import SignInPage from './pages/SignInPage';
import WelcomePage from './pages/WelcomePage';
import CompaniesPage from './pages/CompaniesPage';
import NewCompanyPage from './pages/NewCompanyPage';
import CompanyPage from './pages/CompanyPage';
import StaffPage from './pages/StaffPage';
import ActivityPage from './pages/ActivityPage';
import ReleasesPage from './pages/ReleasesPage';

const MeCtx = createContext<Staff | null>(null);
/** The signed-in staff member (inside the signed-in layout only). */
export const useMe = () => useContext(MeCtx)!;
export const can = {
  manageStaff: (s: Staff) => s.role === 'Owner',
  editCompanySettings: (s: Staff) => s.role === 'Owner' || s.role === 'Support',
  connect: (s: Staff) => s.role === 'Owner' || s.role === 'Engineer',
  support: (s: Staff) => s.role === 'Owner' || s.role === 'Support',
  archive: (s: Staff) => s.role === 'Owner',
  invite: (s: Staff) => s.role === 'Owner' || s.role === 'Support' || s.role === 'Engineer',
};

export default function App() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignInPage />} />
      <Route path="/*" element={<SignedIn />} />
    </Routes>
  );
}

function SignedIn() {
  const has = !!token.get();
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<Staff>('/auth/me'), enabled: has });
  if (!has) return <Navigate to="/sign-in" replace />;
  if (me.isLoading) return <div className="grid h-full place-items-center text-sm text-muted">Loading…</div>;
  if (!me.data) return <Navigate to="/sign-in" replace />;
  if (me.data.must_change_password) return <MeCtx.Provider value={me.data}><WelcomePage /></MeCtx.Provider>;
  return (
    <MeCtx.Provider value={me.data}>
      <Shell>
        <Routes>
          <Route path="/" element={<Navigate to="/companies" replace />} />
          <Route path="/companies" element={<CompaniesPage />} />
          <Route path="/companies/new" element={<NewCompanyPage />} />
          <Route path="/companies/:id" element={<CompanyPage />} />
          <Route path="/releases" element={<ReleasesPage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/staff" element={me.data.role === 'Owner' ? <StaffPage /> : <Navigate to="/companies" replace />} />
          <Route path="/account" element={<WelcomePage account />} />
          <Route path="*" element={<Navigate to="/companies" replace />} />
        </Routes>
      </Shell>
    </MeCtx.Provider>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  const qc = useQueryClient();
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const signOut = () => { token.set(null); qc.clear(); nav('/sign-in'); };
  const links = [
    { to: '/companies', label: 'Companies', Icon: Building2 },
    { to: '/releases', label: 'Releases', Icon: Rocket },
    { to: '/activity', label: 'Activity', Icon: History },
    ...(me.role === 'Owner' ? [{ to: '/staff', label: 'Platform staff', Icon: Users }] : []),
    { to: '/account', label: 'My account', Icon: KeyRound },
  ];
  const side = (
    <nav aria-label="Control Center" className="flex h-full flex-col gap-1 bg-ink p-3 text-[#F6F5F3]">
      <div className="flex items-center gap-2.5 px-2 pb-5 pt-2">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-lg font-black">L</span>
        <span className="leading-tight"><b className="block text-[15px] tracking-tight">Linaul</b><span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] opacity-60">Control Center</span></span>
      </div>
      {links.map((l) => (
        <NavLink key={l.to} to={l.to} onClick={() => setOpen(false)}
          className={({ isActive }) => cn('flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-semibold', isActive || (l.to === '/companies' && loc.pathname.startsWith('/companies')) ? 'bg-white/12 text-white' : 'text-white/65 hover:bg-white/6 hover:text-white')}>
          <l.Icon className="h-4 w-4" />{l.label}
        </NavLink>
      ))}
      <div className="mt-auto rounded-xl bg-white/6 p-3">
        <p className="truncate text-[13px] font-bold">{me.name}</p>
        <p className="truncate text-[11.5px] opacity-60">{me.role} · {me.email}</p>
        <button onClick={signOut} className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-white/75 hover:text-white"><LogOut className="h-3.5 w-3.5" /> Sign out</button>
      </div>
    </nav>
  );
  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 lg:block">{side}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-y-0 left-0 w-64" onClick={(e) => e.stopPropagation()}>{side}</div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-2.5 lg:hidden">
          <button aria-label="Menu" onClick={() => setOpen(!open)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-sunk">{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
          <b>Linaul Control Center</b>
        </header>
        <main className="min-w-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

/** Page frame: title, description, actions, then content. */
export function Page({ title, description, actions, children, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; back?: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {back}
          <h1 className="text-[26px] font-extrabold tracking-tight">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
