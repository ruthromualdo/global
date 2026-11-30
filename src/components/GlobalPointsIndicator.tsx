import React from 'react';
import { CheckCircle2, Trophy, Zap } from 'lucide-react';
import { useAppStore } from '../hooks/useAppStore';
import { formatPoints } from '../utils/formatters';

export interface GlobalPointsIndicatorProps {
  /**
   * Estilo de apresentação:
   * - 'hero': Destaque principal para dashboard com cards de marcos e resumo da dinâmica
   * - 'card': Card visual completo e elegante para páginas de conteúdo
   * - 'compact': Versão enxuta para headers ou barras laterais
   */
  variant?: 'hero' | 'card' | 'compact';
  /**
   * Opcional: sobrescreve pontos para pré-visualização ou simulação
   */
  pointsOverride?: number;
  /**
   * Exibir marcadores das missões oficiais do circuito
   */
  showMilestones?: boolean;
  className?: string;
}

const MAX_POINTS = 1000;

export const GlobalPointsIndicator: React.FC<GlobalPointsIndicatorProps> = ({
  variant = 'card',
  pointsOverride,
  className = '',
}) => {
  const { participant, missions } = useAppStore();

  const currentPoints = Math.min(
    MAX_POINTS,
    Math.max(0, pointsOverride !== undefined ? pointsOverride : participant.points)
  );

  const progressPercentage = Math.min(100, Math.round((currentPoints / MAX_POINTS) * 100));
  const remainingPoints = Math.max(0, MAX_POINTS - currentPoints);
  const isMaxReached = currentPoints >= MAX_POINTS;

  const officialMissions = (missions || [])
    .filter((m) => m.sequenceOrder !== null && m.sequenceOrder !== undefined && m.active !== false)
    .sort((a, b) => (a.sequenceOrder || 0) - (b.sequenceOrder || 0));

  const totalOfficialMissions = officialMissions.length;
  const completedOfficialMissionsCount = participant.completedMissionsCount ?? 0;

  if (variant === 'compact') {
    return (
      <div className={`space-y-1.5 ${className}`}>
        <div className="flex items-center justify-between text-xs sm:text-sm">
          <span className="font-semibold text-tutu-light flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-tutu-lime fill-tutu-lime shrink-0" />
            <span>Seus Pontos</span>
          </span>
          <span className="font-display font-bold text-tutu-lime">
            {formatPoints(currentPoints)}{' '}
            <span className="text-tutu-muted font-sans font-normal text-xs">/ 1.000</span>
          </span>
        </div>
        <div className="w-full h-2.5 bg-tutu-secondary rounded-full overflow-hidden border border-[#E4E6F5]">
          <div
            className="h-full bg-tutu-lime rounded-full transition-all duration-700 ease-out"
            style={{ width: `${progressPercentage}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`tutu-card p-5 sm:p-6 space-y-4 sm:space-y-5 border ${
        isMaxReached
          ? 'border-tutu-lime bg-white shadow-md'
          : 'border-[#E4E6F5] bg-white'
      } ${className}`}
    >
      {/* Top Banner & Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#ECEBFE] border border-[#D2CEFA] text-xs font-semibold uppercase tracking-wider text-tutu-highlight">
              <Zap className="w-3.5 h-3.5 text-tutu-lime fill-tutu-lime shrink-0" />
              <span>Sua Pontuação</span>
            </span>
            {isMaxReached && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#22A06B] text-white text-xs font-bold">
                <Trophy className="w-3.5 h-3.5 shrink-0" />
                <span>Pontuação Máxima!</span>
              </span>
            )}
          </div>
          <h2 className="font-display font-bold heading-fluid-lg text-tutu-light">
            {isMaxReached
              ? 'Parabéns! Você chegou aos 1.000 pontos'
              : 'Acompanhe sua evolução'}
          </h2>
          <p className="body-fluid text-tutu-muted">
            {isMaxReached
              ? 'Você completou a jornada com a pontuação máxima do evento.'
              : `Você tem ${currentPoints.toLocaleString('pt-BR')} pontos de um total de 1.000 pontos.`}
          </p>
        </div>

        {/* Counter Badge */}
        <div className="p-3.5 rounded-2xl bg-tutu-dark border border-[#E4E6F5] flex items-center justify-between sm:flex-col sm:items-end gap-1.5 shrink-0 self-start sm:self-auto min-w-[140px]">
          <span className="text-xs text-tutu-muted uppercase tracking-wider font-semibold">
            Progresso
          </span>
          <div className="flex items-baseline gap-1">
            <span className="font-display font-bold text-2xl sm:text-3xl text-tutu-lime">
              {progressPercentage}%
            </span>
          </div>
          <span className="text-xs text-tutu-muted font-mono">
            <strong className="text-tutu-light">{currentPoints}</strong> / 1.000 pts
          </span>
        </div>
      </div>

      {/* Main Visual Progress Bar */}
      <div className="space-y-2">
        <div className="w-full h-4 sm:h-5 bg-tutu-secondary rounded-full overflow-hidden border border-[#E4E6F5] p-0.5 relative">
          <div
            className="h-full bg-gradient-to-r from-[#7266E8] to-[#986CE8] rounded-full transition-all duration-700 ease-out shadow-sm relative flex items-center justify-end"
            style={{ width: `${Math.max(3, progressPercentage)}%` }}
          >
            {progressPercentage >= 15 && (
              <span className="text-[11px] font-bold text-white pr-2 select-none">
                {progressPercentage}%
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Contextual Info Banner */}
      <div className="p-3.5 rounded-xl bg-tutu-dark border border-[#E4E6F5] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs sm:text-sm">
        <div className="flex items-center gap-2 min-w-0">
          <Zap className="w-4 h-4 text-tutu-lime shrink-0" />
          <span className="text-tutu-light leading-snug">
            {isMaxReached ? (
              <strong className="text-[#1D7A52]">
                Você atingiu o limite máximo de 1.000 pontos!
              </strong>
            ) : (
              <>
                Faltam <strong className="text-tutu-highlight">{remainingPoints} pontos</strong> para
                chegar aos 1.000 pontos.
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-xs font-medium text-tutu-muted">
          <CheckCircle2 className="w-4 h-4 text-[#22A06B] shrink-0" />
          <span>
            {totalOfficialMissions > 0
              ? `${completedOfficialMissionsCount} de ${totalOfficialMissions} missões oficiais concluídas`
              : `${completedOfficialMissionsCount} missões concluídas`}
          </span>
        </div>
      </div>
    </div>
  );
};
