import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Ban,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Download,
  Eye,
  FileCheck,
  FileText,
  Film,
  Filter,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  RefreshCw,
  ShieldCheck,
  User,
  Users,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import { EvidenceFileItem, MissionCompletion } from '../../types';
import { formatPoints } from '../../utils/formatters';
import { fetchAuthenticatedEvidenceBlob } from '../../services/apiClient';

const TRACK_OPTIONS = [
  { id: 'all', label: 'Todas as trilhas' },
  { id: 'ex_devedor', label: 'Ex Devedor' },
  { id: 'sign', label: 'Sign' },
  { id: 'editora_escreva', label: 'Editora Escreva' },
  { id: 'bonus', label: 'Missões Bônus' },
] as const;

export const OFFICIAL_EVENT_DAYS = [
  { dateKey: '2026-11-24', label: '24/11/2026 — Dia 1' },
  { dateKey: '2026-11-25', label: '25/11/2026 — Dia 2' },
  { dateKey: '2026-11-26', label: '26/11/2026 — Dia 3' },
] as const;

function formatEvidenceSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const BRASILIA_DATE_KEY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getBrasiliaDateKey(date: Date = new Date()): string {
  return BRASILIA_DATE_KEY_FORMATTER.format(date);
}

export function shiftDateKeyDays(dateKey: string, deltaDays: number): string {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateKey;
  const [, y, m, d] = match;
  const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + deltaDays, 12, 0, 0));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatDateKeyPtBr(dateKey: string): string {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateKey;
  const [, yyyy, mm, dd] = match;
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Resolve a data de submissão da evidência (YYYY-MM-DD em America/Sao_Paulo).
 * Utiliza exclusivamente a data de envio pelo participante (submittedDate / submittedAt / id),
 * nunca a data de revisão administrativa (reviewedAt).
 */
export function resolveValidationSubmissionDateKey(item: Pick<MissionCompletion, 'id' | 'submittedAt' | 'submittedDate'>): string | null {
  if (item.submittedDate && /^\d{4}-\d{2}-\d{2}$/.test(item.submittedDate)) {
    return item.submittedDate;
  }

  const text = String(item.submittedAt || '').trim();
  const brMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    return `${yyyy}-${mm}-${dd}`;
  }

  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsedMs = Date.parse(text);
    if (!Number.isNaN(parsedMs)) {
      return getBrasiliaDateKey(new Date(parsedMs));
    }
  }

  const isoDateMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoDateMatch) {
    const [, yyyy, mm, dd] = isoDateMatch;
    return `${yyyy}-${mm}-${dd}`;
  }

  const idMatch = String(item.id || '').match(/^val-(\d{12,14})-/);
  if (idMatch) {
    const ms = Number(idMatch[1]);
    if (Number.isFinite(ms) && ms > 0) {
      return getBrasiliaDateKey(new Date(ms));
    }
  }

  return null;
}

export interface ParticipantValidationGroup {
  participantId: string;
  participantName: string;
  items: MissionCompletion[];
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
}

/**
 * Agrupa evidências por participante (usando participantId para evitar duplicação
 * e nunca misturar participantes diferentes), calculando contadores reais por grupo.
 */
export function groupValidationsByParticipant(
  items: MissionCompletion[]
): ParticipantValidationGroup[] {
  const map = new Map<string, ParticipantValidationGroup>();

  for (const item of items) {
    const key = item.participantId;
    let group = map.get(key);
    if (!group) {
      group = {
        participantId: item.participantId,
        participantName: item.participantName,
        items: [],
        pendingCount: 0,
        approvedCount: 0,
        rejectedCount: 0,
      };
      map.set(key, group);
    }

    group.items.push(item);
    if (item.status === 'Pendente') group.pendingCount += 1;
    else if (item.status === 'Aprovada') group.approvedCount += 1;
    else if (item.status === 'Rejeitada') group.rejectedCount += 1;
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.pendingCount !== a.pendingCount) return b.pendingCount - a.pendingCount;
    return a.participantName.localeCompare(b.participantName, 'pt-BR');
  });
}

