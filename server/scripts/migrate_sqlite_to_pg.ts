import '../env';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Pool } from 'pg';
import { createPgPool } from '../db/pgClient';
import { withPgTransaction } from '../db/pgHelpers';
import { EVIDENCE_STORAGE_DIR, resolveSafeEvidenceFilePath } from '../db/evidenceStorage';

export interface MigrationAuditIssue {
  severity: 'ERROR' | 'WARN';
  table: string;
  code: string;
  message: string;
}

export interface TableCountReport {
  table: string;
  sourceCount: number;
  targetCount: number | null;
  skipped?: boolean;
}

export interface SqliteToPgMigrationReport {
  sourcePath: string;
  targetSchema: string;
  eventId: string;
  dryRun: boolean;
  skipQrTables: boolean;
  issues: MigrationAuditIssue[];
  tableCounts: TableCountReport[];
  accounting: {
    sourceParticipantsPointsSum: number;
    sourceTransactionsDeltaSum: number;
    targetParticipantsPointsSum: number | null;
    targetTransactionsDeltaSum: number | null;
    divergentParticipants: Array<{ id: string; points: number; txSum: number }>;
  };
  evidencesCheck: {
    evidenceDir: string;
    referencedFiles: number;
    presentFiles: number;
    missingFiles: string[];
    sha256Mismatches: string[];
  };
  ok: boolean;
}

const ORDERED_TABLES = [
  'participants',
  'auth_sessions',
  'startups',
  'missions',
  'participant_missions',
  'mission_completions',
  'mission_completion_files',
  'qr_codes',
  'qr_scans',
  'points_transactions',
  'winner_homologations',
  'daily_ranking_closures',
  'event_settings',
  'governance_plans',
] as const;

function parseJsonSafe(raw: unknown, fallback: string): string {
  if (raw === null || raw === undefined || raw === '') return fallback;
  try {
    JSON.parse(String(raw));
    return String(raw);
  } catch {
    return fallback;
  }
}

function toBool(raw: unknown, fallback = false): boolean {
  if (raw === null || raw === undefined) return fallback;
  return Boolean(Number(raw));
}

function toNullableInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/**
 * Audita e (opcionalmente, quando dryRun=false) importa um banco SQLite para um schema PostgreSQL.
 * - Abre o SQLite exclusivamente em modo somente leitura (`readOnly: true`).
 * - Nunca corrige inconsistências silenciosamente: reporta todos os órfãos, duplicidades e desvios contábeis.
 * - Bloqueia escrita em `public` a menos que `allowPublicCutover: true` seja explicitamente informado.
 */
