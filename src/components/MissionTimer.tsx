import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Zap, AlertCircle, CheckCircle } from 'lucide-react';
import { MissionStatus } from '../types';

interface MissionTimerProps {
  status: MissionStatus;
  startedAtMs?: number | null;
  durationSeconds?: number;
  targetEndAtMs?: number | null;
  serverTimeMs?: number;
  completedAtMs?: number | null;
  elapsedSeconds?: number;
  speedBonusAwarded?: number;
  completionPoints?: number;
  maxSpeedBonus?: number;
  potentialSpeedBonus?: number;
  compact?: boolean;
}

export const MissionTimer: React.FC<MissionTimerProps> = ({
  status,
  startedAtMs,
  durationSeconds = 300,
  targetEndAtMs,
  serverTimeMs,
  speedBonusAwarded = 0,
  maxSpeedBonus,
  potentialSpeedBonus: backendPotentialSpeedBonus,
  compact = false,
}) => {
  // Recalcula o deslocamento de relógio sempre que o servidor devolver um novo serverTimeMs
  const clientOffset = useMemo(
    () => (serverTimeMs ? serverTimeMs - Date.now() : 0),
    [serverTimeMs]
  );

  const calculateRemainingSeconds = (): number => {
    if (!startedAtMs) return durationSeconds;
    const effectiveTarget = targetEndAtMs ?? startedAtMs + durationSeconds * 1000;
    const nowWithOffset = Date.now() + clientOffset;
    const remainingMs = effectiveTarget - nowWithOffset;
    return Math.max(0, Math.ceil(remainingMs / 1000));
  };

  const [remainingSeconds, setRemainingSeconds] = useState<number>(calculateRemainingSeconds);

  useEffect(() => {
    if (status !== 'Em andamento' || !startedAtMs) {
      setRemainingSeconds(calculateRemainingSeconds());
      return;
    }

    setRemainingSeconds(calculateRemainingSeconds());
    const interval = setInterval(() => {
      const rem = calculateRemainingSeconds();
      setRemainingSeconds(rem);
    }, 1000);

    return () => clearInterval(interval);
  }, [status, startedAtMs, targetEndAtMs, durationSeconds, clientOffset]);

  const formatMMSS = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // 1. Missão Concluída
  if (status === 'Concluída') {
    return (
      <div className="p-3.5 rounded-xl bg-[#EBF9F2] border border-[#B5E5CF] space-y-1">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-1.5 text-[#1D7A52] font-bold">
            <CheckCircle className="w-4 h-4 shrink-0" />
            Missão Concluída
          </span>
          {speedBonusAwarded > 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#1D7A52] px-2.5 py-0.5 rounded-md bg-white border border-[#B5E5CF]">
              <Zap className="w-3.5 h-3.5 shrink-0" />
              +{speedBonusAwarded} pts bônus
            </span>
          )}
        </div>
      </div>
    );
  }

  // 2. Missão Bloqueada
  if (status === 'Bloqueada') {
    return (
      <div className="p-3 rounded-xl bg-tutu-dark border border-[#E4E6F5] text-sm text-tutu-muted flex items-center justify-between">
        <span className="flex items-center gap-1.5">
          <Clock className="w-4 h-4 shrink-0" />
          Cronômetro bloqueado
        </span>
        <span className="text-xs">Aguardando desbloqueio</span>
      </div>
    );
  }

  // 3. Missão Disponível (Ainda não iniciada)
  if (status === 'Disponível' && !startedAtMs) {
    const hasBonus = maxSpeedBonus !== undefined ? maxSpeedBonus > 0 : true;
    return (
      <div className="p-3.5 rounded-xl bg-tutu-dark border border-[#E4E6F5] space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-1.5 text-tutu-light">
            <Clock className="w-4 h-4 text-tutu-lime shrink-0" />
            Tempo: <strong className="text-tutu-light">{Math.round(durationSeconds / 60)} min</strong>
          </span>
          {hasBonus && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-tutu-highlight">
              <Zap className="w-3.5 h-3.5 shrink-0" />
              {maxSpeedBonus !== undefined
                ? `Até +${maxSpeedBonus} pts de bônus`
                : 'Bônus de velocidade disponível'}
            </span>
          )}
        </div>
        <p className="text-sm text-tutu-muted">
          O tempo começa a contar quando você clicar em iniciar a missão.
        </p>
      </div>
    );
  }

  // 3.5. Missão Aguardando Validação (Tempo congelado no servidor)
  if (status === 'Aguardando validação') {
    return (
      <div className="p-3 rounded-xl bg-[#F8F2FC] border border-[#E4D1F5] space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <span className="flex items-center gap-1.5 text-[#7A3EB1] font-bold">
            <Clock className="w-4 h-4 shrink-0" />
            Tempo pausado • Aguardando conferência
          </span>
          {backendPotentialSpeedBonus !== undefined && backendPotentialSpeedBonus > 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-tutu-highlight px-2 py-0.5 rounded-md bg-white border border-[#D2CEFA]">
              <Zap className="w-3.5 h-3.5 shrink-0" />
              Bônus garantido: +{backendPotentialSpeedBonus} pts
            </span>
          )}
        </div>
        <p className="text-xs text-tutu-muted leading-snug">
          Seu tempo foi salvo no envio. Você já pode seguir para a próxima missão.
        </p>
      </div>
    );
  }

  // 4. Missão Em Andamento — bônus potencial recalculado a cada segundo a partir do tempo restante real
  const isExpired = remainingSeconds <= 0;
  const effectiveMaxBonus = maxSpeedBonus ?? 0;

  const potentialBonus = isExpired
    ? 0
    : effectiveMaxBonus > 0 && durationSeconds > 0
    ? Math.max(
        0,
        Math.min(effectiveMaxBonus, Math.round(effectiveMaxBonus * (remainingSeconds / durationSeconds)))
      )
    : 0;

  const progressPercent = Math.max(0, Math.min(100, (remainingSeconds / durationSeconds) * 100));

  if (compact) {
    return (
      <div
        className={`px-3 py-2.5 rounded-xl border ${
          isExpired
            ? 'bg-amber-50 border-amber-300 text-amber-900'
            : 'bg-[#ECEBFE]/70 border-tutu-lime/35 text-tutu-light'
        } space-y-1.5`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <Clock
              className={`w-4 h-4 shrink-0 ${
                isExpired ? 'text-amber-700' : 'text-tutu-lime animate-pulse'
              }`}
            />
            <span className="text-xs text-tutu-muted">Tempo restante:</span>
            <span className="font-mono font-bold text-sm tracking-wider text-tutu-light">
              {formatMMSS(remainingSeconds)}
            </span>
          </div>
          {isExpired ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              Tempo esgotado
            </span>
          ) : effectiveMaxBonus > 0 ? (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-white px-2 py-0.5 rounded-md bg-tutu-lime">
              <Zap className="w-3.5 h-3.5 shrink-0" />
              Bônus: +{potentialBonus} pts
            </span>
          ) : null}
        </div>
        {!isExpired && (
          <div className="w-full h-1.5 bg-white rounded-full overflow-hidden">
            <div
              className="h-full bg-tutu-lime transition-all duration-1000 ease-linear rounded-full"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`p-3 rounded-xl border transition-all ${
        isExpired
          ? 'bg-amber-50 border-amber-300 text-amber-900'
          : 'bg-[#ECEBFE]/70 border-tutu-lime/35 text-tutu-light'
      } space-y-2`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <Clock
            className={`w-4 h-4 shrink-0 ${
              isExpired ? 'text-amber-700' : 'text-tutu-lime animate-pulse'
            }`}
          />
          <span className="font-mono font-bold text-sm tracking-wider text-tutu-light">
            {formatMMSS(remainingSeconds)}
          </span>
        </div>

        {isExpired ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 px-2.5 py-0.5 rounded-md bg-amber-100 border border-amber-300">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            Tempo esgotado
          </span>
        ) : effectiveMaxBonus > 0 ? (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-white px-2.5 py-0.5 rounded-md bg-tutu-lime shadow-sm">
            <Zap className="w-3 h-3 shrink-0" />
            Bônus atual: +{potentialBonus} pts
          </span>
        ) : null}
      </div>

      {/* Barra de progresso discreta e serena */}
      {!isExpired && (
        <div className="w-full h-1.5 bg-white rounded-full overflow-hidden border border-[#D9DCF0]">
          <div
            className="h-full bg-gradient-to-r from-[#7266E8] to-[#A46CE8] transition-all duration-1000 ease-linear rounded-full"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      )}

      {isExpired ? (
        <p className="text-sm text-amber-900 leading-snug">
          {effectiveMaxBonus > 0
            ? 'Bônus de velocidade indisponível. Você ainda pode concluir a missão normalmente.'
            : 'Tempo encerrado, mas você ainda pode concluir a missão e enviar sua evidência normalmente.'}
        </p>
      ) : (
        <p className="text-sm text-tutu-muted leading-snug">
          {effectiveMaxBonus > 0
            ? `Complete a missão dentro do prazo para ganhar até +${effectiveMaxBonus} pontos de bônus por agilidade!`
            : 'Complete a missão e envie sua evidência para avançar.'}
        </p>
      )}
    </div>
  );
};