function formatIsoBrasilia(iso?: string | null): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export const AdminValidationPage: React.FC = () => {
  const {
    validationQueue,
    allParticipants,
    publicRanking,
    missions,
    reviewValidationItem,
    disqualifyParticipantAdmin,
    refreshRanking,
    isRefreshingRanking,
    notify,
  } = useAppStore();

  const [searchParams, setSearchParams] = useSearchParams();
  const queryParticipantId = searchParams.get('participant') || 'all';

  const todayDateKey = useMemo(() => getBrasiliaDateKey(new Date()), []);

  const [selectedDate, setSelectedDate] = useState<string>(() => getBrasiliaDateKey(new Date()));
  const [statusFilter, setStatusFilter] = useState<'Todos' | 'Pendente' | 'Aprovada' | 'Rejeitada'>(
    'Todos'
  );
  const [participantFilter, setParticipantFilter] = useState<string>(queryParticipantId);
  const [trackFilter, setTrackFilter] = useState<string>('all');
  const [missionFilter, setMissionFilter] = useState<string>('all');
  const [collapsedParticipants, setCollapsedParticipants] = useState<Record<string, boolean>>({});

  const [loadingEvidenceId, setLoadingEvidenceId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    url: string;
    fileName: string;
    mimeType: string;
    participantName: string;
    missionTitle: string;
  } | null>(null);

  // Modal de rejeição + estorno
  const [rejectTarget, setRejectTarget] = useState<MissionCompletion | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [isSubmittingReject, setIsSubmittingReject] = useState(false);

  // Modal de desclassificação administrativa (separada do estorno)
  const [disqualifyTarget, setDisqualifyTarget] = useState<{
    participantId: string;
    participantName: string;
  } | null>(null);
  const [disqualifyReason, setDisqualifyReason] = useState('');
  const [disqualifyConfirmed, setDisqualifyConfirmed] = useState(false);
  const [disqualifyError, setDisqualifyError] = useState<string | null>(null);
  const [isSubmittingDisqualify, setIsSubmittingDisqualify] = useState(false);

  const didInitialSyncRef = useRef(false);
  useEffect(() => {
    if (didInitialSyncRef.current) return;
    didInitialSyncRef.current = true;
    void refreshRanking();
  }, [refreshRanking]);

  useEffect(() => {
    const qp = searchParams.get('participant');
    if (qp) {
      setParticipantFilter(qp);
    }
  }, [searchParams]);

  useEffect(() => {
    return () => {
      if (previewModal?.url) URL.revokeObjectURL(previewModal.url);
    };
  }, [previewModal]);

  const missionTrackMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of missions) {
      if (m.trackId) map.set(m.id, m.trackId);
    }
    return map;
  }, [missions]);

  const participantMap = useMemo(() => {
    return new Map(allParticipants.map((p) => [p.id, p]));
  }, [allParticipants]);

  const participantOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of allParticipants) {
      if (String(p.role || 'PARTICIPANT').toUpperCase() !== 'ADMIN') {
        map.set(p.id, p.name);
      }
    }
    for (const v of validationQueue) {
      if (!map.has(v.participantId)) {
        map.set(v.participantId, v.participantName);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allParticipants, validationQueue]);

  const missionOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of missions) {
      if (m.active) map.set(m.id, m.title);
    }
    for (const v of validationQueue) {
      if (!map.has(v.missionId)) map.set(v.missionId, v.missionTitle);
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [missions, validationQueue]);

  const handleSelectParticipantFilter = (value: string) => {
    setParticipantFilter(value);
    if (value === 'all') {
      searchParams.delete('participant');
      setSearchParams(searchParams, { replace: true });
    } else {
      setSearchParams({ participant: value }, { replace: true });
    }
  };

  const handleOpenEvidence = async (
    item: MissionCompletion,
    mode: 'view' | 'download',
    fileItem?: EvidenceFileItem
  ) => {
    const loadKey = fileItem ? `${item.id}:${fileItem.id}` : item.id;
    setLoadingEvidenceId(loadKey);
    const res = await fetchAuthenticatedEvidenceBlob(item.id, fileItem?.id);
    setLoadingEvidenceId(null);

    if (!res.ok || !res.blob) {
      notify(
        'Erro ao Carregar Evidência',
        res.error || 'Não foi possível acessar o arquivo de evidência.',
        'error'
      );
      return;
    }

    const mime = res.mimeType || fileItem?.mimeType || item.evidenceMimeType || '';
    const fileName = res.fileName || fileItem?.fileName || item.evidenceFileName || 'evidencia';
    const blobUrl = URL.createObjectURL(res.blob);

    if (mode === 'view' && (mime.startsWith('image/') || mime.startsWith('video/'))) {
      setPreviewModal({
        url: blobUrl,
        fileName,
        mimeType: mime,
        participantName: item.participantName,
        missionTitle: item.missionTitle,
      });
      return;
    }

    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
  };

  const handleApproveEvidence = async (item: MissionCompletion) => {
    setApprovingId(item.id);
    await reviewValidationItem(item.id, 'Aprovada');
    setApprovingId(null);
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const trimmed = rejectionReason.trim();
    if (trimmed.length < 3) {
      setRejectError('Informe uma justificativa administrativa válida para rejeitar e estornar.');
      return;
    }

    setIsSubmittingReject(true);
    setRejectError(null);
    const res = await reviewValidationItem(rejectTarget.id, 'Rejeitada', trimmed);
    setIsSubmittingReject(false);

    if (res.ok) {
      setRejectTarget(null);
      setRejectionReason('');
      setRejectError(null);
    } else {
      setRejectError(res.error || 'Não foi possível concluir a rejeição e estorno.');
    }
  };

  const handleConfirmDisqualify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disqualifyTarget) return;
    const trimmed = disqualifyReason.trim();
    if (trimmed.length < 5) {
      setDisqualifyError('Informe uma justificativa obrigatória (mínimo 5 caracteres).');
      return;
    }
    if (!disqualifyConfirmed) {
      setDisqualifyError('Marque a confirmação explícita antes de desclassificar o participante.');
      return;
    }

    setIsSubmittingDisqualify(true);
    setDisqualifyError(null);
    const res = await disqualifyParticipantAdmin(
      disqualifyTarget.participantId,
      trimmed,
      disqualifyConfirmed
    );
    setIsSubmittingDisqualify(false);

    if (res.ok) {
      setDisqualifyTarget(null);
      setDisqualifyReason('');
      setDisqualifyConfirmed(false);
      setDisqualifyError(null);
    } else {
      setDisqualifyError(res.error || 'Não foi possível concluir a desclassificação.');
    }
  };

  const extraRecordedDates = useMemo(() => {
    const officialSet = new Set<string>(OFFICIAL_EVENT_DAYS.map((d) => d.dateKey));
    const dates = new Set<string>();
    for (const item of validationQueue) {
      const key = resolveValidationSubmissionDateKey(item);
      if (key && !officialSet.has(key)) dates.add(key);
    }
    return Array.from(dates).sort((a, b) => b.localeCompare(a));
  }, [validationQueue]);

  const dateScopedItems = useMemo(() => {
    if (selectedDate === 'all') return validationQueue;
    return validationQueue.filter(
      (item) => resolveValidationSubmissionDateKey(item) === selectedDate
    );
  }, [validationQueue, selectedDate]);

  const dateCounters = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const item of dateScopedItems) {
      if (item.status === 'Pendente') pending += 1;
      else if (item.status === 'Aprovada') approved += 1;
      else if (item.status === 'Rejeitada') rejected += 1;
    }
    return {
      total: dateScopedItems.length,
      pending,
      approved,
      rejected,
    };
  }, [dateScopedItems]);

  const selectedDateDisplayLabel = useMemo(() => {
    if (selectedDate === 'all') return 'Todas as datas';
    const officialDay = OFFICIAL_EVENT_DAYS.find((d) => d.dateKey === selectedDate);
    if (officialDay) {
      return selectedDate === todayDateKey ? `${officialDay.label} (Hoje)` : officialDay.label;
    }
    const formatted = formatDateKeyPtBr(selectedDate);
    return selectedDate === todayDateKey ? `${formatted} (Hoje)` : formatted;
  }, [selectedDate, todayDateKey]);

  const filtered = useMemo(
    () =>
      dateScopedItems.filter((item) => {
        if (statusFilter !== 'Todos' && item.status !== statusFilter) return false;
        if (participantFilter !== 'all' && item.participantId !== participantFilter) return false;
        if (missionFilter !== 'all' && item.missionId !== missionFilter) return false;
        if (trackFilter !== 'all') {
          const itemTrack = item.trackId || missionTrackMap.get(item.missionId) || '';
          if (itemTrack !== trackFilter) return false;
        }
        return true;
      }),
    [dateScopedItems, statusFilter, participantFilter, missionFilter, trackFilter, missionTrackMap]
  );

  const groupedByParticipant = useMemo(
    () => groupValidationsByParticipant(filtered),
    [filtered]
  );

  const toggleParticipantGroup = (participantId: string) => {
    setCollapsedParticipants((prev) => ({
      ...prev,
      [participantId]: !prev[participantId],
    }));
  };

  const expandAllGroups = () => setCollapsedParticipants({});
  const collapseAllGroups = () => {
    const next: Record<string, boolean> = {};
    for (const group of groupedByParticipant) {
      next[group.participantId] = true;
    }
    setCollapsedParticipants(next);
  };

  const topThreeRanking = publicRanking.slice(0, 3);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-widest text-tutu-highlight">
            Conferência Final e Auditoria
          </span>
          <h1 className="font-display font-bold text-2xl sm:text-3xl lg:text-4xl text-tutu-light leading-tight">
            Conferência de Evidências
          </h1>
          <p className="body-fluid text-tutu-muted max-w-3xl">
            Os pontos são contabilizados no envio válido da evidência. Utilize este painel para conferir evidências (especialmente do 1º colocado provisório), homologar envios sem duplicar pontos, estornar missões irregulares ou desclassificar contas em casos graves.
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

      {/* Atalhos rápidos para conferir 1º, 2º e 3º colocados provisórios */}
      {topThreeRanking.length > 0 && (
        <div className="tutu-card p-4 sm:p-5 border border-[#D2CEFA] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-tutu-highlight flex items-center gap-1.5">
              <Crown className="w-4 h-4 shrink-0" />
              <span>Acesso Rápido — Conferência do Pódio Provisório</span>
            </span>
            {participantFilter !== 'all' && (
              <button
                type="button"
                onClick={() => handleSelectParticipantFilter('all')}
                className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs text-tutu-highlight hover:underline font-semibold"
              >
                Limpar filtro de participante
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {topThreeRanking.map((entry) => {
              const isSelected = participantFilter === entry.participantId;
              return (
                <button
                  key={entry.participantId}
                  type="button"
                  onClick={() => handleSelectParticipantFilter(entry.participantId)}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-bold inline-flex items-center gap-2 transition-colors max-w-full ${
                    isSelected
                      ? 'bg-tutu-lime text-white shadow-sm'
                      : 'bg-[#FAF9FF] text-tutu-light border border-[#D2CEFA] hover:border-tutu-highlight'
                  }`}
                >
                  <span className="shrink-0">#{entry.position}º</span>
                  <span className="truncate max-w-[160px]">{entry.displayName}</span>
                  <span className={isSelected ? 'text-white/90 font-mono shrink-0' : 'text-tutu-highlight font-mono shrink-0'}>
                    ({formatPoints(entry.points)})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Filtro por Data de Submissão (Horário de Brasília) e Contadores do Dia */}
      <div className="tutu-card p-4 sm:p-5 space-y-4 border border-[#D2CEFA]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-tutu-highlight flex items-center gap-1.5">
                <Calendar className="w-4 h-4 shrink-0" />
                <span>Data das Submissões (Horário de Brasília)</span>
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#EDE9FF] border border-[#C7C2FA] text-xs font-bold text-tutu-highlight">
                {selectedDateDisplayLabel}
              </span>
            </div>
            <p className="text-sm text-tutu-muted">
              Filtra exclusivamente pela data em que o participante enviou a evidência (não pela data da conferência).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {OFFICIAL_EVENT_DAYS.map((day) => {
              const isSelected = selectedDate === day.dateKey;
              const isToday = day.dateKey === todayDateKey;
              return (
                <button
                  key={day.dateKey}
                  type="button"
                  onClick={() => setSelectedDate(day.dateKey)}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
                    isSelected
                      ? 'bg-tutu-lime text-white shadow-sm'
                      : 'bg-[#FAF9FF] text-tutu-light hover:border-tutu-highlight border border-[#D2CEFA]'
                  }`}
                >
                  {day.label}
                  {isToday ? ' (Hoje)' : ''}
                </button>
              );
            })}

            <input
              type="date"
              aria-label="Selecionar data das submissões"
              value={selectedDate === 'all' ? '' : selectedDate}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedDate(val || todayDateKey);
              }}
              className="input-tutu text-sm min-h-[44px] py-2 px-3 w-full sm:w-auto"
            />

            <button
              type="button"
              onClick={() => setSelectedDate('all')}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                selectedDate === 'all'
                  ? 'bg-tutu-lime text-white shadow-sm'
                  : 'bg-[#FAF9FF] text-tutu-light hover:border-tutu-highlight border border-[#D2CEFA]'
              }`}
            >
              Todas as datas
            </button>
          </div>
        </div>

        {extraRecordedDates.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-tutu-muted">
            <span className="font-medium">Outras datas com registros:</span>
            {extraRecordedDates.map((dKey) => (
              <button
                key={dKey}
                type="button"
                onClick={() => setSelectedDate(dKey)}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg font-mono transition-colors ${
                  selectedDate === dKey
                    ? 'bg-[#EDE9FF] text-tutu-highlight border border-[#C7C2FA] font-bold'
                    : 'bg-[#FAF9FF] text-tutu-light hover:border-tutu-highlight border border-[#E4E6F5]'
                }`}
              >
                {formatDateKeyPtBr(dKey)}
              </button>
            ))}
          </div>
        )}

        {/* Contadores exclusivos da data selecionada */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => setStatusFilter('Todos')}
            className={`min-h-[72px] p-3.5 rounded-xl border text-left transition-colors ${
              statusFilter === 'Todos'
                ? 'bg-[#F5F3FF] border-tutu-lime shadow-sm'
                : 'bg-[#FAF9FF] border-[#E4E6F5] hover:border-[#C7C2FA]'
            }`}
          >
            <div className="text-xs font-semibold text-tutu-muted">Total na data</div>
            <div className="font-display font-bold text-2xl text-tutu-light">{dateCounters.total}</div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('Pendente')}
            className={`min-h-[72px] p-3.5 rounded-xl border text-left transition-colors ${
              statusFilter === 'Pendente'
                ? 'bg-[#FFFBEB] border-[#F59E0B] shadow-sm'
                : 'bg-[#FAF9FF] border-[#E4E6F5] hover:border-[#FCD34D]'
            }`}
          >
            <div className="text-xs font-semibold text-[#92400E]">Pendentes</div>
            <div className="font-display font-bold text-2xl text-[#B45309]">{dateCounters.pending}</div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('Aprovada')}
            className={`min-h-[72px] p-3.5 rounded-xl border text-left transition-colors ${
              statusFilter === 'Aprovada'
                ? 'bg-[#ECFDF5] border-[#10B981] shadow-sm'
                : 'bg-[#FAF9FF] border-[#E4E6F5] hover:border-[#6EE7B7]'
            }`}
          >
            <div className="text-xs font-semibold text-[#065F46]">Aprovadas</div>
            <div className="font-display font-bold text-2xl text-[#047857]">{dateCounters.approved}</div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('Rejeitada')}
            className={`min-h-[72px] p-3.5 rounded-xl border text-left transition-colors ${
              statusFilter === 'Rejeitada'
                ? 'bg-[#FEF2F2] border-[#EF4444] shadow-sm'
                : 'bg-[#FAF9FF] border-[#E4E6F5] hover:border-[#FCA5A5]'
            }`}
          >
            <div className="text-xs font-semibold text-[#991B1B]">Rejeitadas</div>
            <div className="font-display font-bold text-2xl text-[#B91C1C]">{dateCounters.rejected}</div>
          </button>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="tutu-card p-4 sm:p-5 space-y-4 border border-[#E4E6F5]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-bold uppercase tracking-wider text-tutu-light flex items-center gap-1.5">
            <Filter className="w-4 h-4 text-tutu-highlight" />
            <span>
              Filtros de Auditoria — {selectedDateDisplayLabel} ({filtered.length} registro(s))
            </span>
          </span>

          <div className="flex flex-wrap gap-2">
            {(['Todos', 'Pendente', 'Aprovada', 'Rejeitada'] as const).map((st) => {
              const countForStatus =
                st === 'Todos'
                  ? dateCounters.total
                  : st === 'Pendente'
                  ? dateCounters.pending
                  : st === 'Aprovada'
                  ? dateCounters.approved
                  : dateCounters.rejected;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
                    statusFilter === st
                      ? 'bg-tutu-lime text-white shadow-sm'
                      : 'bg-[#FAF9FF] text-tutu-light border border-[#E4E6F5] hover:border-[#C7C2FA]'
                  }`}
                >
                  {st === 'Pendente' ? 'Pendente de Conferência' : st} ({countForStatus})
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-sm font-semibold text-tutu-light mb-1.5">Participante</label>
            <select
              value={participantFilter}
              onChange={(e) => handleSelectParticipantFilter(e.target.value)}
              className="input-tutu text-sm min-h-[44px]"
            >
              <option value="all">Todos os participantes</option>
              {participantOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-semibold text-tutu-light mb-1.5">Trilha</label>
            <select
              value={trackFilter}
              onChange={(e) => setTrackFilter(e.target.value)}
              className="input-tutu text-sm min-h-[44px]"
            >
              {TRACK_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-semibold text-tutu-light mb-1.5">Missão</label>
            <select
              value={missionFilter}
              onChange={(e) => setMissionFilter(e.target.value)}
              className="input-tutu text-sm min-h-[44px]"
            >
              <option value="all">Todas as missões</option>
              {missionOptions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Lista de Evidências Agrupadas por Participante */}
      {groupedByParticipant.length === 0 ? (
        <div className="tutu-card p-8 text-center space-y-2 border border-[#E4E6F5]">
          <FileCheck className="w-9 h-9 text-tutu-highlight mx-auto" />
          <h2 className="font-display font-bold text-lg text-tutu-light">
            Nenhuma evidência encontrada para os filtros selecionados
          </h2>
          <p className="body-fluid text-tutu-muted">
            Ajuste os filtros acima ou aguarde novas submissões dos participantes.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 text-sm text-tutu-muted px-1">
            <span>
              Exibindo <strong className="text-tutu-light">{groupedByParticipant.length}</strong> participante(s) •{' '}
              <strong className="text-tutu-light">{filtered.length}</strong> missão(ões)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={expandAllGroups}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F2F0FF] hover:bg-[#E5E0FF] border border-[#D2CEFA] text-xs font-semibold text-tutu-highlight transition-colors"
              >
                Expandir todos
              </button>
              <button
                type="button"
                onClick={collapseAllGroups}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F2F0FF] hover:bg-[#E5E0FF] border border-[#D2CEFA] text-xs font-semibold text-tutu-highlight transition-colors"
              >
                Recolher todos
              </button>
            </div>
          </div>

          {groupedByParticipant.map((group) => {
            const pObj = participantMap.get(group.participantId);
            const isParticipantDisqualified = pObj?.status === 'Desclassificado';
            const isCollapsed = Boolean(collapsedParticipants[group.participantId]);

            return (
              <div
                key={group.participantId}
                className="tutu-card border border-[#D2CEFA] overflow-hidden"
              >
                {/* Cabeçalho do Grupo do Participante (Expandir / Recolher) */}
                <button
                  type="button"
                  onClick={() => toggleParticipantGroup(group.participantId)}
                  aria-expanded={!isCollapsed}
                  className="w-full p-4 sm:p-5 bg-[#FAF9FF] hover:bg-[#F3F0FF] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-[#EDE9FF] border border-[#C7C2FA] flex items-center justify-center text-tutu-highlight shrink-0">
                      <User className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display font-bold text-base sm:text-lg text-tutu-light break-words">
                          {group.participantName}
                        </h2>
                        {isParticipantDisqualified && (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#FEF2F2] text-[#B91C1C] border border-[#FCA5A5] text-xs font-bold">
                            Desclassificado
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-tutu-muted">
                        {group.items.length} missão(ões) neste filtro
                        {group.approvedCount > 0 ? ` • ${group.approvedCount} aprovada(s)` : ''}
                        {group.rejectedCount > 0 ? ` • ${group.rejectedCount} rejeitada(s)` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                    {group.pendingCount > 0 ? (
                      <span className="px-3 py-1 rounded-full bg-[#FFFBEB] border border-[#FCD34D] text-[#92400E] text-xs font-bold">
                        {group.pendingCount} pendente(s) de avaliação
                      </span>
                    ) : (
                      <span className="px-3 py-1 rounded-full bg-[#ECFDF5] border border-[#6EE7B7] text-[#065F46] text-xs font-bold">
                        Sem pendências
                      </span>
                    )}
                    <span className="w-9 h-9 rounded-xl bg-white border border-[#D2CEFA] flex items-center justify-center text-tutu-highlight shrink-0">
                      {isCollapsed ? (
                        <ChevronDown className="w-5 h-5" />
                      ) : (
                        <ChevronUp className="w-5 h-5" />
                      )}
                    </span>
                  </div>
                </button>

                {/* Missões individuais do participante */}
                {!isCollapsed && (
                  <div className="divide-y divide-[#E4E6F5] border-t border-[#E4E6F5]">
                    {group.items.map((item) => {
                      const canRejectAndReverse = item.status !== 'Rejeitada' && !item.reversedAt;

                      return (
                        <div
                          key={item.id}
                          className="p-4 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-5 sm:gap-6 bg-white"
                        >
                          <div className="space-y-3 max-w-3xl min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span
                                className={`px-3 py-1 rounded-full font-bold ${
                                  item.status === 'Aprovada'
                                    ? 'bg-[#ECFDF5] text-[#065F46] border border-[#6EE7B7]'
                                    : item.status === 'Rejeitada'
                                    ? 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FCA5A5]'
                                    : 'bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D]'
                                }`}
                              >
                                {item.status === 'Pendente'
                                  ? 'Aguardando avaliação'
                                  : item.status === 'Aprovada'
                                  ? 'Conferida e Aprovada'
                                  : 'Rejeitada e Estornada'}
                              </span>

                              <span className="font-mono text-tutu-highlight font-semibold break-all">
                                Protocolo: {item.evidenceCode}
                              </span>
                              <span className="text-tutu-muted flex items-center gap-1 font-medium">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                {item.submittedAt}
                              </span>
                            </div>

                            <h3 className="font-display font-bold text-base sm:text-lg text-tutu-light break-words leading-snug">
                              Missão: <span className="text-tutu-highlight">{item.missionTitle}</span>
                            </h3>

                            <div className="text-sm text-tutu-muted flex flex-wrap items-center gap-2">
                              <span>
                                Startup / Trilha: <strong className="text-tutu-light">{item.startupName}</strong>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                  item.participantImageConsent
                                    ? 'bg-[#ECFDF5] text-[#065F46] border border-[#6EE7B7]'
                                    : 'bg-[#F5F3FF] text-tutu-muted border border-[#E4E6F5]'
                                }`}
                              >
                                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                {item.participantImageConsent
                                  ? `LGPD: Divulgação autorizada${
                                      item.participantImageConsentVersion
                                        ? ` (${item.participantImageConsentVersion})`
                                        : ''
                                    }`
                                  : 'LGPD: Sem autorização para divulgação pública'}
                              </span>
                              {(item.sharedEvidenceCount || 0) > 1 && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D]">
                                  <Users className="w-3.5 h-3.5 shrink-0" />
                                  Foto coletiva enviada por {item.sharedEvidenceCount} participantes
                                </span>
                              )}
                            </div>

                            {/* Metadados de auditoria / conferência */}
                            {(item.reviewedBy || item.reviewedAt || item.reversedAt) && (
                              <div className="p-3 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] text-xs text-tutu-muted flex flex-wrap gap-x-4 gap-y-1.5">
                                {item.reviewedBy && (
                                  <span>
                                    Conferido por: <strong className="text-tutu-light">{item.reviewedBy}</strong>
                                  </span>
                                )}
                                {item.reviewedAt && (
                                  <span>
                                    Data/hora da conferência: <strong className="text-tutu-light">{formatIsoBrasilia(item.reviewedAt)}</strong>
                                  </span>
                                )}
                                {typeof item.reversedPoints === 'number' && item.reversedPoints > 0 && (
                                  <span className="text-[#B91C1C] font-bold">
                                    Estorno efetivo: -{formatPoints(item.reversedPoints)}
                                  </span>
                                )}
                              </div>
                            )}

                            {item.status === 'Rejeitada' && item.rejectionReason && (
                              <div className="alert-danger text-sm">
                                <span className="font-bold block mb-0.5">Justificativa administrativa da rejeição:</span>
                                <span className="break-words">{item.rejectionReason}</span>
                              </div>
                            )}

                            <div className="p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] text-sm sm:text-base text-tutu-light flex items-start gap-2.5 leading-relaxed">
                              <FileCheck className="w-5 h-5 text-tutu-highlight shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <span className="font-bold text-tutu-highlight text-xs uppercase tracking-wider block mb-0.5">
                                  Evidência Registrada
                                </span>
                                <span className="break-words whitespace-pre-wrap">{item.evidenceDescription}</span>
                              </div>
                            </div>

                            {item.evidenceFiles && item.evidenceFiles.length > 1 ? (
                              <div className="p-4 rounded-xl bg-[#F5F3FF] border border-[#D2CEFA] space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-sm font-bold text-tutu-highlight flex items-center gap-1.5">
                                    <ImageIcon className="w-4 h-4 shrink-0" />
                                    <span>
                                      Conjunto de Evidências ({item.evidenceFiles.length} imagens na mesma conclusão)
                                    </span>
                                  </span>
                                </div>
                                <div className="space-y-2.5">
                                  {item.evidenceFiles.map((ef) => {
                                    const fileKey = `${item.id}:${ef.id}`;
                                    return (
                                      <div
                                        key={ef.id}
                                        className="p-3 rounded-xl bg-white border border-[#E4E6F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <span className="px-2.5 py-1 rounded-lg bg-[#EDE9FF] border border-[#C7C2FA] text-tutu-highlight text-xs font-bold shrink-0">
                                            Foto {ef.fileOrder}
                                          </span>
                                          <div className="min-w-0">
                                            <div className="text-sm font-semibold text-tutu-light break-all">
                                              {ef.fileName}
                                            </div>
                                            <div className="text-xs text-tutu-muted">
                                              {ef.mimeType} • {formatEvidenceSize(ef.sizeBytes)}
                                            </div>
                                          </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                                          {ef.mimeType.startsWith('image/') && (
                                            <button
                                              type="button"
                                              onClick={() => handleOpenEvidence(item, 'view', ef)}
                                              disabled={loadingEvidenceId === fileKey}
                                              className="min-h-[44px] flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-[#EDE9FF] border border-[#C7C2FA] text-tutu-highlight hover:bg-[#E2DCFF] text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                                            >
                                              {loadingEvidenceId === fileKey ? (
                                                <Loader2 className="w-4 h-4 animate-spin" />
                                              ) : (
                                                <Eye className="w-4 h-4" />
                                              )}
                                              <span>Visualizar</span>
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() => handleOpenEvidence(item, 'download', ef)}
                                            disabled={loadingEvidenceId === fileKey}
                                            className="min-h-[44px] flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-[#FAF9FF] border border-[#D2CEFA] text-tutu-light hover:border-tutu-highlight text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                                          >
                                            {loadingEvidenceId === fileKey ? (
                                              <Loader2 className="w-4 h-4 animate-spin" />
                                            ) : (
                                              <Download className="w-4 h-4 text-tutu-highlight" />
                                            )}
                                            <span>Baixar</span>
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            ) : item.hasFile && (
                              <div className="p-4 rounded-xl bg-[#F5F3FF] border border-[#D2CEFA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {item.evidenceMimeType?.startsWith('image/') ? (
                                    <ImageIcon className="w-5 h-5 text-tutu-highlight shrink-0" />
                                  ) : item.evidenceMimeType?.startsWith('video/') ? (
                                    <Film className="w-5 h-5 text-tutu-highlight shrink-0" />
                                  ) : item.evidenceMimeType === 'application/pdf' ? (
                                    <FileText className="w-5 h-5 text-tutu-highlight shrink-0" />
                                  ) : (
                                    <Paperclip className="w-5 h-5 text-tutu-highlight shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold text-tutu-light break-all">
                                      {item.evidenceFileName || 'Arquivo anexado'}
                                    </div>
                                    <div className="text-xs text-tutu-muted">
                                      {item.evidenceMimeType || 'application/octet-stream'} •{' '}
                                      {formatEvidenceSize(item.evidenceSizeBytes)}
                                      {item.evidenceDurationSeconds
                                        ? ` • Duração: ${item.evidenceDurationSeconds}s`
                                        : ''}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  {(item.evidenceMimeType?.startsWith('image/') ||
                                    item.evidenceMimeType?.startsWith('video/')) && (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEvidence(item, 'view')}
                                      disabled={loadingEvidenceId === item.id}
                                      className="min-h-[44px] flex-1 sm:flex-none px-4 py-2 rounded-xl bg-[#EDE9FF] border border-[#C7C2FA] text-tutu-highlight hover:bg-[#E2DCFF] text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                                    >
                                      {loadingEvidenceId === item.id ? (
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                      ) : (
                                        <Eye className="w-4 h-4" />
                                      )}
                                      <span>
                                        {item.evidenceMimeType?.startsWith('video/')
                                          ? 'Reproduzir Vídeo'
                                          : 'Visualizar Imagem'}
                                      </span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleOpenEvidence(item, 'download')}
                                    disabled={loadingEvidenceId === item.id}
                                    className="min-h-[44px] flex-1 sm:flex-none px-4 py-2 rounded-xl bg-white border border-[#D2CEFA] text-tutu-light hover:border-tutu-highlight text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                                  >
                                    {loadingEvidenceId === item.id ? (
                                      <Loader2 className="w-4 h-4 animate-spin" />
                                    ) : (
                                      <Download className="w-4 h-4 text-tutu-highlight" />
                                    )}
                                    <span>
                                      {item.evidenceMimeType === 'application/pdf'
                                        ? 'Baixar PDF'
                                        : 'Baixar Arquivo'}
                                    </span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Coluna de Pontuação e Ações Administrativas */}
                          <div className="flex flex-col gap-2.5 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-[#E4E6F5] lg:min-w-[230px]">
                            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] text-sm">
                              <span className="text-tutu-muted font-medium">Pontuação</span>
                              <span className="font-display font-bold text-base text-tutu-highlight flex items-center gap-1">
                                <Zap className="w-4 h-4 shrink-0" />+{formatPoints(item.pointsAwarded)}
                              </span>
                            </div>

                            {typeof item.reversedPoints === 'number' && item.reversedPoints > 0 && (
                              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FEF2F2] border border-[#FCA5A5] text-sm">
                                <span className="text-[#991B1B] font-medium">Estornado</span>
                                <span className="font-display font-bold text-base text-[#B91C1C]">
                                  -{formatPoints(item.reversedPoints)}
                                </span>
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => void handleApproveEvidence(item)}
                              disabled={item.status !== 'Pendente' || approvingId === item.id}
                              className="min-h-[48px] px-4 py-2.5 rounded-xl btn-tutu-lime text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-45"
                              title="Homologar evidência na conferência final sem duplicar pontos"
                            >
                              {approvingId === item.id ? (
                                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                              )}
                              <span>{item.status === 'Aprovada' ? 'Conferida' : 'Aprovar Conferência'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setRejectTarget(item);
                                setRejectionReason('');
                                setRejectError(null);
                              }}
                              disabled={!canRejectAndReverse}
                              className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FCA5A5] text-[#B91C1C] text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-45 transition-colors"
                            >
                              <XCircle className="w-4 h-4 shrink-0" />
                              <span>{item.status === 'Rejeitada' ? 'Já Estornada' : 'Rejeitar e Estornar'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setDisqualifyTarget({
                                  participantId: item.participantId,
                                  participantName: item.participantName,
                                });
                                setDisqualifyReason('');
                                setDisqualifyConfirmed(false);
                                setDisqualifyError(null);
                              }}
                              disabled={isParticipantDisqualified}
                              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-[#FEF2F2] border border-[#FCA5A5] text-[#991B1B] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45 transition-colors"
                            >
                              <Ban className="w-4 h-4 shrink-0" />
                              <span>
                                {isParticipantDisqualified
                                  ? 'Já Desclassificado'
                                  : 'Desclassificar Participante'}
                              </span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Visualização Segura de Imagem / Vídeo */}
      {previewModal && (
        <div className="fixed inset-0 z-50 bg-[#1E1B3A]/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="tutu-card max-w-4xl w-full p-4 sm:p-6 space-y-4 border-2 border-[#C7C2FA]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-tutu-highlight block break-words">
                  {previewModal.participantName} — {previewModal.missionTitle}
                </span>
                <h3 className="font-display font-bold text-base sm:text-lg text-tutu-light break-all">
                  {previewModal.fileName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewModal.url);
                  setPreviewModal(null);
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F2F0FF] text-sm font-semibold text-tutu-light hover:text-tutu-highlight flex items-center gap-1.5 shrink-0"
              >
                <X className="w-4 h-4" />
                <span>Fechar</span>
              </button>
            </div>
            <div className="rounded-xl overflow-hidden bg-[#1E1B3A] border border-[#E4E6F5] flex items-center justify-center max-h-[75vh]">
              {previewModal.mimeType.startsWith('video/') ? (
                <video
                  src={previewModal.url}
                  controls
                  playsInline
                  className="max-h-[75vh] w-full object-contain"
                />
              ) : (
                <img
                  src={previewModal.url}
                  alt={previewModal.fileName}
                  className="max-h-[75vh] w-auto object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Rejeição e Estorno Automático */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-[#1E1B3A]/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleConfirmReject(e)}
            className="tutu-card max-w-lg w-full p-5 sm:p-6 space-y-4 border-2 border-[#FCA5A5]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-[#B91C1C] block">
                  Rejeitar Evidência e Estornar Missão
                </span>
                <h3 className="font-display font-bold text-lg text-tutu-light break-words">
                  {rejectTarget.participantName} — {rejectTarget.missionTitle}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSubmittingReject}
                onClick={() => setRejectTarget(null)}
                className="min-w-[44px] min-h-[44px] p-2 rounded-xl bg-[#F2F0FF] text-tutu-light hover:text-tutu-highlight flex items-center justify-center shrink-0 disabled:opacity-40"
                aria-label="Fechar modal de rejeição"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="alert-warning text-sm leading-relaxed">
              Esta ação registrará transações compensatórias estornando exclusivamente os pontos creditados por esta missão ({formatPoints(rejectTarget.pointsAwarded)}), recalculando o Ranking Geral e o Ranking Diário sem afetar outras missões válidas.
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-tutu-light">
                Justificativa administrativa obrigatória (exibida ao participante) *
              </label>
              <textarea
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Ex.: A foto não comprova a atividade no estande ou está ilegível."
                className="input-tutu text-base"
              />
            </div>

            {rejectError && (
              <div className="alert-danger text-sm flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{rejectError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isSubmittingReject}
                onClick={() => setRejectTarget(null)}
                className="min-h-[48px] px-5 py-2.5 rounded-xl btn-tutu-outline text-sm font-semibold disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmittingReject}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSubmittingReject && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Confirmar Rejeição e Estorno</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Desclassificação Administrativa (separada do estorno) */}
      {disqualifyTarget && (
        <div className="fixed inset-0 z-50 bg-[#1E1B3A]/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleConfirmDisqualify(e)}
            className="tutu-card max-w-lg w-full p-5 sm:p-6 space-y-4 border-2 border-[#EF4444]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-[#B91C1C] block">
                  Medida Administrativa Grave • Desclassificação
                </span>
                <h3 className="font-display font-bold text-lg text-tutu-light break-words">
                  Desclassificar {disqualifyTarget.participantName}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSubmittingDisqualify}
                onClick={() => setDisqualifyTarget(null)}
                className="min-w-[44px] min-h-[44px] p-2 rounded-xl bg-[#F2F0FF] text-tutu-light hover:text-tutu-highlight flex items-center justify-center shrink-0 disabled:opacity-40"
                aria-label="Fechar modal de desclassificação"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="alert-danger text-sm leading-relaxed">
              O participante será removido imediatamente do Ranking Geral e do Ranking Diário e ficará impedido de iniciar missões ou enviar evidências. Todo o histórico permanecerá preservado para auditoria.
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-tutu-light">
                Justificativa administrativa obrigatória (mínimo 5 caracteres) *
              </label>
              <textarea
                rows={3}
                required
                value={disqualifyReason}
                onChange={(e) => setDisqualifyReason(e.target.value)}
                placeholder="Ex.: Fraude recorrente identificada na conferência de evidências."
                className="input-tutu text-base"
              />
            </div>

            <label className="flex items-start gap-3 text-sm text-tutu-light cursor-pointer p-3.5 rounded-xl bg-[#FAF9FF] border border-[#D2CEFA]">
              <input
                type="checkbox"
                checked={disqualifyConfirmed}
                onChange={(e) => setDisqualifyConfirmed(e.target.checked)}
                className="mt-1 w-5 h-5 accent-[#DC2626] shrink-0"
              />
              <span className="leading-relaxed">
                Confirmo explicitamente a desclassificação administrativa deste participante e estou ciente de que a ação é registrada com meu usuário e data/hora.
              </span>
            </label>

            {disqualifyError && (
              <div className="alert-danger text-sm flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{disqualifyError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isSubmittingDisqualify}
                onClick={() => setDisqualifyTarget(null)}
                className="min-h-[48px] px-5 py-2.5 rounded-xl btn-tutu-outline text-sm font-semibold disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmittingDisqualify || !disqualifyConfirmed}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSubmittingDisqualify && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Confirmar Desclassificação</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
