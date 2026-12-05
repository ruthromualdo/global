import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Film,
  HelpCircle,
  History,
  Loader2,
  Paperclip,
  Play,
  Send,
  Sparkles,
  Trophy,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../hooks/useAppStore';
import { EvidenceFileItem, EvidenceRequirementType, Mission, MissionCompletion } from '../types';
import { CategoryPill, MissionStatusBadge } from '../components/UI';
import { MissionTimer } from '../components/MissionTimer';
import { InlineCameraCapture } from '../components/InlineCameraCapture';
import { formatPoints } from '../utils/formatters';
import { compressImageForUpload } from '../utils/imageCompressor';
import { fetchAuthenticatedEvidenceBlob } from '../services/apiClient';
import {
  CompletionCelebration,
  evaluateCircuitCompletion,
  loadSeenCompletionState,
  resolveCompletionCelebration,
  saveSeenCompletionState,
} from '../utils/completionStatus';
import { resolveEventIdentity } from '../utils/eventBranding';

const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_EVIDENCE_BYTES = 25 * 1024 * 1024;

function isScheduledMissionLocked(
  mission: Pick<Mission, 'availableFrom'>,
  nowMs: number = Date.now()
): boolean {
  if (!mission.availableFrom) return false;
  const parsed = Date.parse(mission.availableFrom);
  return Number.isFinite(parsed) && nowMs < parsed;
}

/**
 * Determina se os controles inline de envio de evidência (câmera, arquivo, texto e botão enviar)
 * devem ser exibidos no card da missão atual.
 * - Fluxo sequencial guiado: os controles de envio só aparecem após o participante clicar em
 *   "Iniciar missão" (status === 'Em andamento'), tanto em eventos sem cronômetro quanto com
 *   cronômetro, respeitando bloqueio por horário (`availableFrom`) e desclassificação.
 */
export function canRenderInlineEvidenceControls(
  mission: Pick<Mission, 'status' | 'timerEnabled' | 'availableFrom'>,
  isDisqualifiedUser: boolean,
  nowMs: number = Date.now()
): boolean {
  if (isDisqualifiedUser) return false;
  if (
    mission.status === 'Bloqueada' ||
    mission.status === 'Concluída' ||
    mission.status === 'Aguardando validação'
  ) {
    return false;
  }
  if (isScheduledMissionLocked(mission, nowMs)) {
    return false;
  }
  return mission.status === 'Em andamento';
}

function formatAvailableFromBrasilia(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(parsed));
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getEvidenceRequirementsLabel(
  type?: EvidenceRequirementType,
  maxVideoSeconds?: number | null
): string {
  const durHint = maxVideoSeconds ? ` até ${maxVideoSeconds}s` : '';
  if (type === 'text') return 'Resposta em texto (sem envio de arquivo)';
  if (type === 'print') return 'Print de tela (JPG, PNG ou WEBP • máx. 5 MB)';
  if (type === 'video') return `Vídeo obrigatório (MP4, MOV ou WEBM${durHint} • máx. 25 MB)`;
  if (type === 'photo_or_video')
    return `Foto/Print (máx. 5 MB) ou Vídeo (MP4, MOV, WEBM${durHint} • máx. 25 MB)`;
  if (type === 'file') return 'Arquivo (PDF, JPG, PNG ou WEBP • máx. 5 MB)';
  if (type === 'both') return 'Foto ou Arquivo (JPG, PNG, WEBP ou PDF • máx. 5 MB)';
  return 'Foto (JPG, JPEG, PNG ou WEBP • máx. 5 MB)';
}

function getEvidenceAcceptAttr(type?: EvidenceRequirementType): string {
  if (type === 'video') {
    return 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm';
  }
  if (type === 'photo_or_video') {
    return 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm';
  }
  if (type === 'file' || type === 'both') {
    return 'image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf';
  }
  return 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';
}

