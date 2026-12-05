import {
  db,
  deleteEvidenceFileIfExists,
  EVIDENCE_STORAGE_DIR,
  type EvidenceRequirementType,
  findActiveTransactionByEventKeys,
  getEvidenceFilesForCompletions,
  isMissionBeforeAvailableFrom,
  mapValidationRow,
  recalculateRankingsInDb,
  saveEvidenceFileToDisk,
  validateAndDetectEvidenceFile,
} from '../../db/database';
import { createSqliteMissionEngineRepository } from '../missionEngine/missionEngineRepository.sqlite';
import type {
  EnrichedAdminValidationItem,
  EvidenceFileDownloadRecord,
  EvidenceValidationRepository,
  EvidenceValidationResult,
  ReviewValidationInput,
  SubmitEvidenceBatchInput,
  SubmitEvidenceUploadInput,
  SubmitTextValidationInput,
  ValidationItem,
} from './evidenceValidationRepository.types';

const VALID_EVIDENCE_TYPES: EvidenceRequirementType[] = [
  'photo',
  'print',
  'video',
  'photo_or_video',
  'text',
  'file',
  'both',
];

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

function getEnrichedAdminValidationsFromSqlite(targetDb: typeof db): EnrichedAdminValidationItem[] {
  const rows = targetDb
    .prepare(`
      SELECT mc.*,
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
      ORDER BY mc.rowid DESC
    `)
    .all() as Record<string, unknown>[];

  const filesMap = getEvidenceFilesForCompletions(
    rows.map((r) => String(r.id)),
    targetDb
  );

  return rows.map((r) => ({
    ...mapValidationRow(r, filesMap.get(String(r.id))),
    sharedEvidenceCount: Number(r.shared_evidence_count || 0),
    participantImageConsent: Boolean(r.participant_image_consent),
    participantImageConsentVersion: r.participant_image_consent_version
      ? String(r.participant_image_consent_version)
      : null,
  }));
}

export interface SqliteEvidenceValidationRepositoryOptions {
  targetDb?: typeof db;
  onPostMutation?: (reason: string) => void;
}

