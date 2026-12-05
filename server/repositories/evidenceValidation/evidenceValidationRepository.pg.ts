import type { Pool } from 'pg';
import {
  deleteEvidenceFileIfExists,
  EVIDENCE_STORAGE_DIR,
  type EvidenceRequirementType,
  saveEvidenceFileToDisk,
  validateAndDetectEvidenceFile,
} from '../../db/evidenceStorage';
import {
  isPgUniqueViolation,
  type PgClientLike,
  toBool,
  toSafeNumber,
  withPgTransaction,
} from '../../db/pgHelpers';
import { createPgMissionEngineRepository } from '../missionEngine/missionEngineRepository.pg';
import { revalidateActiveHomologationsPg } from '../rankingHomologation/rankingHomologationRepository.pg';
import type {
  EnrichedAdminValidationItem,
  EvidenceFileDownloadRecord,
  EvidenceFileItem,
  EvidenceValidationRepository,
  EvidenceValidationResult,
  ReviewValidationInput,
  SubmitEvidenceBatchInput,
  SubmitEvidenceUploadInput,
  SubmitTextValidationInput,
  ValidationItem,
} from './evidenceValidationRepository.types';

export interface PgEvidenceValidationRepositoryOptions {
  schemaName?: string;
}

const VALID_EVIDENCE_TYPES: EvidenceRequirementType[] = [
  'photo',
  'print',
  'video',
  'photo_or_video',
  'text',
  'file',
  'both',
];

class TxAbortWithResult extends Error {
  public readonly result: EvidenceValidationResult<never>;

  constructor(result: EvidenceValidationResult<never>) {
    super('TX_ABORT_WITH_RESULT');
    this.result = result;
  }
}

function resolveSubmissionDateKeyBrasilia(submittedAtStr: string, completionId: string): string {
  const brMatch = submittedAtStr.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }
  const isoMatch = submittedAtStr.match(/(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    return isoMatch[1];
  }
  const idMsMatch = completionId.match(/^val-(\d{13})/);
  if (idMsMatch) {
    const ms = Number(idMsMatch[1]);
    if (Number.isFinite(ms)) {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(ms));
      return parts;
    }
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function checkMissionBeforeAvailableFrom(
  availableFrom: unknown,
  nowMs: number = Date.now()
): { blocked: boolean; availableFromIso: string | null } {
  if (!availableFrom) {
    return { blocked: false, availableFromIso: null };
  }
  const raw = String(availableFrom).trim();
  if (!raw) {
    return { blocked: false, availableFromIso: null };
  }
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) {
    return { blocked: false, availableFromIso: null };
  }
  return {
    blocked: nowMs < parsed,
    availableFromIso: new Date(parsed).toISOString(),
  };
}

function mapPgValidationRow(
  row: Record<string, unknown>,
  evidenceFiles?: EvidenceFileItem[]
): ValidationItem {
  const files = evidenceFiles && evidenceFiles.length > 0 ? evidenceFiles : undefined;
  const submittedAtStr = String(row.submitted_at);
  return {
    id: String(row.id),
    participantId: String(row.participant_id),
    participantName: String(row.participant_name),
    missionId: String(row.mission_id),
    missionTitle: String(row.mission_title),
    startupId: String(row.startup_id),
    startupName: String(row.startup_name),
    submittedAt: submittedAtStr,
    submittedDate: resolveSubmissionDateKeyBrasilia(submittedAtStr, String(row.id)),
    evidenceDescription: String(row.evidence_description),
    evidenceCode: String(row.evidence_code),
    evidenceFileName: row.evidence_file_name ? String(row.evidence_file_name) : undefined,
    evidenceMimeType: row.evidence_mime_type ? String(row.evidence_mime_type) : undefined,
    evidenceSizeBytes:
      row.evidence_size_bytes !== null && row.evidence_size_bytes !== undefined
        ? toSafeNumber(row.evidence_size_bytes, 0)
        : undefined,
    evidenceDurationSeconds:
      row.evidence_duration_seconds !== null && row.evidence_duration_seconds !== undefined
        ? toSafeNumber(row.evidence_duration_seconds, 0)
        : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reversedPoints:
      row.reversed_points !== null && row.reversed_points !== undefined
        ? toSafeNumber(row.reversed_points, 0)
        : 0,
    reversedAt: row.reversed_at ? String(row.reversed_at) : null,
    trackId: row.track_id ? String(row.track_id) : null,
    hasFile: Boolean(row.evidence_stored_name) || Boolean(files && files.length > 0),
    evidenceFiles: files,
    pointsAwarded: toSafeNumber(row.points_awarded, 0),
    status: row.status as ValidationItem['status'],
  };
}

