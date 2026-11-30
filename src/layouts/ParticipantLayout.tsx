import React from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Building2,
  Compass,
  Home,
  ShieldCheck,
  Trophy,
  User,
  Zap,
} from 'lucide-react';
import { TutuBrandMark } from '../assets/logos';
import { useAppStore } from '../hooks/useAppStore';
import { resolveEventIdentity } from '../utils/eventBranding';

export const ParticipantLayout: React.FC = () => {
  const { participant, isAdminAuthenticated, eventSettings, startups } = useAppStore();
  const identity = resolveEventIdentity(eventSettings, startups);
  const organizationTabLabel = identity.isSingleOrganization
    ? identity.organizationName
    : 'Startups';
  const mobileOrganizationTabLabel = identity.isSingleOrganization ? 'Sobre' : 'Startups';

  const desktopLinks = [
    { to: '/app/dashboard', label: 'Início', icon: Home },
    { to: '/app/missoes', label: 'Missões', icon: Compass },
    { to: '/app/startups', label: organizationTabLabel, icon: Building2 },
    { to: '/app/ranking', label: 'Ranking', icon: Trophy },
    { to: '/app/perfil', label: 'Perfil', icon: User },
  ];

  const mobileBottomLinks = [
    { to: '/app/dashboard', label: 'Início', icon: Home },
    { to: '/app/missoes', label: 'Missões', icon: Compass },
    { to: '/app/startups', label: mobileOrganizationTabLabel, icon: Building2 },
    { to: '/app/ranking', label: 'Ranking', icon: Trophy },
    { to: '/app/perfil', label: 'Perfil', icon: User },
  ];

  return (
    <div className="min-h-screen bg-tutu-dark text-tutu-light flex flex-col pb-28 lg:pb-10">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-tutu-dark/95 backdrop-blur-md border-b border-tutu-secondary/40">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 min-h-16 py-2 flex items-center justify-between gap-2 sm:gap-4">
          <Link to="/" className="shrink-0">
            <TutuBrandMark size="sm" />
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1" aria-label="Menu principal do participante">
            {desktopLinks.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-tutu-secondary/50 text-tutu-lime border border-tutu-blue/50'
                        : 'text-tutu-light/80 hover:text-tutu-light hover:bg-tutu-secondary/20'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          {/* User Points & Quick Links */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Indicador Permanente de Pontuação (Etapa 5) */}
            <div
              className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-tutu-secondary border border-tutu-lime/50 flex items-center gap-1.5 whitespace-nowrap shadow-sm select-none"
              title={`Pontuação oficial: ${participant.points.toLocaleString('pt-BR')} pts (Limite: 1.000 pts)`}
              aria-label={`Pontuação: ${participant.points} pontos`}
            >
              <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-tutu-lime fill-tutu-lime shrink-0" />
              <span className="font-display font-bold text-xs sm:text-sm text-tutu-lime tracking-tight">
                {participant.points.toLocaleString('pt-BR')}
              </span>
              <span className="text-[10px] sm:text-xs text-tutu-muted font-semibold lowercase">
                pts
              </span>
            </div>

            {isAdminAuthenticated && (
              <Link
                to="/admin/dashboard"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-tutu-secondary/25 hover:bg-tutu-secondary/50 border border-tutu-secondary/60 text-xs font-semibold text-tutu-light transition-colors whitespace-nowrap"
                title="Acessar Painel Administrativo"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-tutu-lime" />
                <span>Admin</span>
              </Link>
            )}

            <Link
              to="/app/perfil"
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-tutu-lime text-white font-display font-bold text-sm flex items-center justify-center shadow-sm shrink-0"
              title={participant.name}
              aria-label={`Perfil de ${participant.name}`}
            >
              {participant.avatar}
            </Link>
          </div>
        </div>

        {/* Atalho de Painel Admin no mobile (exibido somente para contas ADMIN) */}
        {isAdminAuthenticated && (
          <div className="lg:hidden border-t border-tutu-secondary/30 px-3 sm:px-4 py-1.5 flex items-center justify-end text-xs">
            <Link
              to="/admin/dashboard"
              className="px-3 py-1.5 rounded-xl bg-tutu-secondary/30 border border-tutu-lime/30 text-tutu-lime font-semibold whitespace-nowrap flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Painel Admin</span>
            </Link>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-8 min-w-0">
        <Outlet />
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navegação móvel do participante"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-tutu-dark/95 backdrop-blur-lg border-t border-tutu-secondary/60 px-1.5 sm:px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        <div className="max-w-lg mx-auto grid grid-cols-5 items-center gap-1">
          {mobileBottomLinks.map((item) => {
            const Icon = item.icon;

            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `min-h-[56px] flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition-colors ${
                    isActive
                      ? 'bg-tutu-lime/15 text-tutu-highlight font-bold'
                      : 'text-tutu-muted hover:text-tutu-light'
                  }`
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-xs mt-1 leading-tight whitespace-nowrap">
                  {item.label}
                </span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