export function createSqliteEvidenceValidationRepository(
  options: SqliteEvidenceValidationRepositoryOptions = {}
): EvidenceValidationRepository {
  const targetDb = options.targetDb || db;
  const missionRepo = createSqliteMissionEngineRepository(targetDb);

  const notifyPostMutation = (reason: string) => {
    if (targetDb === db) {
      recalculateRankingsInDb();
    }
    if (options.onPostMutation) {
      options.onPostMutation(reason);
    }
  };

  return {
    driver: 'sqlite',

    async submitEvidenceUpload(
      input: SubmitEvidenceUploadInput
    ): Promise<EvidenceValidationResult<ValidationItem>> {
      const storageDir = input.storageDir || EVIDENCE_STORAGE_DIR;
      const nowMs = input.nowMs ?? Date.now();

      const participantRow = targetDb
        .prepare("SELECT id, name, status FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1")
        .get(input.participantId) as Record<string, unknown> | undefined;

      if (!participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: 'AUTH_REQUIRED',
          error: 'Sessão de participante inválida ou expirada.',
        };
      }
      if (String(participantRow.status) === 'Desclassificado') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'PARTICIPANT_DISQUALIFIED',
          error:
            'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
        };
      }

      const missionRow = targetDb
        .prepare('SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1')
        .get(input.missionId) as Record<string, unknown> | undefined;

      if (!missionRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: 'MISSION_NOT_FOUND',
          error: 'Missão não encontrada ou inativa.',
        };
      }

      const availCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'MISSION_NOT_AVAILABLE_YET',
          availableFrom: availCheck.availableFromIso,
          error: `Esta missão ainda não foi liberada. Aguarde a data e horário autorizados (${availCheck.availableFromIso}).`,
        };
      }

      if (!Boolean(missionRow.requires_evidence)) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'EVIDENCE_NOT_REQUIRED',
          error: 'Esta missão não exige o envio de evidência por arquivo.',
        };
      }

      const requiredEvidenceCount = Math.max(1, Number(missionRow.required_evidence_count || 1));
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
          ? Number(missionRow.max_video_seconds)
          : null;

      const isOfficial =
        missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;

      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        if (
          rawComp === null ||
          rawComp === undefined ||
          !Number.isInteger(Number(rawComp)) ||
          Number(rawComp) <= 0
        ) {
          return {
            ok: false,
            httpStatus: 500,
            code: 'INVALID_CIRCUIT_SCORING',
            error: `A missão oficial "${missionRow.title}" não possui completion_points dinâmico válido no banco.`,
          };
        }
        completionPoints = Number(rawComp);
      } else {
        completionPoints = Number(missionRow.points || 0);
      }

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

      saveEvidenceFileToDisk(input.buffer, fileCheck.storedName, storageDir);

      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const evidenceCode = `EV-${String(nowMs).slice(-6)}`;
      const nowStr = formatNowBr(nowMs);
      const description =
        (input.description || '').trim() || `Arquivo enviado: ${fileCheck.safeDisplayName}`;
      const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';
      const allowSharedEvidence = Boolean(missionRow.allow_shared_evidence);
      const participantName = input.participantName || String(participantRow.name);

      try {
        // Verifica bloqueio sequencial e duplicidade antes de concluir
        if (isOfficial && Number(missionRow.sequence_order) > 1) {
          const seqOrder = Number(missionRow.sequence_order);
          const prevMission = targetDb
            .prepare(
              "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
            )
            .get(missionTrackKey, seqOrder - 1) as { id: string; title: string } | undefined;

          if (prevMission) {
            const prevCompleteTx = findActiveTransactionByEventKeys(
              input.participantId,
              [
                `COMPLETE:${input.participantId}:${prevMission.id}`,
                `COMPLETE:${input.participantId}:${prevMission.id}:POST_SIM_REV`,
              ],
              targetDb
            );
            const prevPm = targetDb
              .prepare(
                'SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
              )
              .get(input.participantId, prevMission.id) as { status: string } | undefined;

            if (!prevCompleteTx && (!prevPm || prevPm.status !== 'Concluída')) {
              deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
              return {
                ok: false,
                httpStatus: 403,
                code: 'MISSION_LOCKED',
                error: `Bloqueio sequencial: conclua e aguarde a aprovação da Missão 0${seqOrder - 1} antes de enviar evidências desta missão.`,
              };
            }
          }
        }

        const existingCompleteTx = findActiveTransactionByEventKeys(
          input.participantId,
          [
            `COMPLETE:${input.participantId}:${input.missionId}`,
            `COMPLETE:${input.participantId}:${input.missionId}:POST_SIM_REV`,
          ],
          targetDb
        );
        const existingPm = targetDb
          .prepare(
            'SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
          )
          .get(input.participantId, input.missionId) as
          | { status: string; started_at_ms: number | null; target_end_at_ms: number | null }
          | undefined;
        const existingSubmission = targetDb
          .prepare(
            "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
          )
          .get(input.participantId, input.missionId) as { id: string; status: string } | undefined;

        if (
          existingCompleteTx ||
          (existingPm && existingPm.status === 'Concluída') ||
          existingSubmission
        ) {
          deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
          return {
            ok: false,
            httpStatus: 409,
            code: 'EVIDENCE_ALREADY_SUBMITTED',
            error:
              existingSubmission?.status === 'Pendente'
                ? 'Você já enviou uma evidência para esta missão e ela está aguardando validação.'
                : 'Esta missão já foi concluída e validada anteriormente.',
          };
        }

        const sameParticipantReuse = (targetDb
          .prepare(
            `SELECT id, mission_id, mission_title
             FROM mission_completions
             WHERE evidence_sha256 = ? AND participant_id = ? AND status IN ('Pendente', 'Aprovada')
             LIMIT 1`
          )
          .get(fileCheck.sha256, input.participantId) ||
          targetDb
            .prepare(
              `SELECT mc.id, mc.mission_id, mc.mission_title
               FROM mission_completion_files mcf
               INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
               WHERE mcf.sha256 = ? AND mc.participant_id = ? AND mc.status IN ('Pendente', 'Aprovada')
               LIMIT 1`
            )
            .get(fileCheck.sha256, input.participantId)) as
          | { id: string; mission_id: string; mission_title: string }
          | undefined;

        if (sameParticipantReuse) {
          deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
          return {
            ok: false,
            httpStatus: 409,
            code: 'DUPLICATE_EVIDENCE_FILE',
            error: `Este arquivo já foi utilizado por você na missão "${sameParticipantReuse.mission_title}". Envie uma evidência inédita.`,
          };
        }

        const otherParticipantReuse = (targetDb
          .prepare(
            `SELECT id, mission_id, mission_title, participant_id
             FROM mission_completions
             WHERE evidence_sha256 = ? AND participant_id != ? AND status IN ('Pendente', 'Aprovada')
             LIMIT 1`
          )
          .get(fileCheck.sha256, input.participantId) ||
          targetDb
            .prepare(
              `SELECT mc.id, mc.mission_id, mc.mission_title, mc.participant_id
               FROM mission_completion_files mcf
               INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
               WHERE mcf.sha256 = ? AND mc.participant_id != ? AND mc.status IN ('Pendente', 'Aprovada')
               LIMIT 1`
            )
            .get(fileCheck.sha256, input.participantId)) as
          | { id: string; mission_id: string; mission_title: string; participant_id: string }
          | undefined;

        if (otherParticipantReuse) {
          const isAllowedCollectivePhoto =
            allowSharedEvidence && otherParticipantReuse.mission_id === String(missionRow.id);
          if (!isAllowedCollectivePhoto) {
            deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
            return {
              ok: false,
              httpStatus: 409,
              code: 'DUPLICATE_EVIDENCE_FILE',
              error:
                'Este arquivo já foi enviado anteriormente em outra submissão. Utilize um registro inédito para esta missão.',
            };
          }
        }

        targetDb
          .prepare(`
            INSERT INTO mission_completions (
              id, participant_id, participant_name, mission_id, mission_title,
              startup_id, startup_name, submitted_at, evidence_description,
              evidence_code, evidence_file_name, evidence_stored_name,
              evidence_mime_type, evidence_size_bytes, evidence_sha256,
              evidence_duration_seconds, points_awarded, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
          `)
          .run(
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
            completionPoints
          );

        if (isOfficial) {
          const frozenElapsed = existingPm?.started_at_ms
            ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1000))
            : 0;
          targetDb
            .prepare(
              `UPDATE participant_missions
               SET status = 'Em andamento', submitted_at_ms = ?, elapsed_seconds = ?
               WHERE participant_id = ? AND mission_id = ?`
            )
            .run(nowMs, frozenElapsed, input.participantId, String(missionRow.id));

          const seqResult = await missionRepo.completeSequentialMission({
            participantId: input.participantId,
            missionId: String(missionRow.id),
            sourceType: 'Missão',
            sourceCompletionId: newId,
            nowMs,
          });

          if (!seqResult.ok) {
            targetDb.prepare('DELETE FROM mission_completions WHERE id = ?').run(newId);
            deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
            return {
              ok: false,
              httpStatus: seqResult.httpStatus,
              code: seqResult.status,
              error: seqResult.message,
            };
          }

          targetDb
            .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
            .run(seqResult.missionPointsAwarded, newId);
        } else {
          const extraRes = await missionRepo.completeExtraMission({
            participantId: input.participantId,
            missionId: String(missionRow.id),
            sourceCompletionId: newId,
            nowMs,
          });
          if (!extraRes.ok) {
            targetDb.prepare('DELETE FROM mission_completions WHERE id = ?').run(newId);
            deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
            return {
              ok: false,
              httpStatus: extraRes.httpStatus,
              code: extraRes.code || 'EXTRA_MISSION_ERROR',
              error: extraRes.error,
            };
          }
          targetDb
            .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
            .run(extraRes.pointsAwarded, newId);
        }
      } catch (err: any) {
        deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
        if (String(err?.message || '').includes('UNIQUE constraint failed')) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'EVIDENCE_ALREADY_SUBMITTED',
            error: 'Você já possui uma evidência ativa ou aprovada para esta missão.',
          };
        }
        throw err;
      }

      notifyPostMutation('Novo envio de evidência com pontuação contabilizada');

      const created = targetDb
        .prepare('SELECT * FROM mission_completions WHERE id = ?')
        .get(newId) as Record<string, unknown>;

      return { ok: true, httpStatus: 201, data: mapValidationRow(created) };
    },

    async submitEvidenceBatch(
      input: SubmitEvidenceBatchInput
    ): Promise<EvidenceValidationResult<ValidationItem>> {
      const storageDir = input.storageDir || EVIDENCE_STORAGE_DIR;
      const nowMs = input.nowMs ?? Date.now();

      const participantRow = targetDb
        .prepare("SELECT id, name, status FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1")
        .get(input.participantId) as Record<string, unknown> | undefined;

      if (!participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: 'AUTH_REQUIRED',
          error: 'Sessão de participante inválida ou expirada.',
        };
      }
      if (String(participantRow.status) === 'Desclassificado') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'PARTICIPANT_DISQUALIFIED',
          error:
            'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
        };
      }

      const missionRow = targetDb
        .prepare('SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1')
        .get(input.missionId) as Record<string, unknown> | undefined;

      if (!missionRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: 'MISSION_NOT_FOUND',
          error: 'Missão não encontrada ou inativa.',
        };
      }

      const availCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'MISSION_NOT_AVAILABLE_YET',
          availableFrom: availCheck.availableFromIso,
          error: `Esta missão ainda não foi liberada. Aguarde a data e horário autorizados (${availCheck.availableFromIso}).`,
        };
      }

      if (!Boolean(missionRow.requires_evidence)) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'EVIDENCE_NOT_REQUIRED',
          error: 'Esta missão não exige o envio de evidência por arquivo.',
        };
      }

      const requiredEvidenceCount = Math.max(1, Number(missionRow.required_evidence_count || 1));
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
          ? Number(missionRow.max_video_seconds)
          : null;

      const isOfficial =
        missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;

      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        if (
          rawComp === null ||
          rawComp === undefined ||
          !Number.isInteger(Number(rawComp)) ||
          Number(rawComp) <= 0
        ) {
          return {
            ok: false,
            httpStatus: 500,
            code: 'INVALID_CIRCUIT_SCORING',
            error: `A missão oficial "${missionRow.title}" não possui completion_points dinâmico válido no banco.`,
          };
        }
        completionPoints = Number(rawComp);
      } else {
        completionPoints = Number(missionRow.points || 0);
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
      const allowSharedEvidence = Boolean(missionRow.allow_shared_evidence);
      const participantName = input.participantName || String(participantRow.name);

      try {
        if (isOfficial && Number(missionRow.sequence_order) > 1) {
          const seqOrder = Number(missionRow.sequence_order);
          const prevMission = targetDb
            .prepare(
              "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
            )
            .get(missionTrackKey, seqOrder - 1) as { id: string; title: string } | undefined;
          if (prevMission) {
            const prevCompleteTx = findActiveTransactionByEventKeys(
              input.participantId,
              [
                `COMPLETE:${input.participantId}:${prevMission.id}`,
                `COMPLETE:${input.participantId}:${prevMission.id}:POST_SIM_REV`,
              ],
              targetDb
            );
            const prevPm = targetDb
              .prepare(
                'SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
              )
              .get(input.participantId, prevMission.id) as { status: string } | undefined;
            if (!prevCompleteTx && (!prevPm || prevPm.status !== 'Concluída')) {
              cleanupWrittenFiles();
              return {
                ok: false,
                httpStatus: 403,
                code: 'MISSION_LOCKED',
                error: `Bloqueio sequencial: conclua a etapa 0${seqOrder - 1} antes de enviar evidências desta missão.`,
              };
            }
          }
        }

        const existingCompleteTx = findActiveTransactionByEventKeys(
          input.participantId,
          [
            `COMPLETE:${input.participantId}:${input.missionId}`,
            `COMPLETE:${input.participantId}:${input.missionId}:POST_SIM_REV`,
          ],
          targetDb
        );
        const existingPm = targetDb
          .prepare(
            'SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
          )
          .get(input.participantId, input.missionId) as
          | { status: string; started_at_ms: number | null; target_end_at_ms: number | null }
          | undefined;
        const existingSubmission = targetDb
          .prepare(
            "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
          )
          .get(input.participantId, input.missionId) as { id: string; status: string } | undefined;

        if (
          existingCompleteTx ||
          (existingPm && existingPm.status === 'Concluída') ||
          existingSubmission
        ) {
          cleanupWrittenFiles();
          return {
            ok: false,
            httpStatus: 409,
            code: 'EVIDENCE_ALREADY_SUBMITTED',
            error:
              existingSubmission?.status === 'Pendente'
                ? 'Você já enviou uma evidência para esta missão e ela está aguardando validação.'
                : 'Esta missão já foi concluída e validada anteriormente.',
          };
        }

        for (let i = 0; i < validatedFiles.length; i += 1) {
          const vf = validatedFiles[i];
          const sameReuse = (targetDb
            .prepare(
              `SELECT id, mission_title FROM mission_completions
               WHERE evidence_sha256 = ? AND participant_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1`
            )
            .get(vf.sha256, input.participantId) ||
            targetDb
              .prepare(
                `SELECT mc.id, mc.mission_title FROM mission_completion_files mcf
                 INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
                 WHERE mcf.sha256 = ? AND mc.participant_id = ? AND mc.status IN ('Pendente', 'Aprovada') LIMIT 1`
              )
              .get(vf.sha256, input.participantId)) as { id: string; mission_title: string } | undefined;

          if (sameReuse) {
            cleanupWrittenFiles();
            return {
              ok: false,
              httpStatus: 409,
              code: 'DUPLICATE_EVIDENCE_FILE',
              error: `Imagem ${i + 1}: Este arquivo já foi utilizado por você na missão "${sameReuse.mission_title}". Envie uma evidência inédita.`,
            };
          }

          const otherReuse = (targetDb
            .prepare(
              `SELECT id, mission_id FROM mission_completions
               WHERE evidence_sha256 = ? AND participant_id != ? AND status IN ('Pendente', 'Aprovada') LIMIT 1`
            )
            .get(vf.sha256, input.participantId) ||
            targetDb
              .prepare(
                `SELECT mc.id, mc.mission_id FROM mission_completion_files mcf
                 INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
                 WHERE mcf.sha256 = ? AND mc.participant_id != ? AND mc.status IN ('Pendente', 'Aprovada') LIMIT 1`
              )
              .get(vf.sha256, input.participantId)) as { id: string; mission_id: string } | undefined;

          if (otherReuse && !(allowSharedEvidence && otherReuse.mission_id === String(missionRow.id))) {
            cleanupWrittenFiles();
            return {
              ok: false,
              httpStatus: 409,
              code: 'DUPLICATE_EVIDENCE_FILE',
              error: `Imagem ${i + 1}: Este arquivo já foi enviado anteriormente em outra submissão.`,
            };
          }
        }

        targetDb
          .prepare(`
            INSERT INTO mission_completions (
              id, participant_id, participant_name, mission_id, mission_title,
              startup_id, startup_name, submitted_at, evidence_description,
              evidence_code, evidence_file_name, evidence_stored_name,
              evidence_mime_type, evidence_size_bytes, evidence_sha256,
              evidence_duration_seconds, points_awarded, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
          `)
          .run(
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
            completionPoints
          );

        for (let idx = 0; idx < validatedFiles.length; idx += 1) {
          const vf = validatedFiles[idx];
          const fileId = `evf-${nowMs}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`;
          targetDb
            .prepare(
              `INSERT INTO mission_completion_files (
                 id, completion_id, file_order, file_name, stored_name,
                 mime_type, size_bytes, sha256, duration_seconds, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              fileId,
              newId,
              idx + 1,
              vf.safeDisplayName,
              vf.storedName,
              vf.mimeType,
              vf.sizeBytes,
              vf.sha256,
              vf.durationSeconds,
              nowIso
            );
        }

        if (isOfficial) {
          const frozenElapsed = existingPm?.started_at_ms
            ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1000))
            : 0;
          targetDb
            .prepare(
              `UPDATE participant_missions
               SET status = 'Em andamento', submitted_at_ms = ?, elapsed_seconds = ?
               WHERE participant_id = ? AND mission_id = ?`
            )
            .run(nowMs, frozenElapsed, input.participantId, String(missionRow.id));

          const seqResult = await missionRepo.completeSequentialMission({
            participantId: input.participantId,
            missionId: String(missionRow.id),
            sourceType: 'Missão',
            sourceCompletionId: newId,
            nowMs,
          });
          if (!seqResult.ok) {
            targetDb.prepare('DELETE FROM mission_completion_files WHERE completion_id = ?').run(newId);
            targetDb.prepare('DELETE FROM mission_completions WHERE id = ?').run(newId);
            cleanupWrittenFiles();
            return {
              ok: false,
              httpStatus: seqResult.httpStatus,
              code: seqResult.status,
              error: seqResult.message,
            };
          }
          targetDb
            .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
            .run(seqResult.missionPointsAwarded, newId);
        } else {
          const extraRes = await missionRepo.completeExtraMission({
            participantId: input.participantId,
            missionId: String(missionRow.id),
            sourceCompletionId: newId,
            nowMs,
          });
          if (!extraRes.ok) {
            targetDb.prepare('DELETE FROM mission_completion_files WHERE completion_id = ?').run(newId);
            targetDb.prepare('DELETE FROM mission_completions WHERE id = ?').run(newId);
            cleanupWrittenFiles();
            return {
              ok: false,
              httpStatus: extraRes.httpStatus,
              code: extraRes.code || 'EXTRA_MISSION_ERROR',
              error: extraRes.error,
            };
          }
          targetDb
            .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
            .run(extraRes.pointsAwarded, newId);
        }
      } catch (err: any) {
        cleanupWrittenFiles();
        if (String(err?.message || '').includes('UNIQUE constraint failed')) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'EVIDENCE_ALREADY_SUBMITTED',
            error: 'Você já possui uma evidência ativa ou aprovada para esta missão.',
          };
        }
        throw err;
      }

      notifyPostMutation('Novo envio em lote de evidências com pontuação contabilizada');

      const created = targetDb
        .prepare('SELECT * FROM mission_completions WHERE id = ?')
        .get(newId) as Record<string, unknown>;
      const filesMap = getEvidenceFilesForCompletions([newId], targetDb);
      return { ok: true, httpStatus: 201, data: mapValidationRow(created, filesMap.get(newId)) };
    },

    async listParticipantEvidences(participantId: string): Promise<ValidationItem[]> {
      const rows = targetDb
        .prepare('SELECT * FROM mission_completions WHERE participant_id = ? ORDER BY rowid DESC')
        .all(participantId) as Record<string, unknown>[];
      const filesMap = getEvidenceFilesForCompletions(
        rows.map((r) => String(r.id)),
        targetDb
      );
      return rows.map((r) => mapValidationRow(r, filesMap.get(String(r.id))));
    },

    async getEvidenceFileForDownload(
      completionId: string
    ): Promise<EvidenceFileDownloadRecord | null> {
      const row = targetDb
        .prepare('SELECT * FROM mission_completions WHERE id = ? LIMIT 1')
        .get(completionId) as Record<string, unknown> | undefined;
      if (!row || !row.evidence_stored_name) return null;
      return {
        completionId: String(row.id),
        participantId: String(row.participant_id),
        storedName: String(row.evidence_stored_name),
        displayFileName: String(row.evidence_file_name || 'evidencia'),
        mimeType: String(row.evidence_mime_type || 'application/octet-stream'),
      };
    },

    async getEvidenceBatchFileForDownload(
      completionId: string,
      fileId: string
    ): Promise<EvidenceFileDownloadRecord | null> {
      const row = targetDb
        .prepare(
          `SELECT mcf.id, mcf.completion_id, mcf.file_name, mcf.stored_name, mcf.mime_type,
                  mc.participant_id
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.completion_id = ? AND mcf.id = ?
           LIMIT 1`
        )
        .get(completionId, fileId) as Record<string, unknown> | undefined;
      if (!row || !row.stored_name) return null;
      return {
        completionId: String(row.completion_id),
        participantId: String(row.participant_id),
        storedName: String(row.stored_name),
        displayFileName: String(row.file_name || 'evidencia'),
        mimeType: String(row.mime_type || 'application/octet-stream'),
      };
    },

    async listAdminValidations(): Promise<EnrichedAdminValidationItem[]> {
      return getEnrichedAdminValidationsFromSqlite(targetDb);
    },

    async submitTextValidation(
      input: SubmitTextValidationInput
    ): Promise<EvidenceValidationResult<ValidationItem>> {
      const nowMs = input.nowMs ?? Date.now();
      const participantRow = targetDb
        .prepare("SELECT id, name, status FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1")
        .get(input.participantId) as Record<string, unknown> | undefined;

      if (!participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: 'AUTH_REQUIRED',
          error: 'Sessão de participante inválida.',
        };
      }
      if (String(participantRow.status) === 'Desclassificado') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'PARTICIPANT_DISQUALIFIED',
          error:
            'Sua conta foi desclassificada administrativamente e não pode mais registrar progresso ou acumular pontos competitivos.',
        };
      }

      await missionRepo.ensureParticipantFirstMissionUnlocked(input.participantId, nowMs);

      const missionRow = targetDb
        .prepare('SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1')
        .get(input.missionId) as Record<string, unknown> | undefined;

      if (!missionRow) {
        return { ok: false, httpStatus: 404, error: 'Missão não encontrada ou inativa.' };
      }

      const availCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'MISSION_NOT_AVAILABLE_YET',
          availableFrom: availCheck.availableFromIso,
          error: `Esta missão ainda não foi liberada. Aguarde a data e horário autorizados (${availCheck.availableFromIso}).`,
        };
      }

      const evType = String(missionRow.evidence_type || '').toLowerCase();
      if (Boolean(missionRow.requires_evidence) && evType !== 'text') {
        return {
          ok: false,
          httpStatus: 400,
          status: 'EVIDENCE_REQUIRED',
          code: 'EVIDENCE_REQUIRED',
          error: `A missão "${missionRow.title}" exige o envio de arquivo de evidência pela rota oficial de upload.`,
        };
      }

      const rawTextEvidence = String(input.evidenceDescription || '').trim();
      if (evType === 'text' && rawTextEvidence.length < 5) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'TEXT_EVIDENCE_REQUIRED',
          error:
            'Escreva uma resposta em texto válida (mínimo de 5 caracteres) para concluir esta missão.',
        };
      }

      const isOfficial =
        missionRow.sequence_order !== null && missionRow.sequence_order !== undefined;
      const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : 'default';
      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        if (
          rawComp === null ||
          rawComp === undefined ||
          !Number.isInteger(Number(rawComp)) ||
          Number(rawComp) <= 0
        ) {
          return {
            ok: false,
            httpStatus: 500,
            code: 'INVALID_CIRCUIT_SCORING',
            error: `A missão oficial "${missionRow.title}" não possui completion_points dinâmico válido no banco.`,
          };
        }
        completionPoints = Number(rawComp);
      } else {
        completionPoints = Number(missionRow.points || 0);
      }

      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const nowStr = formatNowBr(nowMs);
      const evidenceDescription = rawTextEvidence || 'Registro enviado para validação';
      const evidenceCode = String(input.evidenceCode || `EV-${String(nowMs).slice(-6)}`).trim();
      const participantName = input.participantName || String(participantRow.name);

      if (isOfficial && Number(missionRow.sequence_order) > 1) {
        const seqOrder = Number(missionRow.sequence_order);
        const prevMission = targetDb
          .prepare(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
          )
          .get(missionTrackKey, seqOrder - 1) as { id: string; title: string } | undefined;
        if (prevMission) {
          const prevCompleteTx = findActiveTransactionByEventKeys(
            input.participantId,
            [
              `COMPLETE:${input.participantId}:${prevMission.id}`,
              `COMPLETE:${input.participantId}:${prevMission.id}:POST_SIM_REV`,
            ],
            targetDb
          );
          const prevPm = targetDb
            .prepare(
              'SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
            )
            .get(input.participantId, prevMission.id) as { status: string } | undefined;
          if (!prevCompleteTx && (!prevPm || prevPm.status !== 'Concluída')) {
            return {
              ok: false,
              httpStatus: 403,
              code: 'MISSION_LOCKED',
              error: `Bloqueio sequencial: conclua e aguarde a aprovação da Missão 0${seqOrder - 1} antes de enviar evidências desta missão.`,
            };
          }
        }
      }

      const existingCompleteTx = findActiveTransactionByEventKeys(
        input.participantId,
        [
          `COMPLETE:${input.participantId}:${input.missionId}`,
          `COMPLETE:${input.participantId}:${input.missionId}:POST_SIM_REV`,
        ],
        targetDb
      );
      const existingPm = targetDb
        .prepare(
          'SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1'
        )
        .get(input.participantId, input.missionId) as
        | { status: string; started_at_ms: number | null; target_end_at_ms: number | null }
        | undefined;
      const existingSubmission = targetDb
        .prepare(
          "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
        )
        .get(input.participantId, input.missionId) as { id: string; status: string } | undefined;

      if (
        existingCompleteTx ||
        (existingPm && existingPm.status === 'Concluída') ||
        existingSubmission
      ) {
        return {
          ok: false,
          httpStatus: 409,
          code: 'EVIDENCE_ALREADY_SUBMITTED',
          error:
            existingSubmission?.status === 'Pendente'
              ? 'Você já possui uma validação pendente para esta missão.'
              : 'Esta missão já foi concluída e validada anteriormente.',
        };
      }

      targetDb
        .prepare(`
          INSERT INTO mission_completions (
            id, participant_id, participant_name, mission_id, mission_title,
            startup_id, startup_name, submitted_at, evidence_description,
            evidence_code, points_awarded, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
        `)
        .run(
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
          completionPoints
        );

      if (isOfficial) {
        const frozenElapsed = existingPm?.started_at_ms
          ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1000))
          : 0;
        targetDb
          .prepare(
            `UPDATE participant_missions
             SET status = 'Em andamento', submitted_at_ms = ?, elapsed_seconds = ?
             WHERE participant_id = ? AND mission_id = ?`
          )
          .run(nowMs, frozenElapsed, input.participantId, String(missionRow.id));

        const seqResult = await missionRepo.completeSequentialMission({
          participantId: input.participantId,
          missionId: String(missionRow.id),
          sourceType: 'Missão',
          sourceCompletionId: newId,
          nowMs,
        });
        if (!seqResult.ok) {
          targetDb.prepare('DELETE FROM mission_completions WHERE id = ?').run(newId);
          return {
            ok: false,
            httpStatus: seqResult.httpStatus,
            code: seqResult.status,
            error: seqResult.message,
          };
        }
        targetDb
          .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
          .run(seqResult.missionPointsAwarded, newId);
      } else {
        const extraRes = await missionRepo.completeExtraMission({
          participantId: input.participantId,
          missionId: String(missionRow.id),
          sourceCompletionId: newId,
          nowMs,
        });
        if (!extraRes.ok) {
          targetDb.prepare('DELETE FROM mission_completions WHERE id = ?').run(newId);
          return {
            ok: false,
            httpStatus: extraRes.httpStatus,
            code: extraRes.code || 'EXTRA_MISSION_ERROR',
            error: extraRes.error,
          };
        }
        targetDb
          .prepare('UPDATE mission_completions SET points_awarded = ? WHERE id = ?')
          .run(extraRes.pointsAwarded, newId);
      }

      notifyPostMutation('Novo envio de evidência em texto com pontuação contabilizada');

      const created = targetDb
        .prepare('SELECT * FROM mission_completions WHERE id = ?')
        .get(newId) as Record<string, unknown>;
      return { ok: true, httpStatus: 201, data: mapValidationRow(created) };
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

      const row = targetDb
        .prepare('SELECT * FROM mission_completions WHERE id = ?')
        .get(input.validationId) as Record<string, unknown> | undefined;

      if (!row) {
        return { ok: false, httpStatus: 404, error: 'Item de validação não encontrado' };
      }

      const item = mapValidationRow(row);

      if (input.decision === 'Aprovada') {
        if (item.status === 'Aprovada') {
          return {
            ok: false,
            httpStatus: 409,
            code: 'VALIDATION_ALREADY_APPROVED',
            error: 'Esta evidência já foi conferida e aprovada anteriormente.',
          };
        }
        if (item.status === 'Rejeitada') {
          return {
            ok: false,
            httpStatus: 409,
            code: 'VALIDATION_ALREADY_REJECTED',
            error: 'Esta evidência já foi rejeitada e estornada e não pode ser aprovada.',
          };
        }

        const claimResult = targetDb
          .prepare(
            `UPDATE mission_completions
             SET status = 'Aprovada', reviewed_by = ?, reviewed_at = ?
             WHERE id = ? AND status = 'Pendente'`
          )
          .run(input.adminReviewer, nowIso, input.validationId);

        if (Number(claimResult.changes) === 0) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'VALIDATION_ALREADY_REVIEWED',
            error: 'Este item de conferência já foi revisado anteriormente.',
          };
        }

        if (options.onPostMutation) {
          options.onPostMutation(`Conferência administrativa aprovada (${item.missionTitle})`);
        }
        return { ok: true, httpStatus: 200, data: getEnrichedAdminValidationsFromSqlite(targetDb) };
      }

      // decision === 'Rejeitada'
      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        const lockedRow = targetDb
          .prepare('SELECT * FROM mission_completions WHERE id = ? LIMIT 1')
          .get(input.validationId) as Record<string, unknown> | undefined;

        if (!lockedRow) {
          targetDb.exec('ROLLBACK;');
          return { ok: false, httpStatus: 404, error: 'Item de validação não encontrado.' };
        }

        if (String(lockedRow.status) === 'Rejeitada' || lockedRow.reversed_at) {
          targetDb.exec('ROLLBACK;');
          return {
            ok: false,
            httpStatus: 409,
            code: 'VALIDATION_ALREADY_REJECTED',
            error: 'Esta evidência já foi rejeitada e estornada anteriormente.',
          };
        }

        const participantRow = targetDb
          .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
          .get(item.participantId) as Record<string, unknown> | undefined;

        if (!participantRow) {
          targetDb.exec('ROLLBACK;');
          return { ok: false, httpStatus: 404, error: 'Participante associado não encontrado.' };
        }

        const missionRow = targetDb
          .prepare('SELECT id, title, sequence_order FROM missions WHERE id = ? LIMIT 1')
          .get(item.missionId) as { id: string; title: string; sequence_order: number | null } | undefined;

        let targetTxs = targetDb
          .prepare(
            `SELECT id, source_type, source_title, points_delta, event_key, mission_id
             FROM points_transactions
             WHERE participant_id = ?
               AND source_completion_id = ?
               AND points_delta > 0
               AND source_type IN ('Missão', 'QR Code')
             ORDER BY rowid ASC`
          )
          .all(item.participantId, input.validationId) as Array<{
          id: string;
          source_type: string;
          source_title: string;
          points_delta: number;
          event_key: string | null;
          mission_id: string | null;
        }>;

        if (targetTxs.length === 0) {
          const isSeqOne = missionRow?.sequence_order === 1;
          const legacyCandidates = targetDb
            .prepare(
              `SELECT id, source_type, source_title, points_delta, event_key, mission_id
               FROM points_transactions
               WHERE participant_id = ?
                 AND mission_id = ?
                 AND points_delta > 0
                 AND source_type IN ('Missão', 'QR Code')
               ORDER BY rowid ASC`
            )
            .all(item.participantId, item.missionId) as Array<{
            id: string;
            source_type: string;
            source_title: string;
            points_delta: number;
            event_key: string | null;
            mission_id: string | null;
          }>;

          targetTxs = legacyCandidates.filter((tx) => {
            const key = String(tx.event_key || '');
            if (key.startsWith('COMPLETE:') || key.startsWith('SPEED_BONUS:')) return true;
            if (isSeqOne && (key.startsWith('UNLOCK:') || key.startsWith('UNLOCK_VALIDATED:'))) {
              return true;
            }
            return false;
          });
        }

        let runningBalance = Math.max(0, Number(participantRow.points || 0));
        let totalEffectiveReversed = 0;
        let reversedCompletionCount = 0;

        for (const origTx of targetTxs) {
          const reversalEventKey = `REVERSAL_EVIDENCE:${input.validationId}:${origTx.id}`;
          const alreadyReversed = targetDb
            .prepare('SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1')
            .get(reversalEventKey) as { id: string } | undefined;

          if (alreadyReversed) continue;

          const origPoints = Math.max(0, Math.trunc(Number(origTx.points_delta || 0)));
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
          targetDb
            .prepare(
              `INSERT INTO points_transactions (
                 id, participant_id, participant_name, source_type, source_title,
                 points_delta, previous_balance, new_balance, created_at, created_at_ms,
                 event_key, mission_id, source_completion_id
               ) VALUES (?, ?, ?, 'Ajuste Administrativo', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              revTxId,
              item.participantId,
              String(participantRow.name),
              `Estorno de evidência irregular (${item.missionTitle}): ${normalizedRejectionReason}`,
              effectiveDelta,
              previousBalance,
              newBalance,
              nowBrStr,
              nowMs,
              reversalEventKey,
              origTx.mission_id || item.missionId,
              input.validationId
            );
        }

        const updatedCompletedCount = Math.max(
          0,
          Number(participantRow.completed_missions_count || 0) - reversedCompletionCount
        );

        targetDb
          .prepare('UPDATE participants SET points = ?, completed_missions_count = ? WHERE id = ?')
          .run(runningBalance, updatedCompletedCount, item.participantId);

        targetDb
          .prepare(
            `UPDATE mission_completions
             SET status = 'Rejeitada',
                 rejection_reason = ?,
                 reviewed_by = ?,
                 reviewed_at = ?,
                 reversed_points = ?,
                 reversed_at = ?
             WHERE id = ?`
          )
          .run(
            normalizedRejectionReason,
            input.adminReviewer,
            nowIso,
            totalEffectiveReversed,
            nowIso,
            input.validationId
          );

        targetDb.exec('COMMIT;');
      } catch (err) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // transação já revertida
        }
        throw err;
      }

      notifyPostMutation(`Estorno administrativo de evidência irregular (${item.missionTitle})`);

      return { ok: true, httpStatus: 200, data: getEnrichedAdminValidationsFromSqlite(targetDb) };
    },
  };
}