export const MissionsCenterPage: React.FC = () => {
  const {
    participant,
    startups,
    eventSettings,
    missions,
    validationQueue,
    startMission,
    completeMissionInstant,
    submitMissionEvidence,
    uploadMissionEvidence,
    uploadMissionEvidenceBatch,
    notify,
  } = useAppStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const identity = useMemo(
    () => resolveEventIdentity(eventSettings, startups),
    [eventSettings, startups]
  );

  // Filtra missões visíveis na experiência atual conforme organizações ativas
  // (sem apagar nem alterar registros históricos/inativos no banco)
  const visibleMissions = useMemo(
    () =>
      missions.filter(
        (m) =>
          m.active &&
          (identity.activeOrganizationIds.size === 0 ||
            identity.activeOrganizationIds.has(m.startupId)) &&
          (!identity.isSingleOrganization || m.trackId !== 'bonus')
      ),
    [missions, identity]
  );

  // Abas de trilhas derivadas dinamicamente das organizações e missões ativas
  const visibleTrackTabs = useMemo(() => {
    const activeTrackIds = new Set(
      visibleMissions
        .filter((m) => m.sequenceOrder !== null && m.sequenceOrder !== undefined && m.trackId)
        .map((m) => String(m.trackId))
    );
    const tabs: Array<{ id: string; label: string }> = [];
    for (const trackId of activeTrackIds) {
      if (trackId === 'bonus') {
        tabs.push({ id: 'bonus', label: 'Missões Bônus' });
      } else {
        const sample = visibleMissions.find((m) => m.trackId === trackId);
        const org = startups.find((s) => s.id === sample?.startupId);
        tabs.push({
          id: trackId,
          label: org?.name || sample?.startupName || trackId,
        });
      }
    }
    return tabs;
  }, [visibleMissions, startups]);

  const hasMultiTracks = visibleTrackTabs.length > 1;
  const queryTrack = searchParams.get('track');
  const defaultTrackId = visibleTrackTabs[0]?.id || 'ex_devedor';
  const [selectedTrackId, setSelectedTrackId] = useState<string>(
    queryTrack && visibleTrackTabs.some((t) => t.id === queryTrack) ? queryTrack : defaultTrackId
  );

  useEffect(() => {
    if (queryTrack && visibleTrackTabs.some((t) => t.id === queryTrack)) {
      setSelectedTrackId(queryTrack);
    } else if (
      visibleTrackTabs.length > 0 &&
      !visibleTrackTabs.some((t) => t.id === selectedTrackId)
    ) {
      setSelectedTrackId(visibleTrackTabs[0].id);
    }
  }, [queryTrack, visibleTrackTabs, selectedTrackId]);

  // Estados de modais interativos (Quiz / Evidência)
  const [activeQuizMission, setActiveQuizMission] = useState<Mission | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [evidenceMission, setEvidenceMission] = useState<Mission | null>(null);
  const [evidenceText, setEvidenceText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [selectedBatchFiles, setSelectedBatchFiles] = useState<
    Array<{ file: File; previewUrl: string }>
  >([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isPreparingMedia, setIsPreparingMedia] = useState(false);
  const [isUploadingEvidence, setIsUploadingEvidence] = useState(false);
  const [isInlineCameraOpen, setIsInlineCameraOpen] = useState(false);
  const [startingMissionId, setStartingMissionId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{ url: string; fileName: string } | null>(null);
  const [loadingEvidenceId, setLoadingEvidenceId] = useState<string | null>(null);
  const [showCompletedHistory, setShowCompletedHistory] = useState(false);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [activeCelebration, setActiveCelebration] = useState<CompletionCelebration>({
    kind: 'none',
  });

  useEffect(() => {
    return () => {
      if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    };
  }, [filePreviewUrl]);

  useEffect(() => {
    return () => {
      if (previewModal?.url) URL.revokeObjectURL(previewModal.url);
    };
  }, [previewModal]);

  const resetEvidenceModal = () => {
    if (filePreviewUrl) {
      URL.revokeObjectURL(filePreviewUrl);
    }
    selectedBatchFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setFilePreviewUrl(null);
    setSelectedFile(null);
    setSelectedBatchFiles([]);
    setUploadError(null);
    setIsPreparingMedia(false);
    setIsInlineCameraOpen(false);
    setEvidenceText('');
    setEvidenceMission(null);
  };

  const handleOpenOwnEvidence = async (
    submission: MissionCompletion,
    fileItem?: EvidenceFileItem
  ) => {
    const loadKey = fileItem ? `${submission.id}:${fileItem.id}` : submission.id;
    setLoadingEvidenceId(loadKey);
    const res = await fetchAuthenticatedEvidenceBlob(submission.id, fileItem?.id);
    setLoadingEvidenceId(null);

    if (!res.ok || !res.blob) {
      notify(
        'Não foi possível abrir a evidência',
        res.error || 'Erro ao carregar arquivo autenticado.',
        'error'
      );
      return;
    }

    const mime = res.mimeType || fileItem?.mimeType || submission.evidenceMimeType || '';
    const fileName = res.fileName || fileItem?.fileName || submission.evidenceFileName || 'evidencia';
    const blobUrl = URL.createObjectURL(res.blob);

    if (mime.startsWith('image/')) {
      setPreviewModal({ url: blobUrl, fileName });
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

  const validateImageForBatch = (file: File): string | null => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
      return `Arquivo "${file.name}" inválido: envie somente imagens nos formatos JPG, JPEG, PNG ou WEBP.`;
    }
    if (file.size > MAX_EVIDENCE_BYTES) {
      return `Arquivo "${file.name}" ultrapassa o limite máximo de 5 MB por imagem.`;
    }
    return null;
  };

  const processBatchEvidenceFiles = async (incoming: File[], targetMission: Mission | null) => {
    if (incoming.length === 0) return;

    const requiredCount = Math.max(1, Number(targetMission?.requiredEvidenceCount || 1));
    setUploadError(null);

    if (selectedBatchFiles.length + incoming.length > requiredCount) {
      setUploadError(
        `Selecione exatamente ${requiredCount} imagens no total (você já selecionou ${selectedBatchFiles.length} e tentou adicionar ${incoming.length}).`
      );
      return;
    }

    setIsPreparingMedia(true);
    let optimizedIncoming: File[] = [];
    try {
      optimizedIncoming = await Promise.all(
        incoming.map((file) => compressImageForUpload(file))
      );
    } finally {
      setIsPreparingMedia(false);
    }

    for (const file of optimizedIncoming) {
      const err = validateImageForBatch(file);
      if (err) {
        setUploadError(err);
        return;
      }
    }

    const added = optimizedIncoming.map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setSelectedBatchFiles((prev) => [...prev, ...added]);
  };

  const handleSelectBatchEvidenceFiles = async (
    e: React.ChangeEvent<HTMLInputElement>,
    targetMission?: Mission | null
  ) => {
    const incoming = Array.from(e.target.files || []);
    e.target.value = '';
    await processBatchEvidenceFiles(incoming, targetMission ?? evidenceMission);
  };

  const handleRemoveBatchFile = (index: number) => {
    setUploadError(null);
    setSelectedBatchFiles((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleReplaceBatchFile = async (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0] || null;
    e.target.value = '';
    if (!rawFile) return;

    setIsPreparingMedia(true);
    let file = rawFile;
    try {
      file = await compressImageForUpload(rawFile);
    } finally {
      setIsPreparingMedia(false);
    }
    const err = validateImageForBatch(file);
    if (err) {
      setUploadError(err);
      return;
    }

    setUploadError(null);
    const nextPreview = URL.createObjectURL(file);
    setSelectedBatchFiles((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        URL.revokeObjectURL(item.previewUrl);
        return { file, previewUrl: nextPreview };
      })
    );
  };

  const processSingleEvidenceFile = async (
    rawFile: File | null,
    targetMission: Mission | null
  ) => {
    if (filePreviewUrl) {
      URL.revokeObjectURL(filePreviewUrl);
      setFilePreviewUrl(null);
    }
    setUploadError(null);

    if (!rawFile) {
      setSelectedFile(null);
      return;
    }

    const rawExt = rawFile.name.split('.').pop()?.toLowerCase() || '';
    const isRawVideo =
      ['mp4', 'mov', 'webm'].includes(rawExt) || rawFile.type.startsWith('video/');
    let file = rawFile;
    if (!isRawVideo) {
      setIsPreparingMedia(true);
      try {
        file = await compressImageForUpload(rawFile);
      } finally {
        setIsPreparingMedia(false);
      }
    }

    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const evType = targetMission?.evidenceType;
    const isVideoFile = ['mp4', 'mov', 'webm'].includes(ext) || file.type.startsWith('video/');

    const allowedExts =
      evType === 'video'
        ? ['mp4', 'mov', 'webm']
        : evType === 'photo_or_video'
          ? ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov', 'webm']
          : evType === 'file' || evType === 'both'
            ? ['jpg', 'jpeg', 'png', 'webp', 'pdf']
            : ['jpg', 'jpeg', 'png', 'webp'];

    if (!allowedExts.includes(ext)) {
      setSelectedFile(null);
      setUploadError(
        evType === 'video'
          ? 'Esta missão exige obrigatoriamente um vídeo (MP4, MOV ou WEBM). Não é permitida substituição por foto ou texto.'
          : evType === 'photo_or_video'
            ? 'Envie uma foto/print (JPG, PNG, WEBP) ou um vídeo (MP4, MOV, WEBM).'
            : evType === 'photo' || evType === 'print'
              ? 'Esta missão aceita somente imagens nos formatos JPG, JPEG, PNG ou WEBP.'
              : 'Formato não permitido. Envie um arquivo JPG, JPEG, PNG, WEBP ou PDF.'
      );
      return;
    }

    const limitBytes = isVideoFile ? MAX_VIDEO_EVIDENCE_BYTES : MAX_EVIDENCE_BYTES;
    if (file.size > limitBytes) {
      setSelectedFile(null);
      setUploadError(
        `O arquivo ultrapassa o limite máximo de ${Math.round(limitBytes / (1024 * 1024))} MB. Escolha um arquivo menor.`
      );
      return;
    }

    setSelectedFile(file);
    if (file.type.startsWith('image/')) {
      setFilePreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleSelectEvidenceFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    targetMission?: Mission | null
  ) => {
    const rawFile = e.target.files?.[0] || null;
    e.target.value = '';
    await processSingleEvidenceFile(rawFile, targetMission ?? evidenceMission);
  };

  // Avaliação real por organização ativa e do circuito global ativo
  const circuitEvaluation = useMemo(
    () =>
      evaluateCircuitCompletion(
        visibleMissions,
        identity.activeOrganizations.length > 0 ? identity.activeOrganizations : startups
      ),
    [visibleMissions, identity.activeOrganizations, startups]
  );

  // Todas as missões oficiais ativas do evento atual
  const allOfficialMissions = circuitEvaluation.officialMissions;

  // Política de cronômetros por evento (evento atual desativado; eventos futuros podem reativar)
  const isEventTimersEnabled = eventSettings?.timersEnabled !== false;
  const isMissionTimerActive = (m: Pick<Mission, 'timerEnabled'>): boolean =>
    isEventTimersEnabled && m.timerEnabled !== false;

  // Missão atualmente em execução no cronômetro global (em qualquer trilha ativa com cronômetro habilitado)
  const globalRunningMission =
    allOfficialMissions.find(
      (m) => isMissionTimerActive(m) && m.status === 'Em andamento' && !m.isExpired
    ) || null;
  const hasAnyTimedVisibleMission = visibleMissions.some((m) => isMissionTimerActive(m));

  // Missões sequenciais da trilha selecionada (ou circuito único quando há apenas 1 organização)
  const sequentialMissions = (
    hasMultiTracks
      ? allOfficialMissions.filter((m) => m.trackId === selectedTrackId)
      : allOfficialMissions
  ).sort((a, b) => (a.sequenceOrder || 0) - (b.sequenceOrder || 0));

  // Missões extras ativas que exigem evidência (independentes da sequência oficial)
  const extraEvidenceMissions = visibleMissions.filter(
    (m) => (m.sequenceOrder === null || m.sequenceOrder === undefined) && m.active && m.requiresEvidence
  );

  // A missão ativa atual é a primeira da sequência cujo status NÃO seja 'Concluída'
  const currentMission = sequentialMissions.find((m) => m.status !== 'Concluída') || null;
  const currentMissionId = currentMission?.id ?? null;

  // Ao trocar de missão ou concluir a atual, fecha a câmera inline e limpa arquivos selecionados
  useEffect(() => {
    setIsInlineCameraOpen(false);
    setSelectedFile(null);
    setSelectedBatchFiles((prev) => {
      prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      return [];
    });
    setUploadError(null);
    setStartError(null);
    setEvidenceText('');
  }, [currentMissionId]);

  const isAllCompleted =
    sequentialMissions.length > 0 &&
    sequentialMissions.every((m) => m.status === 'Concluída');
  const isEntireEventCompleted = circuitEvaluation.isCircuitCompleted;
  const completedMissions = sequentialMissions.filter((m) => m.status === 'Concluída');

  // Identificação oficial da startup associada à aba atual (sempre nome oficial cadastrado;
  // a trilha `bonus` não pertence a uma startup individual e nunca deve ser identificada como Ex Devedor)
  const isBonusTrackSelected = hasMultiTracks && selectedTrackId === 'bonus';
  const activeTrackStartupId = isBonusTrackSelected
    ? null
    : (sequentialMissions[0]?.startupId ?? null);
  const activeTrackStartupSummary = activeTrackStartupId
    ? circuitEvaluation.startupSummaries.find((s) => s.startupId === activeTrackStartupId)
    : undefined;
  const activeTrackStartupName = isBonusTrackSelected
    ? ''
    : (activeTrackStartupSummary?.startupName || '');

  // Limpa celebração em memória caso o participante autenticado mude na mesma instância
  useEffect(() => {
    setActiveCelebration({ kind: 'none' });
  }, [participant.id]);

  // Próxima aba/trilha que ainda possui missões oficiais pendentes
  const nextPendingTrackTab = hasMultiTracks
    ? visibleTrackTabs.find((tab) => {
      if (tab.id === selectedTrackId) return false;
      const tabMissions = allOfficialMissions.filter((m) => m.trackId === tab.id);
      return tabMissions.length > 0 && tabMissions.some((m) => m.status !== 'Concluída');
    }) || null
    : null;

  // Controle de exibição única (sem duplicação ao atualizar a página ou navegar entre telas)
  useEffect(() => {
    if (!participant.id || circuitEvaluation.totalOfficialMissions === 0) return;

    const seen = loadSeenCompletionState(participant.id);
    const { celebration, nextSeen } = resolveCompletionCelebration(
      circuitEvaluation,
      seen,
      activeTrackStartupId
    );

    if (
      nextSeen.circuitSeen !== seen.circuitSeen ||
      nextSeen.seenStartupIds.length !== seen.seenStartupIds.length ||
      nextSeen.seenStartupIds.some((id, idx) => id !== seen.seenStartupIds[idx])
    ) {
      saveSeenCompletionState(participant.id, nextSeen);
    }

    if (celebration.kind !== 'none') {
      setActiveCelebration(celebration);
    }
  }, [circuitEvaluation, participant.id, activeTrackStartupId]);
  const getOwnSubmissionForMission = (missionId: string): MissionCompletion | undefined =>
    validationQueue.find(
      (v) => v.missionId === missionId && v.participantId === participant.id
    );
  const isDisqualifiedUser = participant.status === 'Desclassificado';
  const rejectedSubmissions = validationQueue.filter(
    (v) => v.participantId === participant.id && v.status === 'Rejeitada'
  );
  const currentMissionSubmission = currentMission
    ? getOwnSubmissionForMission(currentMission.id)
    : undefined;

  const handleActionClick = async (mission: Mission) => {
    if (isDisqualifiedUser) {
      notify(
        'Conta Desclassificada',
        'Sua conta foi desclassificada administrativamente e não pode realizar novas ações competitivas.',
        'error'
      );
      return;
    }

    if (mission.status === 'Bloqueada') {
      notify(
        'Missão Bloqueada',
        `Conclua a missão anterior da sequência para desbloquear "${mission.title}".`,
        'error'
      );
      return;
    }

    if (mission.status === 'Concluída') {
      notify('Missão Concluída', 'Você já garantiu os pontos desta missão!', 'info');
      return;
    }

    // Cronômetro global único: avisa antes de tentar iniciar outra missão enquanto existe uma em execução
    if (
      globalRunningMission &&
      globalRunningMission.id !== mission.id &&
      mission.status === 'Disponível'
    ) {
      notify(
        'Cronômetro Global em Execução',
        `Você já está executando "${globalRunningMission.title}". Envie a evidência dela antes de iniciar outra missão.`,
        'error'
      );
      if (globalRunningMission.trackId) {
        setSelectedTrackId(globalRunningMission.trackId);
        setSearchParams({ track: globalRunningMission.trackId });
      }
      return;
    }

    // ETAPA 1: Iniciar missão no servidor — o próprio card se expande sem mudar de página
    const isOfficialMission =
      mission.sequenceOrder !== null && mission.sequenceOrder !== undefined;
    if (isOfficialMission && mission.status === 'Disponível') {
      if (startingMissionId) return;
      setStartError(null);
      setStartingMissionId(mission.id);
      try {
        const res = await startMission(mission.id);
        if (!res.ok) {
          setStartError(
            res.error || 'Não foi possível iniciar a missão agora. Tente novamente em instantes.'
          );
        }
      } finally {
        setStartingMissionId(null);
      }
      return;
    }

    // ETAPA 2: Com a missão confirmada 'Em andamento', abre o fluxo de envio de evidência
    if (mission.requiresEvidence) {
      const existing = getOwnSubmissionForMission(mission.id);
      if (
        mission.status === 'Aguardando validação' ||
        existing?.status === 'Pendente' ||
        existing?.status === 'Aprovada'
      ) {
        notify(
          'Evidência Já Enviada',
          'Sua evidência já foi registrada e está aguardando análise da equipe organizadora.',
          'info'
        );
        return;
      }

      if (filePreviewUrl) {
        URL.revokeObjectURL(filePreviewUrl);
        setFilePreviewUrl(null);
      }
      selectedBatchFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      setSelectedFile(null);
      setSelectedBatchFiles([]);
      setUploadError(null);
      setEvidenceText('');
      setEvidenceMission(mission);
      return;
    }

    if (mission.category === 'Quiz' && mission.quizQuestions?.length) {
      setQuizAnswers({});
      setActiveQuizMission(mission);
      return;
    }

    if (mission.category === 'Compartilhamento') {
      setEvidenceText('');
      setEvidenceMission(mission);
      return;
    }

    completeMissionInstant(mission.id);
  };

  const handleQuizSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizMission || !activeQuizMission.quizQuestions) return;

    const questions = activeQuizMission.quizQuestions;
    let correct = 0;
    questions.forEach((q, idx) => {
      if (quizAnswers[idx] === q.correctIndex) correct += 1;
    });

    if (correct >= Math.ceil(questions.length * 0.6)) {
      completeMissionInstant(activeQuizMission.id);
      setActiveQuizMission(null);
    } else {
      notify(
        'Quase lá!',
        `Você acertou ${correct} de ${questions.length}. Revise suas respostas e tente novamente!`,
        'error'
      );
    }
  };

  const handleEvidenceSubmit = async (e: React.FormEvent, explicitMission?: Mission) => {
    e.preventDefault();
    const targetMission = explicitMission ?? evidenceMission;
    if (!targetMission) return;

    if (targetMission.requiresEvidence && targetMission.evidenceType !== 'text') {
      const requiredCount = Math.max(1, Number(targetMission.requiredEvidenceCount || 1));

      if (requiredCount > 1) {
        if (selectedBatchFiles.length !== requiredCount) {
          setUploadError(
            `Selecione exatamente ${requiredCount} imagens antes de enviar (${selectedBatchFiles.length} de ${requiredCount} selecionadas).`
          );
          return;
        }
        setIsUploadingEvidence(true);
        setUploadError(null);
        const res = await uploadMissionEvidenceBatch(
          targetMission.id,
          selectedBatchFiles.map((item) => item.file),
          evidenceText.trim() || undefined
        );
        setIsUploadingEvidence(false);

        if (res.ok) {
          resetEvidenceModal();
        } else {
          setUploadError(res.error || 'Falha ao enviar as imagens de evidência.');
        }
        return;
      }

      if (!selectedFile) {
        setUploadError('Selecione um arquivo válido antes de enviar sua evidência.');
        return;
      }
      setIsUploadingEvidence(true);
      setUploadError(null);
      const res = await uploadMissionEvidence(
        targetMission.id,
        selectedFile,
        evidenceText.trim() || undefined
      );
      setIsUploadingEvidence(false);

      if (res.ok) {
        resetEvidenceModal();
      } else {
        setUploadError(res.error || 'Falha ao enviar evidência.');
      }
      return;
    }

    if (evidenceText.trim().length < 5) {
      setUploadError('Escreva sua resposta em texto (mínimo de 5 caracteres) antes de enviar.');
      return;
    }

    setIsUploadingEvidence(true);
    setUploadError(null);
    const res = await submitMissionEvidence(targetMission.id, evidenceText.trim());
    setIsUploadingEvidence(false);

    if (res.ok) {
      resetEvidenceModal();
    } else {
      setUploadError(res.error || 'Falha ao enviar evidência.');
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-widest text-tutu-lime">
              {identity.eventWithOrganization}
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-tutu-secondary/30 text-tutu-muted text-xs font-semibold border border-tutu-secondary/40">
              <span>Faça em ordem</span>
            </span>
          </div>
          <h1 className="font-display font-bold heading-fluid-xl text-tutu-light">
            Central de Missões
          </h1>
          <p className="body-fluid text-tutu-muted max-w-3xl">
            Complete as missões de cada startup para ganhar pontos. Ao finalizar uma missão, a próxima é liberada na hora.
          </p>
        </div>

        {/* Status Badge no Header */}
        <div className="px-3.5 py-2 rounded-xl bg-tutu-secondary/25 border border-tutu-secondary/50 text-xs text-tutu-light/85 flex items-center gap-2 self-start sm:self-auto shrink-0">
          <Sparkles className="w-4 h-4 text-tutu-lime shrink-0" />
          <span>
            {isEntireEventCompleted
              ? 'Circuito 100% Concluído'
              : isAllCompleted
                ? isBonusTrackSelected
                  ? 'Missões Bônus Concluídas'
                  : `${activeTrackStartupName || 'Etapa'} Concluída`
                : `Missão ${currentMission?.sequenceOrder || (completedMissions.length + 1)} de ${sequentialMissions.length}`}
          </span>
        </div>
      </div>

      {/* Alerta de conta desclassificada */}
      {isDisqualifiedUser && (
        <div className="tutu-card p-5 border-2 border-red-400/60 bg-red-500/15 flex items-start gap-3 text-xs text-red-100">
          <AlertCircle className="w-5 h-5 text-red-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <strong className="text-red-200 block text-sm">
              Conta Desclassificada Administrativamente
            </strong>
            <p className="leading-relaxed">
              Sua conta está impedida de iniciar novas missões, enviar evidências ou acumular pontos competitivos. Seu histórico permanece preservado para consulta.
            </p>
            {participant.disqualificationReason && (
              <p className="text-red-200 font-medium">
                Motivo registrado: {participant.disqualificationReason}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Alerta consolidado de evidências rejeitadas e estornadas */}
      {!isDisqualifiedUser && rejectedSubmissions.length > 0 && (
        <div className="tutu-card p-4 sm:p-5 border border-red-400/45 bg-red-500/10 space-y-2.5 text-xs">
          <div className="flex items-start gap-2.5 text-red-100">
            <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <strong className="text-red-200 block">
                {rejectedSubmissions.length} evidência(s) rejeitada(s) na conferência administrativa
              </strong>
              <p className="text-red-100/85 leading-relaxed">
                Os pontos correspondentes foram estornados automaticamente, preservando suas demais missões válidas.
              </p>
            </div>
          </div>
          <div className="space-y-1.5 pl-6">
            {rejectedSubmissions.map((sub) => (
              <div
                key={sub.id}
                className="p-2.5 rounded-lg bg-tutu-dark/70 border border-red-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-tutu-light block truncate">
                    {sub.missionTitle}
                  </span>
                  {sub.rejectionReason && (
                    <span className="text-[11px] text-red-200/90 block">
                      Motivo: {sub.rejectionReason}
                    </span>
                  )}
                </div>
                {typeof sub.reversedPoints === 'number' && sub.reversedPoints > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-500/20 text-red-200 border border-red-400/40 text-[10px] font-bold shrink-0 self-start sm:self-auto">
                    Estornado: -{formatPoints(sub.reversedPoints)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Seletor das 4 Trilhas Independentes (Catálogo Oficial 2026) */}
      {hasMultiTracks && (
        <div className="space-y-3">
          {globalRunningMission && globalRunningMission.trackId !== selectedTrackId && (
            <div className="p-3.5 rounded-xl bg-tutu-lime/15 border border-tutu-lime/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 text-tutu-light">
                <Clock className="w-4 h-4 text-tutu-lime animate-pulse shrink-0" />
                <span>
                  Cronômetro global ativo na missão <strong>{globalRunningMission.title}</strong> ({globalRunningMission.startupName}).
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (globalRunningMission.trackId) {
                    setSelectedTrackId(globalRunningMission.trackId);
                    setSearchParams({ track: globalRunningMission.trackId });
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-tutu-lime text-tutu-dark font-bold text-xs shrink-0"
              >
                Voltar à Missão em Execução
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {visibleTrackTabs.map((tab) => {
              const trackMissions = allOfficialMissions.filter((m) => m.trackId === tab.id);
              const doneCount = trackMissions.filter((m) => m.status === 'Concluída').length;
              const isRunningHere = globalRunningMission?.trackId === tab.id;
              const isSelected = selectedTrackId === tab.id;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSelectedTrackId(tab.id);
                    setSearchParams({ track: tab.id });
                  }}
                  className={`p-3.5 rounded-2xl border text-left transition-all space-y-1 ${isSelected
                    ? 'bg-tutu-lime/15 border-tutu-lime text-tutu-light shadow-md'
                    : 'bg-tutu-dark/70 border-tutu-secondary/40 text-tutu-light/80 hover:border-tutu-lime/50'
                    }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold text-sm text-tutu-light truncate">
                      {tab.label}
                    </span>
                    {isRunningHere && (
                      <span className="w-2 h-2 rounded-full bg-tutu-lime animate-pulse shrink-0" />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs text-tutu-muted">
                    <span>{tab.id === 'bonus' ? 'Trilha Bônus' : 'Startup'}</span>
                    <span className="font-mono font-bold text-tutu-lime">
                      {doneCount}/{trackMissions.length}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-tutu-secondary/50 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-tutu-lime transition-all duration-300"
                      style={{
                        width: `${trackMissions.length > 0
                          ? Math.round((doneCount / trackMissions.length) * 100)
                          : 0
                          }%`,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Indicador Compacto de Progresso */}
      <div className="tutu-card p-4 sm:p-5 border border-[#E4E6F5] bg-white">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#ECEBFE] border border-[#D2CEFA] flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-tutu-lime" />
            </div>
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-tutu-muted block">
                Progresso das Missões
              </span>
              <p className="text-base sm:text-lg font-bold text-tutu-light">
                {isEntireEventCompleted
                  ? 'Circuito 100% Concluído'
                  : isAllCompleted
                  ? `${isBonusTrackSelected ? 'Missões Bônus' : (activeTrackStartupName || 'Etapa')} Concluída${isBonusTrackSelected ? 's' : ''} (${circuitEvaluation.completedOfficialMissions} de ${circuitEvaluation.totalOfficialMissions} no circuito)`
                  : `Missão ${currentMission?.sequenceOrder || (completedMissions.length + 1)} de ${sequentialMissions.length}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-72">
            <div className="flex-1 bg-tutu-secondary rounded-full h-2.5 overflow-hidden p-0.5 border border-[#E4E6F5]">
              <div
                className="bg-gradient-to-r from-[#7266E8] to-[#986CE8] h-full rounded-full transition-all duration-500"
                style={{
                  width: `${(completedMissions.length / Math.max(1, sequentialMissions.length)) * 100}%`,
                }}
              />
            </div>
            <span className="text-sm font-mono font-bold text-tutu-highlight shrink-0">
              {completedMissions.length}/{sequentialMissions.length}
            </span>
          </div>
        </div>
      </div>

      {/* CARD EXPLICATIVO — COMO FUNCIONA O DESAFIO? (recolhido por padrão no mobile para priorizar a missão na primeira dobra) */}
      <div className="tutu-card p-3.5 sm:p-5 border border-[#E4E6F5] transition-all duration-300 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#ECEBFE] border border-[#D2CEFA] flex items-center justify-center text-tutu-lime shrink-0">
              <HelpCircle className="w-4 h-4" />
            </div>
            <h2 className="font-display font-bold text-base sm:text-lg text-tutu-light">
              Como funciona o desafio?
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setShowHowItWorks((prev) => !prev)}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-tutu-secondary hover:bg-[#E0DEFD] text-sm font-semibold text-tutu-highlight inline-flex items-center gap-1.5 transition-colors shrink-0"
            aria-expanded={showHowItWorks}
          >
            <span>{showHowItWorks ? 'Mostrar menos' : 'Ver passos'}</span>
            {showHowItWorks ? (
              <ChevronUp className="w-4 h-4 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" />
            )}
          </button>
        </div>

        {showHowItWorks && (
          <div className="space-y-4 pt-1">
            <p className="body-fluid text-tutu-muted">
              Cumpra as <strong className="text-tutu-highlight font-semibold">missões</strong> na ordem e acumule{' '}
              <strong className="text-tutu-highlight font-semibold">pontos</strong>! Siga os três passos abaixo:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Passo 1 */}
              <div className="p-4 rounded-2xl bg-tutu-dark border border-[#E4E6F5] space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-tutu-lime text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
                    1
                  </span>
                  <Sparkles className="w-4 h-4 text-tutu-lime shrink-0" />
                  <h3 className="font-display font-bold text-sm tracking-wide text-tutu-light uppercase">
                    Escolha sua missão
                  </h3>
                </div>
                <p className="text-sm sm:text-base text-tutu-muted leading-relaxed">
                  Confira a <strong className="text-tutu-light font-semibold">missão</strong> disponível e entenda o desafio proposto.
                </p>
              </div>

              {/* Passo 2 */}
              <div className="p-4 rounded-2xl bg-tutu-dark border border-[#E4E6F5] space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-tutu-lime text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
                    2
                  </span>
                  {hasAnyTimedVisibleMission ? (
                    <Clock className="w-4 h-4 text-tutu-lime shrink-0" />
                  ) : (
                    <Play className="w-4 h-4 text-tutu-lime shrink-0" />
                  )}
                  <h3 className="font-display font-bold text-sm tracking-wide text-tutu-light uppercase">
                    Inicie e cumpra o desafio
                  </h3>
                </div>
                <p className="text-sm sm:text-base text-tutu-muted leading-relaxed">
                  {hasAnyTimedVisibleMission ? (
                    <>
                      Inicie o <strong className="text-tutu-light font-semibold">cronômetro</strong>, siga as instruções e realize a atividade.
                    </>
                  ) : (
                    <>
                      Clique em <strong className="text-tutu-light font-semibold">Iniciar missão</strong>, siga as instruções e realize a atividade proposta.
                    </>
                  )}
                </p>
              </div>

              {/* Passo 3 */}
              <div className="p-4 rounded-2xl bg-tutu-dark border border-[#E4E6F5] space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-tutu-lime text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
                    3
                  </span>
                  <Camera className="w-4 h-4 text-tutu-lime shrink-0" />
                  <h3 className="font-bogart font-bold text-xs sm:text-sm tracking-wide text-tutu-light uppercase">
                    Envie sua evidência
                  </h3>
                </div>
                <p className="text-xs sm:text-sm text-tutu-muted leading-relaxed">
                  Registre sua participação com uma foto ou arquivo. Após a validação, os{' '}
                  <strong className="text-tutu-light font-semibold">pontos</strong> da{' '}
                  <strong className="text-tutu-light font-semibold">evidência</strong> serão contabilizados conforme as regras do desafio.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MENSAGEM ESPECIAL DE CELEBRAÇÃO (exibida uma única vez por conclusão de startup ou conclusão geral) */}
      {activeCelebration.kind === 'circuit' && (
        <div
          role="status"
          aria-live="polite"
          className="relative overflow-hidden rounded-3xl p-6 sm:p-10 text-center space-y-5 sm:space-y-6 bg-gradient-to-br from-[#6557E2] via-[#7B6EF0] to-[#A46CE8] text-white border-2 border-[#C8B9FA] shadow-[0_20px_50px_rgba(101,87,226,0.32)]"
        >
          <button
            type="button"
            onClick={() => setActiveCelebration({ kind: 'none' })}
            aria-label="Fechar mensagem de conclusão geral"
            className="absolute top-4 right-4 w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-white/20 border-2 border-white/40 flex items-center justify-center text-white mx-auto shadow-xl backdrop-blur-sm">
            <Crown className="w-10 h-10 sm:w-12 sm:h-12" />
          </div>

          <div className="space-y-3 max-w-2xl mx-auto">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/20 border border-white/30 text-white text-xs font-bold uppercase tracking-wider backdrop-blur-sm">
              <Trophy className="w-3.5 h-3.5 shrink-0" />
              <span>Circuito Oficial 100% Concluído</span>
            </div>

            <h2 className="font-display font-bold text-2xl sm:text-3xl lg:text-4xl !text-white leading-tight">
              Você concluiu todas as missões do {identity.eventName}!
            </h2>

            <div className="space-y-2.5 text-sm sm:text-base text-white/95 leading-relaxed">
              <p>
                {identity.isSingleOrganization
                  ? `Parabéns pela sua dedicação! Você completou todos os desafios da ${identity.organizationName} e finalizou sua jornada de missões no ${identity.eventName}.`
                  : `Parabéns pela sua dedicação! Você passou por todas as organizações participantes, completou todos os desafios e finalizou sua jornada no circuito de missões do ${identity.eventName}.`}
              </p>
              <p>
                Sua participação fez a diferença! Você explorou novas soluções, participou dos desafios e acumulou pontos ao longo dessa experiência.
              </p>
            </div>

            <p className="font-display font-bold text-base sm:text-lg text-white pt-1">
              Missão cumprida! Obrigado por fazer parte do {identity.eventName}!
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link
              to="/app/ranking"
              className="min-h-[46px] w-full sm:w-auto px-6 py-2.5 rounded-xl bg-white text-[#5B4FE0] hover:bg-[#F5F6FC] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-md transition-colors"
            >
              <Trophy className="w-4 h-4 shrink-0" />
              <span>Ver Minha Posição no Ranking</span>
            </Link>
            <Link
              to="/app/perfil"
              className="min-h-[46px] w-full sm:w-auto px-6 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/35 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <span>Ver Meu Perfil</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>
        </div>
      )}

      {activeCelebration.kind === 'startup' && (
        <div
          role="status"
          aria-live="polite"
          className="relative tutu-card p-6 sm:p-8 text-center space-y-4 sm:space-y-5 border-2 border-tutu-lime/70 bg-white shadow-xl"
        >
          <button
            type="button"
            onClick={() => setActiveCelebration({ kind: 'none' })}
            aria-label="Fechar mensagem de conclusão da startup"
            className="absolute top-4 right-4 w-9 h-9 rounded-xl bg-tutu-secondary hover:bg-tutu-lime/15 text-tutu-muted hover:text-tutu-light flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="w-16 h-16 rounded-2xl bg-[#ECEBFE] border border-[#D2CEFA] flex items-center justify-center text-tutu-lime mx-auto shadow-sm">
            <Trophy className="w-8 h-8" />
          </div>

          <div className="space-y-3 max-w-2xl mx-auto">
            <h2 className="font-display font-bold text-xl sm:text-2xl lg:text-3xl text-tutu-light leading-tight">
              Parabéns! Você concluiu as missões da {activeCelebration.startupName}!
            </h2>

            <div className="space-y-2 text-xs sm:text-sm text-tutu-muted leading-relaxed">
              <p>
                Você completou todos os desafios desta startup e conquistou os pontos correspondentes. Mas sua jornada ainda não acabou! Existem outras startups expositoras com missões esperando por você.
              </p>
              <p>
                Continue explorando, participando dos desafios e acumulando pontos!
              </p>
            </div>

            <p className="text-sm sm:text-base font-display font-bold text-tutu-highlight pt-1">
              Sua jornada no {identity.eventName} continua!
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            {nextPendingTrackTab && (
              <button
                type="button"
                onClick={() => {
                  setActiveCelebration({ kind: 'none' });
                  setSelectedTrackId(nextPendingTrackTab.id);
                  setSearchParams({ track: nextPendingTrackTab.id });
                }}
                className="min-h-[46px] w-full sm:w-auto px-6 py-2.5 rounded-xl btn-tutu-lime text-xs sm:text-sm font-bold flex items-center justify-center gap-2"
              >
                <span>Ir para {nextPendingTrackTab.label}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            )}
            <Link
              to="/app/ranking"
              className="min-h-[46px] w-full sm:w-auto px-6 py-2.5 rounded-xl btn-tutu-outline text-xs sm:text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Trophy className="w-4 h-4 shrink-0" />
              <span>Ver Ranking</span>
            </Link>
          </div>
        </div>
      )}

      {/* CASO 1: TRILHA/STARTUP ATUAL JÁ CONCLUÍDA (resumo estável de progresso sem duplicar celebração) */}
      {isAllCompleted ? (
        activeCelebration.kind === 'none' && (
          <div className="tutu-card p-6 sm:p-8 text-center space-y-4 border border-[#E4E6F5] bg-white">
            <div className="w-14 h-14 rounded-2xl bg-[#E6F7EF] border border-[#B5E5CF] flex items-center justify-center text-[#1D7A52] mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>

            <div className="space-y-1.5 max-w-xl mx-auto">
              <h2 className="font-display font-bold text-lg sm:text-xl text-tutu-light">
                {isEntireEventCompleted
                  ? 'Todas as missões oficiais foram concluídas'
                  : isBonusTrackSelected
                  ? 'Missões Bônus concluídas'
                  : activeTrackStartupName
                    ? `Missões da ${activeTrackStartupName} concluídas`
                    : 'Etapa concluída'}
              </h2>
              <p className="text-xs sm:text-sm text-tutu-muted leading-relaxed">
                {isEntireEventCompleted
                  ? `Você concluiu ${circuitEvaluation.completedOfficialMissions} de ${circuitEvaluation.totalOfficialMissions} missões oficiais do circuito e soma ${formatPoints(participant.points)}.`
                  : `Você concluiu ${completedMissions.length} de ${sequentialMissions.length} missões aqui (${circuitEvaluation.completedOfficialMissions} de ${circuitEvaluation.totalOfficialMissions} no circuito oficial). Continue nas outras startups para somar mais pontos!`}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
              {!isEntireEventCompleted && nextPendingTrackTab && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTrackId(nextPendingTrackTab.id);
                    setSearchParams({ track: nextPendingTrackTab.id });
                  }}
                  className="min-h-[44px] w-full sm:w-auto px-5 py-2.5 rounded-xl btn-tutu-lime text-xs sm:text-sm font-bold flex items-center justify-center gap-2"
                >
                  <span>Explorar {nextPendingTrackTab.label}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              )}
              <Link
                to="/app/ranking"
                className="min-h-[44px] w-full sm:w-auto px-5 py-2.5 rounded-xl btn-tutu-outline text-xs sm:text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Trophy className="w-4 h-4 shrink-0" />
                <span>Ver Minha Posição no Ranking</span>
              </Link>
              <Link
                to="/app/perfil"
                className="min-h-[44px] w-full sm:w-auto px-5 py-2.5 rounded-xl btn-tutu-outline text-xs sm:text-sm font-semibold flex items-center justify-center gap-2"
              >
                <span>Ver Meu Perfil</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
            </div>
          </div>
        )
      ) : currentMission ? (
        /* CASO 2: CARD ÚNICO COM TRANSIÇÃO DE ESTADO (BLOQUEADA POR HORÁRIO / AGUARDANDO INÍCIO -> INICIADA NO MESMO CARD) */
        <div className="space-y-4">
          {isScheduledMissionLocked(currentMission) || (currentMission.status === 'Bloqueada' && Boolean(currentMission.availableFrom)) ? (
            /* ESTADO BLOQUEADO POR DATA/HORÁRIO DE LIBERAÇÃO (ex.: Check-in do workshop) */
            <div className="tutu-card p-6 sm:p-8 border-2 border-tutu-secondary shadow-md space-y-5 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-3 py-1 rounded-full bg-tutu-secondary text-tutu-highlight text-xs font-bold uppercase tracking-wider">
                  Missão {currentMission.sequenceOrder} de {sequentialMissions.length}
                </span>
                <MissionStatusBadge status="Bloqueada" />
              </div>

              <div className="space-y-2">
                <p className="text-xs sm:text-sm font-bold uppercase tracking-wider text-tutu-lime">
                  {currentMission.startupName}
                </p>
                <h2 className="font-bogart font-bold heading-fluid-xl text-tutu-light">
                  {currentMission.title}
                </h2>
                <p className="body-fluid text-tutu-muted leading-relaxed">
                  {currentMission.description}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-tutu-dark border border-tutu-secondary flex items-start gap-3 text-xs sm:text-sm text-tutu-light">
                <Clock className="w-5 h-5 text-tutu-lime shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold text-tutu-light">
                    Missão agendada — aguardando horário autorizado
                  </p>
                  <p className="text-tutu-muted leading-relaxed">
                    {currentMission.availableFrom
                      ? `Esta missão será liberada automaticamente em ${formatAvailableFromBrasilia(currentMission.availableFrom)} (horário de Brasília).`
                      : 'Esta missão será liberada no momento do evento conforme a programação oficial.'}
                  </p>
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  disabled
                  className="min-h-[50px] w-full sm:w-auto px-7 py-3 rounded-xl bg-tutu-secondary text-tutu-muted border border-tutu-secondary text-sm font-semibold flex items-center justify-center gap-2 cursor-not-allowed opacity-80"
                >
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>Disponível somente no horário autorizado</span>
                </button>
              </div>
            </div>
          ) : currentMission.status === 'Disponível' ? (
            /* ESTADO 1 — EXIBIÇÃO DA EXPLICAÇÃO DA MISSÃO + BOTÃO "INICIAR MISSÃO" (sem controles de envio) */
            <div className="tutu-card p-6 sm:p-8 border-2 border-tutu-lime/60 shadow-lg transition-all duration-300 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-3 py-1 rounded-full bg-tutu-secondary text-tutu-highlight text-xs font-bold uppercase tracking-wider">
                  Missão {currentMission.sequenceOrder} de {sequentialMissions.length}
                </span>
                <MissionStatusBadge status={currentMission.status} />
              </div>

              <div className="space-y-2">
                <p className="text-xs sm:text-sm font-bold uppercase tracking-wider text-tutu-lime">
                  {currentMission.startupName}
                </p>
                <h2 className="font-display font-bold heading-fluid-xl text-tutu-light">
                  {currentMission.title}
                </h2>
              </div>

              <div className="p-4 sm:p-5 rounded-2xl bg-tutu-dark border border-tutu-secondary space-y-3">
                <div className="space-y-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-tutu-lime block">
                    Explicação e Instruções
                  </span>
                  <p className="body-fluid text-tutu-light whitespace-pre-line">
                    {currentMission.description}
                  </p>
                </div>

                {currentMission.completionCriteria && (
                  <div className="pt-2.5 border-t border-tutu-secondary space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-tutu-muted block">
                      O que enviar para concluir
                    </span>
                    <p className="text-xs sm:text-sm text-tutu-muted leading-relaxed">
                      {currentMission.completionCriteria}
                    </p>
                  </div>
                )}

                {currentMission.requiresEvidence && (
                  <div className="pt-2.5 border-t border-tutu-secondary flex flex-wrap items-center gap-2 text-xs text-tutu-muted">
                    <span className="font-bold uppercase tracking-wider text-tutu-highlight">
                      Evidência exigida:
                    </span>
                    <span>
                      {getEvidenceRequirementsLabel(
                        currentMission.evidenceType,
                        currentMission.maxVideoSeconds
                      )}
                    </span>
                  </div>
                )}
              </div>

              {startError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-500/15 border border-red-400/40 text-red-700 text-xs sm:text-sm flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{startError}</span>
                </div>
              )}

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => void handleActionClick(currentMission)}
                  disabled={isDisqualifiedUser || startingMissionId !== null}
                  className={`min-h-[54px] w-full sm:w-auto px-8 py-3.5 rounded-xl text-base font-bold flex items-center justify-center gap-2.5 transition-all shadow-md disabled:opacity-60 ${isDisqualifiedUser
                    ? 'alert-danger cursor-not-allowed'
                    : 'btn-tutu-lime'
                    }`}
                >
                  {isDisqualifiedUser ? (
                    <>
                      <AlertCircle className="w-5 h-5 shrink-0" />
                      <span>Conta Desclassificada</span>
                    </>
                  ) : startingMissionId === currentMission.id ? (
                    <>
                      <Loader2 className="w-5 h-5 shrink-0 animate-spin" />
                      <span>Iniciando missão...</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-5 h-5 shrink-0 fill-current" />
                      <span>Iniciar missão</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            /* ESTADO 2 — MISSÃO INICIADA (expandida no mesmo card com instruções, envio inline e cronômetro opcional) */
            <div className="tutu-card p-6 sm:p-8 space-y-6 border-2 border-tutu-lime shadow-xl relative overflow-hidden transition-all duration-300">
              {/* 1 e 2. Cabeçalho: Startup + Nome da Missão + Status */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-tutu-lime text-white text-xs font-bold uppercase tracking-wider">
                      Missão {currentMission.sequenceOrder} de {sequentialMissions.length}
                    </span>
                    <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-tutu-lime">
                      {currentMission.startupName}
                    </span>
                  </div>
                  <h2 className="font-display font-bold heading-fluid-xl text-tutu-light">
                    {currentMission.title}
                  </h2>
                </div>
                <MissionStatusBadge status={currentMission.status} />
              </div>

              {/* 3. Cronômetro em execução (exibido apenas quando o evento e a missão utilizam cronômetro) */}
              {isMissionTimerActive(currentMission) && (
                <MissionTimer
                  status={currentMission.status}
                  startedAtMs={currentMission.startedAtMs}
                  durationSeconds={currentMission.durationSeconds}
                  targetEndAtMs={currentMission.targetEndAtMs}
                  serverTimeMs={currentMission.serverTimeMs}
                  completedAtMs={currentMission.completedAtMs}
                  elapsedSeconds={currentMission.elapsedSeconds}
                  speedBonusAwarded={currentMission.speedBonusAwarded}
                  completionPoints={currentMission.completionPoints ?? currentMission.points}
                  maxSpeedBonus={currentMission.maxSpeedBonus}
                  potentialSpeedBonus={currentMission.potentialSpeedBonus}
                />
              )}

              {/* 4. Instruções e descrição da missão */}
              <div className="p-4 sm:p-5 rounded-2xl bg-tutu-dark border border-tutu-secondary space-y-3">
                <div className="space-y-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-tutu-lime block">
                    Instruções da Missão
                  </span>
                  <p className="body-fluid text-tutu-light whitespace-pre-line">
                    {currentMission.description}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-tutu-secondary space-y-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-tutu-muted block">
                    O que enviar para concluir
                  </span>
                  <p className="text-xs sm:text-sm text-tutu-muted leading-relaxed">
                    {currentMission.completionCriteria}
                  </p>
                </div>

                {currentMission.externalLink && (
                  <div className="pt-1">
                    <a
                      href={currentMission.externalLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl btn-tutu-primary text-xs sm:text-sm font-semibold"
                    >
                      <ExternalLink className="w-4 h-4 shrink-0" />
                      <span>Acessar plataforma da startup</span>
                    </a>
                  </div>
                )}
              </div>

              {/* Aviso de reprovação anterior (se houver) ou evidência já enviada */}
              {currentMissionSubmission && (
                <div className="p-4 rounded-2xl bg-tutu-dark border border-tutu-secondary space-y-2.5 text-xs sm:text-sm">
                  {currentMissionSubmission.status === 'Rejeitada' &&
                    currentMissionSubmission.rejectionReason && (
                      <div className="p-3 rounded-xl bg-red-500/15 border border-red-400/40 text-red-200 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                        <div>
                          <span className="font-bold block">Motivo da reprovação:</span>
                          <span>{currentMissionSubmission.rejectionReason}</span>
                        </div>
                      </div>
                    )}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${currentMissionSubmission.status === 'Aprovada'
                          ? 'bg-tutu-blue text-white'
                          : currentMissionSubmission.status === 'Rejeitada'
                            ? 'bg-red-500/20 text-red-200 border border-red-400/40'
                            : 'bg-tutu-secondary text-tutu-light'
                          }`}
                      >
                        Status: {currentMissionSubmission.status}
                      </span>
                      {currentMissionSubmission.evidenceFileName && (
                        <span className="text-tutu-muted truncate max-w-xs">
                          {currentMissionSubmission.evidenceFileName}
                          {currentMissionSubmission.evidenceSizeBytes
                            ? ` (${formatFileSize(currentMissionSubmission.evidenceSizeBytes)})`
                            : ''}
                        </span>
                      )}
                    </div>

                    {currentMissionSubmission.hasFile && (
                      <button
                        type="button"
                        onClick={() => handleOpenOwnEvidence(currentMissionSubmission)}
                        disabled={loadingEvidenceId === currentMissionSubmission.id}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg btn-tutu-outline text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0 disabled:opacity-50"
                      >
                        {loadingEvidenceId === currentMissionSubmission.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : currentMissionSubmission.evidenceMimeType?.startsWith('image/') ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {currentMissionSubmission.evidenceMimeType?.startsWith('image/')
                            ? 'Ver evidência enviada'
                            : 'Baixar evidência enviada'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 5. Área de envio de evidências DENTRO DO PRÓPRIO CARD */}
              {canRenderInlineEvidenceControls(currentMission, isDisqualifiedUser) && (
                currentMission.requiresEvidence ? (
                  <form
                    onSubmit={(e) => void handleEvidenceSubmit(e, currentMission)}
                    className="pt-4 border-t border-tutu-secondary space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-bold text-tutu-light">
                        Enviar Evidência
                      </span>
                      <span className="text-xs font-medium text-tutu-muted">
                        {getEvidenceRequirementsLabel(
                          currentMission.evidenceType,
                          currentMission.maxVideoSeconds
                        )}
                      </span>
                    </div>

                    {currentMission.evidenceType === 'text' ? (
                      <textarea
                        rows={3}
                        required
                        value={evidenceText}
                        onChange={(e) => setEvidenceText(e.target.value)}
                        placeholder="Escreva sua resposta aqui..."
                        className="input-tutu"
                      />
                    ) : (currentMission.requiredEvidenceCount || 1) > 1 ? (
                      /* Fluxo inline para missão de múltiplas fotos (ex.: 3 prints na bonus-05) */
                      (() => {
                        const requiredCount = Math.max(
                          1,
                          Number(currentMission.requiredEvidenceCount || 1)
                        );
                        const startupLabels = identity.activeOrganizations.map((s) => s.name);
                        return (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between text-xs sm:text-sm">
                              <span className="font-semibold text-tutu-light">
                                Fotos selecionadas
                              </span>
                              <span
                                className={`font-mono font-bold px-2.5 py-0.5 rounded-full text-xs ${selectedBatchFiles.length === requiredCount
                                  ? 'bg-tutu-blue text-white'
                                  : 'bg-tutu-secondary text-tutu-highlight'
                                  }`}
                              >
                                {selectedBatchFiles.length} de {requiredCount}
                              </span>
                            </div>

                            {isInlineCameraOpen ? (
                              <InlineCameraCapture
                                onConfirmPhoto={(file) => {
                                  setIsInlineCameraOpen(false);
                                  void processBatchEvidenceFiles([file], currentMission);
                                }}
                                onCancel={() => setIsInlineCameraOpen(false)}
                              />
                            ) : (
                              selectedBatchFiles.length < requiredCount && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  {/* OPÇÃO A — ABRIR CÂMERA */}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUploadError(null);
                                      setIsInlineCameraOpen(true);
                                    }}
                                    className="min-h-[88px] flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border-2 border-tutu-lime/60 bg-tutu-lime/10 hover:bg-tutu-lime/15 transition-colors text-center"
                                  >
                                    <Camera className="w-6 h-6 text-tutu-lime" />
                                    <span className="text-sm font-bold text-tutu-lime">
                                      Abrir Câmera
                                    </span>
                                    <span className="text-xs text-tutu-muted">
                                      Tirar foto agora dentro do card
                                    </span>
                                  </button>

                                  {/* OPÇÃO B — ENVIAR ARQUIVO */}
                                  <label className="min-h-[88px] flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border-2 border-dashed border-tutu-blue/50 bg-tutu-dark hover:border-tutu-lime cursor-pointer transition-colors text-center">
                                    <Upload className="w-6 h-6 text-tutu-lime" />
                                    <span className="text-sm font-bold text-tutu-light">
                                      Enviar Arquivo
                                    </span>
                                    <span className="text-xs text-tutu-muted">
                                      {selectedBatchFiles.length === 0
                                        ? `Escolher até ${requiredCount} imagens`
                                        : `Adicionar mais ${requiredCount - selectedBatchFiles.length}`}
                                    </span>
                                    <input
                                      type="file"
                                      multiple
                                      accept="image/jpeg,image/png,image/webp"
                                      onChange={(e) =>
                                        void handleSelectBatchEvidenceFiles(e, currentMission)
                                      }
                                      className="hidden"
                                    />
                                  </label>
                                </div>
                              )
                            )}

                            {selectedBatchFiles.length > 0 && (
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                {selectedBatchFiles.map((item, idx) => (
                                  <div
                                    key={`${item.file.name}-${idx}`}
                                    className="p-2.5 rounded-xl bg-tutu-dark border border-tutu-secondary space-y-2 flex flex-col justify-between"
                                  >
                                    <div className="space-y-1.5">
                                      <div className="flex items-center justify-between gap-1 text-xs">
                                        <span className="px-2 py-0.5 rounded bg-tutu-secondary text-tutu-highlight font-bold">
                                          Foto {idx + 1} {startupLabels[idx] ? `• ${startupLabels[idx]}` : ''}
                                        </span>
                                        <span className="text-tutu-muted font-mono">
                                          {formatFileSize(item.file.size)}
                                        </span>
                                      </div>
                                      <div className="rounded-lg overflow-hidden border border-tutu-secondary bg-tutu-secondary/20 h-28 flex items-center justify-center">
                                        <img
                                          src={item.previewUrl}
                                          alt={`Prévia Foto ${idx + 1}`}
                                          className="h-full w-full object-cover"
                                        />
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2 pt-1">
                                      <label className="flex-1 min-h-[40px] flex items-center justify-center px-3 py-2 rounded-xl btn-tutu-outline text-xs font-semibold cursor-pointer">
                                        Substituir
                                        <input
                                          type="file"
                                          accept="image/jpeg,image/png,image/webp"
                                          onChange={(e) => void handleReplaceBatchFile(idx, e)}
                                          className="hidden"
                                        />
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveBatchFile(idx)}
                                        className="min-h-[40px] px-3 py-2 rounded-xl bg-red-500/15 border border-red-400/40 text-red-200 hover:bg-red-500/25 text-xs font-semibold"
                                      >
                                        Remover
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      /* Fluxo inline padrão para 1 arquivo (foto, print, vídeo ou arquivo) */
                      <div className="space-y-3">
                        {isInlineCameraOpen && currentMission.evidenceType !== 'video' ? (
                          <InlineCameraCapture
                            onConfirmPhoto={(file) => {
                              setIsInlineCameraOpen(false);
                              void processSingleEvidenceFile(file, currentMission);
                            }}
                            onCancel={() => setIsInlineCameraOpen(false)}
                          />
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {/* OPÇÃO A — ABRIR CÂMERA */}
                            {currentMission.evidenceType === 'video' ? (
                              <label className="min-h-[88px] flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border-2 border-tutu-lime/60 bg-tutu-lime/10 hover:bg-tutu-lime/15 cursor-pointer transition-colors text-center">
                                <Film className="w-6 h-6 text-tutu-lime" />
                                <span className="text-sm font-bold text-tutu-lime">
                                  Abrir Câmera (Vídeo)
                                </span>
                                <span className="text-xs text-tutu-muted">
                                  Gravar vídeo pelo celular
                                </span>
                                <input
                                  type="file"
                                  accept="video/*"
                                  capture="environment"
                                  onChange={(e) =>
                                    void handleSelectEvidenceFile(e, currentMission)
                                  }
                                  className="hidden"
                                />
                              </label>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setUploadError(null);
                                  setIsInlineCameraOpen(true);
                                }}
                                className="min-h-[88px] flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border-2 border-tutu-lime/60 bg-tutu-lime/10 hover:bg-tutu-lime/15 transition-colors text-center"
                              >
                                <Camera className="w-6 h-6 text-tutu-lime" />
                                <span className="text-sm font-bold text-tutu-lime">
                                  Abrir Câmera
                                </span>
                                <span className="text-xs text-tutu-muted">
                                  Tirar foto agora dentro do card
                                </span>
                              </button>
                            )}

                            {/* OPÇÃO B — ENVIAR ARQUIVO */}
                            <label className="min-h-[88px] flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border-2 border-dashed border-tutu-blue/50 bg-tutu-dark hover:border-tutu-lime cursor-pointer transition-colors text-center">
                              <Upload className="w-6 h-6 text-tutu-lime" />
                              <span className="text-sm font-bold text-tutu-light">
                                {selectedFile ? 'Substituir Arquivo' : 'Enviar Arquivo'}
                              </span>
                              <span className="text-xs text-tutu-muted">
                                Escolher da galeria ou dispositivo
                              </span>
                              <input
                                type="file"
                                accept={getEvidenceAcceptAttr(currentMission.evidenceType)}
                                onChange={(e) =>
                                  void handleSelectEvidenceFile(e, currentMission)
                                }
                                className="hidden"
                              />
                            </label>
                          </div>
                        )}

                        {selectedFile && !isInlineCameraOpen && (
                          <div className="p-3.5 rounded-2xl bg-tutu-dark border border-tutu-secondary space-y-3">
                            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                              <div className="flex items-center gap-2 min-w-0">
                                <CheckCircle2 className="w-4 h-4 text-tutu-blue shrink-0" />
                                <span className="text-tutu-light font-semibold truncate">
                                  {selectedFile.name}
                                </span>
                              </div>
                              <span className="text-xs text-tutu-lime font-mono shrink-0">
                                {formatFileSize(selectedFile.size)}
                              </span>
                            </div>
                            {filePreviewUrl && (
                              <div className="rounded-xl overflow-hidden border border-tutu-secondary bg-tutu-secondary/20 max-h-60 flex items-center justify-center">
                                <img
                                  src={filePreviewUrl}
                                  alt="Pré-visualização da evidência"
                                  className="max-h-60 w-auto object-contain"
                                />
                              </div>
                            )}
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <label className="min-h-[40px] px-3.5 py-2 rounded-xl btn-tutu-outline text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                <span>Substituir arquivo</span>
                                <input
                                  type="file"
                                  accept={getEvidenceAcceptAttr(currentMission.evidenceType)}
                                  onChange={(e) =>
                                    void handleSelectEvidenceFile(e, currentMission)
                                  }
                                  className="hidden"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
                                  setFilePreviewUrl(null);
                                  setSelectedFile(null);
                                  setUploadError(null);
                                }}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-400/40 text-red-200 hover:bg-red-500/25 text-xs font-semibold"
                              >
                                Remover
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {isPreparingMedia && (
                      <div className="p-3 rounded-xl bg-tutu-lime/10 border border-tutu-lime/40 text-xs sm:text-sm text-tutu-lime flex items-center gap-2.5">
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>Otimizando foto para envio rápido...</span>
                      </div>
                    )}

                    {uploadError && (
                      <div className="p-3 rounded-xl bg-red-500/15 border border-red-400/40 text-xs sm:text-sm text-red-200 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                        <span>{uploadError}</span>
                      </div>
                    )}

                    <div className="flex justify-end pt-1">
                      <button
                        type="submit"
                        disabled={
                          isUploadingEvidence ||
                          isPreparingMedia ||
                          isInlineCameraOpen ||
                          (currentMission.evidenceType !== 'text' &&
                            ((currentMission.requiredEvidenceCount || 1) > 1
                              ? selectedBatchFiles.length !==
                              Math.max(1, Number(currentMission.requiredEvidenceCount || 1))
                              : !selectedFile))
                        }
                        className="min-h-[50px] w-full sm:w-auto px-7 py-3 rounded-xl btn-tutu-lime text-sm sm:text-base font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {(isUploadingEvidence || isPreparingMedia) && (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        )}
                        <span>
                          {isPreparingMedia
                            ? 'Preparando foto...'
                            : isUploadingEvidence
                              ? 'Enviando...'
                              : (currentMission.requiredEvidenceCount || 1) > 1
                                ? `Enviar ${currentMission.requiredEvidenceCount} Fotos e Concluir`
                                : currentMission.evidenceType === 'video'
                                  ? 'Enviar Vídeo e Concluir'
                                  : currentMission.evidenceType === 'text'
                                    ? 'Enviar Resposta e Concluir'
                                    : 'Enviar Evidência e Concluir'}
                        </span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="pt-4 border-t border-tutu-secondary flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleActionClick(currentMission)}
                      className="min-h-[50px] w-full sm:w-auto px-7 py-3 rounded-xl btn-tutu-lime text-sm sm:text-base font-bold flex items-center justify-center gap-2"
                    >
                      {currentMission.category === 'Quiz' ? (
                        <>
                          <HelpCircle className="w-4 h-4 shrink-0" />
                          <span>Responder Quiz</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Confirmar Conclusão</span>
                        </>
                      )}
                    </button>
                  </div>
                )
              )}

              {currentMission.status === 'Aguardando validação' && (
                <div className="p-4 rounded-xl bg-tutu-dark border border-tutu-secondary flex items-center gap-2.5 text-xs sm:text-sm text-tutu-light font-medium">
                  <Send className="w-4 h-4 text-tutu-lime shrink-0" />
                  <span>Evidência enviada com sucesso! Aguardando conferência da organização.</span>
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}

      {/* Missões Extras com Evidência Obrigatória (independentes da sequência oficial) */}
      {extraEvidenceMissions.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-widest text-tutu-lime block">
                Atividades Complementares • Fora do Circuito Oficial
              </span>
              <h2 className="font-display font-bold text-xl sm:text-2xl text-tutu-light">
                Missões Extras com Evidência
              </h2>
            </div>
            <span className="text-xs text-tutu-light/65">
              Não alteram a ordem nem a reserva do circuito oficial.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {extraEvidenceMissions.map((extraMission) => {
              const extraSub = getOwnSubmissionForMission(extraMission.id);
              const isApproved = extraSub?.status === 'Aprovada' || extraMission.status === 'Concluída';
              const isPending = extraSub?.status === 'Pendente';
              const isRejected = extraSub?.status === 'Rejeitada';

              return (
                <div
                  key={extraMission.id}
                  className="tutu-card p-5 space-y-4 border border-tutu-secondary/50 bg-tutu-dark/75 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-tutu-secondary/40 border border-tutu-secondary/60 text-[11px] font-bold text-tutu-light">
                          Missão Extra
                        </span>
                        <CategoryPill category={extraMission.category} />
                      </div>
                      <span className="text-xs font-display font-bold text-tutu-lime flex items-center gap-1">
                        <Zap className="w-3.5 h-3.5 fill-tutu-lime" />
                        +{formatPoints(extraMission.points)}
                      </span>
                    </div>

                    <div>
                      <h3 className="font-display font-bold text-lg text-tutu-light">
                        {extraMission.title}
                      </h3>
                      <p className="text-xs text-tutu-light/70 mt-0.5">
                        {extraMission.startupName} • {extraMission.period}
                      </p>
                      <p className="text-xs text-tutu-light/85 mt-2 leading-relaxed">
                        {extraMission.description}
                      </p>
                    </div>

                    <div className="p-3 rounded-xl bg-tutu-blue/15 border border-tutu-blue/35 text-[11px] text-tutu-light/85 space-y-1.5">
                      <div className="flex items-center gap-1.5 font-bold text-tutu-lime">
                        {extraMission.evidenceType === 'photo' ? (
                          <Camera className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Paperclip className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{getEvidenceRequirementsLabel(extraMission.evidenceType)}</span>
                      </div>
                      <p className="text-tutu-light/75">{extraMission.completionCriteria}</p>
                    </div>

                    {extraSub && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${isApproved
                            ? 'bg-tutu-lime text-tutu-dark'
                            : isRejected
                              ? 'bg-red-500/20 text-red-200 border border-red-400/40'
                              : 'bg-tutu-blue text-tutu-light'
                            }`}
                        >
                          Evidência: {extraSub.status}
                        </span>
                        {extraSub.hasFile && (
                          <button
                            type="button"
                            onClick={() => handleOpenOwnEvidence(extraSub)}
                            disabled={loadingEvidenceId === extraSub.id}
                            className="px-2.5 py-1 rounded-lg bg-tutu-dark/80 border border-tutu-lime/35 text-tutu-lime hover:bg-tutu-lime/10 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            {loadingEvidenceId === extraSub.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : extraSub.evidenceMimeType?.startsWith('image/') ? (
                              <Eye className="w-3 h-3" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            <span>Ver/Baixar Evidência</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleActionClick(extraMission)}
                    disabled={isApproved || isPending}
                    className={`min-h-[44px] w-full px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${isApproved
                      ? 'bg-tutu-lime/15 text-tutu-lime border border-tutu-lime/40 cursor-default'
                      : isPending
                        ? 'bg-tutu-secondary/40 text-tutu-light border border-tutu-secondary/60 cursor-default'
                        : 'btn-tutu-lime'
                      }`}
                  >
                    {isApproved ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Evidência Aprovada</span>
                      </>
                    ) : isPending ? (
                      <>
                        <Send className="w-4 h-4 shrink-0" />
                        <span>Aguardando Validação</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4 shrink-0" />
                        <span>
                          {isRejected ? 'Reenviar Evidência' : 'Enviar Evidência'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Histórico Discreto de Missões Concluídas (Colapsável) */}
      {completedMissions.length > 0 && (
        <div className="tutu-card overflow-hidden border border-tutu-secondary/35 bg-tutu-dark/50">
          <button
            type="button"
            onClick={() => setShowCompletedHistory((prev) => !prev)}
            className="w-full p-4 flex items-center justify-between text-left text-xs font-semibold text-tutu-light hover:bg-tutu-secondary/20 transition-colors"
          >
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-tutu-lime shrink-0" />
              <span>
                Histórico de Missões Concluídas ({completedMissions.length} de {sequentialMissions.length})
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-tutu-light/60">
              <span className="text-[11px]">
                {showCompletedHistory ? 'Recolher' : 'Exibir'}
              </span>
              {showCompletedHistory ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </div>
          </button>

          {showCompletedHistory && (
            <div className="divide-y divide-tutu-secondary/30 border-t border-tutu-secondary/30 p-2 sm:p-3 bg-tutu-dark/80">
              {completedMissions.map((m) => {
                const ownSub = getOwnSubmissionForMission(m.id);
                return (
                  <div
                    key={m.id}
                    className="p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl hover:bg-tutu-secondary/15 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-tutu-lime/20 text-tutu-lime border border-tutu-lime/40 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <h4 className="text-xs sm:text-sm font-semibold text-tutu-light truncate">
                          Etapa {m.sequenceOrder}: {m.title}
                        </h4>
                        <p className="text-[11px] text-tutu-light/60 truncate">
                          {m.startupName} • {m.completionCriteria}
                        </p>
                        {ownSub?.status === 'Rejeitada' && ownSub.rejectionReason && (
                          <p className="text-[11px] text-red-200 mt-1">
                            Motivo da rejeição: {ownSub.rejectionReason}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-end sm:self-auto text-xs">
                      {ownSub?.evidenceFiles && ownSub.evidenceFiles.length > 1 ? (
                        ownSub.evidenceFiles.map((ef) => {
                          const fileKey = `${ownSub.id}:${ef.id}`;
                          return (
                            <button
                              key={ef.id}
                              type="button"
                              onClick={() => handleOpenOwnEvidence(ownSub, ef)}
                              disabled={loadingEvidenceId === fileKey}
                              className="px-2.5 py-1 rounded-lg bg-tutu-dark/80 border border-tutu-lime/35 text-tutu-lime hover:bg-tutu-lime/10 text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              {loadingEvidenceId === fileKey ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Eye className="w-3 h-3" />
                              )}
                              <span>Foto {ef.fileOrder}</span>
                            </button>
                          );
                        })
                      ) : ownSub?.hasFile ? (
                        <button
                          type="button"
                          onClick={() => handleOpenOwnEvidence(ownSub)}
                          disabled={loadingEvidenceId === ownSub.id}
                          className="px-2.5 py-1 rounded-lg bg-tutu-dark/80 border border-tutu-lime/35 text-tutu-lime hover:bg-tutu-lime/10 text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          {loadingEvidenceId === ownSub.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : ownSub.evidenceMimeType?.startsWith('image/') ? (
                            <Eye className="w-3 h-3" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          <span>Evidência</span>
                        </button>
                      ) : null}
                      {ownSub?.status === 'Rejeitada' ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-red-500/20 text-red-200 border border-red-400/40 text-[10px] font-bold">
                          {typeof ownSub.reversedPoints === 'number' && ownSub.reversedPoints > 0
                            ? `Rejeitada • Estornado (-${formatPoints(ownSub.reversedPoints)})`
                            : 'Evidência Rejeitada'}
                        </span>
                      ) : (
                        <>
                          <span className="text-tutu-lime font-bold">
                            +{formatPoints(m.points)}
                          </span>
                          {m.speedBonusAwarded ? (
                            <span className="px-2 py-0.5 rounded bg-tutu-lime/10 text-tutu-lime text-[10px] font-bold border border-tutu-lime/30">
                              +{m.speedBonusAwarded} bônus
                            </span>
                          ) : null}
                          {ownSub?.status === 'Aprovada' ? (
                            <span className="px-2 py-0.5 rounded-full bg-tutu-lime text-tutu-dark text-[10px] font-bold">
                              Conferida e Aprovada
                            </span>
                          ) : ownSub?.status === 'Pendente' ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40 text-[10px] font-semibold">
                              Pontuada • Aguardando revisão final
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-tutu-secondary/30 text-tutu-light/75 text-[10px]">
                              Concluída
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* QUIZ MODAL */}
      {activeQuizMission && activeQuizMission.quizQuestions && (
        <div className="fixed inset-0 z-50 bg-tutu-dark/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="tutu-card max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-8 space-y-5 sm:space-y-6 border-2 border-tutu-lime">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs font-bold uppercase text-tutu-lime">
                  Quiz Interativo • {activeQuizMission.startupName}
                </span>
                <h3 className="font-display font-bold text-xl sm:text-2xl text-tutu-light mt-1">
                  {activeQuizMission.title}
                </h3>
              </div>
              <button
                onClick={() => setActiveQuizMission(null)}
                className="min-h-[38px] text-xs text-tutu-light/70 hover:text-tutu-light px-3 py-1.5 rounded-lg bg-tutu-secondary/30 shrink-0"
              >
                Fechar
              </button>
            </div>

            <form onSubmit={handleQuizSubmit} className="space-y-4 sm:space-y-5">
              {activeQuizMission.quizQuestions.map((q, qIdx) => (
                <div
                  key={qIdx}
                  className="p-3.5 sm:p-4 rounded-xl bg-tutu-dark/80 border border-tutu-secondary/50 space-y-3"
                >
                  <p className="text-xs sm:text-sm font-semibold text-tutu-light leading-relaxed">
                    {qIdx + 1}. {q.question}
                  </p>
                  <div className="space-y-2">
                    {q.options.map((opt, optIdx) => (
                      <label
                        key={optIdx}
                        className={`flex items-start gap-3 p-3 rounded-lg border text-xs cursor-pointer transition-colors ${quizAnswers[qIdx] === optIdx
                          ? 'bg-tutu-blue/30 border-tutu-lime text-tutu-light font-semibold'
                          : 'bg-tutu-dark/50 border-tutu-secondary/30 text-tutu-light/80'
                          }`}
                      >
                        <input
                          type="radio"
                          name={`q-${qIdx}`}
                          required
                          checked={quizAnswers[qIdx] === optIdx}
                          onChange={() =>
                            setQuizAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
                          }
                          className="accent-tutu-lime mt-0.5 shrink-0"
                        />
                        <span className="leading-relaxed">{opt}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveQuizMission(null)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl btn-tutu-outline text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2.5 rounded-xl btn-tutu-lime text-xs"
                >
                  Confirmar Respostas (+{formatPoints(activeQuizMission.points)})
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EVIDENCE SUBMISSION MODAL */}
      {evidenceMission && (() => {
        const liveEvidenceMission =
          missions.find((m) => m.id === evidenceMission.id) || evidenceMission;
        return (
          <div className="fixed inset-0 z-50 bg-tutu-dark/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
            <div className="tutu-card max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-8 space-y-5 border-2 border-tutu-lime">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-bold uppercase text-tutu-lime">
                    {evidenceMission.requiresEvidence
                      ? 'Envio de Evidência Obrigatória'
                      : 'Envio para Curadoria'}
                  </span>
                  <h3 className="font-display font-bold text-xl sm:text-2xl text-tutu-light mt-1">
                    {evidenceMission.title}
                  </h3>
                  <p className="text-xs text-tutu-light/75 mt-1 leading-relaxed">
                    {evidenceMission.requiresEvidence && evidenceMission.evidenceType !== 'text'
                      ? `Anexe sua comprovação (${getEvidenceRequirementsLabel(evidenceMission.evidenceType, evidenceMission.maxVideoSeconds)}). A pontuação é contabilizada imediatamente e a evidência fica sujeita à conferência final.`
                      : 'Escreva sua resposta completa abaixo. A pontuação é contabilizada imediatamente e o registro fica sujeito à conferência final.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetEvidenceModal}
                  disabled={isUploadingEvidence}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-tutu-secondary/30 text-tutu-light/70 hover:text-tutu-light shrink-0"
                  aria-label="Fechar modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {liveEvidenceMission.status === 'Em andamento' && liveEvidenceMission.startedAtMs && (
                <MissionTimer
                  compact
                  status={liveEvidenceMission.status}
                  startedAtMs={liveEvidenceMission.startedAtMs}
                  durationSeconds={liveEvidenceMission.durationSeconds}
                  targetEndAtMs={liveEvidenceMission.targetEndAtMs}
                  serverTimeMs={liveEvidenceMission.serverTimeMs}
                  completionPoints={liveEvidenceMission.completionPoints ?? liveEvidenceMission.points}
                  maxSpeedBonus={liveEvidenceMission.maxSpeedBonus}
                  potentialSpeedBonus={liveEvidenceMission.potentialSpeedBonus}
                />
              )}

              <form onSubmit={handleEvidenceSubmit} className="space-y-4">
                {evidenceMission.requiresEvidence && evidenceMission.evidenceType !== 'text' ? (() => {
                  const requiredCount = Math.max(1, Number(evidenceMission.requiredEvidenceCount || 1));
                  const isMultiPhoto = requiredCount > 1;
                  const startupLabels = identity.activeOrganizations.map((s) => s.name);

                  if (isMultiPhoto) {
                    return (
                      <>
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <label className="block text-xs font-semibold text-tutu-light">
                              Envie {requiredCount} Prints de Comprovação *
                            </label>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${selectedBatchFiles.length === requiredCount
                                ? 'bg-tutu-lime/20 text-tutu-lime border-tutu-lime/50'
                                : 'bg-tutu-secondary/30 text-tutu-light/85 border-tutu-secondary/50'
                                }`}
                            >
                              {selectedBatchFiles.length} de {requiredCount} selecionadas
                            </span>
                          </div>

                          <div className="p-3 rounded-xl bg-tutu-blue/15 border border-tutu-blue/35 text-[11px] text-tutu-light/85 space-y-1">
                            <p className="font-semibold text-tutu-lime">
                              Envie 1 captura de tela para cada comprovação solicitada na missão:
                            </p>
                            <p className="text-tutu-light/80">
                              Organização(ões) ativa(s): <strong>{identity.activeOrganizationsListLabel}</strong>
                            </p>
                            <p className="text-tutu-light/65">
                              Formatos aceitos: JPG, JPEG, PNG ou WEBP (até 5 MB por imagem). Você pode selecionar as 3 de uma vez ou adicionar uma por uma.
                            </p>
                          </div>

                          {selectedBatchFiles.length < requiredCount && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-tutu-lime/60 bg-tutu-lime/10 hover:bg-tutu-lime/15 cursor-pointer transition-colors text-center">
                                <Camera className="w-5 h-5 text-tutu-lime" />
                                <span className="text-xs font-bold text-tutu-lime">
                                  Tirar Foto com Câmera
                                </span>
                                <span className="text-[11px] text-tutu-light/70">
                                  Abre a câmera do celular
                                </span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  onChange={handleSelectBatchEvidenceFiles}
                                  className="hidden"
                                />
                              </label>

                              <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-tutu-lime/40 bg-tutu-dark/70 hover:border-tutu-lime cursor-pointer transition-colors text-center">
                                <Upload className="w-5 h-5 text-tutu-lime" />
                                <span className="text-xs font-semibold text-tutu-light">
                                  {selectedBatchFiles.length === 0
                                    ? `Escolher da Galeria (até ${requiredCount})`
                                    : `Adicionar da Galeria (+${requiredCount - selectedBatchFiles.length})`}
                                </span>
                                <span className="text-[11px] text-tutu-light/65">
                                  JPG, JPEG, PNG ou WEBP
                                </span>
                                <input
                                  type="file"
                                  multiple
                                  accept="image/jpeg,image/png,image/webp"
                                  onChange={handleSelectBatchEvidenceFiles}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          )}

                          {selectedBatchFiles.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              {selectedBatchFiles.map((item, idx) => (
                                <div
                                  key={`${item.file.name}-${idx}`}
                                  className="p-2.5 rounded-xl bg-tutu-secondary/20 border border-tutu-secondary/40 space-y-2 flex flex-col justify-between"
                                >
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-1 text-[10px]">
                                      <span className="px-1.5 py-0.5 rounded bg-tutu-lime/15 text-tutu-lime font-bold">
                                        Foto {idx + 1} {startupLabels[idx] ? `• ${startupLabels[idx]}` : ''}
                                      </span>
                                      <span className="text-tutu-light/65 font-mono">
                                        {formatFileSize(item.file.size)}
                                      </span>
                                    </div>
                                    <div className="rounded-lg overflow-hidden border border-tutu-secondary/40 bg-tutu-dark h-28 flex items-center justify-center">
                                      <img
                                        src={item.previewUrl}
                                        alt={`Pré-visualização Foto ${idx + 1}`}
                                        className="h-full w-full object-cover"
                                      />
                                    </div>
                                    <p className="text-[10px] text-tutu-light/80 truncate" title={item.file.name}>
                                      {item.file.name}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2 pt-1">
                                    <label className="flex-1 min-h-[40px] flex items-center justify-center px-3 py-2 rounded-xl bg-tutu-dark/80 border border-tutu-secondary/50 text-tutu-light hover:border-tutu-lime text-xs font-semibold cursor-pointer">
                                      Trocar
                                      <input
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp"
                                        onChange={(e) => handleReplaceBatchFile(idx, e)}
                                        className="hidden"
                                      />
                                    </label>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveBatchFile(idx)}
                                      className="min-h-[40px] px-3 py-2 rounded-xl bg-red-500/15 border border-red-400/40 text-red-200 hover:bg-red-500/25 text-xs font-semibold"
                                    >
                                      Remover
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {uploadError && (
                            <div className="p-3 rounded-xl bg-red-500/15 border border-red-400/40 text-xs text-red-200 flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                              <span>{uploadError}</span>
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="block text-xs text-tutu-light/80 mb-1">
                            Observação (opcional)
                          </label>
                          <textarea
                            rows={2}
                            value={evidenceText}
                            onChange={(e) => setEvidenceText(e.target.value)}
                            placeholder="Ex.: Observação opcional sobre as evidências enviadas."
                            className="input-tutu text-xs"
                          />
                        </div>
                      </>
                    );
                  }

                  return (
                    <>
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-tutu-light">
                          Arquivo de Evidência *
                        </label>
                        <div
                          className={`grid grid-cols-1 gap-2.5 ${evidenceMission.evidenceType === 'photo_or_video'
                            ? 'sm:grid-cols-3'
                            : 'sm:grid-cols-2'
                            }`}
                        >
                          <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-tutu-lime/60 bg-tutu-lime/10 hover:bg-tutu-lime/15 cursor-pointer transition-colors text-center">
                            <Camera className="w-6 h-6 text-tutu-lime" />
                            <span className="text-xs font-bold text-tutu-lime">
                              {evidenceMission.evidenceType === 'video'
                                ? 'Gravar Vídeo com Câmera'
                                : 'Tirar Foto com Câmera'}
                            </span>
                            <span className="text-[11px] text-tutu-light/70">
                              Abre direto a câmera do celular
                            </span>
                            <input
                              type="file"
                              accept={
                                evidenceMission.evidenceType === 'video' ? 'video/*' : 'image/*'
                              }
                              capture="environment"
                              onChange={handleSelectEvidenceFile}
                              className="hidden"
                            />
                          </label>

                          {evidenceMission.evidenceType === 'photo_or_video' && (
                            <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-tutu-lime/50 bg-tutu-lime/5 hover:bg-tutu-lime/15 cursor-pointer transition-colors text-center">
                              <Film className="w-6 h-6 text-tutu-lime" />
                              <span className="text-xs font-bold text-tutu-lime">
                                Gravar Vídeo com Câmera
                              </span>
                              <span className="text-[11px] text-tutu-light/70">
                                Abre a câmera em modo vídeo
                              </span>
                              <input
                                type="file"
                                accept="video/*"
                                capture="environment"
                                onChange={handleSelectEvidenceFile}
                                className="hidden"
                              />
                            </label>
                          )}

                          <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-tutu-lime/40 bg-tutu-dark/70 hover:border-tutu-lime cursor-pointer transition-colors text-center">
                            <Upload className="w-6 h-6 text-tutu-lime" />
                            <span className="text-xs font-semibold text-tutu-light">
                              {selectedFile
                                ? 'Trocar Arquivo da Galeria'
                                : evidenceMission.evidenceType === 'video'
                                  ? 'Escolher Vídeo da Galeria'
                                  : 'Escolher da Galeria / Arquivo'}
                            </span>
                            <span className="text-[11px] text-tutu-light/65">
                              {getEvidenceRequirementsLabel(
                                evidenceMission.evidenceType,
                                evidenceMission.maxVideoSeconds
                              )}
                            </span>
                            <input
                              type="file"
                              accept={getEvidenceAcceptAttr(evidenceMission.evidenceType)}
                              onChange={handleSelectEvidenceFile}
                              className="hidden"
                            />
                          </label>
                        </div>

                        {selectedFile && (
                          <div className="p-3 rounded-xl bg-tutu-secondary/20 border border-tutu-secondary/40 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                <FileText className="w-4 h-4 text-tutu-lime shrink-0" />
                                <span className="text-tutu-light font-medium truncate">
                                  {selectedFile.name}
                                </span>
                              </div>
                              <span className="text-[11px] text-tutu-lime font-mono shrink-0">
                                {formatFileSize(selectedFile.size)}
                              </span>
                            </div>
                            {filePreviewUrl && (
                              <div className="rounded-lg overflow-hidden border border-tutu-secondary/40 bg-tutu-dark max-h-56 flex items-center justify-center">
                                <img
                                  src={filePreviewUrl}
                                  alt="Pré-visualização da evidência"
                                  className="max-h-56 w-auto object-contain"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {uploadError && (
                          <div className="p-3 rounded-xl bg-red-500/15 border border-red-400/40 text-xs text-red-200 flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                            <span>{uploadError}</span>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs text-tutu-light/80 mb-1">
                          Observação (opcional)
                        </label>
                        <textarea
                          rows={2}
                          value={evidenceText}
                          onChange={(e) => setEvidenceText(e.target.value)}
                          placeholder="Ex.: Foto registrada no estande após a demonstração."
                          className="input-tutu text-xs"
                        />
                      </div>
                    </>
                  );
                })() : (
                  <textarea
                    rows={3}
                    required
                    value={evidenceText}
                    onChange={(e) => setEvidenceText(e.target.value)}
                    placeholder="Ex.: Participei da dinâmica no estande e recebi a validação da equipe"
                    className="input-tutu text-xs"
                  />
                )}

                {isPreparingMedia && (
                  <div className="p-3 rounded-xl bg-tutu-lime/10 border border-tutu-lime/40 text-xs sm:text-sm text-tutu-lime flex items-center gap-2.5">
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Otimizando foto para envio rápido...</span>
                  </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={resetEvidenceModal}
                    disabled={isUploadingEvidence || isPreparingMedia}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl btn-tutu-outline text-sm disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isUploadingEvidence ||
                      isPreparingMedia ||
                      (Boolean(evidenceMission.requiresEvidence) &&
                        evidenceMission.evidenceType !== 'text' &&
                        ((evidenceMission.requiredEvidenceCount || 1) > 1
                          ? selectedBatchFiles.length !==
                          Math.max(1, Number(evidenceMission.requiredEvidenceCount || 1))
                          : !selectedFile))
                    }
                    className="min-h-[46px] px-5 py-2.5 rounded-xl btn-tutu-lime text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {(isUploadingEvidence || isPreparingMedia) && (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    )}
                    <span>
                      {isPreparingMedia
                        ? 'Preparando foto...'
                        : isUploadingEvidence
                          ? 'Enviando...'
                          : (evidenceMission.requiredEvidenceCount || 1) > 1
                            ? `Enviar ${evidenceMission.requiredEvidenceCount} Fotos e Concluir`
                            : evidenceMission.evidenceType === 'video'
                              ? 'Enviar Vídeo e Concluir'
                              : evidenceMission.evidenceType === 'text'
                                ? 'Enviar Resposta e Concluir'
                                : 'Enviar Foto e Concluir'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* AUTHENTICATED IMAGE PREVIEW MODAL */}
      {previewModal && (
        <div className="fixed inset-0 z-50 bg-tutu-dark/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tutu-card max-w-3xl w-full p-4 sm:p-6 space-y-4 border-2 border-tutu-lime">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display font-bold text-base sm:text-lg text-tutu-light truncate">
                {previewModal.fileName}
              </h3>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewModal.url);
                  setPreviewModal(null);
                }}
                className="min-h-[36px] px-3 py-1 rounded-lg bg-tutu-secondary/30 text-xs text-tutu-light hover:text-tutu-lime flex items-center gap-1"
              >
                <X className="w-4 h-4" />
                <span>Fechar</span>
              </button>
            </div>
            <div className="rounded-xl overflow-hidden bg-tutu-dark border border-tutu-secondary/40 flex items-center justify-center max-h-[70vh]">
              <img
                src={previewModal.url}
                alt={previewModal.fileName}
                className="max-h-[70vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
