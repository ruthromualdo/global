import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Crown,
  Eye,
  History,
  Loader2,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import { formatPoints } from '../../utils/formatters';

function formatBrasiliaDateTime(ms: number | null): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(ms));
}

function formatIsoBrasilia(iso?: string | null): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return formatBrasiliaDateTime(ms);
}

interface HomologationModalTarget {
  scope: 'GERAL' | 'DIARIO';
  eventDate: string | null;
  label: string;
  participantId: string;
  participantName: string;
  points: number;
  position: number;
}

export const AdminRankingPage: React.FC = () => {
  const {
    publicRanking,
    dailyRankings = [],
    homologations = [],
    validationQueue,
    pointsTransactions,
    allParticipants,
    adjustParticipantPointsAdmin,
    homologateWinnerAdmin,
    refreshRanking,
    isRefreshingRanking,
  } = useAppStore();

  const [selectedDailyIdx, setSelectedDailyIdx] = useState(0);
  const selectedDaily = dailyRankings[selectedDailyIdx] || dailyRankings[0] || null;

  const [selectedParticipantId, setSelectedParticipantId] = useState(
    allParticipants[0]?.id || ''
  );

  // Modal de homologação oficial
  const [homologateTarget, setHomologateTarget] = useState<HomologationModalTarget | null>(null);
  const [conferenceChecked, setConferenceChecked] = useState(false);
  const [homologateError, setHomologateError] = useState<string | null>(null);
  const [isSubmittingHomologation, setIsSubmittingHomologation] = useState(false);

  const didInitialSyncRef = useRef(false);
  useEffect(() => {
    if (didInitialSyncRef.current) return;
    didInitialSyncRef.current = true;
    void refreshRanking();
  }, [refreshRanking]);

  useEffect(() => {
    if (allParticipants.length === 0) {
      if (selectedParticipantId !== '') setSelectedParticipantId('');
    } else if (!allParticipants.some((p) => p.id === selectedParticipantId)) {
      setSelectedParticipantId(allParticipants[0].id);
    }
  }, [allParticipants, selectedParticipantId]);

  const [pointsDelta, setPointsDelta] = useState(100);
  const [reason, setReason] = useState('Validação presencial de missão no estande');

  const handleManualAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParticipantId) return;
    adjustParticipantPointsAdmin(selectedParticipantId, Number(pointsDelta), reason);
  };

  // Homologações ativas e invalidadas (Geral e Diário independentes)
  const activeGeneralHomologation =
    homologations.find((h) => h.scope === 'GERAL' && h.status === 'Homologado') || null;
  const lastInvalidatedGeneral = !activeGeneralHomologation
    ? homologations.find((h) => h.scope === 'GERAL' && h.status === 'Invalidado') || null
    : null;

  const getActiveDailyHomologation = (eventDate: string) =>
    homologations.find(
      (h) => h.scope === 'DIARIO' && h.eventDate === eventDate && h.status === 'Homologado'
    ) || null;

  const getLastInvalidatedDaily = (eventDate: string) => {
    if (getActiveDailyHomologation(eventDate)) return null;
    return (
      homologations.find(
        (h) => h.scope === 'DIARIO' && h.eventDate === eventDate && h.status === 'Invalidado'
      ) || null
    );
  };

  const selectedDailyHomologation = selectedDaily
    ? getActiveDailyHomologation(selectedDaily.eventDate)
    : null;
  const selectedDailyInvalidated = selectedDaily
    ? getLastInvalidatedDaily(selectedDaily.eventDate)
    : null;

  const generalLeader = publicRanking[0] || null;
  const selectedDailyLeader = selectedDaily?.ranking[0] || null;

  const getEvidenceSummaryForParticipant = (participantId: string) => {
    const subs = validationQueue.filter((v) => v.participantId === participantId);
    return {
      total: subs.length,
      approved: subs.filter((v) => v.status === 'Aprovada').length,
      pending: subs.filter((v) => v.status === 'Pendente').length,
      rejected: subs.filter((v) => v.status === 'Rejeitada').length,
    };
  };

  const openHomologationModal = (target: HomologationModalTarget) => {
    setHomologateTarget(target);
    setConferenceChecked(false);
    setHomologateError(null);
  };

  const handleConfirmHomologation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!homologateTarget) return;
    if (!conferenceChecked) {
      setHomologateError('Confirme que a conferência das evidências foi concluída antes de homologar.');
      return;
    }

    setIsSubmittingHomologation(true);
    setHomologateError(null);
    const res = await homologateWinnerAdmin({
      scope: homologateTarget.scope,
      eventDate: homologateTarget.eventDate,
      participantId: homologateTarget.participantId,
      conferenceCompleted: conferenceChecked,
    });
    setIsSubmittingHomologation(false);

    if (res.ok) {
      setHomologateTarget(null);
      setConferenceChecked(false);
      setHomologateError(null);
    } else {
      setHomologateError(res.error || 'Não foi possível concluir a homologação.');
    }
  };

  const modalEvidenceSummary = homologateTarget
    ? getEvidenceSummaryForParticipant(homologateTarget.participantId)
    : null;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-widest text-tutu-highlight">
              Auditoria de Pontos &amp; Homologação
            </span>
            {activeGeneralHomologation ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tutu-lime text-white text-xs font-bold uppercase">
                <Crown className="w-3.5 h-3.5 shrink-0" />
                <span>Vencedor Geral Homologado</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D] text-xs font-bold">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Ranking Provisório — Sujeito à Conferência Final</span>
              </span>
            )}
          </div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl lg:text-4xl text-tutu-light leading-tight">
            Ranking Administrativo &amp; Homologação
          </h1>
          <p className="body-fluid text-tutu-muted max-w-3xl">
            Confira as evidências do 1º colocado provisório (ou dos próximos colocados em caso de estorno/desclassificação) e homologue oficialmente o vencedor geral e os vencedores diários de forma independente.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshRanking()}
          disabled={isRefreshingRanking}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-[#F5F3FF] border border-[#D2CEFA] text-sm text-tutu-light font-semibold inline-flex items-center gap-2 shrink-0 self-start sm:self-auto disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 text-tutu-highlight ${isRefreshingRanking ? 'animate-spin' : ''}`} />
          <span>{isRefreshingRanking ? 'Atualizando...' : 'Atualizar'}</span>
        </button>
      </div>

      {/* Painel de Homologação do Ranking Geral */}
      <div className="tutu-card p-5 sm:p-6 space-y-4 border-2 border-[#C7C2FA] bg-[#FAF9FF]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <span className="text-xs font-bold uppercase tracking-widest text-tutu-highlight flex items-center gap-1.5">
              <Award className="w-4 h-4 shrink-0" />
              <span>Homologação do Ranking Geral Acumulado</span>
            </span>
            {activeGeneralHomologation ? (
              <>
                <h2 className="font-display font-bold text-xl sm:text-2xl text-tutu-light break-words leading-snug">
                  VENCEDOR HOMOLOGADO: {activeGeneralHomologation.participantName} (
                  <span className="text-tutu-highlight">
                    {formatPoints(activeGeneralHomologation.points)}
                  </span>
                  )
                </h2>
                <p className="text-sm text-tutu-muted leading-relaxed">
                  Homologado por <strong className="text-tutu-light">{activeGeneralHomologation.homologatedBy}</strong> em{' '}
                  <strong className="text-tutu-light">{formatBrasiliaDateTime(activeGeneralHomologation.homologatedAtMs)}</strong> •
                  Evidências conferidas: {activeGeneralHomologation.evidenceSummary.approved}/
                  {activeGeneralHomologation.evidenceSummary.total} aprovadas.
                </p>
              </>
            ) : generalLeader ? (
              <>
                <h2 className="font-display font-bold text-xl sm:text-2xl text-tutu-light break-words leading-snug">
                  1º Colocado Provisório: {generalLeader.displayName} (
                  <span className="text-tutu-highlight">{formatPoints(generalLeader.points)}</span>)
                </h2>
                <p className="text-sm text-tutu-muted leading-relaxed">
                  {(() => {
                    const sum = getEvidenceSummaryForParticipant(generalLeader.participantId);
                    return `Evidências do 1º colocado: ${sum.approved} aprovada(s), ${sum.pending} pendente(s), ${sum.rejected} rejeitada(s). Confira antes de homologar.`;
                  })()}
                </p>
              </>
            ) : (
              <p className="text-sm text-tutu-muted italic">
                Nenhum participante elegível no Ranking Geral até o momento.
              </p>
            )}
          </div>

          {generalLeader && (
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
              <Link
                to={`/admin/validacao?participant=${generalLeader.participantId}`}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-white hover:bg-[#F5F3FF] border border-[#C7C2FA] text-tutu-highlight text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Eye className="w-4 h-4 shrink-0" />
                <span>Conferir Evidências</span>
              </Link>

              <button
                type="button"
                onClick={() =>
                  openHomologationModal({
                    scope: 'GERAL',
                    eventDate: null,
                    label: 'Ranking Geral Acumulado',
                    participantId: generalLeader.participantId,
                    participantName: generalLeader.displayName,
                    points: generalLeader.points,
                    position: generalLeader.position,
                  })
                }
                className="min-h-[48px] px-5 py-2.5 rounded-xl btn-tutu-lime text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>HOMOLOGAR VENCEDOR</span>
              </button>
            </div>
          )}
        </div>

        {lastInvalidatedGeneral && (
          <div className="alert-warning text-sm flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <strong className="block">
                Homologação anterior invalidada — nova conferência necessária
              </strong>
              <p className="leading-relaxed">
                A homologação de <strong>{lastInvalidatedGeneral.participantName}</strong> (
                {formatPoints(lastInvalidatedGeneral.points)}, feita em{' '}
                {formatBrasiliaDateTime(lastInvalidatedGeneral.homologatedAtMs)}) foi invalidada em{' '}
                {formatIsoBrasilia(lastInvalidatedGeneral.invalidatedAt)}.
                {lastInvalidatedGeneral.invalidatedReason
                  ? ` Motivo: ${lastInvalidatedGeneral.invalidatedReason}.`
                  : ''}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Premiação Diária Provisória e Homologação Diária Independente */}
      {dailyRankings.length > 0 && selectedDaily && (
        <div className="tutu-card p-5 sm:p-6 space-y-5 border border-[#D2CEFA]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-xs font-bold uppercase tracking-widest text-tutu-highlight flex items-center gap-1.5">
                <Calendar className="w-4 h-4 shrink-0" />
                <span>Premiação Diária • Homologação Independente por Dia</span>
              </span>
              <h2 className="font-display font-bold text-xl text-tutu-light">
                Classificação Diária Provisória &amp; Conferência
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {dailyRankings.map((day, idx) => (
                <button
                  key={day.eventDate}
                  type="button"
                  onClick={() => setSelectedDailyIdx(idx)}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
                    idx === selectedDailyIdx
                      ? 'bg-tutu-lime text-white shadow-sm'
                      : 'bg-[#FAF9FF] text-tutu-light border border-[#D2CEFA] hover:border-tutu-highlight'
                  }`}
                >
                  {day.dayLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
            {dailyRankings.map((day) => {
              const dayHom = getActiveDailyHomologation(day.eventDate);
              return (
                <div
                  key={day.eventDate}
                  className="p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-tutu-light">{day.dayLabel}</span>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        dayHom
                          ? 'bg-tutu-lime text-white'
                          : day.status === 'Encerrado'
                          ? 'bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D]'
                          : 'bg-[#EDE9FF] text-tutu-highlight'
                      }`}
                    >
                      {dayHom ? (
                        <Crown className="w-3.5 h-3.5" />
                      ) : day.status === 'Encerrado' ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      {dayHom ? 'Homologado' : day.status === 'Encerrado' ? 'Em conferência' : 'Provisório'}
                    </span>
                  </div>
                  <p className="text-xs text-tutu-muted">
                    Fechamento: {day.scheduledCloseLabel}
                  </p>
                  <div className="pt-2 border-t border-[#E4E6F5]">
                    {dayHom ? (
                      <p className="font-bold text-tutu-highlight flex items-start gap-1.5">
                        <Crown className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="break-words">
                          Homologado: {dayHom.participantName} • {formatPoints(dayHom.points)}
                        </span>
                      </p>
                    ) : day.ranking[0] ? (
                      <p className="text-[#92400E] font-semibold break-words">
                        1º Provisório: {day.ranking[0].displayName} •{' '}
                        {formatPoints(day.ranking[0].dailyPoints)}
                      </p>
                    ) : (
                      <p className="text-tutu-muted italic">Sem pontuação registrada no dia</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Barra de homologação do dia selecionado */}
          <div className="p-4 rounded-xl bg-[#FAF9FF] border border-[#D2CEFA] flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-sm">
            <div className="space-y-1 min-w-0">
              {selectedDailyHomologation ? (
                <>
                  <span className="text-xs font-bold uppercase text-tutu-highlight block">
                    VENCEDOR HOMOLOGADO — {selectedDaily.dayLabel}
                  </span>
                  <p className="text-base font-bold text-tutu-light break-words">
                    {selectedDailyHomologation.participantName} •{' '}
                    <span className="text-tutu-highlight">
                      {formatPoints(selectedDailyHomologation.points)}
                    </span>
                  </p>
                  <p className="text-xs text-tutu-muted">
                    Responsável: <strong className="text-tutu-light">{selectedDailyHomologation.homologatedBy}</strong> em{' '}
                    {formatBrasiliaDateTime(selectedDailyHomologation.homologatedAtMs)}
                  </p>
                </>
              ) : (
                <>
                  <span className="text-xs font-bold uppercase text-[#92400E] block">
                    RANKING DIÁRIO PROVISÓRIO — SUJEITO À CONFERÊNCIA FINAL ({selectedDaily.dayLabel})
                  </span>
                  {selectedDailyLeader ? (
                    <p className="text-tutu-light leading-relaxed break-words">
                      1º Colocado Provisório: <strong>{selectedDailyLeader.displayName}</strong> (
                      <strong className="text-tutu-highlight">{formatPoints(selectedDailyLeader.dailyPoints)}</strong>). Confira as evidências antes de homologar.
                    </p>
                  ) : (
                    <p className="text-tutu-muted italic">
                      Nenhum participante pontuou neste dia até o momento.
                    </p>
                  )}
                </>
              )}
            </div>

            {selectedDailyLeader && (
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
                <Link
                  to={`/admin/validacao?participant=${selectedDailyLeader.participantId}`}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-[#F5F3FF] border border-[#C7C2FA] text-tutu-highlight text-sm font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <Eye className="w-4 h-4 shrink-0" />
                  <span>Conferir Evidências</span>
                </Link>
                <button
                  type="button"
                  onClick={() =>
                    openHomologationModal({
                      scope: 'DIARIO',
                      eventDate: selectedDaily.eventDate,
                      label: `Ranking Diário (${selectedDaily.dayLabel})`,
                      participantId: selectedDailyLeader.participantId,
                      participantName: selectedDailyLeader.displayName,
                      points: selectedDailyLeader.dailyPoints,
                      position: selectedDailyLeader.position,
                    })
                  }
                  className="min-h-[44px] px-4 py-2 rounded-xl btn-tutu-lime text-sm font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>HOMOLOGAR VENCEDOR DO DIA</span>
                </button>
              </div>
            )}
          </div>

          {selectedDailyInvalidated && (
            <div className="alert-warning text-sm flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                Homologação diária anterior de{' '}
                <strong>{selectedDailyInvalidated.participantName}</strong> invalidada em{' '}
                {formatIsoBrasilia(selectedDailyInvalidated.invalidatedAt)}
                {selectedDailyInvalidated.invalidatedReason
                  ? ` (${selectedDailyInvalidated.invalidatedReason})`
                  : ''}
                . Realize nova conferência antes de homologar novamente.
              </span>
            </div>
          )}

          {/* Lista do dia selecionado */}
          <div className="space-y-2.5">
            {selectedDaily.ranking.length === 0 ? (
              <p className="text-sm text-tutu-muted italic">
                Nenhum participante pontuou neste dia até o momento.
              </p>
            ) : (
              <div className="space-y-2.5">
                {selectedDaily.ranking.map((row) => (
                  <div
                    key={row.participantId}
                    className="p-3.5 sm:p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-xl font-display font-bold text-xs flex items-center justify-center shrink-0 ${
                          row.position === 1
                            ? 'bg-tutu-lime text-white'
                            : row.position === 2
                            ? 'bg-tutu-blue text-white'
                            : row.position === 3
                            ? 'bg-[#EDE9FF] text-tutu-highlight border border-[#D2CEFA]'
                            : 'bg-white text-tutu-light border border-[#E4E6F5]'
                        }`}
                      >
                        #{row.position}
                      </span>
                      <div className="min-w-0">
                        <p className="text-base font-bold text-tutu-light break-words leading-snug">
                          {row.displayName}
                        </p>
                        <p className="text-xs text-tutu-muted mt-0.5">
                          Última conclusão: {formatBrasiliaDateTime(row.lastMissionCompletedAtMs)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#E4E6F5]">
                      <Link
                        to={`/admin/validacao?participant=${row.participantId}`}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-[#C7C2FA] text-tutu-highlight hover:bg-[#F5F3FF] text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-4 h-4" />
                        <span>Evidências</span>
                      </Link>
                      <span className="font-display font-bold text-base text-tutu-highlight">
                        {formatPoints(row.dailyPoints)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        {/* Ranking Geral Provisório */}
        <div className="lg:col-span-7 space-y-5">
          <div className="tutu-card p-5 sm:p-6 space-y-4 border border-[#E4E6F5]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display font-bold text-lg sm:text-xl text-tutu-light flex items-center gap-2">
                <Trophy className="w-5 h-5 text-tutu-highlight shrink-0" />
                <span>Classificação Geral {activeGeneralHomologation ? '(Homologada)' : '(Provisória)'}</span>
              </h2>
              <span className="px-3 py-1 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] text-xs font-semibold text-tutu-muted font-mono">
                {publicRanking.length} elegível(is)
              </span>
            </div>

            {publicRanking.length === 0 ? (
              <p className="text-sm text-tutu-muted italic py-2">
                Nenhum participante elegível no ranking no momento.
              </p>
            ) : (
              <div className="space-y-3">
                {publicRanking.map((row) => (
                  <div
                    key={row.participantId}
                    className="p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <span
                        className={`w-10 h-10 rounded-xl font-display font-bold text-sm flex items-center justify-center shrink-0 ${
                          row.position === 1
                            ? 'bg-tutu-lime text-white shadow-sm'
                            : row.position === 2
                            ? 'bg-tutu-blue text-white'
                            : row.position === 3
                            ? 'bg-[#EDE9FF] text-tutu-highlight border border-[#D2CEFA]'
                            : 'bg-white text-tutu-light border border-[#E4E6F5]'
                        }`}
                      >
                        #{row.position}
                      </span>
                      <div className="min-w-0">
                        <p className="text-base font-bold text-tutu-light break-words leading-snug">
                          {row.displayName}
                        </p>
                        <p className="text-sm text-tutu-muted mt-0.5">
                          {row.completedMissionsCount} missões concluídas
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#E4E6F5]">
                      <Link
                        to={`/admin/validacao?participant=${row.participantId}`}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-[#C7C2FA] text-tutu-highlight hover:bg-[#F5F3FF] text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-4 h-4" />
                        <span>Conferir Evidências</span>
                      </Link>
                      <span className="font-display font-bold text-base sm:text-lg text-tutu-highlight flex items-center gap-1">
                        <Zap className="w-4 h-4 shrink-0 fill-tutu-highlight" />
                        {formatPoints(row.points)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Histórico Auditável de Homologações */}
          <div className="tutu-card p-5 sm:p-6 space-y-4 border border-[#E4E6F5]">
            <h2 className="font-display font-bold text-lg text-tutu-light flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-tutu-highlight shrink-0" />
              <span>Histórico Auditável de Homologações</span>
            </h2>
            {homologations.length === 0 ? (
              <p className="text-sm text-tutu-muted italic">
                Nenhuma homologação registrada até o momento.
              </p>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1 text-sm">
                {homologations.map((h) => (
                  <div
                    key={h.id}
                    className="p-3.5 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-tutu-light break-words">
                        {h.scope === 'GERAL' ? 'Ranking Geral' : `Diário (${h.eventDate})`} —{' '}
                        {h.participantName} ({formatPoints(h.points)})
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold shrink-0 ${
                          h.status === 'Homologado'
                            ? 'bg-tutu-lime text-white'
                            : 'bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D]'
                        }`}
                      >
                        {h.status}
                      </span>
                    </div>
                    <p className="text-xs text-tutu-muted leading-relaxed">
                      Homologado por <strong className="text-tutu-light">{h.homologatedBy}</strong> em{' '}
                      {formatBrasiliaDateTime(h.homologatedAtMs)} • Evidências:{' '}
                      {h.evidenceSummary.approved}/{h.evidenceSummary.total} aprovadas
                    </p>
                    {h.status === 'Invalidado' && (
                      <p className="text-xs font-medium text-[#92400E]">
                        Invalidada em {formatIsoBrasilia(h.invalidatedAt)}
                        {h.invalidatedReason ? ` — ${h.invalidatedReason}` : ''}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Manual Adjustment Form & Audit Log */}
        <div className="lg:col-span-5 space-y-5 sm:space-y-6">
          <form onSubmit={handleManualAdjustment} className="tutu-card p-5 sm:p-6 space-y-4 border border-[#E4E6F5]">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-tutu-highlight">
              <PlusCircle className="w-4 h-4 shrink-0" />
              <span>Registrar Lançamento no Histórico</span>
            </div>

            <div>
              <label
                htmlFor="admin-adjust-participant"
                className="block text-sm font-semibold text-tutu-light mb-1.5"
              >
                Participante
              </label>
              <select
                id="admin-adjust-participant"
                value={selectedParticipantId}
                onChange={(e) => setSelectedParticipantId(e.target.value)}
                className="input-tutu text-sm min-h-[44px]"
              >
                {allParticipants.length === 0 ? (
                  <option value="">Nenhum participante cadastrado</option>
                ) : (
                  allParticipants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatPoints(p.points)}){p.status === 'Desclassificado' ? ' [Desclassificado]' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="admin-adjust-points"
                  className="block text-sm font-semibold text-tutu-light mb-1.5"
                >
                  Pontos (+/-)
                </label>
                <input
                  id="admin-adjust-points"
                  type="number"
                  step={10}
                  required
                  value={pointsDelta}
                  onChange={(e) => setPointsDelta(Number(e.target.value))}
                  className="input-tutu text-base min-h-[44px]"
                />
              </div>
              <div>
                <label
                  htmlFor="admin-adjust-reason"
                  className="block text-sm font-semibold text-tutu-light mb-1.5"
                >
                  Justificativa
                </label>
                <input
                  id="admin-adjust-reason"
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="input-tutu text-base min-h-[44px]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!selectedParticipantId}
              className="min-h-[48px] w-full py-3 rounded-xl btn-tutu-lime text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Registrar Transação
            </button>
          </form>

          {/* Points Transactions History (com sinal correto para estornos e créditos) */}
          <div className="tutu-card p-5 sm:p-6 space-y-4 border border-[#E4E6F5]">
            <h2 className="font-display font-bold text-lg text-tutu-light flex items-center gap-2">
              <History className="w-5 h-5 text-tutu-highlight shrink-0" />
              <span>Histórico Financeiro de Pontos</span>
            </h2>

            {pointsTransactions.length === 0 ? (
              <p className="text-sm text-tutu-muted italic">
                Nenhuma transação de pontuação registrada até o momento.
              </p>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                {pointsTransactions.map((tx) => {
                  const isNegative = tx.pointsDelta < 0;
                  const formattedDelta = isNegative
                    ? `${tx.pointsDelta} pts`
                    : `+${tx.pointsDelta} pts`;

                  return (
                    <div
                      key={tx.id}
                      className="p-3.5 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] text-sm space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-tutu-light break-words">
                          {tx.participantName}
                        </span>
                        <span
                          className={`font-bold shrink-0 ${
                            isNegative ? 'text-[#B91C1C]' : 'text-tutu-highlight'
                          }`}
                        >
                          {formattedDelta}
                        </span>
                      </div>
                      <p className="text-xs text-tutu-light/85 break-words">
                        [{tx.sourceType}] {tx.sourceTitle}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-tutu-muted">
                        <span>
                          Saldo: {tx.previousBalance} → {tx.newBalance} pts
                        </span>
                        <span>{tx.createdAt}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal de Confirmação de Homologação Oficial */}
      {homologateTarget && modalEvidenceSummary && (
        <div className="fixed inset-0 z-50 bg-[#1E1B3A]/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleConfirmHomologation(e)}
            className="tutu-card max-w-lg w-full p-5 sm:p-6 space-y-4 border-2 border-[#C7C2FA]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-tutu-highlight block">
                  Confirmação de Homologação Oficial
                </span>
                <h3 className="font-display font-bold text-lg text-tutu-light break-words">
                  {homologateTarget.label}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSubmittingHomologation}
                onClick={() => setHomologateTarget(null)}
                className="min-w-[44px] min-h-[44px] p-2 rounded-xl bg-[#F2F0FF] text-tutu-light hover:text-tutu-highlight flex items-center justify-center shrink-0 disabled:opacity-40"
                aria-label="Fechar modal de homologação"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-tutu-muted">Participante:</span>
                <strong className="text-tutu-light text-right break-words">{homologateTarget.participantName}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-tutu-muted">Posição no ranking:</span>
                <strong className="text-tutu-highlight">#{homologateTarget.position}º Lugar</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-tutu-muted">Pontuação final:</span>
                <strong className="text-tutu-highlight">{formatPoints(homologateTarget.points)}</strong>
              </div>
              <div className="pt-2.5 border-t border-[#E4E6F5] flex flex-wrap gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-[#ECFDF5] text-[#065F46] border border-[#6EE7B7] font-semibold">
                  {modalEvidenceSummary.approved} aprovada(s)
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D] font-semibold">
                  {modalEvidenceSummary.pending} pendente(s)
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-[#FEF2F2] text-[#B91C1C] border border-[#FCA5A5] font-semibold">
                  {modalEvidenceSummary.rejected} rejeitada(s)
                </span>
              </div>
            </div>

            {modalEvidenceSummary.pending > 0 && (
              <div className="alert-warning text-sm flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Atenção: existem {modalEvidenceSummary.pending} evidência(s) ainda pendente(s) de conferência para este participante. Recomendamos conferi-las antes de homologar.
                </span>
              </div>
            )}

            <label className="flex items-start gap-3 text-sm text-tutu-light cursor-pointer p-3.5 rounded-xl bg-[#FAF9FF] border border-[#D2CEFA]">
              <input
                type="checkbox"
                checked={conferenceChecked}
                onChange={(e) => setConferenceChecked(e.target.checked)}
                className="mt-1 w-5 h-5 accent-[#5B5CE6] shrink-0"
              />
              <span className="leading-relaxed">
                Declaro que a conferência das evidências foi concluída e confirmo a homologação oficial deste vencedor (registrada com meu usuário e data/hora).
              </span>
            </label>

            {homologateError && (
              <div className="alert-danger text-sm flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{homologateError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isSubmittingHomologation}
                onClick={() => setHomologateTarget(null)}
                className="min-h-[48px] px-5 py-2.5 rounded-xl btn-tutu-outline text-sm font-semibold disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmittingHomologation || !conferenceChecked}
                className="min-h-[48px] px-5 py-2.5 rounded-xl btn-tutu-lime text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSubmittingHomologation ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>Confirmar Homologação</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