function formatNowBr(nowMs: number): string {
  return new Date(nowMs).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function createPgEvidenceValidationRepository(
  pool: Pool,
  options: PgEvidenceValidationRepositoryOptions = {}
): EvidenceValidationRepository {
  const schemaName = options.schemaName;
  if (schemaName && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error(`Nome de schema PostgreSQL inválido: "${schemaName}"`);
  }

  const missionEngineRepo = createPgMissionEngineRepository(pool, { schemaName });

  async function runTx<T>(fn: (client: PgClientLike) => Promise<T>): Promise<T> {
    return withPgTransaction(pool, async (client) => {
      if (schemaName) {
        await client.query(`SET LOCAL search_path TO "${schemaName}"`);
      }
      return fn(client);
    });
  }

  type Queryable = Pick<PgClientLike, 'query'>;

  async function runRead<T>(fn: (client: Queryable) => Promise<T>): Promise<T> {
    if (!schemaName) {
      return fn(pool);
    }
    return runTx(fn);
  }

  async function getEvidenceFilesMapPg(
    client: Queryable,
    completionIds: string[]
  ): Promise<Map<string, EvidenceFileItem[]>> {
    const map = new Map<string, EvidenceFileItem[]>();
    if (completionIds.length === 0) return map;

    const res = await client.query<Record<string, unknown>>(
      `SELECT id, completion_id, file_order, file_name, mime_type, size_bytes, duration_seconds
       FROM mission_completion_files
       WHERE completion_id = ANY($1::text[])
       ORDER BY completion_id ASC, file_order ASC`,
      [completionIds]
    );

    for (const row of res.rows) {
      const compId = String(row.completion_id);
      const fileId = String(row.id);
      const list = map.get(compId) || [];
      list.push({
        id: fileId,
        completionId: compId,
        fileOrder: toSafeNumber(row.file_order, list.length + 1),
        fileName: String(row.file_name),
        mimeType: String(row.mime_type),
        sizeBytes: toSafeNumber(row.size_bytes, 0),
        durationSeconds:
          row.duration_seconds !== null && row.duration_seconds !== undefined
            ? toSafeNumber(row.duration_seconds, 0)
            : null,
        url: `/api/evidences/${compId}/files/${fileId}`,
      });
      map.set(compId, list);
    }
    return map;
  }

  async function listEnrichedAdminValidationsPg(
    client: Queryable
  ): Promise<EnrichedAdminValidationItem[]> {
    const res = await client.query<Record<string, unknown>>(
      `SELECT mc.*,
              m.track_id AS track_id,
              p.image_publicity_consent AS participant_image_consent,
              p.image_publicity_consent_version AS participant_image_consent_version,
              CASE
                WHEN mc.evidence_sha256 IS NOT NULL THEN (
                  SELECT COUNT(DISTINCT mc2.participant_id)
                  FROM mission_completions mc2
                  WHERE mc2.evidence_sha256 = mc.evidence_sha256
                    AND mc2.mission_id = mc.mission_id
                    AND mc2.status IN ('Pendente', 'Aprovada')
                )
                ELSE 0
              END AS shared_evidence_count
       FROM mission_completions mc
       LEFT JOIN participants p ON p.id = mc.participant_id
       LEFT JOIN missions m ON m.id = mc.mission_id
       ORDER BY mc.id DESC`
    );

    const ids = res.rows.map((r) => String(r.id));
    const filesMap = await getEvidenceFilesMapPg(client, ids);

    return res.rows.map((r) => ({
      ...mapPgValidationRow(r, filesMap.get(String(r.id))),
      sharedEvidenceCount: toSafeNumber(r.shared_evidence_count, 0),
      participantImageConsent: toBool(r.participant_image_consent, false),
      participantImageConsentVersion: r.participant_image_consent_version
        ? String(r.participant_image_consent_version)
        : null,
    }));
  }

  async function isTransactionReversedBySimulationPg(
    client: PgClientLike,
    participantId: string,
    transactionId: string
  ): Promise<boolean> {
    const res = await client.query<{ id: string }>(
      'SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1',
      [`REVERSAL_SIMULATION:${participantId}:${transactionId}`]
    );
    return Boolean(res.rows[0]);
  }

  async function findActiveTransactionByEventKeysPg(
    client: PgClientLike,
    participantId: string,
    eventKeys: string[]
  ): Promise<{ id: string; points_delta: number; event_key: string } | undefined> {
    for (const key of eventKeys) {
      const res = await client.query<{
        id: string;
        points_delta: number | string;
        event_key: string;
      }>('SELECT id, points_delta, event_key FROM points_transactions WHERE event_key = $1 LIMIT 1', [
        key,
      ]);
      const tx = res.rows[0];
      if (tx && !(await isTransactionReversedBySimulationPg(client, participantId, tx.id))) {
        return {
          id: tx.id,
          points_delta: toSafeNumber(tx.points_delta, 0),
          event_key: tx.event_key,
        };
      }
    }
    return undefined;
  }

  async function checkSha256DuplicityPg(
    client: PgClientLike,
    params: {
      sha256: string;
      participantId: string;
      missionId: string;
      allowSharedEvidence: boolean;
    }
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const sameComp = await client.query<{ id: string; mission_id: string; mission_title: string }>(
      `SELECT id, mission_id, mission_title
       FROM mission_completions
       WHERE evidence_sha256 = $1
         AND participant_id = $2
         AND status IN ('Pendente', 'Aprovada')
       LIMIT 1`,
      [params.sha256, params.participantId]
    );
    const sameFile =
      sameComp.rows[0] ||
      (
        await client.query<{ id: string; mission_id: string; mission_title: string }>(
          `SELECT mc.id, mc.mission_id, mc.mission_title
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.sha256 = $1
             AND mc.participant_id = $2
             AND mc.status IN ('Pendente', 'Aprovada')
           LIMIT 1`,
          [params.sha256, params.participantId]
        )
      ).rows[0];

    if (sameFile) {
      return {
        ok: false,
        error: `Este arquivo já foi utilizado por você na missão "${sameFile.mission_title}". Envie uma evidência inédita.`,
      };
    }

    const otherComp = await client.query<{
      id: string;
      mission_id: string;
      mission_title: string;
      participant_id: string;
    }>(
      `SELECT id, mission_id, mission_title, participant_id
       FROM mission_completions
       WHERE evidence_sha256 = $1
         AND participant_id != $2
         AND status IN ('Pendente', 'Aprovada')
       LIMIT 1`,
      [params.sha256, params.participantId]
    );
    const otherFile =
      otherComp.rows[0] ||
      (
        await client.query<{
          id: string;
          mission_id: string;
          mission_title: string;
          participant_id: string;
        }>(
          `SELECT mc.id, mc.mission_id, mc.mission_title, mc.participant_id
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.sha256 = $1
             AND mc.participant_id != $2
             AND mc.status IN ('Pendente', 'Aprovada')
           LIMIT 1`,
          [params.sha256, params.participantId]
        )
      ).rows[0];

    if (otherFile) {
      const isAllowedCollectivePhoto =
        params.allowSharedEvidence && otherFile.mission_id === params.missionId;
      if (!isAllowedCollectivePhoto) {
        return {
          ok: false,
          error:
            'Este arquivo já foi enviado anteriormente em outra submissão. Utilize um registro inédito para esta missão.',
        };
      }
    }

    return { ok: true };
  }

  async function validateSequentialAndDuplicityInTx(
    client: PgClientLike,
    params: {
      participantId: string;
      missionRow: Record<string, unknown>;
      isOfficial: boolean;
      missionTrackKey: string;
    }
  ): Promise<{
    existingPm?: { status: string; started_at_ms: number | null; target_end_at_ms: number | null };
  }> {
    const missionId = String(params.missionRow.id);
    if (params.isOfficial && toSafeNumber(params.missionRow.sequence_order, 0) > 1) {
      const seqOrder = toSafeNumber(params.missionRow.sequence_order, 0);
      const prevRes = await client.query<{ id: string; title: string }>(
        `SELECT id, title
         FROM missions
         WHERE COALESCE(track_id, 'default') = $1
           AND sequence_order = $2
           AND active = TRUE
         LIMIT 1`,
        [params.missionTrackKey, seqOrder - 1]
      );
      const prevMission = prevRes.rows[0];
      if (prevMission) {
        const prevCompleteTx = await findActiveTransactionByEventKeysPg(
          client,
          params.participantId,
          [
            `COMPLETE:${params.participantId}:${prevMission.id}`,
            `COMPLETE:${params.participantId}:${prevMission.id}:POST_SIM_REV`,
          ]
        );
        const prevPmRes = await client.query<{ status: string }>(
          'SELECT status FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1',
          [params.participantId, prevMission.id]
        );
        const prevPm = prevPmRes.rows[0];

        if (!prevCompleteTx && (!prevPm || prevPm.status !== 'Concluída')) {
          throw new TxAbortWithResult({
            ok: false,
            httpStatus: 403,
            code: 'MISSION_LOCKED',
            error: `Bloqueio sequencial: conclua e aguarde a aprovação da Missão 0${seqOrder - 1} antes de enviar evidências desta missão.`,
          });
        }
      }
    }

    const existingCompleteTx = await findActiveTransactionByEventKeysPg(
      client,
      params.participantId,
      [
        `COMPLETE:${params.participantId}:${missionId}`,
        `COMPLETE:${params.participantId}:${missionId}:POST_SIM_REV`,
      ]
    );
    const existingPmRes = await client.query<{
      status: string;
      started_at_ms: string | number | null;
      target_end_at_ms: string | number | null;
    }>(
      'SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1',
      [params.participantId, missionId]
    );
    const existingPmRow = existingPmRes.rows[0];
    const existingPm = existingPmRow
      ? {
          status: String(existingPmRow.status),
          started_at_ms:
            existingPmRow.started_at_ms !== null && existingPmRow.started_at_ms !== undefined
              ? toSafeNumber(existingPmRow.started_at_ms, 0)
              : null,
          target_end_at_ms:
            existingPmRow.target_end_at_ms !== null && existingPmRow.target_end_at_ms !== undefined
              ? toSafeNumber(existingPmRow.target_end_at_ms, 0)
              : null,
        }
      : undefined;

    const existingSubRes = await client.query<{ id: string; status: string }>(
      `SELECT id, status
       FROM mission_completions
       WHERE participant_id = $1
         AND mission_id = $2
         AND status IN ('Pendente', 'Aprovada')
       LIMIT 1`,
      [params.participantId, missionId]
    );
    const existingSub = existingSubRes.rows[0];

    if (existingCompleteTx || (existingPm && existingPm.status === 'Concluída') || existingSub) {
      throw new TxAbortWithResult({
        ok: false,
        httpStatus: 409,
        code: 'EVIDENCE_ALREADY_SUBMITTED',
        error:
          existingSub?.status === 'Pendente'
            ? 'Você já enviou uma evidência para esta missão e ela está aguardando validação.'
            : 'Esta missão já foi concluída e validada anteriormente.',
      });
    }

    return { existingPm };
  }

  return {
    driver: 'postgres',

    async submitEvidenceUpload(
      input: SubmitEvidenceUploadInput
    ): Promise<EvidenceValidationResult<ValidationItem>> {
      const storageDir = input.storageDir || EVIDENCE_STORAGE_DIR;
      const nowMs = input.nowMs ?? Date.now();

      // 1. Leitura prévia fora de transação (não mantém transação aberta durante validação/disco)
      const preCheck = await runRead(async (client) => {
        const partRes = await client.query<Record<string, unknown>>(
          "SELECT id, name, role, status FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' LIMIT 1",
          [input.participantId]
        );
        const missionRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM missions WHERE id = $1 AND active = TRUE LIMIT 1',
          [input.missionId]
        );
        return { participantRow: partRes.rows[0], missionRow: missionRes.rows[0] };
      });

      if (!preCheck.participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: 'AUTH_REQUIRED',
          error: 'Sessão de participante inválida ou expirada.',
        };
      }
      if (String(preCheck.participantRow.status) === 'Desclassificado') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'PARTICIPANT_DISQUALIFIED',
          error:
            'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
        };
      }

      const missionRow = preCheck.missionRow;
      if (!missionRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: 'MISSION_NOT_FOUND',
          error: 'Missão não encontrada ou inativa.',
        };
      }

      const availCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'MISSION_NOT_AVAILABLE_YET',
          availableFrom: availCheck.availableFromIso,
          error: `Esta missão ainda não foi liberada. Aguarde a data e horário autorizados (${availCheck.availableFromIso}).`,
        };
      }

      if (!toBool(missionRow.requires_evidence, false)) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'EVIDENCE_NOT_REQUIRED',
          error: 'Esta missão não exige o envio de evidência por arquivo.',
        };
      }

      const requiredEvidenceCount = Math.max(1, toSafeNumber(missionRow.required_evidence_count, 1));
      if (requiredEvidenceCount > 1) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MULTIPLE_EVIDENCE_REQUIRED',
          error: `Esta missão exige o envio de exatamente ${requiredEvidenceCount} imagens na mesma submissão.`,
        };
      }

      const rawEvType = String(missionRow.evidence_type || 'photo').toLowerCase();
      const requiredType: EvidenceRequirementType = VALID_EVIDENCE_TYPES.includes(
        rawEvType as EvidenceRequirementType
      )
        ? (rawEvType as EvidenceRequirementType)
        : 'photo';

      if (requiredType === 'text') {
        return {
          ok: false,
          httpStatus: 400,
          code: 'TEXT_EVIDENCE_ONLY',
          error: 'Esta missão exige resposta em texto pela rota de submissão de texto.',
        };
      }

      const maxVideoSeconds =
        missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== undefined
          ? toSafeNumber(missionRow.max_video_seconds, 0)
          : null;

      const isOfficial =
        missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;

      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        const parsedComp = toSafeNumber(rawComp, 0);
        if (rawComp === null || rawComp === undefined || !Number.isInteger(parsedComp) || parsedComp <= 0) {
          return {
            ok: false,
            httpStatus: 500,
            code: 'INVALID_CIRCUIT_SCORING',
            error: `A missão oficial "${missionRow.title}" não possui completion_points dinâmico válido no banco.`,
          };
        }
        completionPoints = parsedComp;
      } else {
        completionPoints = toSafeNumber(missionRow.points, 0);
      }

      // 2. Validação do binário (extensão, MIME, magic bytes, limite 5 MB / 25 MB vídeo, duração)
      const fileCheck = validateAndDetectEvidenceFile({
        buffer: input.buffer,
        originalName: input.originalName,
        declaredMimeType: input.declaredMimeType,
        requiredType,
        maxVideoSeconds,
      });
      if (!fileCheck.ok) {
        return fileCheck;
      }

      // 3. Persistência local fora da transação PG + compensação obrigatória em caso de falha/abort
      saveEvidenceFileToDisk(input.buffer, fileCheck.storedName, storageDir);
      const cleanupFile = () => deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);

      const participantName = input.participantName || String(preCheck.participantRow.name);
      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const evidenceCode = `EV-${String(nowMs).slice(-6)}`;
      const nowStr = formatNowBr(nowMs);
      const description =
        (input.description || '').trim() || `Arquivo enviado: ${fileCheck.safeDisplayName}`;
      const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';
      const allowSharedEvidence = toBool(missionRow.allow_shared_evidence, false);

      try {
        const created = await runTx<ValidationItem>(async (client) => {
          // Lock transacional por SHA-256 para impedir corrida de uploads duplicados simultâneos
          await client.query("SELECT pg_advisory_xact_lock(hashtext('EVIDENCE_SHA256:' || $1))", [
            fileCheck.sha256,
          ]);

          // Lock no participante para serializar conclusão e pontuação
          const partLock = await client.query<Record<string, unknown>>(
            'SELECT id, status FROM participants WHERE id = $1 FOR UPDATE',
            [input.participantId]
          );
          if (!partLock.rows[0] || String(partLock.rows[0].status) === 'Desclassificado') {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 403,
              code: 'PARTICIPANT_DISQUALIFIED',
              error: 'Participante inelegível para envio de evidência.',
            });
          }

          const { existingPm } = await validateSequentialAndDuplicityInTx(client, {
            participantId: input.participantId,
            missionRow,
            isOfficial,
            missionTrackKey,
          });

          const shaCheck = await checkSha256DuplicityPg(client, {
            sha256: fileCheck.sha256,
            participantId: input.participantId,
            missionId: String(missionRow.id),
            allowSharedEvidence,
          });
          if (!shaCheck.ok) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 409,
              code: 'DUPLICATE_EVIDENCE_FILE',
              error: shaCheck.error,
            });
          }

          await client.query(
            `INSERT INTO mission_completions (
               id, event_id, participant_id, participant_name, mission_id, mission_title,
               startup_id, startup_name, submitted_at, evidence_description,
               evidence_code, evidence_file_name, evidence_stored_name,
               evidence_mime_type, evidence_size_bytes, evidence_sha256,
               evidence_duration_seconds, points_awarded, status
             ) VALUES (
               $1, 'default', $2, $3, $4, $5,
               $6, $7, $8, $9,
               $10, $11, $12,
               $13, $14, $15,
               $16, $17, 'Pendente'
             )`,
            [
              newId,
              input.participantId,
              participantName,
              String(missionRow.id),
              String(missionRow.title),
              String(missionRow.startup_id),
              String(missionRow.startup_name),
              nowStr,
              description,
              evidenceCode,
              fileCheck.safeDisplayName,
              fileCheck.storedName,
              fileCheck.mimeType,
              fileCheck.sizeBytes,
              fileCheck.sha256,
              fileCheck.durationSeconds,
              completionPoints,
            ]
          );

          if (isOfficial) {
            const frozenElapsed = existingPm?.started_at_ms
              ? Math.max(0, Math.round((nowMs - existingPm.started_at_ms) / 1000))
              : 0;
            await client.query(
              `UPDATE participant_missions
               SET status = 'Em andamento',
                   submitted_at_ms = $1,
                   elapsed_seconds = $2
               WHERE participant_id = $3 AND mission_id = $4`,
              [nowMs, frozenElapsed, input.participantId, String(missionRow.id)]
            );

            // Compartilha o MESMO PoolClient e a MESMA transação
            const seqResult = await missionEngineRepo.completeSequentialMission({
              participantId: input.participantId,
              missionId: String(missionRow.id),
              sourceType: 'Missão',
              sourceCompletionId: newId,
              nowMs,
              existingClient: client,
            });

            if (!seqResult.ok) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: seqResult.httpStatus,
                code: seqResult.status,
                error: seqResult.message,
              });
            }

            await client.query('UPDATE mission_completions SET points_awarded = $1 WHERE id = $2', [
              seqResult.missionPointsAwarded,
              newId,
            ]);
          } else {
            const extraRes = await missionEngineRepo.completeExtraMission({
              participantId: input.participantId,
              missionId: String(missionRow.id),
              sourceCompletionId: newId,
              nowMs,
              existingClient: client,
            });

            if (!extraRes.ok) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: extraRes.httpStatus,
                code: extraRes.code || 'EXTRA_MISSION_ERROR',
                error: extraRes.error,
              });
            }

            await client.query('UPDATE mission_completions SET points_awarded = $1 WHERE id = $2', [
              extraRes.pointsAwarded,
              newId,
            ]);
          }

          await revalidateActiveHomologationsPg(
            client,
            'Novo envio de evidência com pontuação contabilizada',
            nowMs
          );

          const createdRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM mission_completions WHERE id = $1 LIMIT 1',
            [newId]
          );
          return mapPgValidationRow(createdRes.rows[0]);
        });

        return { ok: true, httpStatus: 201, data: created };
      } catch (err) {
        cleanupFile();
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'EVIDENCE_ALREADY_SUBMITTED',
            error: 'Você já possui uma evidência ativa ou aprovada para esta missão.',
          };
        }
        throw err;
      }
    },

    async submitEvidenceBatch(
      input: SubmitEvidenceBatchInput
    ): Promise<EvidenceValidationResult<ValidationItem>> {
      const storageDir = input.storageDir || EVIDENCE_STORAGE_DIR;
      const nowMs = input.nowMs ?? Date.now();

      const preCheck = await runRead(async (client) => {
        const partRes = await client.query<Record<string, unknown>>(
          "SELECT id, name, role, status FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' LIMIT 1",
          [input.participantId]
        );
        const missionRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM missions WHERE id = $1 AND active = TRUE LIMIT 1',
          [input.missionId]
        );
        return { participantRow: partRes.rows[0], missionRow: missionRes.rows[0] };
      });

      if (!preCheck.participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: 'AUTH_REQUIRED',
          error: 'Sessão de participante inválida ou expirada.',
        };
      }
      if (String(preCheck.participantRow.status) === 'Desclassificado') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'PARTICIPANT_DISQUALIFIED',
          error:
            'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
        };
      }

      const missionRow = preCheck.missionRow;
      if (!missionRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: 'MISSION_NOT_FOUND',
          error: 'Missão não encontrada ou inativa.',
        };
      }

      const availCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'MISSION_NOT_AVAILABLE_YET',
          availableFrom: availCheck.availableFromIso,
          error: `Esta missão ainda não foi liberada. Aguarde a data e horário autorizados (${availCheck.availableFromIso}).`,
        };
      }

      if (!toBool(missionRow.requires_evidence, false)) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'EVIDENCE_NOT_REQUIRED',
          error: 'Esta missão não exige o envio de evidência por arquivo.',
        };
      }

      const requiredEvidenceCount = Math.max(1, toSafeNumber(missionRow.required_evidence_count, 1));
      if (requiredEvidenceCount <= 1) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'SINGLE_EVIDENCE_ONLY',
          error: 'Esta missão aceita apenas 1 arquivo de evidência pela rota padrão de envio.',
        };
      }

      if (!Array.isArray(input.files) || input.files.length !== requiredEvidenceCount) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'INVALID_EVIDENCE_COUNT',
          error: `Esta missão exige exatamente ${requiredEvidenceCount} imagens na mesma submissão (recebido: ${Array.isArray(input.files) ? input.files.length : 0}).`,
        };
      }

      const rawEvType = String(missionRow.evidence_type || 'print').toLowerCase();
      const requiredType: EvidenceRequirementType = VALID_EVIDENCE_TYPES.includes(
        rawEvType as EvidenceRequirementType
      )
        ? (rawEvType as EvidenceRequirementType)
        : 'print';

      if (requiredType === 'text') {
        return {
          ok: false,
          httpStatus: 400,
          code: 'TEXT_EVIDENCE_ONLY',
          error: 'Esta missão exige resposta em texto pela rota de submissão de texto.',
        };
      }

      const maxVideoSeconds =
        missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== undefined
          ? toSafeNumber(missionRow.max_video_seconds, 0)
          : null;

      const isOfficial =
        missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;

      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        const parsedComp = toSafeNumber(rawComp, 0);
        if (rawComp === null || rawComp === undefined || !Number.isInteger(parsedComp) || parsedComp <= 0) {
          return {
            ok: false,
            httpStatus: 500,
            code: 'INVALID_CIRCUIT_SCORING',
            error: `A missão oficial "${missionRow.title}" não possui completion_points dinâmico válido no banco.`,
          };
        }
        completionPoints = parsedComp;
      } else {
        completionPoints = toSafeNumber(missionRow.points, 0);
      }

      const validatedFiles: Array<{
        buffer: Buffer;
        safeDisplayName: string;
        storedName: string;
        mimeType: string;
        sizeBytes: number;
        sha256: string;
        durationSeconds: number | null;
      }> = [];
      const seenBatchHashes = new Set<string>();

      for (let i = 0; i < input.files.length; i += 1) {
        const item = input.files[i];
        const check = validateAndDetectEvidenceFile({
          buffer: item.buffer,
          originalName: item.originalName,
          declaredMimeType: item.declaredMimeType,
          requiredType,
          maxVideoSeconds,
        });
        if (!check.ok) {
          return {
            ok: false,
            httpStatus: check.httpStatus,
            code: check.code,
            error: `Imagem ${i + 1}: ${check.error}`,
          };
        }

        if (seenBatchHashes.has(check.sha256)) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'DUPLICATE_EVIDENCE_FILE_IN_BATCH',
            error:
              'As imagens enviadas devem ser diferentes entre si. Envie registros distintos no mesmo lote.',
          };
        }
        seenBatchHashes.add(check.sha256);

        validatedFiles.push({
          buffer: item.buffer,
          safeDisplayName: check.safeDisplayName,
          storedName: check.storedName,
          mimeType: check.mimeType,
          sizeBytes: check.sizeBytes,
          sha256: check.sha256,
          durationSeconds: check.durationSeconds,
        });
      }

      const writtenStoredNames: string[] = [];
      const cleanupWrittenFiles = () => {
        for (const storedName of writtenStoredNames) {
          deleteEvidenceFileIfExists(storedName, storageDir);
        }
      };

      try {
        for (const vf of validatedFiles) {
          saveEvidenceFileToDisk(vf.buffer, vf.storedName, storageDir);
          writtenStoredNames.push(vf.storedName);
        }
      } catch (writeErr: any) {
        cleanupWrittenFiles();
        return {
          ok: false,
          httpStatus: 500,
          code: 'STORAGE_WRITE_ERROR',
          error: `Falha ao armazenar os arquivos de evidência: ${writeErr?.message || 'erro de escrita'}.`,
        };
      }

      const participantName = input.participantName || String(preCheck.participantRow.name);
      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const evidenceCode = `EV-${String(nowMs).slice(-6)}`;
      const nowIso = new Date(nowMs).toISOString();
      const nowStr = formatNowBr(nowMs);
      const firstFile = validatedFiles[0];
      const description =
        (input.description || '').trim() ||
        `Conjunto com ${validatedFiles.length} imagens enviadas: ${validatedFiles
          .map((f) => f.safeDisplayName)
          .join(', ')}`;
      const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';
      const allowSharedEvidence = toBool(missionRow.allow_shared_evidence, false);

      try {
        const created = await runTx<ValidationItem>(async (client) => {
          // Adquire locks de SHA-256 em ordem determinística (evita deadlock entre lotes concorrentes)
          const sortedHashes = [...validatedFiles.map((f) => f.sha256)].sort();
          for (const hash of sortedHashes) {
            await client.query("SELECT pg_advisory_xact_lock(hashtext('EVIDENCE_SHA256:' || $1))", [
              hash,
            ]);
          }

          const partLock = await client.query<Record<string, unknown>>(
            'SELECT id, status FROM participants WHERE id = $1 FOR UPDATE',
            [input.participantId]
          );
          if (!partLock.rows[0] || String(partLock.rows[0].status) === 'Desclassificado') {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 403,
              code: 'PARTICIPANT_DISQUALIFIED',
              error: 'Participante inelegível para envio de evidência.',
            });
          }

          const { existingPm } = await validateSequentialAndDuplicityInTx(client, {
            participantId: input.participantId,
            missionRow,
            isOfficial,
            missionTrackKey,
          });

          for (let i = 0; i < validatedFiles.length; i += 1) {
            const vf = validatedFiles[i];
            const shaCheck = await checkSha256DuplicityPg(client, {
              sha256: vf.sha256,
              participantId: input.participantId,
              missionId: String(missionRow.id),
              allowSharedEvidence,
            });
            if (!shaCheck.ok) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: 409,
                code: 'DUPLICATE_EVIDENCE_FILE',
                error: `Imagem ${i + 1}: ${shaCheck.error}`,
              });
            }
          }

          await client.query(
            `INSERT INTO mission_completions (
               id, event_id, participant_id, participant_name, mission_id, mission_title,
               startup_id, startup_name, submitted_at, evidence_description,
               evidence_code, evidence_file_name, evidence_stored_name,
               evidence_mime_type, evidence_size_bytes, evidence_sha256,
               evidence_duration_seconds, points_awarded, status
             ) VALUES (
               $1, 'default', $2, $3, $4, $5,
               $6, $7, $8, $9,
               $10, $11, $12,
               $13, $14, $15,
               $16, $17, 'Pendente'
             )`,
            [
              newId,
              input.participantId,
              participantName,
              String(missionRow.id),
              String(missionRow.title),
              String(missionRow.startup_id),
              String(missionRow.startup_name),
              nowStr,
              description,
              evidenceCode,
              firstFile.safeDisplayName,
              firstFile.storedName,
              firstFile.mimeType,
              firstFile.sizeBytes,
              firstFile.sha256,
              firstFile.durationSeconds,
              completionPoints,
            ]
          );

          for (let idx = 0; idx < validatedFiles.length; idx += 1) {
            const vf = validatedFiles[idx];
            const fileId = `evf-${nowMs}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`;
            await client.query(
              `INSERT INTO mission_completion_files (
                 id, completion_id, file_order, file_name, stored_name,
                 mime_type, size_bytes, sha256, duration_seconds, created_at
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
              [
                fileId,
                newId,
                idx + 1,
                vf.safeDisplayName,
                vf.storedName,
                vf.mimeType,
                vf.sizeBytes,
                vf.sha256,
                vf.durationSeconds,
                nowIso,
              ]
            );
          }

          if (isOfficial) {
            const frozenElapsed = existingPm?.started_at_ms
              ? Math.max(0, Math.round((nowMs - existingPm.started_at_ms) / 1000))
              : 0;
            await client.query(
              `UPDATE participant_missions
               SET status = 'Em andamento',
                   submitted_at_ms = $1,
                   elapsed_seconds = $2
               WHERE participant_id = $3 AND mission_id = $4`,
              [nowMs, frozenElapsed, input.participantId, String(missionRow.id)]
            );

            const seqResult = await missionEngineRepo.completeSequentialMission({
              participantId: input.participantId,
              missionId: String(missionRow.id),
              sourceType: 'Missão',
              sourceCompletionId: newId,
              nowMs,
              existingClient: client,
            });

            if (!seqResult.ok) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: seqResult.httpStatus,
                code: seqResult.status,
                error: seqResult.message,
              });
            }

            await client.query('UPDATE mission_completions SET points_awarded = $1 WHERE id = $2', [
              seqResult.missionPointsAwarded,
              newId,
            ]);
          } else {
            const extraRes = await missionEngineRepo.completeExtraMission({
              participantId: input.participantId,
              missionId: String(missionRow.id),
              sourceCompletionId: newId,
              nowMs,
              existingClient: client,
            });

            if (!extraRes.ok) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: extraRes.httpStatus,
                code: extraRes.code || 'EXTRA_MISSION_ERROR',
                error: extraRes.error,
              });
            }

            await client.query('UPDATE mission_completions SET points_awarded = $1 WHERE id = $2', [
              extraRes.pointsAwarded,
              newId,
            ]);
          }

          await revalidateActiveHomologationsPg(
            client,
            'Novo envio em lote de evidências com pontuação contabilizada',
            nowMs
          );

          const createdRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM mission_completions WHERE id = $1 LIMIT 1',
            [newId]
          );
          const filesMap = await getEvidenceFilesMapPg(client, [newId]);
          return mapPgValidationRow(createdRes.rows[0], filesMap.get(newId));
        });

        return { ok: true, httpStatus: 201, data: created };
      } catch (err) {
        cleanupWrittenFiles();
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'EVIDENCE_ALREADY_SUBMITTED',
            error: 'Você já possui uma evidência ativa ou aprovada para esta missão.',
          };
        }
        throw err;
      }
    },

    async listParticipantEvidences(participantId: string): Promise<ValidationItem[]> {
      return runRead(async (client) => {
        const res = await client.query<Record<string, unknown>>(
          'SELECT * FROM mission_completions WHERE participant_id = $1 ORDER BY id DESC',
          [participantId]
        );
        const filesMap = await getEvidenceFilesMapPg(
          client,
          res.rows.map((r) => String(r.id))
        );
        return res.rows.map((r) => mapPgValidationRow(r, filesMap.get(String(r.id))));
      });
    },

    async getEvidenceFileForDownload(
      completionId: string
    ): Promise<EvidenceFileDownloadRecord | null> {
      return runRead(async (client) => {
        const res = await client.query<Record<string, unknown>>(
          `SELECT id, participant_id, evidence_stored_name, evidence_file_name, evidence_mime_type
           FROM mission_completions
           WHERE id = $1
           LIMIT 1`,
          [completionId]
        );
        const row = res.rows[0];
        if (!row || !row.evidence_stored_name) return null;
        return {
          completionId: String(row.id),
          participantId: String(row.participant_id),
          storedName: String(row.evidence_stored_name),
          displayFileName: String(row.evidence_file_name || 'evidencia'),
          mimeType: String(row.evidence_mime_type || 'application/octet-stream'),
        };
      });
    },

    async getEvidenceBatchFileForDownload(
      completionId: string,
      fileId: string
    ): Promise<EvidenceFileDownloadRecord | null> {
      return runRead(async (client) => {
        const res = await client.query<Record<string, unknown>>(
          `SELECT mcf.id, mcf.completion_id, mcf.file_name, mcf.stored_name, mcf.mime_type,
                  mc.participant_id
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.completion_id = $1 AND mcf.id = $2
           LIMIT 1`,
          [completionId, fileId]
        );
        const row = res.rows[0];
        if (!row || !row.stored_name) return null;
        return {
          completionId: String(row.completion_id),
          participantId: String(row.participant_id),
          storedName: String(row.stored_name),
          displayFileName: String(row.file_name || 'evidencia'),
          mimeType: String(row.mime_type || 'application/octet-stream'),
        };
      });
    },

    async listAdminValidations(): Promise<EnrichedAdminValidationItem[]> {
      return runRead((client) => listEnrichedAdminValidationsPg(client));
    },

    async submitTextValidation(
      input: SubmitTextValidationInput
    ): Promise<EvidenceValidationResult<ValidationItem>> {
      const nowMs = input.nowMs ?? Date.now();
      const nowStr = formatNowBr(nowMs);
      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const rawTextEvidence = String(input.evidenceDescription || '').trim();
      const evidenceDescription = rawTextEvidence || 'Registro enviado para validação';
      const evidenceCode = String(input.evidenceCode || `EV-${String(nowMs).slice(-6)}`).trim();

      try {
        const created = await runTx<ValidationItem>(async (client) => {
          const partRes = await client.query<Record<string, unknown>>(
            "SELECT id, name, role, status FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' FOR UPDATE",
            [input.participantId]
          );
          const partRow = partRes.rows[0];
          if (!partRow) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 401,
              code: 'AUTH_REQUIRED',
              error: 'Sessão de participante inválida.',
            });
          }
          if (String(partRow.status) === 'Desclassificado') {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 403,
              code: 'PARTICIPANT_DISQUALIFIED',
              error:
                'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
            });
          }

          const missionRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM missions WHERE id = $1 AND active = TRUE LIMIT 1',
            [input.missionId]
          );
          const missionRow = missionRes.rows[0];
          if (!missionRow) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 404,
              error: 'Missão não encontrada ou inativa.',
            });
          }

          const availCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
          if (availCheck.blocked) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 403,
              code: 'MISSION_NOT_AVAILABLE_YET',
              availableFrom: availCheck.availableFromIso,
              error: `Esta missão ainda não foi liberada. Aguarde a data e horário autorizados (${availCheck.availableFromIso}).`,
            });
          }

          const evType = String(missionRow.evidence_type || '').toLowerCase();
          if (toBool(missionRow.requires_evidence, false) && evType !== 'text') {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 400,
              status: 'EVIDENCE_REQUIRED',
              code: 'EVIDENCE_REQUIRED',
              error: `A missão "${missionRow.title}" exige o envio de arquivo de evidência pela rota oficial de upload.`,
            });
          }

          if (evType === 'text' && rawTextEvidence.length < 5) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 400,
              code: 'TEXT_EVIDENCE_REQUIRED',
              error:
                'Escreva uma resposta em texto válida (mínimo de 5 caracteres) para concluir esta missão.',
            });
          }

          const isOfficial =
            missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;
          const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';

          let completionPoints = 0;
          if (isOfficial) {
            const parsedComp = toSafeNumber(missionRow.completion_points, 0);
            if (
              missionRow.completion_points === null ||
              missionRow.completion_points === undefined ||
              !Number.isInteger(parsedComp) ||
              parsedComp <= 0
            ) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: 500,
                code: 'INVALID_CIRCUIT_SCORING',
                error: `A missão oficial "${missionRow.title}" não possui completion_points dinâmico válido no banco.`,
              });
            }
            completionPoints = parsedComp;
          } else {
            completionPoints = toSafeNumber(missionRow.points, 0);
          }

          const { existingPm } = await validateSequentialAndDuplicityInTx(client, {
            participantId: input.participantId,
            missionRow,
            isOfficial,
            missionTrackKey,
          });

          const participantName = input.participantName || String(partRow.name);

          await client.query(
            `INSERT INTO mission_completions (
               id, event_id, participant_id, participant_name, mission_id, mission_title,
               startup_id, startup_name, submitted_at, evidence_description,
               evidence_code, points_awarded, status
             ) VALUES (
               $1, 'default', $2, $3, $4, $5,
               $6, $7, $8, $9,
               $10, $11, 'Pendente'
             )`,
            [
              newId,
              input.participantId,
              participantName,
              String(missionRow.id),
              String(missionRow.title),
              String(missionRow.startup_id),
              String(missionRow.startup_name),
              nowStr,
              evidenceDescription,
              evidenceCode,
              completionPoints,
            ]
          );

          if (isOfficial) {
            const frozenElapsed = existingPm?.started_at_ms
              ? Math.max(0, Math.round((nowMs - existingPm.started_at_ms) / 1000))
              : 0;
            await client.query(
              `UPDATE participant_missions
               SET status = 'Em andamento',
                   submitted_at_ms = $1,
                   elapsed_seconds = $2
               WHERE participant_id = $3 AND mission_id = $4`,
              [nowMs, frozenElapsed, input.participantId, String(missionRow.id)]
            );

            const seqResult = await missionEngineRepo.completeSequentialMission({
              participantId: input.participantId,
              missionId: String(missionRow.id),
              sourceType: 'Missão',
              sourceCompletionId: newId,
              nowMs,
              existingClient: client,
            });

            if (!seqResult.ok) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: seqResult.httpStatus,
                code: seqResult.status,
                error: seqResult.message,
              });
            }

            await client.query('UPDATE mission_completions SET points_awarded = $1 WHERE id = $2', [
              seqResult.missionPointsAwarded,
              newId,
            ]);
          } else {
            const extraRes = await missionEngineRepo.completeExtraMission({
              participantId: input.participantId,
              missionId: String(missionRow.id),
              sourceCompletionId: newId,
              nowMs,
              existingClient: client,
            });
            if (!extraRes.ok) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: extraRes.httpStatus,
                code: extraRes.code || 'EXTRA_MISSION_ERROR',
                error: extraRes.error,
              });
            }
            await client.query('UPDATE mission_completions SET points_awarded = $1 WHERE id = $2', [
              extraRes.pointsAwarded,
              newId,
            ]);
          }

          await revalidateActiveHomologationsPg(
            client,
            'Novo envio de evidência com pontuação contabilizada',
            nowMs
          );

          const createdRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM mission_completions WHERE id = $1 LIMIT 1',
            [newId]
          );
          return mapPgValidationRow(createdRes.rows[0]);
        });

        return { ok: true, httpStatus: 201, data: created };
      } catch (err) {
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'EVIDENCE_ALREADY_SUBMITTED',
            error: 'Você já possui uma validação ativa ou aprovada para esta missão.',
          };
        }
        throw err;
      }
    },

    async reviewValidation(
      input: ReviewValidationInput
    ): Promise<EvidenceValidationResult<EnrichedAdminValidationItem[]>> {
      const normalizedRejectionReason =
        typeof input.rejectionReason === 'string' && input.rejectionReason.trim().length > 0
          ? input.rejectionReason.trim().slice(0, 500)
          : null;

      if (input.decision !== 'Aprovada' && input.decision !== 'Rejeitada') {
        return {
          ok: false,
          httpStatus: 400,
          code: 'INVALID_DECISION',
          error: 'Decisão inválida. Utilize "Aprovada" ou "Rejeitada".',
        };
      }

      if (input.decision === 'Rejeitada' && !normalizedRejectionReason) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'REJECTION_REASON_REQUIRED',
          error: 'Justificativa administrativa obrigatória para rejeitar e estornar uma evidência.',
        };
      }

      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nowBrStr = formatNowBr(nowMs);

      try {
        const list = await runTx<EnrichedAdminValidationItem[]>(async (client) => {
          // Lock exclusivo na validação para serializar concorrência entre revisão e estorno
          const lockedRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM mission_completions WHERE id = $1 FOR UPDATE',
            [input.validationId]
          );
          const lockedRow = lockedRes.rows[0];
          if (!lockedRow) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 404,
              error: 'Item de validação não encontrado.',
            });
          }

          const currentStatus = String(lockedRow.status);
          const participantId = String(lockedRow.participant_id);
          const missionId = String(lockedRow.mission_id);
          const missionTitle = String(lockedRow.mission_title);

          if (input.decision === 'Aprovada') {
            if (currentStatus === 'Aprovada') {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: 409,
                code: 'VALIDATION_ALREADY_APPROVED',
                error: 'Esta evidência já foi conferida e aprovada anteriormente.',
              });
            }
            if (currentStatus === 'Rejeitada') {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: 409,
                code: 'VALIDATION_ALREADY_REJECTED',
                error: 'Esta evidência já foi rejeitada e estornada e não pode ser aprovada.',
              });
            }

            const upd = await client.query(
              `UPDATE mission_completions
               SET status = 'Aprovada',
                   reviewed_by = $1,
                   reviewed_at = $2
               WHERE id = $3 AND status = 'Pendente'`,
              [input.adminReviewer, nowIso, input.validationId]
            );
            if ((upd.rowCount || 0) === 0) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: 409,
                code: 'VALIDATION_ALREADY_REVIEWED',
                error: 'Este item de conferência já foi revisado anteriormente.',
              });
            }

            await revalidateActiveHomologationsPg(
              client,
              `Conferência administrativa aprovada (${missionTitle})`,
              nowMs
            );

            return listEnrichedAdminValidationsPg(client);
          }

          // decision === 'Rejeitada' -> Estorno cirúrgico, atômico e idempotente na mesma transação
          if (currentStatus === 'Rejeitada' || lockedRow.reversed_at) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 409,
              code: 'VALIDATION_ALREADY_REJECTED',
              error: 'Esta evidência já foi rejeitada e estornada anteriormente.',
            });
          }

          const partRes = await client.query<Record<string, unknown>>(
            'SELECT * FROM participants WHERE id = $1 FOR UPDATE',
            [participantId]
          );
          const participantRow = partRes.rows[0];
          if (!participantRow) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 404,
              error: 'Participante associado não encontrado.',
            });
          }

          const mRes = await client.query<{ id: string; title: string; sequence_order: number | null }>(
            'SELECT id, title, sequence_order FROM missions WHERE id = $1 LIMIT 1',
            [missionId]
          );
          const missionRow = mRes.rows[0];

          const txRes = await client.query<{
            id: string;
            source_type: string;
            source_title: string;
            points_delta: number | string;
            event_key: string | null;
            mission_id: string | null;
          }>(
            `SELECT id, source_type, source_title, points_delta, event_key, mission_id
             FROM points_transactions
             WHERE participant_id = $1
               AND source_completion_id = $2
               AND points_delta > 0
               AND source_type IN ('Missão', 'QR Code')
             ORDER BY created_at_ms ASC NULLS LAST, id ASC`,
            [participantId, input.validationId]
          );
          let targetTxs = txRes.rows;

          if (targetTxs.length === 0) {
            const isSeqOne = toSafeNumber(missionRow?.sequence_order, 0) === 1;
            const legacyRes = await client.query<{
              id: string;
              source_type: string;
              source_title: string;
              points_delta: number | string;
              event_key: string | null;
              mission_id: string | null;
            }>(
              `SELECT id, source_type, source_title, points_delta, event_key, mission_id
               FROM points_transactions
               WHERE participant_id = $1
                 AND mission_id = $2
                 AND points_delta > 0
                 AND source_type IN ('Missão', 'QR Code')
               ORDER BY created_at_ms ASC NULLS LAST, id ASC`,
              [participantId, missionId]
            );
            targetTxs = legacyRes.rows.filter((tx) => {
              const key = String(tx.event_key || '');
              if (key.startsWith('COMPLETE:') || key.startsWith('SPEED_BONUS:')) return true;
              if (isSeqOne && (key.startsWith('UNLOCK:') || key.startsWith('UNLOCK_VALIDATED:'))) {
                return true;
              }
              return false;
            });
          }

          let runningBalance = Math.max(0, toSafeNumber(participantRow.points, 0));
          let totalEffectiveReversed = 0;
          let reversedCompletionCount = 0;

          for (const origTx of targetTxs) {
            const reversalEventKey = `REVERSAL_EVIDENCE:${input.validationId}:${origTx.id}`;
            const alreadyRevRes = await client.query<{ id: string }>(
              'SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1',
              [reversalEventKey]
            );
            if (alreadyRevRes.rows[0]) continue;

            const origPoints = Math.max(0, Math.trunc(toSafeNumber(origTx.points_delta, 0)));
            if (origPoints <= 0) continue;

            const effectiveDelta = Math.max(-origPoints, -runningBalance);
            const previousBalance = runningBalance;
            const newBalance = previousBalance + effectiveDelta;
            runningBalance = newBalance;

            if (effectiveDelta < 0) {
              totalEffectiveReversed += Math.abs(effectiveDelta);
            }

            if (String(origTx.event_key || '').startsWith('COMPLETE:')) {
              reversedCompletionCount = 1;
            }

            const revTxId = `tx-rev-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
            await client.query(
              `INSERT INTO points_transactions (
                 id, event_id, participant_id, participant_name, source_type, source_title,
                 points_delta, previous_balance, new_balance, created_at, created_at_ms,
                 event_key, mission_id, source_completion_id
               ) VALUES (
                 $1, 'default', $2, $3, 'Ajuste Administrativo', $4,
                 $5, $6, $7, $8, $9,
                 $10, $11, $12
               )`,
              [
                revTxId,
                participantId,
                String(participantRow.name),
                `Estorno de evidência irregular (${missionTitle}): ${normalizedRejectionReason}`,
                effectiveDelta,
                previousBalance,
                newBalance,
                nowBrStr,
                nowMs,
                reversalEventKey,
                origTx.mission_id || missionId,
                input.validationId,
              ]
            );
          }

          const updatedCompletedCount = Math.max(
            0,
            toSafeNumber(participantRow.completed_missions_count, 0) - reversedCompletionCount
          );

          await client.query(
            `UPDATE participants
             SET points = $1,
                 completed_missions_count = $2
             WHERE id = $3`,
            [runningBalance, updatedCompletedCount, participantId]
          );

          await client.query(
            `UPDATE mission_completions
             SET status = 'Rejeitada',
                 rejection_reason = $1,
                 reviewed_by = $2,
                 reviewed_at = $3,
                 reversed_points = $4,
                 reversed_at = $5
             WHERE id = $6`,
            [
              normalizedRejectionReason,
              input.adminReviewer,
              nowIso,
              totalEffectiveReversed,
              nowIso,
              input.validationId,
            ]
          );

          await revalidateActiveHomologationsPg(
            client,
            `Estorno administrativo de evidência irregular (${missionTitle})`,
            nowMs
          );

          return listEnrichedAdminValidationsPg(client);
        });

        return { ok: true, httpStatus: 200, data: list };
      } catch (err) {
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        throw err;
      }
    },
  };
}
