import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Compass,
  ExternalLink,
  Instagram,
  MapPin,
  Sparkles,
  Zap,
  X,
} from 'lucide-react';
import { useAppStore } from '../hooks/useAppStore';
import { Startup } from '../types';
import { StartupAvatarBadge } from '../assets/logos';
import { CategoryPill, MissionStatusBadge } from '../components/UI';
import { formatPoints } from '../utils/formatters';
import { resolveEventIdentity } from '../utils/eventBranding';

export const StartupsPage: React.FC = () => {
  const { startups, eventSettings, missions, participant } = useAppStore();
  const [selectedStartup, setSelectedStartup] = useState<Startup | null>(null);

  const identity = resolveEventIdentity(eventSettings, startups);
  const activeStartups = identity.activeOrganizations;

  const resolveStartupTrackId = (st: Startup): string => {
    const related = missions.find((m) => m.startupId === st.id && m.active && m.trackId && m.trackId !== 'bonus');
    if (related?.trackId) return related.trackId;
    if (st.id.includes('ex-devedor') || st.id.includes('tutu')) return 'ex_devedor';
    return related?.trackId || 'ex_devedor';
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="space-y-2">
        <span className="text-xs font-bold uppercase tracking-widest text-tutu-highlight">
          {identity.eventName}
        </span>
        <h1 className="font-display font-bold text-2xl sm:text-3xl lg:text-4xl text-tutu-light leading-tight">
          {identity.isSingleOrganization ? identity.organizationName : 'Organizações Participantes'}
        </h1>
        <p className="body-fluid text-tutu-muted max-w-3xl">
          {identity.isSingleOrganization
            ? `Conheça a ${identity.organizationName}, explore a solução apresentada e confira as missões do ${identity.eventName}.`
            : `Conheça as organizações participantes do ${identity.eventName}, explore suas soluções e veja as missões vinculadas a cada espaço.`}
        </p>
      </div>

      {/* Startups Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
        {activeStartups.map((st) => {
          const relatedMissions = missions.filter(
            (m) => m.startupId === st.id && m.active && m.trackId !== 'bonus'
          );
          const isVisited = participant.visitedStartupsIds.includes(st.id);

          return (
            <div
              key={st.id}
              className="tutu-card tutu-card-hover p-5 sm:p-7 flex flex-col justify-between space-y-5 sm:space-y-6"
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <StartupAvatarBadge
                      logoText={st.logoText}
                      logoPath={st.logoPath}
                      name={st.name}
                      isGuest={st.isConfigurableGuest}
                    />
                    <div className="min-w-0">
                      <span className="inline-block px-2.5 py-1 rounded-lg bg-[#EDE9FF] text-tutu-highlight text-xs font-semibold">
                        {st.category}
                      </span>
                      <h2 className="font-display font-bold text-xl sm:text-2xl text-tutu-light mt-1.5 leading-snug break-words">
                        {st.name}
                      </h2>
                      <p className="text-sm text-tutu-muted flex items-center gap-1.5 mt-1">
                        <MapPin className="w-4 h-4 text-tutu-highlight shrink-0" />
                        <span className="break-words">{st.boothNumber}</span>
                      </p>
                    </div>
                  </div>

                  {isVisited && (
                    <span className="px-3 py-1 rounded-full bg-tutu-lime text-white text-xs font-bold flex items-center gap-1.5 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Visitada</span>
                    </span>
                  )}
                </div>

                <p className="body-fluid text-tutu-light/90 whitespace-pre-line">
                  {st.description}
                </p>

                {(st.instagramUrl || st.website) && (
                  <div className="flex flex-wrap items-center gap-2.5">
                    {st.instagramUrl && (
                      <a
                        href={st.instagramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FAF9FF] border border-[#D2CEFA] hover:border-tutu-highlight text-sm font-semibold text-tutu-light hover:text-tutu-highlight transition-colors"
                      >
                        <Instagram className="w-4 h-4 text-tutu-highlight shrink-0" />
                        <span>Instagram Oficial</span>
                        <ExternalLink className="w-3.5 h-3.5 text-tutu-muted shrink-0" />
                      </a>
                    )}
                    {st.website && (
                      <a
                        href={st.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#EDE9FF] border border-[#C7C2FA] hover:bg-[#E2DCFF] text-sm font-semibold text-tutu-highlight transition-colors"
                      >
                        <Sparkles className="w-4 h-4 shrink-0" />
                        <span>Acessar Plataforma</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    )}
                  </div>
                )}

                {/* Apresentação da Solução */}
                <div className="p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] space-y-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-tutu-highlight flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span>Apresentação da Solução</span>
                  </span>
                  <p className="text-sm sm:text-base text-tutu-muted leading-relaxed">
                    {st.solutionPresentation}
                  </p>
                </div>

                {/* Missões Relacionadas */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-semibold text-tutu-light flex items-center gap-1.5">
                      <Compass className="w-4 h-4 text-tutu-highlight shrink-0" />
                      <span>Missões Relacionadas ({relatedMissions.length})</span>
                    </span>
                    <span className="font-bold text-tutu-highlight flex items-center gap-1">
                      <Zap className="w-4 h-4 shrink-0" />
                      {formatPoints(st.availablePoints)} disponíveis
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {relatedMissions.map((m) => (
                      <div
                        key={m.id}
                        className="p-3.5 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <CategoryPill category={m.category} />
                          <span className="text-sm sm:text-base text-tutu-light font-semibold break-words">
                            {m.title}
                          </span>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                          <span className="text-sm text-tutu-highlight font-bold">+{m.points} pts</span>
                          <MissionStatusBadge status={m.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-[#E4E6F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-sm text-tutu-muted italic leading-relaxed">
                  "{st.tagline}"
                </span>
                <button
                  onClick={() => setSelectedStartup(st)}
                  className="min-h-[48px] w-full sm:w-auto px-5 py-3 rounded-xl btn-tutu-primary text-sm font-bold flex items-center justify-center gap-2 shrink-0"
                >
                  <Building2 className="w-4 h-4 shrink-0" />
                  <span>Conhecer startup</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Startup Detail Modal */}
      {selectedStartup && (
        <div className="fixed inset-0 z-50 bg-[#1E1B3A]/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="tutu-card max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-8 space-y-5 sm:space-y-6 border-2 border-[#C7C2FA]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <StartupAvatarBadge
                  logoText={selectedStartup.logoText}
                  logoPath={selectedStartup.logoPath}
                  name={selectedStartup.name}
                  isGuest={selectedStartup.isConfigurableGuest}
                />
                <div className="min-w-0">
                  <span className="text-xs font-bold text-tutu-highlight uppercase tracking-wider block">
                    {selectedStartup.category}
                  </span>
                  <h2 className="font-display font-bold text-xl sm:text-3xl text-tutu-light leading-tight break-words">
                    {selectedStartup.name}
                  </h2>
                  <p className="text-sm text-tutu-muted break-words mt-0.5">
                    {selectedStartup.boothNumber}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedStartup(null)}
                className="min-w-[44px] min-h-[44px] p-2.5 rounded-xl bg-[#F2F0FF] text-tutu-light hover:text-tutu-highlight flex items-center justify-center shrink-0 transition-colors"
                aria-label="Fechar detalhes da startup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 body-fluid text-tutu-light/90">
              <p className="whitespace-pre-line">{selectedStartup.description}</p>
              <div className="p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] space-y-1.5">
                <p className="text-xs font-bold uppercase tracking-wider text-tutu-highlight">
                  O que experimentar no estande:
                </p>
                <p className="text-sm sm:text-base text-tutu-muted leading-relaxed">
                  {selectedStartup.solutionPresentation}
                </p>
              </div>
              {(selectedStartup.instagramUrl || selectedStartup.website) && (
                <div className="flex flex-wrap items-center gap-2.5">
                  {selectedStartup.instagramUrl && (
                    <a
                      href={selectedStartup.instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FAF9FF] border border-[#D2CEFA] hover:border-tutu-highlight text-sm font-semibold text-tutu-light hover:text-tutu-highlight transition-colors"
                    >
                      <Instagram className="w-4 h-4 text-tutu-highlight shrink-0" />
                      <span>Abrir Instagram</span>
                      <ExternalLink className="w-3.5 h-3.5 text-tutu-muted" />
                    </a>
                  )}
                  {selectedStartup.website && (
                    <a
                      href={selectedStartup.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#EDE9FF] border border-[#C7C2FA] hover:bg-[#E2DCFF] text-sm font-semibold text-tutu-highlight transition-colors"
                    >
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>Acessar Plataforma</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-[#E4E6F5]">
              <span className="font-display font-bold text-base sm:text-lg text-tutu-highlight">
                Pontuação na startup: {formatPoints(selectedStartup.availablePoints)}
              </span>
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  onClick={() => setSelectedStartup(null)}
                  className="min-h-[48px] px-5 py-3 rounded-xl btn-tutu-outline text-sm font-semibold"
                >
                  Fechar
                </button>
                <Link
                  to={`/app/missoes?track=${resolveStartupTrackId(selectedStartup)}`}
                  onClick={() => setSelectedStartup(null)}
                  className="min-h-[48px] px-5 py-3 rounded-xl btn-tutu-lime text-sm font-bold flex items-center justify-center gap-2"
                >
                  <span>Ir para Missões da Startup</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
