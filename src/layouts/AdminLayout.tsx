import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  CheckSquare,
  Compass,
  FileBarChart,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Trophy,
  Users,
  X,
  ArrowLeft,
} from 'lucide-react';
import { TutuBrandMark } from '../assets/logos';
import { useAppStore } from '../hooks/useAppStore';

export const AdminLayout: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { sqliteConnected, authState, logoutSession } = useAppStore();
  const navigate = useNavigate();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    await logoutSession();
    navigate('/admin/login', { replace: true });
  };

  const navItems = [
    { to: '/admin/dashboard', label: 'Dashboard Admin', icon: LayoutDashboard },
    { to: '/admin/startups', label: 'Gestão de Startups', icon: Building2 },
    { to: '/admin/missoes', label: 'Gestão de Missões', icon: Compass },
    { to: '/admin/validacao', label: 'Validação de Missões', icon: CheckSquare },
    { to: '/admin/participantes', label: 'Participantes', icon: Users },
    { to: '/admin/usuarios', label: 'Usuários & Perfis', icon: ShieldCheck },
    { to: '/admin/ranking', label: 'Ranking Administrativo', icon: Trophy },
    { to: '/admin/configuracoes', label: 'Configurações do Evento', icon: Settings },
    { to: '/admin/relatorios', label: 'Relatórios & Exportação', icon: FileBarChart },
    { to: '/admin/governanca', label: 'Governança (12 Planos)', icon: FolderKanban },
  ];

  const quickMobileNavItems = [
    { to: '/admin/dashboard', label: 'Painel', icon: LayoutDashboard },
    { to: '/admin/missoes', label: 'Missões', icon: Compass },
    { to: '/admin/validacao', label: 'Validação', icon: CheckSquare },
    { to: '/admin/ranking', label: 'Ranking', icon: Trophy },
  ];

  return (
    <div className="min-h-screen bg-tutu-dark text-tutu-light flex flex-col lg:flex-row">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-72 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-[#E4E6F5] z-30 shadow-sm">
        <div className="p-5 border-b border-[#E4E6F5] flex items-center justify-between gap-2">
          <Link to="/">
            <TutuBrandMark size="sm" />
          </Link>
          <span className="px-2.5 py-1 rounded-md bg-tutu-lime text-white font-bold text-xs uppercase tracking-wider shrink-0">
            Admin
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto" aria-label="Menu administrativo">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-[#ECEBFE] text-[#4F46E5] font-semibold shadow-sm border border-[#D2CEFA]'
                      : 'text-tutu-light/85 hover:bg-[#F5F3FF] hover:text-tutu-light'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0 text-tutu-highlight" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E4E6F5] space-y-2.5 bg-[#FAF9FF]">
          <div className="p-3 rounded-xl bg-white border border-[#E4E6F5] text-xs text-tutu-muted">
            <p className="font-semibold text-tutu-highlight flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />{' '}
              <span>{sqliteConnected ? 'Banco SQLite + RBAC Ativo' : 'Modo Simulação em Memória'}</span>
            </p>
            <p className="mt-1 text-xs leading-relaxed truncate text-tutu-light">
              Admin: {authState.email || 'Sessão Verificada'}
            </p>
          </div>
          <Link
            to="/app/dashboard"
            className="min-h-[44px] w-full py-2.5 px-3 rounded-xl btn-tutu-outline text-xs font-semibold flex items-center justify-center gap-2"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Ir para Visão do Participante</span>
          </Link>
          <button
            onClick={handleLogout}
            className="min-h-[44px] w-full py-2.5 px-3 rounded-xl bg-[#EDE9FF] hover:bg-[#E2DCFF] border border-[#C7C2FA] text-tutu-highlight font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Encerrar Sessão Admin</span>
          </button>
        </div>
      </aside>

      {/* Mobile & Tablet Top Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E4E6F5] px-3 sm:px-4 h-16 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          <Link to="/" className="shrink-0">
            <TutuBrandMark size="sm" />
          </Link>
          <span className="px-2 py-0.5 rounded-md bg-tutu-lime text-white font-bold text-xs uppercase shrink-0">
            Admin
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl bg-[#F2F0FF] border border-[#D2CEFA] text-tutu-highlight font-semibold text-sm flex items-center justify-center gap-1.5 shrink-0"
          aria-label={mobileMenuOpen ? 'Fechar menu administrativo' : 'Abrir menu administrativo'}
          aria-expanded={mobileMenuOpen}
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          <span className="hidden xs:inline">{mobileMenuOpen ? 'Fechar' : 'Menu'}</span>
        </button>
      </header>

      {/* Mobile & Tablet Drawer + Backdrop */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 top-16 z-40 bg-[#1E1B3A]/60 backdrop-blur-sm overflow-y-auto"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="max-w-lg mx-auto bg-white border-b border-[#E4E6F5] p-4 space-y-4 pb-24 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-[#E4E6F5]">
              <span className="text-xs font-bold uppercase tracking-wider text-tutu-highlight">
                Navegação Administrativa
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F2F0FF] text-sm font-semibold text-tutu-light hover:text-tutu-highlight inline-flex items-center gap-1.5"
              >
                <X className="w-4 h-4 text-tutu-highlight" />
                <span>Fechar</span>
              </button>
            </div>

            <nav className="space-y-1.5" aria-label="Menu administrativo móvel">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `min-h-[48px] flex items-center gap-3 px-4 py-3 rounded-xl text-base font-medium transition-colors ${
                        isActive
                          ? 'bg-[#ECEBFE] text-[#4F46E5] font-semibold border border-[#D2CEFA]'
                          : 'text-tutu-light hover:bg-[#F5F3FF]'
                      }`
                    }
                  >
                    <Icon className="w-5 h-5 text-tutu-highlight shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>

            <div className="pt-4 border-t border-[#E4E6F5] space-y-2.5">
              <div className="p-3.5 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] text-sm text-tutu-muted">
                <p className="font-semibold text-tutu-highlight flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4 shrink-0" />
                  <span>{sqliteConnected ? 'Banco SQLite + RBAC Ativo' : 'Modo Simulação'}</span>
                </p>
                <p className="mt-1 text-xs truncate text-tutu-light">
                  Admin: {authState.email || 'Sessão Verificada'}
                </p>
              </div>
              <Link
                to="/app/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[48px] w-full py-3 px-4 rounded-xl btn-tutu-outline text-sm font-semibold flex items-center justify-center gap-2"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>Voltar à Área do Participante</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleLogout();
                }}
                className="min-h-[48px] w-full py-3 px-4 rounded-xl bg-[#EDE9FF] border border-[#C7C2FA] text-tutu-highlight font-semibold text-sm flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Encerrar Sessão Admin</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area (min-w-0 evita overflow horizontal; pb-24 evita sobreposição da barra inferior mobile) */}
      <div className="flex-1 lg:pl-72 min-w-0">
        <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-8 pb-24 lg:pb-8 min-w-0">
          <Outlet />
        </main>
      </div>

      {/* Barra Inferior de Acesso Rápido Admin (Mobile & Tablet) */}
      <nav
        aria-label="Acesso rápido administrativo"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E4E6F5] shadow-[0_-4px_16px_rgba(30,27,58,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16 max-w-xl mx-auto">
          {quickMobileNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors px-1 ${
                    isActive
                      ? 'text-tutu-highlight bg-[#F5F3FF]'
                      : 'text-tutu-muted hover:text-tutu-light'
                  }`
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="leading-none">{item.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors px-1 ${
              mobileMenuOpen
                ? 'text-tutu-highlight bg-[#F5F3FF]'
                : 'text-tutu-muted hover:text-tutu-light'
            }`}
            aria-label="Mais opções do painel administrativo"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="w-5 h-5 shrink-0" /> : <Menu className="w-5 h-5 shrink-0" />}
            <span className="leading-none">Mais</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