export async function runSqliteToPgMigration(params: {
  sourcePath: string;
  targetSchema: string;
  eventId?: string;
  evidenceDir?: string;
  dryRun: boolean;
  skipQrTables?: boolean;
  pool?: Pool;
  allowPublicCutover?: boolean;
}): Promise<SqliteToPgMigrationReport> {
  const eventId = (params.eventId || 'default').trim() || 'default';
  const targetSchema = params.targetSchema.trim();
  const skipQrTables = Boolean(params.skipQrTables);
  const skippedTables = new Set<string>(skipQrTables ? ['qr_codes', 'qr_scans'] : []);

  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(targetSchema)) {
    throw new Error(`Nome de schema destino inválido: "${targetSchema}"`);
  }
  if (!params.dryRun && targetSchema.toLowerCase() === 'public' && !params.allowPublicCutover) {
    throw new Error(
      'Bloqueio de segurança: importação direta em "public" bloqueada. Utilize um schema temporário ou --dry-run.'
    );
  }
  if (!fs.existsSync(params.sourcePath)) {
    throw new Error(`Arquivo SQLite de origem não encontrado: ${params.sourcePath}`);
  }

  const sqlite = new DatabaseSync(params.sourcePath, { readOnly: true });
  const issues: MigrationAuditIssue[] = [];
  const tableCounts: TableCountReport[] = [];

  try {
    const existingTables = new Set(
      (
        sqlite
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all() as Array<{ name: string }>
      ).map((r) => r.name)
    );

    const readAll = (table: string): Record<string, unknown>[] => {
      if (!existingTables.has(table)) return [];
      return sqlite.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
    };

    const rowsByTable = new Map<string, Record<string, unknown>[]>();
    for (const tbl of ORDERED_TABLES) {
      const rows = readAll(tbl);
      rowsByTable.set(tbl, rows);
      tableCounts.push({
        table: tbl,
        sourceCount: rows.length,
        targetCount: null,
        ...(skippedTables.has(tbl) ? { skipped: true } : {}),
      });
    }

    // 1. Pré-auditoria de duplicidades e integridade referencial
    const participants = rowsByTable.get('participants') || [];
    const participantIds = new Set(participants.map((r) => String(r.id)));
    const seenEmails = new Set<string>();
    for (const p of participants) {
      const em = String(p.email || '').trim().toLowerCase();
      if (seenEmails.has(em)) {
        issues.push({
          severity: 'ERROR',
          table: 'participants',
          code: 'DUPLICATE_EMAIL',
          message: `E-mail duplicado na origem: ${em}`,
        });
      }
      seenEmails.add(em);
    }

    const missions = rowsByTable.get('missions') || [];
    const missionIds = new Set(missions.map((r) => String(r.id)));
    const completions = rowsByTable.get('mission_completions') || [];
    const completionIds = new Set(completions.map((r) => String(r.id)));
    const qrCodes = rowsByTable.get('qr_codes') || [];
    const qrCodeIds = new Set(qrCodes.map((r) => String(r.id)));

    for (const s of rowsByTable.get('auth_sessions') || []) {
      if (!participantIds.has(String(s.user_id))) {
        issues.push({
          severity: 'ERROR',
          table: 'auth_sessions',
          code: 'ORPHAN_USER',
          message: `Sessão órfã para user_id=${s.user_id}`,
        });
      }
    }
    for (const pm of rowsByTable.get('participant_missions') || []) {
      if (!participantIds.has(String(pm.participant_id)) || !missionIds.has(String(pm.mission_id))) {
        issues.push({
          severity: 'ERROR',
          table: 'participant_missions',
          code: 'ORPHAN_PM',
          message: `Progresso órfão id=${pm.id} (participant=${pm.participant_id}, mission=${pm.mission_id})`,
        });
      }
    }
    for (const mc of completions) {
      if (!participantIds.has(String(mc.participant_id)) || !missionIds.has(String(mc.mission_id))) {
        issues.push({
          severity: 'ERROR',
          table: 'mission_completions',
          code: 'ORPHAN_COMPLETION',
          message: `Conclusão órfã id=${mc.id}`,
        });
      }
    }
    for (const mcf of rowsByTable.get('mission_completion_files') || []) {
      if (!completionIds.has(String(mcf.completion_id))) {
        issues.push({
          severity: 'ERROR',
          table: 'mission_completion_files',
          code: 'ORPHAN_FILE',
          message: `Anexo órfão id=${mcf.id} (completion=${mcf.completion_id})`,
        });
      }
    }
    for (const qs of rowsByTable.get('qr_scans') || []) {
      if (!participantIds.has(String(qs.participant_id)) || !qrCodeIds.has(String(qs.qr_code_id))) {
        issues.push({
          severity: 'ERROR',
          table: 'qr_scans',
          code: 'ORPHAN_QR_SCAN',
          message: `Scan órfão id=${qs.id}`,
        });
      }
    }

    const txs = rowsByTable.get('points_transactions') || [];
    const seenEventKeys = new Set<string>();
    const txSumByParticipant = new Map<string, number>();
    let sourceTransactionsDeltaSum = 0;

    for (const tx of txs) {
      const pid = String(tx.participant_id);
      if (!participantIds.has(pid)) {
        issues.push({
          severity: 'ERROR',
          table: 'points_transactions',
          code: 'ORPHAN_TX',
          message: `Transação órfã id=${tx.id} (participant=${pid})`,
        });
      }
      if (tx.event_key) {
        const key = String(tx.event_key);
        if (seenEventKeys.has(key)) {
          issues.push({
            severity: 'ERROR',
            table: 'points_transactions',
            code: 'DUPLICATE_EVENT_KEY',
            message: `event_key duplicado na origem: ${key}`,
          });
        }
        seenEventKeys.add(key);
      }
      const delta = Number(tx.points_delta || 0);
      sourceTransactionsDeltaSum += delta;
      txSumByParticipant.set(pid, (txSumByParticipant.get(pid) || 0) + delta);
    }

    let sourceParticipantsPointsSum = 0;
    const divergentParticipants: Array<{ id: string; points: number; txSum: number }> = [];
    for (const p of participants) {
      const pid = String(p.id);
      const pts = Number(p.points || 0);
      sourceParticipantsPointsSum += pts;
      const txSum = txSumByParticipant.get(pid) || 0;
      if (pts !== txSum) {
        divergentParticipants.push({ id: pid, points: pts, txSum });
        issues.push({
          severity: 'WARN',
          table: 'participants',
          code: 'LEDGER_MISMATCH',
          message: `Participante ${pid}: points=${pts} vs SUM(points_delta)=${txSum}`,
        });
      }
    }

    // Conferência somente leitura dos arquivos físicos de evidência referenciados
    const evidenceDir = path.resolve(params.evidenceDir || EVIDENCE_STORAGE_DIR);
    const referencedEvidenceMap = new Map<string, string | null>();
    for (const mc of rowsByTable.get('mission_completions') || []) {
      const storedName = mc.evidence_stored_name ? String(mc.evidence_stored_name).trim() : '';
      if (storedName && !referencedEvidenceMap.has(storedName)) {
        referencedEvidenceMap.set(
          storedName,
          mc.evidence_sha256 ? String(mc.evidence_sha256).trim() : null
        );
      }
    }
    for (const mcf of rowsByTable.get('mission_completion_files') || []) {
      const storedName = mcf.stored_name ? String(mcf.stored_name).trim() : '';
      if (storedName && !referencedEvidenceMap.has(storedName)) {
        referencedEvidenceMap.set(storedName, mcf.sha256 ? String(mcf.sha256).trim() : null);
      }
    }
    const missingFiles: string[] = [];
    const sha256Mismatches: string[] = [];
    let presentFiles = 0;
    for (const [storedName, expectedSha] of referencedEvidenceMap.entries()) {
      try {
        const safePath = resolveSafeEvidenceFilePath(storedName, evidenceDir);
        if (!fs.existsSync(safePath)) {
          missingFiles.push(storedName);
          issues.push({
            severity: 'WARN',
            table: 'mission_completions',
            code: 'MISSING_EVIDENCE_FILE',
            message: `Arquivo físico de evidência não encontrado em ${evidenceDir}: ${storedName}`,
          });
          continue;
        }
        presentFiles += 1;
        if (expectedSha) {
          const actualSha = crypto
            .createHash('sha256')
            .update(fs.readFileSync(safePath))
            .digest('hex');
          if (actualSha !== expectedSha) {
            sha256Mismatches.push(storedName);
            issues.push({
              severity: 'WARN',
              table: 'mission_completions',
              code: 'EVIDENCE_SHA256_MISMATCH',
              message: `SHA-256 divergente para evidência ${storedName}`,
            });
          }
        }
      } catch {
        missingFiles.push(storedName);
      }
    }
    const evidencesCheck = {
      evidenceDir,
      referencedFiles: referencedEvidenceMap.size,
      presentFiles,
      missingFiles,
      sha256Mismatches,
    };

    const hasBlockingErrors = issues.some((i) => i.severity === 'ERROR');
    if (params.dryRun || hasBlockingErrors) {
      return {
        sourcePath: params.sourcePath,
        targetSchema,
        eventId,
        dryRun: params.dryRun,
        skipQrTables,
        issues,
        tableCounts,
        accounting: {
          sourceParticipantsPointsSum,
          sourceTransactionsDeltaSum,
          targetParticipantsPointsSum: null,
          targetTransactionsDeltaSum: null,
          divergentParticipants,
        },
        evidencesCheck,
        ok: !hasBlockingErrors,
      };
    }

    // 2. Importação transacional e idempotente para o schema PostgreSQL alvo
    const ownedPool = !params.pool;
    const pool = params.pool || createPgPool(process.env);
    try {
      let targetParticipantsPointsSum = 0;
      let targetTransactionsDeltaSum = 0;

      await withPgTransaction(pool, async (client) => {
        await client.query(`SET LOCAL search_path TO "${targetSchema}"`);

        await client.query(
          `INSERT INTO events (id, slug, name, status)
           VALUES ($1, $1, $2, 'Ativo')
           ON CONFLICT (id) DO NOTHING`,
          [eventId, eventId === 'default' ? 'Evento Padrão' : `Evento ${eventId}`]
        );

        for (const p of participants) {
          await client.query(
            `INSERT INTO participants (
               id, event_id, name, nickname, email, phone, password_hash, role, startup_id, avatar,
               points, ranking_position, completed_missions_count, visited_startups_json,
               registered_at, status, show_nickname_in_public_ranking, allow_activity_notifications,
               share_startup_interests, is_current_session, image_publicity_consent,
               image_publicity_consent_updated_at, image_publicity_consent_version,
               privacy_notice_accepted, privacy_notice_accepted_at, privacy_notice_version,
               disqualified_at, disqualified_by, disqualification_reason
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
               $11,$12,$13,$14::jsonb,
               $15,$16,$17,$18,
               $19,$20,$21,
               $22,$23,
               $24,$25,$26,
               $27,$28,$29
             ) ON CONFLICT (id) DO NOTHING`,
            [
              String(p.id),
              eventId,
              String(p.name),
              String(p.nickname || p.name),
              String(p.email).trim().toLowerCase(),
              p.phone ? String(p.phone) : null,
              String(p.password_hash || ''),
              String(p.role || 'PARTICIPANT').toUpperCase(),
              p.startup_id ? String(p.startup_id) : null,
              String(p.avatar || 'PS'),
              Number(p.points || 0),
              Number(p.ranking_position || 1),
              Number(p.completed_missions_count || 0),
              parseJsonSafe(p.visited_startups_json, '[]'),
              String(p.registered_at || new Date().toISOString()),
              String(p.status || 'Ativo'),
              toBool(p.show_nickname_in_public_ranking, true),
              toBool(p.allow_activity_notifications, true),
              toBool(p.share_startup_interests, false),
              toBool(p.is_current_session, false),
              toBool(p.image_publicity_consent, false),
              p.image_publicity_consent_updated_at ? String(p.image_publicity_consent_updated_at) : null,
              p.image_publicity_consent_version ? String(p.image_publicity_consent_version) : null,
              toBool(p.privacy_notice_accepted, false),
              p.privacy_notice_accepted_at ? String(p.privacy_notice_accepted_at) : null,
              p.privacy_notice_version ? String(p.privacy_notice_version) : null,
              p.disqualified_at ? String(p.disqualified_at) : null,
              p.disqualified_by ? String(p.disqualified_by) : null,
              p.disqualification_reason ? String(p.disqualification_reason) : null,
            ]
          );
        }

        for (const s of rowsByTable.get('auth_sessions') || []) {
          await client.query(
            `INSERT INTO auth_sessions (token_hash, user_id, user_email, role, created_at, expires_at, revoked)
             VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (token_hash) DO NOTHING`,
            [
              String(s.token_hash),
              String(s.user_id),
              String(s.user_email),
              String(s.role || 'PARTICIPANT'),
              Number(s.created_at),
              Number(s.expires_at),
              toBool(s.revoked, false),
            ]
          );
        }

        for (const st of rowsByTable.get('startups') || []) {
          await client.query(
            `INSERT INTO startups (
               id, event_id, name, short_name, tagline, description, category, solution_presentation,
               booth_number, logo_text, available_points, active, is_configurable_guest,
               website, instagram_url, logo_path
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
             ON CONFLICT (id) DO NOTHING`,
            [
              String(st.id),
              eventId,
              String(st.name),
              String(st.short_name || st.name),
              String(st.tagline || ''),
              String(st.description || ''),
              String(st.category || ''),
              String(st.solution_presentation || ''),
              String(st.booth_number || ''),
              String(st.logo_text || 'ST'),
              Number(st.available_points || 0),
              toBool(st.active, true),
              toBool(st.is_configurable_guest, false),
              st.website ? String(st.website) : null,
              st.instagram_url ? String(st.instagram_url) : null,
              st.logo_path ? String(st.logo_path) : null,
            ]
          );
        }

        for (const m of missions) {
          await client.query(
            `INSERT INTO missions (
               id, event_id, title, description, startup_id, startup_name, category,
               points, unlock_points, completion_points, max_speed_bonus, sequence_order,
               track_id, relative_weight, timer_minutes, timer_enabled, estimated_time,
               status, period, completion_criteria, active, qr_code_required, quiz_questions_json,
               requires_evidence, evidence_type, required_evidence_count, max_video_seconds,
               allow_shared_evidence, is_surprise, external_link, available_from
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,
               $8,$9,$10,$11,$12,
               $13,$14,$15,$16,$17,
               $18,$19,$20,$21,$22,$23::jsonb,
               $24,$25,$26,$27,
               $28,$29,$30,$31
             ) ON CONFLICT (id) DO NOTHING`,
            [
              String(m.id),
              eventId,
              String(m.title),
              String(m.description || ''),
              String(m.startup_id || ''),
              String(m.startup_name || ''),
              String(m.category || ''),
              Number(m.points || 0),
              Number(m.unlock_points || 0),
              Number(m.completion_points || 0),
              Number(m.max_speed_bonus || 0),
              toNullableInt(m.sequence_order),
              m.track_id ? String(m.track_id) : null,
              Number(m.relative_weight || 10),
              toNullableInt(m.timer_minutes),
              m.timer_enabled === undefined || m.timer_enabled === null
                ? true
                : toBool(m.timer_enabled, true),
              String(m.estimated_time || '5 min'),
              String(m.status || 'Disponível'),
              String(m.period || 'Dia 1'),
              String(m.completion_criteria || ''),
              toBool(m.active, true),
              m.qr_code_required ? String(m.qr_code_required) : null,
              m.quiz_questions_json ? parseJsonSafe(m.quiz_questions_json, 'null') : null,
              toBool(m.requires_evidence, false),
              m.evidence_type ? String(m.evidence_type) : null,
              Math.max(1, Number(m.required_evidence_count || 1)),
              toNullableInt(m.max_video_seconds),
              toBool(m.allow_shared_evidence, false),
              toBool(m.is_surprise, false),
              m.external_link ? String(m.external_link) : null,
              m.available_from ? String(m.available_from) : null,
            ]
          );
        }

        for (const pm of rowsByTable.get('participant_missions') || []) {
          await client.query(
            `INSERT INTO participant_missions (
               id, participant_id, mission_id, sequence_order, status, unlocked_at_ms,
               started_at_ms, submitted_at_ms, completed_at_ms, duration_seconds,
               target_end_at_ms, elapsed_seconds, unlock_points_awarded,
               completion_points_awarded, speed_bonus_awarded, total_points_awarded
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
             ON CONFLICT (id) DO NOTHING`,
            [
              String(pm.id),
              String(pm.participant_id),
              String(pm.mission_id),
              Number(pm.sequence_order || 0),
              String(pm.status || 'Bloqueada'),
              toNullableInt(pm.unlocked_at_ms),
              toNullableInt(pm.started_at_ms),
              toNullableInt(pm.submitted_at_ms),
              toNullableInt(pm.completed_at_ms),
              toNullableInt(pm.duration_seconds),
              toNullableInt(pm.target_end_at_ms),
              toNullableInt(pm.elapsed_seconds),
              Number(pm.unlock_points_awarded || 0),
              Number(pm.completion_points_awarded || 0),
              Number(pm.speed_bonus_awarded || 0),
              Number(pm.total_points_awarded || 0),
            ]
          );
        }

        for (const mc of completions) {
          await client.query(
            `INSERT INTO mission_completions (
               id, event_id, participant_id, participant_name, mission_id, mission_title,
               startup_id, startup_name, submitted_at, evidence_description, evidence_code,
               evidence_file_name, evidence_stored_name, evidence_mime_type, evidence_size_bytes,
               evidence_sha256, evidence_duration_seconds, rejection_reason, reviewed_by,
               reviewed_at, reversed_points, reversed_at, points_awarded, status
             ) VALUES (
               $1,$2,$3,$4,$5,$6,
               $7,$8,$9,$10,$11,
               $12,$13,$14,$15,
               $16,$17,$18,$19,
               $20,$21,$22,$23,$24
             ) ON CONFLICT (id) DO NOTHING`,
            [
              String(mc.id),
              eventId,
              String(mc.participant_id),
              String(mc.participant_name),
              String(mc.mission_id),
              String(mc.mission_title),
              String(mc.startup_id || ''),
              String(mc.startup_name || ''),
              String(mc.submitted_at),
              String(mc.evidence_description || ''),
              String(mc.evidence_code || ''),
              mc.evidence_file_name ? String(mc.evidence_file_name) : null,
              mc.evidence_stored_name ? String(mc.evidence_stored_name) : null,
              mc.evidence_mime_type ? String(mc.evidence_mime_type) : null,
              toNullableInt(mc.evidence_size_bytes),
              mc.evidence_sha256 ? String(mc.evidence_sha256) : null,
              toNullableInt(mc.evidence_duration_seconds),
              mc.rejection_reason ? String(mc.rejection_reason) : null,
              mc.reviewed_by ? String(mc.reviewed_by) : null,
              mc.reviewed_at ? String(mc.reviewed_at) : null,
              Number(mc.reversed_points || 0),
              mc.reversed_at ? String(mc.reversed_at) : null,
              Number(mc.points_awarded || 0),
              String(mc.status || 'Pendente'),
            ]
          );
        }

        for (const mcf of rowsByTable.get('mission_completion_files') || []) {
          await client.query(
            `INSERT INTO mission_completion_files (
               id, completion_id, file_order, file_name, stored_name, mime_type,
               size_bytes, sha256, duration_seconds, created_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
            [
              String(mcf.id),
              String(mcf.completion_id),
              Number(mcf.file_order || 1),
              String(mcf.file_name),
              String(mcf.stored_name),
              String(mcf.mime_type),
              Number(mcf.size_bytes || 0),
              String(mcf.sha256),
              toNullableInt(mcf.duration_seconds),
              String(mcf.created_at),
            ]
          );
        }

        if (!skippedTables.has('qr_codes')) {
          for (const qr of qrCodes) {
            await client.query(
              `INSERT INTO qr_codes (
                 id, event_id, code, label, startup_id, startup_name, mission_id,
                 mission_title, points, scans_count, active, created_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (id) DO NOTHING`,
              [
                String(qr.id),
                eventId,
                String(qr.code),
                String(qr.label),
                String(qr.startup_id || ''),
                String(qr.startup_name || ''),
                String(qr.mission_id || ''),
                String(qr.mission_title || ''),
                Number(qr.points || 0),
                Number(qr.scans_count || 0),
                toBool(qr.active, true),
                String(qr.created_at),
              ]
            );
          }
        }

        if (!skippedTables.has('qr_scans')) {
          for (const qs of rowsByTable.get('qr_scans') || []) {
            await client.query(
              `INSERT INTO qr_scans (id, qr_code_id, participant_id, scanned_at)
               VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING`,
              [String(qs.id), String(qs.qr_code_id), String(qs.participant_id), String(qs.scanned_at)]
            );
          }
        }

        for (const tx of txs) {
          await client.query(
            `INSERT INTO points_transactions (
               id, event_id, participant_id, participant_name, source_type, source_title,
               points_delta, previous_balance, new_balance, created_at, created_at_ms,
               event_key, mission_id, source_completion_id
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (id) DO NOTHING`,
            [
              String(tx.id),
              eventId,
              String(tx.participant_id),
              String(tx.participant_name),
              String(tx.source_type),
              String(tx.source_title),
              Number(tx.points_delta || 0),
              Number(tx.previous_balance || 0),
              Number(tx.new_balance || 0),
              String(tx.created_at),
              toNullableInt(tx.created_at_ms),
              tx.event_key ? String(tx.event_key) : null,
              tx.mission_id ? String(tx.mission_id) : null,
              tx.source_completion_id ? String(tx.source_completion_id) : null,
            ]
          );
        }

        for (const h of rowsByTable.get('winner_homologations') || []) {
          await client.query(
            `INSERT INTO winner_homologations (
               id, event_id, scope, event_date, participant_id, participant_name, points,
               ranking_position, evidence_summary_json, data_fingerprint, homologated_by,
               homologated_at, homologated_at_ms, status, invalidated_reason, invalidated_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16)
             ON CONFLICT (id) DO NOTHING`,
            [
              String(h.id),
              eventId,
              String(h.scope),
              h.event_date ? String(h.event_date) : null,
              String(h.participant_id),
              String(h.participant_name),
              Number(h.points || 0),
              Number(h.ranking_position || 1),
              parseJsonSafe(h.evidence_summary_json, '{}'),
              String(h.data_fingerprint),
              String(h.homologated_by),
              String(h.homologated_at),
              Number(h.homologated_at_ms || 0),
              String(h.status || 'Homologado'),
              h.invalidated_reason ? String(h.invalidated_reason) : null,
              h.invalidated_at ? String(h.invalidated_at) : null,
            ]
          );
        }

        for (const d of rowsByTable.get('daily_ranking_closures') || []) {
          await client.query(
            `INSERT INTO daily_ranking_closures (
               event_date, event_id, day_label, status, scheduled_close_at_ms, closed_at_ms,
               winner_participant_id, winner_display_name, winner_avatar, winner_daily_points,
               winner_last_mission_completed_at_ms, snapshot_json
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
             ON CONFLICT DO NOTHING`,
            [
              String(d.event_date),
              eventId,
              String(d.day_label),
              String(d.status || 'Aberto'),
              Number(d.scheduled_close_at_ms || 0),
              toNullableInt(d.closed_at_ms),
              d.winner_participant_id ? String(d.winner_participant_id) : null,
              d.winner_display_name ? String(d.winner_display_name) : null,
              d.winner_avatar ? String(d.winner_avatar) : null,
              Number(d.winner_daily_points || 0),
              toNullableInt(d.winner_last_mission_completed_at_ms),
              parseJsonSafe(d.snapshot_json, '[]'),
            ]
          );
        }

        for (const es of rowsByTable.get('event_settings') || []) {
          await client.query(
            `INSERT INTO event_settings (
               id, event_id, event_name, edition_year, dates, location, city, description,
               active_period, scoring_rules_json, tie_breaker_criteria_json, rewards_enabled,
               rewards_legal_note, rewards_description, default_mission_timer_minutes
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15)
             ON CONFLICT (id) DO NOTHING`,
            [
              Number(es.id || 1),
              eventId,
              String(es.event_name),
              Number(es.edition_year || 2026),
              String(es.dates || ''),
              String(es.location || ''),
              String(es.city || ''),
              String(es.description || ''),
              String(es.active_period || ''),
              parseJsonSafe(es.scoring_rules_json, '[]'),
              parseJsonSafe(es.tie_breaker_criteria_json, '[]'),
              toBool(es.rewards_enabled, false),
              String(es.rewards_legal_note || ''),
              String(es.rewards_description || ''),
              Number(es.default_mission_timer_minutes || 5),
            ]
          );
        }

        for (const gp of rowsByTable.get('governance_plans') || []) {
          await client.query(
            `INSERT INTO governance_plans (
               id, event_id, code, name, objective, description, responsible,
               indicators, status, related_documents_json
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
             ON CONFLICT (id) DO NOTHING`,
            [
              String(gp.id),
              eventId,
              String(gp.code),
              String(gp.name),
              String(gp.objective || ''),
              String(gp.description || ''),
              String(gp.responsible || ''),
              String(gp.indicators || ''),
              String(gp.status || 'Em andamento'),
              parseJsonSafe(gp.related_documents_json, '[]'),
            ]
          );
        }

        // Conferência pós-importação dentro da transação
        for (const entry of tableCounts) {
          const cntRes = await client.query<{ cnt: string }>(
            `SELECT COUNT(*) AS cnt FROM ${entry.table}`
          );
          entry.targetCount = Number(cntRes.rows[0]?.cnt || 0);
        }
        const sumPartRes = await client.query<{ total: string }>(
          'SELECT COALESCE(SUM(points), 0) AS total FROM participants'
        );
        const sumTxRes = await client.query<{ total: string }>(
          'SELECT COALESCE(SUM(points_delta), 0) AS total FROM points_transactions'
        );
        targetParticipantsPointsSum = Number(sumPartRes.rows[0]?.total || 0);
        targetTransactionsDeltaSum = Number(sumTxRes.rows[0]?.total || 0);
      });

      return {
        sourcePath: params.sourcePath,
        targetSchema,
        eventId,
        dryRun: false,
        skipQrTables,
        issues,
        tableCounts,
        accounting: {
          sourceParticipantsPointsSum,
          sourceTransactionsDeltaSum,
          targetParticipantsPointsSum,
          targetTransactionsDeltaSum,
          divergentParticipants,
        },
        evidencesCheck,
        ok:
          tableCounts.every((t) =>
            t.skipped ? t.targetCount === 0 : t.targetCount === t.sourceCount
          ) &&
          targetParticipantsPointsSum === sourceParticipantsPointsSum &&
          targetTransactionsDeltaSum === sourceTransactionsDeltaSum,
      };
    } finally {
      if (ownedPool) {
        await pool.end();
      }
    }
  } finally {
    sqlite.close();
  }
}

// Execução direta via CLI:
// - Dry-run Dia do Ex (somente leitura): npm run db:import:pg:dry-run -- --source=server/db/dia_do_ex.sqlite --schema=public --skip-qr-tables
// - Importação em schema isolado: npm run db:import:pg -- --source=server/db/dia_do_ex.sqlite --schema=meu_teste --skip-qr-tables
// - Cutover autorizado em public: npm run db:import:pg -- --source=server/db/dia_do_ex.sqlite --schema=public --skip-qr-tables --confirm-public-cutover
if (process.argv[1] && path.basename(process.argv[1]).startsWith('migrate_sqlite_to_pg')) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const skipQrTables = args.includes('--skip-qr-tables');
  const confirmPublicCutover =
    args.includes('--confirm-public-cutover') || process.env.ALLOW_PUBLIC_CUTOVER === 'true';
  const sourceArg = args.find((a) => a.startsWith('--source='))?.slice('--source='.length);
  const schemaArg = args.find((a) => a.startsWith('--schema='))?.slice('--schema='.length) || 'dryrun_preview';
  const eventArg = args.find((a) => a.startsWith('--event-id='))?.slice('--event-id='.length) || 'default';
  const evidenceDirArg = args
    .find((a) => a.startsWith('--evidence-dir='))
    ?.slice('--evidence-dir='.length);
  const sourcePath = path.resolve(process.cwd(), sourceArg || 'server/db/desafio_global.sqlite');

  runSqliteToPgMigration({
    sourcePath,
    targetSchema: schemaArg,
    eventId: eventArg,
    evidenceDir: evidenceDirArg ? path.resolve(process.cwd(), evidenceDirArg) : undefined,
    dryRun,
    skipQrTables,
    allowPublicCutover: confirmPublicCutover,
  })
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      process.exit(report.ok ? 0 : 1);
    })
    .catch((err) => {
      console.error('[migrate_sqlite_to_pg] Erro:', err);
      process.exit(1);
    });
}
