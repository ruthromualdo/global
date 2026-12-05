/**
 * Resolução centralizada da política de cronômetros por evento.
 *
 * - Não possui dependência de banco de dados (módulo puro de domínio).
 * - Preserva toda a infraestrutura de cronômetros para eventos futuros (SQLite e PostgreSQL).
 * - Permite desativar cronômetros especificamente para um evento via:
 *   1. Variável de ambiente explícita `EVENT_TIMERS_ENABLED` ('false' | 'true');
 *   2. Configuração explícita no registro do evento (`event_settings.timers_enabled`);
 *   3. Inferência segura pelas missões ativas do evento (quando todas possuem `timer_enabled = false`,
 *      como no evento atual Dia do Ex, mantendo compatibilidade sem alterar bancos existentes).
 */

export function parseBooleanFlag(raw: unknown): boolean | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  const normalized = String(raw).trim().toLowerCase();
  if (!normalized) return null;
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return null;
}

export function resolveEventTimersEnabled(options: {
  eventSettingsRow?: Record<string, unknown> | null;
  activeMissionTimerFlags?: Array<boolean | number | null | undefined>;
  env?: NodeJS.ProcessEnv;
} = {}): boolean {
  const envFlag = parseBooleanFlag((options.env ?? process.env).EVENT_TIMERS_ENABLED);
  if (envFlag !== null) {
    return envFlag;
  }

  const rowFlag = parseBooleanFlag(options.eventSettingsRow?.timers_enabled);
  if (rowFlag !== null) {
    return rowFlag;
  }

  if (options.activeMissionTimerFlags && options.activeMissionTimerFlags.length > 0) {
    const anyMissionTimed = options.activeMissionTimerFlags.some((flag) => {
      const parsed = parseBooleanFlag(flag);
      return parsed === null ? true : parsed;
    });
    return anyMissionTimed;
  }

  return true;
}

export function isEffectiveMissionTimerEnabled(
  missionTimerEnabled: boolean | number | null | undefined,
  eventTimersEnabled: boolean
): boolean {
  if (!eventTimersEnabled) return false;
  const parsed = parseBooleanFlag(missionTimerEnabled);
  return parsed === null ? true : parsed;
}
