import React, { useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  Medal,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trophy,
  User,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../hooks/useAppStore';
import { resolveEventIdentity } from '../utils/eventBranding';
import { formatPoints } from '../utils/formatters';
import { GlobalPointsIndicator } from '../components/GlobalPointsIndicator';

function formatBrasiliaTime(ms: number | null): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(ms));
}

export const RankingPage: React.FC = () => {
  const {
    publicRanking,
    dailyRankings = [],
    homologations = [],
    participant,
    missions,
    startups,
    eventSettings,
    refreshRanking,
    isRefreshingRanking,
  } = useAppStore();
  const identity = resolveEventIdentity(eventSettings, startups);

  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const selectedDaily = dailyRankings[selectedDayIdx] || dailyRankings[0] || null;

  const activeGeneralHomologation =
    homologations.find((h) => h.scope === 'GERAL' && h.status === 'Homologado') || null;
  const getActiveDailyHomologation = (eventDate: string) =>
    homologations.find(
      (h) => h.scope === 'DIARIO' && h.eventDate === eventDate && h.status === 'Homologado'
    ) || null;
  const selectedDailyHomologation = selectedDaily
    ? getActiveDailyHomologation(selectedDaily.eventDate)
    : null;
  const isDisqualifiedUser = participant.status === 'Desclassificado';

  const officialMissions = (missions || []).filter(
    (m) => m.sequenceOrder !== null && m.sequenceOrder !== undefined && m.active !== false
  );
  const totalOfficialMissions = officialMissions.length;

  const topThree = publicRanking.slice(0, 3);
  const isParticipantUser =
    Boolean(participant.id) && String(participant.role || '').toUpperCase() !== 'ADMIN';
  const currentUserEntry = isParticipantUser
    ? publicRanking.find((r) => r.isCurrentUser || r.participantId === participant.id)
    : undefined;
  const currentRank = currentUserEntry ? currentUserEntry.position : null;
  const isUserInTopThree = currentRank !== null && currentRank <= 3;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-widest text-tutu-highlight">
              Classificação em Tempo Real
            </span>
            {activeGeneralHomologation ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-tutu-lime text-white text-xs font-bold uppercase tracking-wider">
                <Crown className="w-3.5 h-3.5 shrink-0" />
                <span>Vencedor Homologado</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFBEB] text-[#92400E] text-xs font-bold border border-[#FCD34D]">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Ranking Provisório — Sujeito à Conferência Final</span>
              </span>
            )}
          </div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl lg:text-4xl text-tutu-light leading-tight">
            Ranking Geral de Participantes
          </h1>
          <p className="body-fluid text-tutu-muted max-w-3xl">
            {activeGeneralHomologation
              ? `Resultado oficial homologado após conferência administrativa das evidências.`
              : `Acompanhe a pontuação acumulada em tempo real. Esta classificação é provisória e está sujeita à conferência final das evidências pela organização antes da homologação do vencedor.`}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void refreshRanking()}
            disabled={isRefreshingRanking}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-[#F5F3FF] border border-[#D2CEFA] text-sm text-tutu-light font-semibold flex items-center gap-2 transition-all disabled:opacity-50"
            title="Sincronizar classificação mais recente do servidor"
          >
            <RefreshCw
              className={`w-4 h-4 text-tutu-highlight ${
                isRefreshingRanking ? 'animate-spin' : ''
              }`}
            />
            <span>{isRefreshingRanking ? 'Atualizando...' : 'Atualizar Ranking'}</span>
          </button>

          <div className="hidden sm:flex min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] text-xs font-semibold text-tutu-muted items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-tutu-highlight shrink-0" />
            <span>Público Protegido</span>
          </div>
        </div>
      </div>

      {/* Banner de Homologação do Vencedor Geral (exibido SOMENTE quando homologado) */}
      {activeGeneralHomologation && (
        <div className="tutu-card p-5 border-2 border-tutu-lime bg-[#F5F3FF] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-tutu-lime text-white flex items-center justify-center shrink-0 shadow-md">
              <Crown className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-bold uppercase tracking-widest text-tutu-highlight block">
                Vencedor Homologado — Ranking Geral
              </span>
              <p className="font-display font-bold text-xl sm:text-2xl text-tutu-light break-words">
                {activeGeneralHomologation.participantName} •{' '}
                <span className="text-tutu-highlight">
                  {formatPoints(activeGeneralHomologation.points)}
                </span>
              </p>
            </div>
          </div>
          <span className="text-xs text-tutu-muted font-mono shrink-0">
            Conferido e homologado em{' '}
            {new Intl.DateTimeFormat('pt-BR', {
              timeZone: 'America/Sao_Paulo',
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }).format(new Date(activeGeneralHomologation.homologatedAtMs))}
          </span>
        </div>
      )}

      {/* Indicador Global de Pontuação & Destaque do Participante Logado (somente para PARTICIPANT) */}
      {isParticipantUser && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch">
          {/* Card Destaque: Sua Situação no Ranking */}
          <div className="lg:col-span-5 tutu-card p-5 sm:p-6 flex flex-col justify-between space-y-4 border-2 border-[#C7C2FA] bg-[#FAF9FF] shadow-md">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tutu-lime text-white text-xs font-bold uppercase tracking-wider">
                  <User className="w-3.5 h-3.5 shrink-0" />
                  <span>Sua Classificação</span>
                </span>
                <span className="text-sm text-tutu-muted font-mono font-semibold">
                  {totalOfficialMissions > 0
                    ? `${participant.completedMissionsCount}/${totalOfficialMissions} missões`
                    : `${participant.completedMissionsCount} missões`}
                </span>
              </div>

              <div className="flex items-center gap-3.5 pt-1">
                <div className="w-14 h-14 rounded-2xl bg-tutu-blue text-white font-display font-bold text-xl flex items-center justify-center border-2 border-[#D2CEFA] shrink-0 shadow-sm">
                  {participant.avatar || 'VC'}
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-medium text-tutu-muted block">Participante Conectado</span>
                  <h2 className="font-display font-bold text-lg sm:text-xl text-tutu-light break-words">
                    {participant.name}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5">
                    {isDisqualifiedUser ? (
                      <span className="font-display font-bold text-lg sm:text-xl text-[#B91C1C]">
                        Conta Desclassificada
                      </span>
                    ) : (
                      <span className="font-display font-bold text-xl sm:text-2xl text-tutu-highlight">
                        {currentRank !== null ? `#${currentRank}º Lugar` : 'Sem posição ainda'}
                      </span>
                    )}
                    <span className="text-sm text-tutu-muted">•</span>
                    <span className="text-sm font-bold text-tutu-light">
                      {formatPoints(participant.points)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-sm text-tutu-muted leading-relaxed pt-1">
                {isDisqualifiedUser ? (
                  <div className="alert-danger flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Sua conta foi desclassificada pela organização e não participa mais da classificação competitiva.
                      {participant.disqualificationReason
                        ? ` Motivo: ${participant.disqualificationReason}`
                        : ''}
                    </span>
                  </div>
                ) : isUserInTopThree ? (
                  <span className="text-tutu-highlight font-semibold flex items-start gap-1.5">
                    <Crown className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Você está atualmente no Top 3 provisório do {identity.eventName} (sujeito à conferência final).
                    </span>
                  </span>
                ) : (
                  <span>
                    Continue avançando nas missões para acumular pontos e subir na classificação!
                  </span>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-[#E4E6F5] space-y-2">
              <div className="flex justify-between text-sm text-tutu-muted">
                <span>Meta: Teto de 1.000 pontos</span>
                <strong className="text-tutu-highlight font-mono">
                  {Math.round((participant.points / 1000) * 100)}%
                </strong>
              </div>
              <div className="w-full h-3 bg-[#EDE9FF] rounded-full overflow-hidden border border-[#D2CEFA] p-0.5">
                <div
                  className="h-full bg-gradient-to-r from-tutu-blue to-tutu-lime rounded-full transition-all duration-700 ease-out"
                  style={{ width: `${Math.min(100, Math.round((participant.points / 1000) * 100))}%` }}
                />
              </div>
            </div>
          </div>

          {/* Indicador Global Completo */}
          <div className="lg:col-span-7 flex flex-col justify-center">
            <GlobalPointsIndicator variant="card" showMilestones={true} />
          </div>
        </div>
      )}

      {/* RANKING E PREMIAÇÃO DIÁRIA (SEPARADO DO RANKING GERAL ACUMULADO) */}
      {dailyRankings.length > 0 && selectedDaily && (
        <div className="tutu-card p-5 sm:p-6 border border-[#D2CEFA] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-xs font-bold uppercase tracking-widest text-tutu-highlight flex items-center gap-1.5">
                <Calendar className="w-4 h-4 shrink-0" />
                <span>Premiação Diária • Independente do Ranking Geral</span>
              </span>
              <h2 className="font-display font-bold text-xl sm:text-2xl text-tutu-light">
                Ranking do Dia (Encerramento às 16h30 — Brasília)
              </h2>
              <p className="text-sm text-tutu-muted">
                Considera exclusivamente os pontos conquistados em cada dia. O Ranking Geral acumulado continua abaixo.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {dailyRankings.map((day, idx) => (
                <button
                  key={day.eventDate}
                  type="button"
                  onClick={() => setSelectedDayIdx(idx)}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
                    idx === selectedDayIdx
                      ? 'bg-tutu-lime text-white shadow-sm'
                      : 'bg-[#FAF9FF] text-tutu-light border border-[#D2CEFA] hover:border-tutu-highlight'
                  }`}
                >
                  Dia {idx + 1} ({day.eventDate.slice(8, 10)}/{day.eventDate.slice(5, 7)})
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] text-sm">
            <div className="flex flex-wrap items-center gap-2">
              {selectedDailyHomologation ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-tutu-lime text-white text-xs font-bold uppercase">
                  <Crown className="w-3.5 h-3.5" />
                  <span>Vencedor Homologado</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D] text-xs font-bold">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Ranking Provisório — Sujeito à Conferência Final</span>
                </span>
              )}
              {selectedDaily.status === 'Encerrado' ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EDE9FF] text-tutu-highlight text-xs font-bold">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Horário Encerrado (16h30)</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F2F0FF] text-tutu-light text-xs font-semibold">
                  <Clock className="w-3.5 h-3.5 text-tutu-highlight" />
                  <span>Aberto • Fecha às 16h30</span>
                </span>
              )}
              <span className="text-tutu-muted font-medium">{selectedDaily.dayLabel}</span>
            </div>
            <span className="text-tutu-muted">
              Fechamento previsto: <strong className="text-tutu-light">{selectedDaily.scheduledCloseLabel}</strong>
            </span>
          </div>

          {selectedDailyHomologation ? (
            <div className="p-4 rounded-xl bg-[#F5F3FF] border-2 border-tutu-lime flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-tutu-lime text-white font-display font-bold flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs uppercase tracking-wider font-bold text-tutu-highlight block">
                    Vencedor Homologado do Dia
                  </span>
                  <p className="font-display font-bold text-lg text-tutu-light break-words">
                    {selectedDailyHomologation.participantName} •{' '}
                    <span className="text-tutu-highlight">
                      {formatPoints(selectedDailyHomologation.points)} no dia
                    </span>
                  </p>
                </div>
              </div>
              <span className="text-xs text-tutu-muted font-mono shrink-0">
                Homologado após conferência final
              </span>
            </div>
          ) : selectedDaily.status === 'Encerrado' ? (
            <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FCD34D] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D] font-display font-bold flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs uppercase tracking-wider font-bold text-[#92400E] block">
                    1º Colocado Provisório do Dia • Aguardando Conferência Final
                  </span>
                  {selectedDaily.winner ? (
                    <p className="font-display font-bold text-lg text-tutu-light break-words">
                      {selectedDaily.winner.displayName} •{' '}
                      <span className="text-tutu-highlight">
                        {formatPoints(selectedDaily.winner.dailyPoints)} no dia
                      </span>
                    </p>
                  ) : (
                    <p className="text-sm text-tutu-muted">
                      Nenhum participante registrou pontos até às 16h30 neste dia.
                    </p>
                  )}
                </div>
              </div>
              {selectedDaily.winner?.lastMissionCompletedAtMs && (
                <span className="text-xs text-tutu-muted font-mono shrink-0">
                  Última conclusão: {formatBrasiliaTime(selectedDaily.winner.lastMissionCompletedAtMs)}
                </span>
              )}
            </div>
          ) : null}

          {selectedDaily.ranking.length === 0 ? (
            <p className="text-sm text-tutu-muted italic py-2">
              Nenhum participante pontuou em {selectedDaily.dayLabel} até o momento.
            </p>
          ) : (
            <div className="space-y-2.5">
              {selectedDaily.ranking.slice(0, 10).map((row) => (
                <div
                  key={row.participantId}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                    row.isCurrentUser
                      ? 'bg-[#F5F3FF] border-[#8B7FF0]'
                      : 'bg-[#FAF9FF] border-[#E4E6F5]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-[#EDE9FF] text-tutu-highlight font-display font-bold text-xs flex items-center justify-center shrink-0">
                      #{row.position}
                    </span>
                    <div className="min-w-0">
                      <span className="text-sm sm:text-base font-semibold text-tutu-light break-words block">
                        {row.displayName}
                      </span>
                      {row.isCurrentUser && (
                        <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full bg-tutu-lime text-white text-xs font-bold">
                          Você
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {row.lastMissionCompletedAtMs && (
                      <span className="hidden sm:inline text-xs text-tutu-muted font-mono">
                        {formatBrasiliaTime(row.lastMissionCompletedAtMs)}
                      </span>
                    )}
                    <span className="font-display font-bold text-base text-tutu-highlight">
                      {formatPoints(row.dailyPoints)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Histórico de Premiações dos 3 Dias */}
          <div className="pt-4 border-t border-[#E4E6F5]">
            <span className="text-xs uppercase tracking-wider font-bold text-tutu-muted block mb-3">
              Histórico de Premiações dos 3 Dias
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              {dailyRankings.map((day) => {
                const dayHom = getActiveDailyHomologation(day.eventDate);
                return (
                <div
                  key={day.eventDate}
                  className="p-3.5 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-tutu-light">{day.dayLabel}</span>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        dayHom
                          ? 'bg-tutu-lime text-white'
                          : day.status === 'Encerrado'
                          ? 'bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D]'
                          : 'bg-[#EDE9FF] text-tutu-highlight'
                      }`}
                    >
                      {dayHom ? 'Homologado' : day.status === 'Encerrado' ? 'Em conferência' : day.status}
                    </span>
                  </div>
                  {dayHom ? (
                    <p className="text-tutu-highlight font-semibold break-words">
                      🏆 Vencedor Homologado: {dayHom.participantName} ({formatPoints(dayHom.points)})
                    </p>
                  ) : day.status === 'Encerrado' ? (
                    day.winner ? (
                      <p className="text-[#92400E] font-semibold break-words">
                        1º Provisório: {day.winner.displayName} ({formatPoints(day.winner.dailyPoints)})
                      </p>
                    ) : (
                      <p className="text-tutu-muted italic">Sem pontuação registrada</p>
                    )
                  ) : (
                    <p className="text-tutu-muted">Provisório • em andamento até 16h30</p>
                  )}
                </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TOP 3 PODIUM CARDS (RANKING GERAL ACUMULADO) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-bold text-lg sm:text-xl text-tutu-light flex items-center gap-2">
            <Trophy className="w-5 h-5 text-tutu-highlight shrink-0" />
            <span>Pódio Oficial — Líderes do Desafio</span>
          </h2>
          <span className="text-sm font-medium text-tutu-muted">Top 3 Participantes</span>
        </div>

        {topThree.length === 0 ? (
          <div className="tutu-card p-8 text-center space-y-3 border border-[#E4E6F5]">
            <Trophy className="w-10 h-10 text-tutu-muted/60 mx-auto" />
            <h3 className="font-display font-bold text-lg text-tutu-light">
              Nenhum participante no pódio ainda
            </h3>
            <p className="body-fluid text-tutu-muted max-w-md mx-auto">
              Conclua as missões do evento para acumular pontos e garantir seu lugar no Top 3!
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 items-stretch">
            {topThree.map((entry) => {
              const isFirst = entry.position === 1;
              const isSecond = entry.position === 2;

              return (
                <div
                  key={entry.participantId}
                  className={`tutu-card p-5 sm:p-6 flex flex-col justify-between space-y-5 relative transition-all ${
                    isFirst
                      ? 'border-2 border-tutu-lime bg-[#FAF9FF] shadow-lg'
                      : isSecond
                      ? 'border-2 border-[#C7C2FA] bg-white'
                      : 'border border-[#D2CEFA] bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                        isFirst
                          ? 'bg-tutu-lime text-white shadow-sm'
                          : isSecond
                          ? 'bg-tutu-blue text-white'
                          : 'bg-[#EDE9FF] text-tutu-highlight border border-[#D2CEFA]'
                      }`}
                    >
                      {isFirst ? (
                        <Crown className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Medal className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {entry.position}º Lugar {isFirst ? '• Líder' : ''}
                      </span>
                    </span>

                    {entry.isCurrentUser && (
                      <span className="px-2.5 py-1 rounded-full bg-tutu-lime text-white text-xs font-bold shadow-sm">
                        Você
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-14 h-14 rounded-2xl font-display font-bold text-lg flex items-center justify-center shrink-0 shadow-md ${
                        isFirst
                          ? 'bg-tutu-lime text-white border-2 border-[#C7C2FA]'
                          : isSecond
                          ? 'bg-tutu-blue text-white border-2 border-[#D2CEFA]'
                          : 'bg-[#EDE9FF] text-tutu-highlight border-2 border-[#D2CEFA]'
                      }`}
                    >
                      {entry.avatar}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-display font-bold text-lg sm:text-xl text-tutu-light leading-snug break-words">
                        {entry.displayName}
                      </h3>
                      <p className="font-display font-bold text-2xl sm:text-3xl text-tutu-highlight mt-0.5">
                        {formatPoints(entry.points)}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E4E6F5] text-sm">
                    <div className="p-3 rounded-xl bg-[#FAF9FF] flex items-center gap-2 border border-[#E4E6F5]">
                      <CheckCircle2 className="w-4 h-4 text-tutu-highlight shrink-0" />
                      <span className="text-tutu-light">
                        <strong>{entry.completedMissionsCount}</strong> missões concluídas
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Full Leaderboard: Cards on Mobile (<768px) & Table on Tablet/Desktop (>=768px) */}
      <div className="tutu-card overflow-hidden border border-[#E4E6F5]">
        <div className="p-4 sm:p-5 border-b border-[#E4E6F5] flex flex-wrap items-center justify-between gap-3 bg-[#FAF9FF]">
          <div>
            <h2 className="font-display font-bold text-lg sm:text-xl text-tutu-light flex items-center gap-2">
              <Trophy className="w-5 h-5 text-tutu-highlight shrink-0" />
              <span>Tabela Geral de Classificação</span>
            </h2>
            <p className="text-sm text-tutu-muted mt-0.5">
              Ordenada pela pontuação oficial computada no servidor
            </p>
          </div>
          <span className="px-3 py-1.5 rounded-xl bg-white border border-[#D2CEFA] text-xs font-semibold text-tutu-light font-mono">
            {publicRanking.length} participante(s) registrado(s)
          </span>
        </div>

        {publicRanking.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <AlertCircle className="w-8 h-8 text-tutu-muted/60 mx-auto" />
            <p className="text-base text-tutu-muted">
              Nenhum registro de pontuação disponível no momento.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile View: Stacked Cards without horizontal scroll */}
            <div className="md:hidden divide-y divide-[#E4E6F5]">
              {publicRanking.map((row) => (
                <div
                  key={row.participantId}
                  className={`p-4 space-y-2.5 transition-colors ${
                    row.isCurrentUser
                      ? 'bg-[#F5F3FF] border-l-4 border-l-tutu-lime'
                      : 'hover:bg-[#FAF9FF]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`inline-flex items-center justify-center w-10 h-10 rounded-xl font-display font-bold text-sm shrink-0 shadow-sm ${
                          row.position === 1
                            ? 'bg-tutu-lime text-white'
                            : row.position === 2
                            ? 'bg-tutu-blue text-white'
                            : row.position === 3
                            ? 'bg-[#EDE9FF] text-tutu-highlight border border-[#D2CEFA]'
                            : 'bg-[#F5F3FF] text-tutu-light border border-[#E4E6F5]'
                        }`}
                      >
                        #{row.position}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-base text-tutu-light font-bold leading-snug break-words">
                            {row.displayName}
                          </span>
                          {row.isCurrentUser && (
                            <span className="inline-block px-2 py-0.5 rounded-full bg-tutu-lime text-white text-xs font-bold">
                              Você
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-sm text-tutu-muted mt-1">
                          <CheckCircle2 className="w-4 h-4 text-tutu-highlight shrink-0" />
                          <span>
                            {totalOfficialMissions > 0
                              ? `${row.completedMissionsCount}/${totalOfficialMissions} missões`
                              : `${row.completedMissionsCount} missões`}
                          </span>
                        </span>
                      </div>
                    </div>

                    <span className="font-display font-bold text-base sm:text-lg text-tutu-highlight inline-flex items-center gap-1 shrink-0 pt-0.5">
                      <Zap className="w-4 h-4 shrink-0 fill-tutu-highlight" />
                      {formatPoints(row.points)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Tablet & Desktop View: Clean Professional Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E6F5] text-xs uppercase tracking-wider text-tutu-muted bg-[#FAF9FF]">
                    <th className="py-3.5 px-5">Posição</th>
                    <th className="py-3.5 px-5">Participante</th>
                    <th className="py-3.5 px-5">Missões Concluídas</th>
                    <th className="py-3.5 px-5 text-right">Pontuação Oficial</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E6F5] text-sm">
                  {publicRanking.map((row) => (
                    <tr
                      key={row.participantId}
                      className={`transition-colors ${
                        row.isCurrentUser
                          ? 'bg-[#F5F3FF] border-l-4 border-l-tutu-lime font-semibold'
                          : 'hover:bg-[#FAF9FF]'
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex items-center justify-center w-9 h-9 rounded-xl font-display font-bold text-xs ${
                            row.position === 1
                              ? 'bg-tutu-lime text-white shadow-sm'
                              : row.position === 2
                              ? 'bg-tutu-blue text-white'
                              : row.position === 3
                              ? 'bg-[#EDE9FF] text-tutu-highlight border border-[#D2CEFA]'
                              : 'bg-[#F5F3FF] text-tutu-light border border-[#E4E6F5]'
                          }`}
                        >
                          #{row.position}
                        </span>
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-[#EDE9FF] text-tutu-highlight font-display font-bold text-xs flex items-center justify-center shrink-0 border border-[#D2CEFA]">
                            {row.avatar}
                          </div>
                          <div className="min-w-0">
                            <span className="text-tutu-light font-semibold">{row.displayName}</span>
                            {row.isCurrentUser && (
                              <span className="ml-2 px-2 py-0.5 rounded-full bg-tutu-lime text-white text-xs font-bold">
                                Você
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-tutu-muted">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-tutu-highlight" />
                          <span>
                            {totalOfficialMissions > 0
                              ? `${row.completedMissionsCount} de ${totalOfficialMissions} missões`
                              : `${row.completedMissionsCount} missões`}
                          </span>
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right font-display font-bold text-base text-tutu-highlight">
                        <span className="inline-flex items-center justify-end gap-1.5">
                          <Zap className="w-4 h-4 fill-tutu-highlight" />
                          <span>{formatPoints(row.points)}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Tie-breaker info */}
      <div className="tutu-card p-5 space-y-3 text-sm text-tutu-muted border border-[#E4E6F5]">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-tutu-highlight shrink-0" />
          <span className="font-bold text-tutu-highlight uppercase tracking-wider text-xs">
            Regras de Classificação e Desempate Oficial:
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          {eventSettings.tieBreakerCriteria.map((crit, idx) => (
            <div
              key={idx}
              className="p-3.5 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] text-sm text-tutu-light leading-relaxed"
            >
              <strong className="text-tutu-highlight block mb-1">{idx + 1}º Critério:</strong>
              {crit}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
