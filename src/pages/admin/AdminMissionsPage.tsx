import React, { useEffect, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp, Clock, Download, Edit3, Paperclip, Plus, Power, RefreshCw, Save, Trash2, Zap } from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import { EvidenceRequirementType, Mission, MissionCategory, MissionStatus } from '../../types';
import { CategoryPill, MissionStatusBadge } from '../../components/UI';
import { downloadCsv } from '../../utils/csvExport';
import { formatPoints } from '../../utils/formatters';
import { apiRequestWithStatus } from '../../services/apiClient';

interface AdminTimersResponse {
  defaultTimerMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  missions: {
    id: string;
    title: string;
    sequenceOrder: number;
    timerMinutes: number | null;
    effectiveTimerMinutes: number;
    source: 'individual' | 'global';
  }[];
}

export const AdminMissionsPage: React.FC = () => {
  const {
    missions,
    startups,
    createMission,
    updateMission,
    toggleMissionActive,
    deleteMission,
    notify,
  } = useAppStore();

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startupId, setStartupId] = useState(startups[0]?.id || 'st-tutu');
  const [category, setCategory] = useState<MissionCategory>('Visitação');
  const [points, setPoints] = useState(250);
  const [estimatedTime, setEstimatedTime] = useState('4 min');
  const [period, setPeriod] = useState('24 a 26/11/2026');
  const [completionCriteria, setCompletionCriteria] = useState('');
  const [status, setStatus] = useState<MissionStatus>('Disponível');
  const [timerEnabled, setTimerEnabled] = useState<boolean>(true);
  const [timerMinutes, setTimerMinutes] = useState<string>('');
  const [missionType, setMissionType] = useState<'official' | 'extra'>('official');
  const [sequenceOrder, setSequenceOrder] = useState<number | ''>(5);
  const [trackId, setTrackId] = useState<string>('');
  const [relativeWeight, setRelativeWeight] = useState<number>(10);
  const [requiresEvidence, setRequiresEvidence] = useState<boolean>(false);
  const [evidenceType, setEvidenceType] = useState<EvidenceRequirementType>('photo');
  const [maxVideoSeconds, setMaxVideoSeconds] = useState<string>('');
  const [availableFrom, setAvailableFrom] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [timersExpanded, setTimersExpanded] = useState<boolean>(false);

  const formatScheduledDateTime = (iso?: string | null): { label: string; isFuture: boolean } | null => {
    if (!iso) return null;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return null;
    const formatted = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
    return { label: formatted, isFuture: ms > Date.now() };
  };

  const TRACK_ORDER: Record<string, number> = {
    dia_do_ex: 0,
    ex_devedor: 1,
    sign: 2,
    editora_escreva: 3,
    bonus: 4,
  };
  const TRACK_LABELS: Record<string, string> = {
    dia_do_ex: 'Dia do Ex',
    ex_devedor: 'Ex Devedor',
    sign: 'Sign',
    editora_escreva: 'Editora Escreva',
    bonus: 'Missões Bônus',
  };

  const sortMissionsByTrackAndSequence = (list: Mission[]): Mission[] =>
    [...list].sort((a, b) => {
      const aActive = a.active ? 0 : 1;
      const bActive = b.active ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      const aTrack = a.trackId ? (TRACK_ORDER[a.trackId] ?? 50) : 99;
      const bTrack = b.trackId ? (TRACK_ORDER[b.trackId] ?? 50) : 99;
      if (aTrack !== bTrack) return aTrack - bTrack;
      const startupCmp = (a.startupName || '').localeCompare(b.startupName || '');
      if (startupCmp !== 0) return startupCmp;
      const aSeq = a.sequenceOrder ?? 9999;
      const bSeq = b.sequenceOrder ?? 9999;
      if (aSeq !== bSeq) return aSeq - bSeq;
      return a.title.localeCompare(b.title);
    });

  const activeMissions = sortMissionsByTrackAndSequence(missions.filter((m) => m.active));
  const inactiveMissions = sortMissionsByTrackAndSequence(missions.filter((m) => !m.active));
  const filteredMissions =
    statusFilter === 'active'
      ? activeMissions
      : statusFilter === 'inactive'
      ? inactiveMissions
      : sortMissionsByTrackAndSequence(missions);

  const maxSequence = missions
    .filter((m) => m.sequenceOrder !== null && m.sequenceOrder !== undefined)
    .reduce((max, m) => Math.max(max, Number(m.sequenceOrder) || 0), 0);
  const nextSuggestedSequence = maxSequence + 1;

  // Estados da Configuração de Cronômetros (Etapa 3)
  const [defaultTimerMinutes, setDefaultTimerMinutes] = useState<number>(5);
  const [missionTimersMap, setMissionTimersMap] = useState<Record<string, string>>({});
  const [isSavingTimers, setIsSavingTimers] = useState<boolean>(false);
  const [isLoadingTimers, setIsLoadingTimers] = useState<boolean>(false);

  const loadTimersConfig = async () => {
    setIsLoadingTimers(true);
    const res = await apiRequestWithStatus<AdminTimersResponse>('/admin/timers');
    setIsLoadingTimers(false);
    if (res.ok && res.data) {
      setDefaultTimerMinutes(res.data.defaultTimerMinutes);
      const map: Record<string, string> = {};
      for (const m of res.data.missions) {
        map[m.id] = m.timerMinutes !== null ? String(m.timerMinutes) : '';
      }
      setMissionTimersMap(map);
    }
  };

  useEffect(() => {
    void loadTimersConfig();
  }, [missions]);

  const handleSaveTimers = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingTimers(true);

    const formattedMissionTimers: Record<string, number | null> = {};
    for (const [mId, strVal] of Object.entries(missionTimersMap)) {
      if (strVal.trim() === '') {
        formattedMissionTimers[mId] = null;
      } else {
        const val = Math.trunc(Number(strVal));
        formattedMissionTimers[mId] = isNaN(val) ? null : Math.max(1, Math.min(30, val));
      }
    }

    const res = await apiRequestWithStatus<{ success: boolean; message: string; error?: string }>(
      '/admin/timers',
      {
        method: 'PUT',
        body: JSON.stringify({
          defaultTimerMinutes: Math.max(1, Math.min(30, defaultTimerMinutes)),
          missionTimers: formattedMissionTimers,
        }),
      }
    );
    setIsSavingTimers(false);

    if (res.ok && res.data?.success) {
      notify('Cronômetros Atualizados', res.data.message, 'success');
      void loadTimersConfig();
    } else {
      notify('Erro ao Atualizar', res.error || 'Falha ao salvar cronômetros.', 'error');
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setStartupId(startups[0]?.id || 'st-tutu');
    setCategory('Visitação');
    setPoints(250);
    setEstimatedTime('4 min');
    setPeriod('24 a 26/11/2026');
    setCompletionCriteria('Leitura do QR Code no estande ou validação pela equipe.');
    setStatus('Disponível');
    setTimerEnabled(true);
    setTimerMinutes('');
    setMissionType('official');
    setSequenceOrder(nextSuggestedSequence);
    setTrackId('bonus');
    setRelativeWeight(20);
    setRequiresEvidence(true);
    setEvidenceType('photo');
    setMaxVideoSeconds('');
    setAvailableFrom('');
    setShowForm(true);
  };

  const openEdit = (m: Mission) => {
    setEditingId(m.id);
    setTitle(m.title);
    setDescription(m.description);
    setStartupId(m.startupId);
    setCategory(m.category);
    setPoints(m.points);
    setEstimatedTime(m.estimatedTime);
    setPeriod(m.period);
    setCompletionCriteria(m.completionCriteria);
    setStatus(m.status);
    setTimerEnabled(m.timerEnabled !== false);
    setTimerMinutes(m.timerMinutes !== null && m.timerMinutes !== undefined ? String(m.timerMinutes) : '');
    if (m.sequenceOrder !== null && m.sequenceOrder !== undefined) {
      setMissionType('official');
      setSequenceOrder(m.sequenceOrder);
    } else {
      setMissionType('extra');
      setSequenceOrder('');
    }
    setTrackId(m.trackId || '');
    setRelativeWeight(m.relativeWeight ?? 10);
    setRequiresEvidence(Boolean(m.requiresEvidence));
    setEvidenceType(m.evidenceType || 'photo');
    setMaxVideoSeconds(
      m.maxVideoSeconds !== null && m.maxVideoSeconds !== undefined
        ? String(m.maxVideoSeconds)
        : ''
    );
    setAvailableFrom(m.availableFrom ? m.availableFrom.slice(0, 16) : '');
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenStartup = startups.find((s) => s.id === startupId);
    const startupName = chosenStartup ? chosenStartup.name : 'Tutu (Ex Devedor)';
    const parsedTimerMinutes =
      timerMinutes.trim() === '' ? null : Math.max(1, Math.min(30, Number(timerMinutes)));

    if (missionType === 'official') {
      if (sequenceOrder === '' || Number(sequenceOrder) < 1) {
        notify(
          'Ordem Sequencial Obrigatória',
          'Informe a posição da missão no circuito oficial (número inteiro positivo).',
          'error'
        );
        return;
      }
      const orderNum = Number(sequenceOrder);
      const duplicate = missions.find(
        (m) =>
          m.id !== editingId &&
          m.sequenceOrder === orderNum &&
          (m.trackId || '') === (trackId || '')
      );
      if (duplicate) {
        notify(
          'Posição Já Ocupada',
          `A posição ${orderNum} nesta trilha já está ocupada pela missão "${duplicate.title}". Escolha outro número ou selecione "Missão Extra".`,
          'error'
        );
        return;
      }
    }

    const parsedMaxVideo =
      maxVideoSeconds.trim() === '' ? null : Math.max(1, Math.min(300, Math.trunc(Number(maxVideoSeconds))));

    const payload = {
      title,
      description,
      startupId,
      startupName,
      category,
      points: Number(points),
      estimatedTime,
      period,
      completionCriteria,
      status,
      active: true,
      timerEnabled,
      timerMinutes: timerEnabled ? parsedTimerMinutes : null,
      missionType,
      sequenceOrder: missionType === 'official' ? Number(sequenceOrder) : undefined,
      trackId: trackId || null,
      relativeWeight: Math.max(1, Math.trunc(Number(relativeWeight) || 10)),
      requiresEvidence,
      evidenceType: requiresEvidence ? evidenceType : undefined,
      maxVideoSeconds:
        requiresEvidence && (evidenceType === 'video' || evidenceType === 'photo_or_video')
          ? parsedMaxVideo
          : null,
      availableFrom: availableFrom.trim()
        ? `${availableFrom.trim()}:00-03:00`.replace(/:00:00-03:00$/, ':00-03:00')
        : null,
    };

    setIsSubmitting(true);
    try {
      if (editingId) {
        const res = await updateMission(editingId, payload);
        if (res.ok) {
          setShowForm(false);
        }
      } else {
        const res = await createMission(payload);
        if (res.ok) {
          setShowForm(false);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-widest text-tutu-highlight">
            Motor de Gamificação
          </span>
          <h1 className="font-display font-bold text-2xl sm:text-3xl lg:text-4xl text-tutu-light leading-tight">
            Gestão de Missões
          </h1>
          <p className="body-fluid text-tutu-muted max-w-3xl">
            Crie, edite, ative ou desative missões e configure pontuação, categoria, organização vinculada, agendamento e critérios de conclusão.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 self-start shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `missoes-${new Date().toISOString().slice(0, 10)}.csv`,
                ['ID', 'Ordem', 'Título', 'Startup', 'Categoria', 'Pontos', 'Tipo', 'Ativa', 'Período'],
                filteredMissions.map((m) => [
                  m.id,
                  m.sequenceOrder ?? '',
                  m.title,
                  m.startupName,
                  m.category,
                  m.points,
                  m.sequenceOrder !== null && m.sequenceOrder !== undefined ? 'Oficial' : 'Extra',
                  m.active ? 'Sim' : 'Não',
                  m.period,
                ])
              )
            }
            className="min-h-[48px] px-4 py-3 rounded-xl btn-tutu-outline text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[48px] px-5 py-3 rounded-xl btn-tutu-lime text-sm font-bold flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Criar Nova Missão</span>
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="tutu-card p-5 sm:p-8 space-y-6 border-2 border-[#C7C2FA]"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E4E6F5]">
            <h2 className="font-display font-bold text-xl sm:text-2xl text-tutu-light">
              {editingId ? 'Editar Missão' : 'Nova Missão'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F2F0FF] text-sm font-semibold text-tutu-light hover:text-tutu-highlight"
            >
              Cancelar
            </button>
          </div>

          {/* Seção 1: Tipo de Missão (Circuito Oficial vs. Missão Extra) */}
          <div className="p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-tutu-highlight">
                1. Tipo de Missão *
              </label>
              <span className="text-xs font-medium text-tutu-muted">
                {missionType === 'official' ? 'Participa do Circuito Oficial' : 'Missão Extra / Fora do Circuito'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setMissionType('official');
                  if (sequenceOrder === '') setSequenceOrder(nextSuggestedSequence);
                }}
                className={`min-h-[76px] p-3.5 rounded-xl border-2 text-left transition-all flex items-start gap-3 ${
                  missionType === 'official'
                    ? 'bg-[#F5F3FF] border-tutu-lime text-tutu-light shadow-sm'
                    : 'bg-white border-[#E4E6F5] text-tutu-muted hover:border-[#C7C2FA]'
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                    missionType === 'official' ? 'border-tutu-lime bg-tutu-lime' : 'border-[#C7C2FA]'
                  }`}
                >
                  {missionType === 'official' && <div className="w-2 h-2 rounded-full bg-white" />}
                </div>
                <div>
                  <div className="text-sm font-bold text-tutu-light">Circuito Oficial</div>
                  <div className="text-xs text-tutu-muted mt-0.5 leading-relaxed">
                    Participa da jornada sequencial progressiva do evento.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMissionType('extra');
                  setSequenceOrder('');
                }}
                className={`min-h-[76px] p-3.5 rounded-xl border-2 text-left transition-all flex items-start gap-3 ${
                  missionType === 'extra'
                    ? 'bg-[#F5F3FF] border-tutu-lime text-tutu-light shadow-sm'
                    : 'bg-white border-[#E4E6F5] text-tutu-muted hover:border-[#C7C2FA]'
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                    missionType === 'extra' ? 'border-tutu-lime bg-tutu-lime' : 'border-[#C7C2FA]'
                  }`}
                >
                  {missionType === 'extra' && <div className="w-2 h-2 rounded-full bg-white" />}
                </div>
                <div>
                  <div className="text-sm font-bold text-tutu-light">Missão Extra</div>
                  <div className="text-xs text-tutu-muted mt-0.5 leading-relaxed">
                    Desafio independente. Não entra no circuito sequencial nem altera a reserva de pontos.
                  </div>
                </div>
              </button>
            </div>

            {/* Configuração Condicional da Posição Sequencial */}
            {missionType === 'official' ? (
              <div className="pt-3 border-t border-[#E4E6F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <label className="block text-sm font-semibold text-tutu-highlight">
                    Ordem Sequencial no Circuito *
                  </label>
                  <span className="text-xs text-tutu-muted">
                    Próxima posição sugerida: <strong className="text-tutu-light">{nextSuggestedSequence}</strong>. Não pode duplicar posições existentes.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    required
                    min={1}
                    value={sequenceOrder}
                    onChange={(e) =>
                      setSequenceOrder(e.target.value === '' ? '' : Math.max(1, Number(e.target.value)))
                    }
                    className="input-tutu text-base min-h-[44px] w-24 text-center font-bold text-tutu-highlight"
                  />
                  <span className="text-sm text-tutu-muted">º na sequência</span>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-white border border-[#E4E6F5] text-xs text-tutu-muted flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-tutu-lime shrink-0" />
                <span>Esta missão não recebe ordem sequencial (sequence_order = NULL) e fica sob gestão administrativa.</span>
              </div>
            )}
          </div>

          {/* Seção 2: Identificação & Organização */}
          <div className="space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-tutu-highlight block">
              2. Identificação &amp; Organização
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Título da Missão *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="input-tutu text-base min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Startup / Organização Relacionada</label>
                <select
                  value={startupId}
                  onChange={(e) => setStartupId(e.target.value)}
                  className="input-tutu text-base min-h-[44px]"
                >
                  {startups.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Seção 3: Pontuação, Agendamento & Parâmetros */}
          <div className="space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-tutu-highlight block">
              3. Pontuação, Agendamento &amp; Parâmetros
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Categoria</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as MissionCategory)}
                  className="input-tutu text-sm min-h-[44px]"
                >
                  <option value="Visitação">Visitação</option>
                  <option value="Experimentação">Experimentação</option>
                  <option value="Quiz">Quiz</option>
                  <option value="Compartilhamento">Compartilhamento</option>
                  <option value="Bônus">Bônus</option>
                  <option value="Missão surpresa">Missão surpresa</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Trilha</label>
                <select
                  value={trackId}
                  onChange={(e) => setTrackId(e.target.value)}
                  className="input-tutu text-sm min-h-[44px]"
                >
                  <option value="">Padrão (Circuito Geral)</option>
                  <option value="dia_do_ex">Dia do Ex</option>
                  <option value="ex_devedor">Ex Devedor</option>
                  <option value="sign">Sign</option>
                  <option value="editora_escreva">Editora Escreva</option>
                  <option value="bonus">Missões Bônus</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Peso Relativo</label>
                <input
                  type="number"
                  required
                  min={1}
                  step={1}
                  value={relativeWeight}
                  onChange={(e) => setRelativeWeight(Math.max(1, Number(e.target.value)))}
                  className="input-tutu text-base min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Pontuação</label>
                <input
                  type="number"
                  required
                  min={50}
                  step={50}
                  value={points}
                  onChange={(e) => setPoints(Number(e.target.value))}
                  className="input-tutu text-base min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Período</label>
                <input
                  type="text"
                  required
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="input-tutu text-base min-h-[44px]"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-1">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-sm font-semibold text-tutu-light">
                    Liberar a partir de (Brasília)
                  </label>
                  {availableFrom && (
                    <button
                      type="button"
                      onClick={() => setAvailableFrom('')}
                      className="text-xs font-semibold text-tutu-highlight hover:underline"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <input
                  type="datetime-local"
                  value={availableFrom}
                  onChange={(e) => setAvailableFrom(e.target.value)}
                  className="input-tutu text-sm min-h-[44px]"
                />
                <span className="text-xs text-tutu-muted block mt-1">
                  Opcional. Bloqueia a missão até a data/hora escolhida.
                </span>
              </div>
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Estado Inicial</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as MissionStatus)}
                  className="input-tutu text-sm min-h-[44px]"
                >
                  <option value="Disponível">Disponível</option>
                  <option value="Em andamento">Em andamento</option>
                  <option value="Aguardando validação">Aguardando validação</option>
                  <option value="Concluída">Concluída</option>
                  <option value="Bloqueada">Bloqueada</option>
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-sm font-semibold text-tutu-light">
                    Cronômetro (1 a 30 min)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-tutu-highlight cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={timerEnabled}
                      onChange={(e) => setTimerEnabled(e.target.checked)}
                      className="w-4 h-4 accent-[#5B5CE6] rounded cursor-pointer"
                    />
                    <span>Ativar</span>
                  </label>
                </div>
                <input
                  type="number"
                  min={1}
                  max={30}
                  disabled={!timerEnabled}
                  placeholder={timerEnabled ? `Padrão (${defaultTimerMinutes} min)` : 'Sem cronômetro'}
                  value={timerEnabled ? timerMinutes : ''}
                  onChange={(e) => setTimerMinutes(e.target.value)}
                  className="input-tutu text-base min-h-[44px] disabled:opacity-55"
                />
                <span className="text-xs text-tutu-muted block mt-1">
                  {timerEnabled
                    ? `Em branco herda o padrão (${defaultTimerMinutes} min).`
                    : 'Cronômetro desativado para esta missão (envio direto).'}
                </span>
              </div>
            </div>
          </div>

          {/* Seção 4: Instruções & Critérios */}
          <div className="space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-tutu-highlight block">
              4. Descrição &amp; Critérios de Conclusão
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Descrição *</label>
                <textarea
                  rows={3}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="input-tutu text-base"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-tutu-light mb-1.5">Critérios de Conclusão *</label>
                <textarea
                  rows={3}
                  required
                  value={completionCriteria}
                  onChange={(e) => setCompletionCriteria(e.target.value)}
                  className="input-tutu text-base"
                />
              </div>
            </div>
          </div>

          {/* Seção 5: Configuração de Evidência Obrigatória */}
          <div className="p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-tutu-highlight shrink-0" />
                <label className="text-xs font-bold uppercase tracking-wider text-tutu-highlight">
                  5. Comprovação por Evidência
                </label>
              </div>
              <label className="min-h-[44px] inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={requiresEvidence}
                  onChange={(e) => setRequiresEvidence(e.target.checked)}
                  className="w-5 h-5 accent-[#5B5CE6] rounded cursor-pointer"
                />
                <span className="text-sm font-semibold text-tutu-light">
                  Exige envio de evidência obrigatória
                </span>
              </label>
            </div>

            {requiresEvidence ? (
              <div className="pt-3 border-t border-[#E4E6F5] grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-start">
                <div>
                  <label className="block text-sm font-semibold text-tutu-light mb-1.5">
                    Tipo de Evidência Aceita *
                  </label>
                  <select
                    value={evidenceType}
                    onChange={(e) => setEvidenceType(e.target.value as EvidenceRequirementType)}
                    className="input-tutu text-sm min-h-[44px]"
                  >
                    <option value="photo">Foto (JPG, JPEG, PNG, WEBP • 5 MB)</option>
                    <option value="print">Print de Tela (JPG, PNG, WEBP • 5 MB)</option>
                    <option value="video">Vídeo Obrigatório (MP4, MOV, WEBM • 25 MB)</option>
                    <option value="photo_or_video">Foto ou Vídeo (5 MB / 25 MB)</option>
                    <option value="text">Resposta em Texto</option>
                    <option value="file">Arquivo (PDF ou Imagem • 5 MB)</option>
                    <option value="both">Foto ou Arquivo (JPG, PNG, WEBP, PDF • 5 MB)</option>
                  </select>
                </div>
                {(evidenceType === 'video' || evidenceType === 'photo_or_video') && (
                  <div>
                    <label className="block text-sm font-semibold text-tutu-light mb-1.5">
                      Duração Máx. do Vídeo (seg)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      placeholder="Ex.: 60 ou 15"
                      value={maxVideoSeconds}
                      onChange={(e) => setMaxVideoSeconds(e.target.value)}
                      className="input-tutu text-base min-h-[44px]"
                    />
                  </div>
                )}
                <div className="text-xs text-tutu-muted leading-relaxed">
                  Imagens/PDF: até <strong className="text-tutu-light">5 MB</strong>. Vídeos: até <strong className="text-tutu-light">25 MB</strong> com validação de duração no servidor.
                </div>
              </div>
            ) : (
              <p className="text-sm text-tutu-muted">
                Esta missão pode ser concluída sem envio de anexo (fluxo padrão).
              </p>
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3 pt-2 border-t border-[#E4E6F5]">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[48px] px-5 py-3 rounded-xl btn-tutu-outline text-sm font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[48px] px-6 py-3 rounded-xl btn-tutu-lime text-sm font-bold disabled:opacity-50"
            >
              {isSubmitting ? 'Salvando...' : editingId ? 'Salvar Missão' : 'Adicionar Missão'}
            </button>
          </div>
        </form>
      )}

      {/* Card Recolhível de Configuração de Cronômetros & Bônus de Velocidade */}
      <div className="tutu-card border border-[#D2CEFA] overflow-hidden">
        <button
          type="button"
          onClick={() => setTimersExpanded((prev) => !prev)}
          aria-expanded={timersExpanded}
          className="w-full p-4 sm:p-5 bg-[#FAF9FF] hover:bg-[#F3F0FF] transition-colors flex items-center justify-between gap-3 text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#EDE9FF] border border-[#C7C2FA] flex items-center justify-center text-tutu-highlight shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base sm:text-lg text-tutu-light">
                Configuração de Cronômetros &amp; Bônus de Velocidade
              </h2>
              <p className="text-xs sm:text-sm text-tutu-muted">
                Padrão atual: <strong className="text-tutu-highlight">{defaultTimerMinutes} min</strong> • Toque para {timersExpanded ? 'recolher' : 'configurar tempos por missão'}
              </p>
            </div>
          </div>
          <span className="w-9 h-9 rounded-xl bg-white border border-[#D2CEFA] flex items-center justify-center text-tutu-highlight shrink-0">
            {timersExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </span>
        </button>

        {timersExpanded && (
          <div className="p-4 sm:p-6 space-y-4 border-t border-[#E4E6F5] bg-white">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-sm text-tutu-muted leading-relaxed">
                Defina o tempo padrão do evento (1 a 30 min) e sobreposições individuais por missão. As alterações valem apenas para missões iniciadas após o ajuste, preservando cronômetros já iniciados e registros de dias anteriores.
              </p>
              <button
                type="button"
                onClick={loadTimersConfig}
                disabled={isLoadingTimers}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FAF9FF] border border-[#D2CEFA] text-sm font-semibold text-tutu-light hover:border-tutu-highlight flex items-center gap-2 self-start sm:self-auto shrink-0"
                title="Recarregar do servidor"
              >
                <RefreshCw className={`w-4 h-4 text-tutu-highlight ${isLoadingTimers ? 'animate-spin' : ''}`} />
                <span>Atualizar</span>
              </button>
            </div>

            <form onSubmit={handleSaveTimers} className="space-y-4 pt-1">
              <div className="p-4 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-tutu-highlight">Tempo Padrão Global do Evento</div>
                  <div className="text-xs text-tutu-muted mt-0.5">
                    Aplicado a todas as missões sem tempo individual definido. Padrão inicial: 5 min.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={30}
                    required
                    value={defaultTimerMinutes}
                    onChange={(e) => setDefaultTimerMinutes(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
                    className="input-tutu text-base min-h-[44px] w-24 text-center font-bold text-tutu-highlight"
                  />
                  <span className="text-sm text-tutu-muted font-medium">minutos</span>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-sm font-semibold text-tutu-light">
                  Tempos Individuais por Missão Ativa ({activeMissions.length} missões)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {activeMissions.map((m) => {
                    const isCustom = (missionTimersMap[m.id] ?? '').trim() !== '';
                    const effective = isCustom ? Number(missionTimersMap[m.id]) : defaultTimerMinutes;
                    return (
                      <div
                        key={m.id}
                        className="p-3.5 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 pr-1">
                          <div className="text-sm font-semibold text-tutu-light break-words flex flex-wrap items-center gap-1.5">
                            <span>{m.title}</span>
                            {m.sequenceOrder ? (
                              <span className="text-xs font-bold text-tutu-highlight shrink-0">#{m.sequenceOrder}</span>
                            ) : (
                              <span className="text-xs text-tutu-muted shrink-0">(Extra)</span>
                            )}
                          </div>
                          <div className="text-xs text-tutu-muted flex items-center gap-1.5 mt-0.5">
                            <span>Efetivo: <strong className="text-tutu-highlight">{effective} min</strong></span>
                            <span>•</span>
                            <span>{isCustom ? 'Individual' : 'Padrão Global'}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min={1}
                            max={30}
                            placeholder={String(defaultTimerMinutes)}
                            value={missionTimersMap[m.id] ?? ''}
                            onChange={(e) =>
                              setMissionTimersMap((prev) => ({
                                ...prev,
                                [m.id]: e.target.value,
                              }))
                            }
                            className="input-tutu text-sm min-h-[44px] w-16 text-center"
                          />
                          <span className="text-xs text-tutu-muted">min</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={isSavingTimers}
                  className="min-h-[48px] w-full sm:w-auto px-5 py-3 rounded-xl btn-tutu-lime text-sm flex items-center justify-center gap-2 font-bold disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingTimers ? 'Salvando...' : 'Salvar Configurações de Cronômetro'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Filtro de Status do Catálogo (Padrão: Missões Ativas) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'active', label: 'Missões ativas', count: activeMissions.length },
              { id: 'inactive', label: 'Missões inativas', count: inactiveMissions.length },
              { id: 'all', label: 'Todas', count: missions.length },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-bold inline-flex items-center gap-2 transition-colors ${
                statusFilter === tab.id
                  ? 'bg-tutu-lime text-white shadow-sm'
                  : 'bg-white text-tutu-light hover:border-tutu-highlight border border-[#D2CEFA]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-2 py-0.5 rounded-md text-xs font-mono ${
                  statusFilter === tab.id
                    ? 'bg-white/20 text-white'
                    : 'bg-[#EDE9FF] text-tutu-highlight'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <span className="text-sm text-tutu-muted">
          Exibindo <strong className="text-tutu-highlight">{filteredMissions.length}</strong>{' '}
          {filteredMissions.length === 1 ? 'missão' : 'missões'}
          {statusFilter === 'active'
            ? ' ativas do catálogo oficial'
            : statusFilter === 'inactive'
            ? ' inativas (histórico preservado)'
            : ` no total (${activeMissions.length} ativas, ${inactiveMissions.length} inativas)`}
        </span>
      </div>

      {/* Missions Cards */}
      <div className="space-y-4">
        {filteredMissions.length === 0 ? (
          <div className="tutu-card p-8 text-center body-fluid text-tutu-muted border border-[#E4E6F5]">
            Nenhuma missão encontrada para o filtro selecionado.
          </div>
        ) : (
          filteredMissions.map((m) => {
            const scheduleInfo = formatScheduledDateTime(m.availableFrom);
            return (
              <div
                key={m.id}
                className={`tutu-card p-4 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-4 border ${
                  !m.active
                    ? 'opacity-80 bg-[#FAF9FF] border-[#E4E6F5]'
                    : 'bg-white border-[#D2CEFA]'
                }`}
              >
                <div className="space-y-2.5 max-w-3xl min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {m.active ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ECFDF5] border border-[#6EE7B7] text-[#065F46] text-xs font-bold uppercase tracking-wider">
                        Ativa
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-[#B91C1C] text-xs font-bold uppercase tracking-wider">
                        Inativa
                      </span>
                    )}

                    {scheduleInfo && (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                          scheduleInfo.isFuture
                            ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                            : 'bg-[#EDE9FF] border-[#C7C2FA] text-tutu-highlight'
                        }`}
                      >
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {scheduleInfo.isFuture ? 'Agendada' : 'Liberada desde'}: {scheduleInfo.label}
                        </span>
                      </span>
                    )}

                    {m.sequenceOrder !== null && m.sequenceOrder !== undefined ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EDE9FF] border border-[#C7C2FA] text-tutu-highlight text-xs font-bold">
                        <span className="w-1.5 h-1.5 rounded-full bg-tutu-highlight" />
                        <span>
                          {m.trackId && TRACK_LABELS[m.trackId]
                            ? `${TRACK_LABELS[m.trackId]} • Etapa ${String(m.sequenceOrder).padStart(2, '0')}`
                            : `Circuito Oficial • Etapa ${String(m.sequenceOrder).padStart(2, '0')}`}
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5F3FF] border border-[#E4E6F5] text-tutu-muted text-xs font-semibold">
                        <span>{!m.active ? 'Catálogo Legado' : 'Missão Extra'}</span>
                      </span>
                    )}

                    <CategoryPill category={m.category} />
                    <MissionStatusBadge status={m.status} />
                  </div>

                  <h3 className="font-display font-bold text-lg sm:text-xl text-tutu-light break-words leading-snug">
                    {m.title}
                  </h3>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-tutu-muted">
                    <span className="font-semibold text-tutu-light">{m.startupName}</span>
                    <span>•</span>
                    <span>{m.period}</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-tutu-highlight shrink-0" />
                      {m.timerEnabled === false
                        ? 'Sem cronômetro'
                        : m.timerMinutes
                        ? `${m.timerMinutes} min (individual)`
                        : `${defaultTimerMinutes} min (padrão)`}
                    </span>
                    {m.requiresEvidence && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#F5F3FF] border border-[#D2CEFA] text-tutu-highlight text-xs font-semibold">
                        <Paperclip className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Evidência:{' '}
                          {m.evidenceType === 'print'
                            ? 'Print'
                            : m.evidenceType === 'video'
                            ? `Vídeo${m.maxVideoSeconds ? ` (até ${m.maxVideoSeconds}s)` : ''}`
                            : m.evidenceType === 'photo_or_video'
                            ? `Foto ou Vídeo${m.maxVideoSeconds ? ` (até ${m.maxVideoSeconds}s)` : ''}`
                            : m.evidenceType === 'text'
                            ? 'Texto'
                            : m.evidenceType === 'file'
                            ? 'Arquivo'
                            : m.evidenceType === 'both'
                            ? 'Foto ou Arquivo'
                            : 'Foto'}
                        </span>
                      </span>
                    )}
                  </div>

                  <p className="body-fluid text-tutu-light/90 whitespace-pre-line break-words">
                    {m.description}
                  </p>
                  <p className="text-sm text-tutu-highlight font-medium break-words">
                    Critério: {m.completionCriteria}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end justify-between gap-3 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-[#E4E6F5] lg:min-w-[200px]">
                  <span className="px-3.5 py-2 rounded-xl bg-[#FAF9FF] border border-[#E4E6F5] font-display font-bold text-base text-tutu-highlight flex items-center justify-center gap-1.5">
                    <Zap className="w-4 h-4 shrink-0" />
                    {formatPoints(m.points)}
                  </span>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEdit(m)}
                      className="min-h-[44px] flex-1 sm:flex-none px-4 py-2 rounded-xl btn-tutu-primary text-sm font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Edit3 className="w-4 h-4 shrink-0" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleMissionActive(m.id)}
                      className="min-h-[44px] flex-1 sm:flex-none px-4 py-2 rounded-xl btn-tutu-outline text-sm font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Power className="w-4 h-4 shrink-0" />
                      <span>{m.active ? 'Desativar' : 'Ativar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMission(m.id)}
                      className="min-w-[44px] min-h-[44px] p-2.5 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] border border-[#FCA5A5] flex items-center justify-center transition-colors"
                      title="Excluir missão"
                      aria-label={`Excluir ${m.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
