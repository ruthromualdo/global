import type { DailyRankingEntry } from '../../src/types';

export interface OfficialEventDayConfig {
  eventDate: string; // YYYY-MM-DD (America/Sao_Paulo)
  dayLabel: string;
  shortLabel: string;
  dayStartMs: number; // 00:00:00.000 -03:00
  scheduledCloseAtMs: number; // 16:30:00.000 -03:00
  scheduledCloseLabel: string;
}

/**
 * Dias oficiais do Desafio Global Summit 2026 com encerramento às 16h30 (America/Sao_Paulo, UTC-3).
 */
export const DAILY_AWARD_DAYS: readonly OfficialEventDayConfig[] = [
  {
    eventDate: '2026-11-24',
    dayLabel: 'Dia 1 — 24/11/2026',
    shortLabel: 'Dia 1 — 24/11 (Ter)',
    dayStartMs: Date.parse('2026-11-24T00:00:00.000-03:00'),
    scheduledCloseAtMs: Date.parse('2026-11-24T16:30:00.000-03:00'),
    scheduledCloseLabel: '24/11/2026 às 16h30 (Brasília)',
  },
  {
    eventDate: '2026-11-25',
    dayLabel: 'Dia 2 — 25/11/2026',
    shortLabel: 'Dia 2 — 25/11 (Qua)',
    dayStartMs: Date.parse('2026-11-25T00:00:00.000-03:00'),
    scheduledCloseAtMs: Date.parse('2026-11-25T16:30:00.000-03:00'),
    scheduledCloseLabel: '25/11/2026 às 16h30 (Brasília)',
  },
  {
    eventDate: '2026-11-26',
    dayLabel: 'Dia 3 — 26/11/2026',
    shortLabel: 'Dia 3 — 26/11 (Qui)',
    dayStartMs: Date.parse('2026-11-26T00:00:00.000-03:00'),
    scheduledCloseAtMs: Date.parse('2026-11-26T16:30:00.000-03:00'),
    scheduledCloseLabel: '26/11/2026 às 16h30 (Brasília)',
  },
];

/**
 * Tipos de transação elegíveis para o ranking diário.
 * Exclui estritamente 'Ajuste Administrativo' e 'Ajuste' (estornos),
 * preservando apenas créditos legítimos de missões e QR Codes.
 */
export const ELIGIBLE_DAILY_RANKING_SOURCE_TYPES: ReadonlySet<string> = new Set([
  'Missão',
  'QR Code',
]);

const BRASILIA_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatMsToBrasiliaDate(ms: number): string | null {
  if (!Number.isFinite(ms)) return null;
  return BRASILIA_DATE_FORMATTER.format(new Date(ms));
}

export function parseStoredDateToBrasiliaIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text) return null;

  const brMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    return `${yyyy}-${mm}-${dd}`;
  }

  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsedMs = Date.parse(text);
    return Number.isNaN(parsedMs) ? null : formatMsToBrasiliaDate(parsedMs);
  }

  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return `${yyyy}-${mm}-${dd}`;
  }

  return null;
}

/**
 * Converte created_at_ms (prioritário, precisão de milissegundos) ou string created_at (pt-BR/ISO)
 * para timestamp Unix em milissegundos no fuso America/Sao_Paulo (UTC-3).
 */
export function resolveTransactionTimestampMs(
  createdAtMs: number | string | null | undefined,
  createdAtText: string | null | undefined
): number | null {
  if (createdAtMs !== null && createdAtMs !== undefined && Number.isFinite(Number(createdAtMs))) {
    return Number(createdAtMs);
  }
  if (!createdAtText) return null;
  const text = String(createdAtText).trim();

  const brMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})[,\s]+(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (brMatch) {
    const [, dd, mm, yyyy, hh, min, sec = '00'] = brMatch;
    const parsed = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}.000-03:00`);
    return Number.isNaN(parsed) ? null : parsed;
  }

  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : parsed;
  }

  const isoNaive = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (isoNaive) {
    const [, yyyy, mm, dd, hh, min, sec = '00'] = isoNaive;
    const parsed = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}.000-03:00`);
    return Number.isNaN(parsed) ? null : parsed;
  }

  return null;
}

/**
 * Ordenação determinística do ranking diário:
 * 1. dailyPoints DESC
 * 2. lastMissionCompletedAtMs ASC (null vai para o fim)
 * 3. participantId ASC
 */
export function sortDailyRankingEntries(
  entries: Omit<DailyRankingEntry, 'position'>[]
): DailyRankingEntry[] {
  const sorted = [...entries].sort((a, b) => {
    if (b.dailyPoints !== a.dailyPoints) {
      return b.dailyPoints - a.dailyPoints;
    }
    const aMs = a.lastMissionCompletedAtMs ?? Number.MAX_SAFE_INTEGER;
    const bMs = b.lastMissionCompletedAtMs ?? Number.MAX_SAFE_INTEGER;
    if (aMs !== bMs) {
      return aMs - bMs;
    }
    return a.participantId.localeCompare(b.participantId);
  });

  return sorted.map((entry, idx) => ({
    ...entry,
    position: idx + 1,
  }));
}
