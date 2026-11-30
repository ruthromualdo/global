import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Compass,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useAppStore } from '../hooks/useAppStore';
import { CategoryPill } from '../components/UI';
import { GlobalPointsIndicator } from '../components/GlobalPointsIndicator';
import { formatPoints } from '../utils/formatters';
import { resolveEventIdentity } from '../utils/eventBranding';

export const ParticipantDashboard: React.FC = () => {
  const {
    participant,
    startups,
    eventSettings,
    missions,
    publicRanking,
    homologations = [],
    validationQueue = [],
  } = useAppStore();

  const identity = resolveEventIdentity(eventSettings, startups);
  const activeMissions = missions.filter(
    (m) =>
      m.active &&
      (identity.activeOrganizationIds.size === 0 ||
        identity.activeOrganizationIds.has(m.startupId)) &&
      (!identity.isSingleOrganization || m.trackId !== 'bonus')
  );
  const completedMissionsCount = participant.completedMissionsCount;
  const availableMissions = activeMissions.filter(
    (m) => m.status === 'Disponível' || m.status === 'Em andamento'
  );
  const recommendedMission = availableMissions[0] || activeMissions[0];

  const isAdminUser = String(participant.role || '').toUpperCase() === 'ADMIN';
  const isDisqualifiedUser = participant.status === 'Desclassificado';
  const hasGeneralHomologation = homologations.some(
    (h) => h.scope === 'GERAL' && h.status === 'Homologado'
  );
  const rejectedEvidencesCount = !isAdminUser
    ? validationQueue.filter(
        (v) => v.participantId === participant.id && v.status === 'Rejeitada'
      ).length
    : 0;
  const currentRankingEntry =
    !isAdminUser && !isDisqualifiedUser && participant.id
      ? publicRanking.find((r) => r.isCurrentUser || r.participantId === participant.id)
      : undefined;
  const displayRank = currentRankingEntry
    ? currentRankingEntry.position
    : !isAdminUser && !isDisqualifiedUser && publicRanking.length > 0 && participant.rankingPosition > 0
    ? participant.rankingPosition
    : null;

  return (
    <div className="space-y-5 sm:space-y-7">
      {/* Greeting compacto — prioriza a Próxima Missão acima da dobra no celular */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tutu-secondary text-tutu-highlight text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{identity.eventWithOrganization}</span>
          </div>
          <h1 className="font-display font-bold heading-fluid-xl text-tutu-light">
            Olá, {participant.name.split(' ')[0]}!
          </h1>
          <p className="body-fluid text-tutu-muted max-w-2xl">
            {identity.isSingleOrganization
              ? `Complete as missões do ${identity.eventName} e acompanhe sua evolução no ranking.`
              : `Complete as missões do ${identity.eventName} e acompanhe sua posição no ranking.`}
          </p>
        </div>

        <Link
          to="/app/missoes"
          className="min-h-[48px] px-5 py-2.5 rounded-xl btn-tutu-primary text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 shrink-0"
        >
          <Compass className="w-5 h-5 shrink-0" />
          <span>Todas as Missões</span>
        </Link>
      </div>

      {/* Aviso de conta desclassificada */}
      {isDisqualifiedUser && (
        <div className="p-4 sm:p-5 alert-danger flex items-start gap-3 text-sm sm:text-base">
          <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <strong className="block font-bold">
              Conta Desclassificada Administrativamente
            </strong>
            <p className="leading-relaxed">
              Sua participação competitiva foi encerrada pela organização. Novas missões e envios de evidência estão bloqueados, mas seu histórico permanece disponível para consulta.
              {participant.disqualificationReason
                ? ` Motivo registrado: ${participant.disqualificationReason}`
                : ''}
            </p>
          </div>
        </div>
      )}

      {/* Aviso de evidência rejeitada / pontos estornados */}
      {!isDisqualifiedUser && rejectedEvidencesCount > 0 && (
        <div className="p-4 sm:p-5 alert-warning flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="font-bold">
                {rejectedEvidencesCount} evidência(s) rejeitada(s) na conferência administrativa:
              </strong>{' '}
              os pontos correspondentes foram estornados. Consulte o histórico na Central de Missões para ver os detalhes.
            </p>
          </div>
          <Link
            to="/app/missoes"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 font-bold inline-flex items-center justify-center shrink-0"
          >
            Ver detalhes
          </Link>
        </div>
      )}

      {/* Aviso discreto de complementação cadastral para participantes sem telefone */}
      {!participant.phone && (
        <div className="p-4 sm:p-5 alert-info flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
          <p className="leading-relaxed">
            <strong className="font-bold">Complete seu cadastro:</strong> informe seu telefone/WhatsApp no seu perfil para contato durante o evento.
          </p>
          <Link
            to="/app/perfil"
            className="min-h-[44px] px-4 py-2 rounded-xl btn-tutu-lime text-sm font-bold inline-flex items-center justify-center shrink-0"
          >
            Informar telefone
          </Link>
        </div>
      )}

      {/* Next Recommended Mission — protagonista absoluto acima da dobra */}
      {recommendedMission && (
        <div className="tutu-card p-5 sm:p-7 border-2 border-tutu-lime/60 flex flex-col justify-between space-y-5 shadow-md">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="px-3 py-1 rounded-full bg-tutu-lime text-white text-xs font-bold uppercase tracking-wider">
                {recommendedMission.status === 'Em andamento' ? 'Missão em Andamento' : 'Próxima Missão'}
              </span>
              <span className="font-display font-bold text-xl text-tutu-highlight">
                +{formatPoints(recommendedMission.points)}
              </span>
            </div>

            <h2 className="font-display font-bold heading-fluid-lg text-tutu-light">
              {recommendedMission.title}
            </h2>
            <p className="body-fluid text-tutu-muted">
              {recommendedMission.description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-sm text-tutu-light">
            <CategoryPill category={recommendedMission.category} />
            <span className="px-3 py-1 rounded-lg bg-tutu-dark border border-[#E4E6F5]">
              {recommendedMission.startupName}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-tutu-dark border border-[#E4E6F5]">
              <Clock className="w-4 h-4 text-tutu-lime shrink-0" />
              {recommendedMission.estimatedTime}
            </span>
          </div>

          <div className="pt-4 border-t border-[#E4E6F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
            <span className="text-sm sm:text-base text-tutu-muted leading-relaxed">
              <strong className="text-tutu-light">Como concluir:</strong> {recommendedMission.completionCriteria}
            </span>
            <Link
              to="/app/missoes"
              className="min-h-[50px] w-full sm:w-auto px-6 py-3 rounded-xl btn-tutu-lime text-base font-bold inline-flex items-center justify-center gap-2 shrink-0"
            >
              <span>{recommendedMission.status === 'Em andamento' ? 'Continuar missão' : 'Começar missão'}</span>
            </Link>
          </div>
        </div>
      )}

      {/* Progresso compacto (sem repetir o card gigante de pontuação) */}
      <div className="tutu-card p-5 space-y-4">
        <GlobalPointsIndicator variant="compact" />
      </div>

      {/* Key Indicator Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
        <div className="tutu-card p-5 space-y-2">
          <div className="flex items-center justify-between text-tutu-muted text-sm font-semibold gap-1">
            <span>Sua Posição no Ranking</span>
            <Trophy className="w-4 h-4 text-tutu-lime shrink-0" />
          </div>
          {isAdminUser ? (
            <>
              <p className="font-display font-bold text-xl text-tutu-light pt-1">
                Conta administrativa
              </p>
              <span className="text-sm text-tutu-muted block">
                Contas administrativas não entram no ranking
              </span>
            </>
          ) : isDisqualifiedUser ? (
            <>
              <p className="font-display font-bold text-xl text-rose-700 pt-1">
                Desclassificado
              </p>
              <span className="text-sm text-rose-700 block">
                Conta removida da disputa competitiva
              </span>
            </>
          ) : (
            <>
              <p className="font-display font-bold text-3xl sm:text-4xl text-tutu-light">
                {displayRank !== null ? `#${displayRank}` : '—'}
              </p>
              <span className="text-sm text-tutu-muted block">
                {hasGeneralHomologation
                  ? 'Ranking oficial confirmado'
                  : 'Posição atual • sujeita à conferência'}
              </span>
            </>
          )}
          <Link to="/app/ranking" className="min-h-[44px] inline-flex items-center text-sm font-semibold text-tutu-highlight hover:underline">
            Ver ranking completo →
          </Link>
        </div>

        <div className="tutu-card p-5 space-y-2">
          <div className="flex items-center justify-between text-tutu-muted text-sm font-semibold gap-1">
            <span>Missões Concluídas</span>
            <CheckCircle2 className="w-4 h-4 text-tutu-lime shrink-0" />
          </div>
          <p className="font-display font-bold text-3xl sm:text-4xl text-tutu-light">
            {completedMissionsCount}/{activeMissions.length}
          </p>
          <span className="text-sm text-tutu-muted block">Progresso no {identity.eventName}</span>
          <Link to="/app/missoes" className="min-h-[44px] inline-flex items-center text-sm font-semibold text-tutu-highlight hover:underline">
            Abrir missões →
          </Link>
        </div>
      </div>
    </div>
  );
};
