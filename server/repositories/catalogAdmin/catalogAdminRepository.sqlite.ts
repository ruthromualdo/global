import type { DatabaseSync } from 'node:sqlite';
import type { EventSettings, GovernancePlan, Mission, Participant, Startup, UserRole } from '../../../src/types';
import {
  compactCircuitSequencesInDb,
  hasActiveInProgressTimerForDefaultMissionsInDb,
  hasOfficialCircuitStartedInDb,
  recalculateCircuitMissionPointsInDb,
} from '../../db/circuitScoring';
import {
  db,
  mapEventSettingsRow,
  mapGovernancePlanRow,
  mapMissionRow,
  mapParticipantRow,
  mapStartupRow,
} from '../../db/database';
import { hashPassword } from '../../security/authCrypto';
import {
  ALLOWED_ADMIN_USER_STATUSES,
  type CatalogAdminRepository,
  computeUserInitials,
  type CreateAdminUserInput,
  type CreateStartupInput,
  EMAIL_VALIDATION_REGEX,
  MAX_MISSION_TIMER_MINUTES_CFG,
  MIN_ADMIN_USER_PASSWORD_LENGTH,
  MIN_MISSION_TIMER_MINUTES_CFG,
  normalizeAdminUserRoleValue,
  type RepoResult,
  type UpdateAdminUserInput,
  type UpdateEventSettingsInput,
  type UpdateGovernancePlanInput,
  type UpdateStartupInput,
} from './catalogAdminRepository.types';

/**
 * Implementação SQLite pura dos módulos da Etapa 3.3:
 * Startups, Catálogo de Missões (leitura/toggle), Configurações, Governança e Usuários Administrativos.
 * Preserva integralmente o comportamento atual do SQLite.
 */
export function createSqliteCatalogAdminRepository(
  targetDb: DatabaseSync = db
): CatalogAdminRepository {
  function countOtherActiveAdmins(excludeUserId: string): number {
    const row = targetDb
      .prepare(
        "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != ?"
      )
      .get(excludeUserId) as { cnt: number } | undefined;
    return Number(row?.cnt || 0);
  }

  return {
    driver: 'sqlite',

    async listStartups(includeInactive: boolean): Promise<Startup[]> {
      const rows = (
        includeInactive
          ? targetDb.prepare('SELECT * FROM startups').all()
          : targetDb.prepare('SELECT * FROM startups WHERE active = 1').all()
      ) as Record<string, unknown>[];
      return rows.map(mapStartupRow);
    },

    async createStartup(payload: CreateStartupInput): Promise<Startup> {
      const newId = `st-${Date.now()}`;
      targetDb
        .prepare(`
          INSERT INTO startups (
            id, name, short_name, tagline, description, category,
            solution_presentation, booth_number, logo_text, available_points,
            active, is_configurable_guest, website
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          newId,
          payload.name,
          payload.shortName || payload.name,
          payload.tagline || '',
          payload.description || '',
          payload.category || 'Ecossistema',
          payload.solutionPresentation || '',
          payload.boothNumber || 'Pavilhão Inovação',
          payload.logoText || 'START',
          Number(payload.availablePoints || 500),
          payload.active === false ? 0 : 1,
          payload.isConfigurableGuest ? 1 : 0,
          payload.website || null
        );

      const created = targetDb
        .prepare('SELECT * FROM startups WHERE id = ?')
        .get(newId) as Record<string, unknown>;
      return mapStartupRow(created);
    },

    async updateStartup(id: string, u: UpdateStartupInput): Promise<RepoResult<Startup[]>> {
      const existingRow = targetDb
        .prepare('SELECT * FROM startups WHERE id = ?')
        .get(id) as Record<string, unknown> | undefined;
      if (!existingRow) {
        return { ok: false, httpStatus: 404, error: 'Startup não encontrada' };
      }

      const current = mapStartupRow(existingRow);
      targetDb
        .prepare(`
          UPDATE startups
          SET name = ?, short_name = ?, tagline = ?, description = ?,
              category = ?, solution_presentation = ?, booth_number = ?,
              logo_text = ?, available_points = ?, active = ?
          WHERE id = ?
        `)
        .run(
          u.name ?? current.name,
          u.shortName ?? current.shortName,
          u.tagline ?? current.tagline,
          u.description ?? current.description,
          u.category ?? current.category,
          u.solutionPresentation ?? current.solutionPresentation,
          u.boothNumber ?? current.boothNumber,
          u.logoText ?? current.logoText,
          Number(u.availablePoints ?? current.availablePoints),
          (u.active ?? current.active) ? 1 : 0,
          id
        );

      const rows = targetDb.prepare('SELECT * FROM startups').all() as Record<string, unknown>[];
      return { ok: true, httpStatus: 200, data: rows.map(mapStartupRow) };
    },

    async toggleStartupActive(id: string): Promise<RepoResult<Startup[]>> {
      targetDb
        .prepare('UPDATE startups SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END WHERE id = ?')
        .run(id);
      const rows = targetDb.prepare('SELECT * FROM startups').all() as Record<string, unknown>[];
      return { ok: true, httpStatus: 200, data: rows.map(mapStartupRow) };
    },

    async deleteStartup(id: string): Promise<RepoResult<Startup[]>> {
      targetDb.prepare('DELETE FROM startups WHERE id = ?').run(id);
      const rows = targetDb.prepare('SELECT * FROM startups').all() as Record<string, unknown>[];
      return { ok: true, httpStatus: 200, data: rows.map(mapStartupRow) };
    },

    async listAllMissions(): Promise<Mission[]> {
      const rows = targetDb
        .prepare(
          'SELECT * FROM missions ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC'
        )
        .all() as Record<string, unknown>[];
      return rows.map(mapMissionRow);
    },

    async listActiveMissions(): Promise<Mission[]> {
      const rows = targetDb
        .prepare(
          'SELECT * FROM missions WHERE active = 1 ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC'
        )
        .all() as Record<string, unknown>[];
      return rows.map(mapMissionRow);
    },

    async toggleMissionActive(id: string): Promise<RepoResult<Mission[]>> {
      targetDb.exec('BEGIN IMMEDIATE TRANSACTION;');
      try {
        const row = targetDb
          .prepare('SELECT id, active, sequence_order FROM missions WHERE id = ?')
          .get(id) as { id: string; active: number; sequence_order: number | null } | undefined;

        if (!row) {
          targetDb.exec('ROLLBACK;');
          return { ok: false, httpStatus: 404, error: 'Missão não encontrada' };
        }

        const isOfficial = row.sequence_order !== null && row.sequence_order !== undefined;
        const isStarted = hasOfficialCircuitStartedInDb(targetDb);

        if (isStarted && isOfficial) {
          targetDb.exec('ROLLBACK;');
          return {
            ok: false,
            httpStatus: 409,
            error:
              'O circuito oficial já foi iniciado por participantes. Não é permitido ativar ou desativar missões oficiais.',
            code: 'CIRCUIT_LOCKED',
          };
        }

        const newActive = row.active === 1 ? 0 : 1;
        const newSeqOrder = newActive === 0 && isOfficial ? null : row.sequence_order;

        targetDb
          .prepare('UPDATE missions SET active = ?, sequence_order = ? WHERE id = ?')
          .run(newActive, newSeqOrder, id);

        const hasOfficial = targetDb
          .prepare(
            'SELECT COUNT(*) as count FROM missions WHERE active = 1 AND sequence_order IS NOT NULL'
          )
          .get() as { count: number };
        if (hasOfficial.count > 0) {
          compactCircuitSequencesInDb(targetDb);
          recalculateCircuitMissionPointsInDb(targetDb);
        }

        targetDb.exec('COMMIT;');

        const rows = targetDb
          .prepare(
            'SELECT * FROM missions ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC'
          )
          .all() as Record<string, unknown>[];
        return { ok: true, httpStatus: 200, data: rows.map(mapMissionRow) };
      } catch (err) {
        try {
          targetDb.exec('ROLLBACK;');
        } catch {
          // transação já revertida
        }
        throw err;
      }
    },

    async getEventSettings(): Promise<EventSettings | null> {
      const row = targetDb
        .prepare('SELECT * FROM event_settings WHERE id = 1')
        .get() as Record<string, unknown> | undefined;
      return row ? mapEventSettingsRow(row) : null;
    },

    async updateEventSettings(
      u: UpdateEventSettingsInput,
      nowMs: number = Date.now()
    ): Promise<RepoResult<EventSettings>> {
      const row = targetDb
        .prepare('SELECT * FROM event_settings WHERE id = 1')
        .get() as Record<string, unknown> | undefined;
      if (!row) {
        return { ok: false, httpStatus: 404, error: 'Configurações do evento não encontradas.' };
      }

      const current = mapEventSettingsRow(row);
      const currentDefaultTimer = Number(row.default_mission_timer_minutes || 5);
      const defaultTimer =
        u.defaultMissionTimerMinutes !== undefined
          ? Math.max(
              MIN_MISSION_TIMER_MINUTES_CFG,
              Math.min(
                MAX_MISSION_TIMER_MINUTES_CFG,
                Math.trunc(Number(u.defaultMissionTimerMinutes))
              )
            )
          : currentDefaultTimer;

      if (
        defaultTimer !== currentDefaultTimer &&
        hasActiveInProgressTimerForDefaultMissionsInDb(targetDb, nowMs)
      ) {
        return {
          ok: false,
          httpStatus: 409,
          error:
            'Há participante(s) com cronômetro em andamento em missão oficial que utiliza o tempo padrão global. Aguarde a conclusão ou expiração antes de alterar o tempo padrão.',
          code: 'MISSION_TIMER_IN_PROGRESS',
        };
      }

      targetDb
        .prepare(`
          UPDATE event_settings
          SET event_name = ?, dates = ?, location = ?, city = ?,
              description = ?, active_period = ?, scoring_rules_json = ?,
              tie_breaker_criteria_json = ?, rewards_enabled = ?, rewards_description = ?,
              default_mission_timer_minutes = ?
          WHERE id = 1
        `)
        .run(
          u.eventName ?? current.eventName,
          u.dates ?? current.dates,
          u.location ?? current.location,
          u.city ?? current.city,
          u.description ?? current.description,
          u.activePeriod ?? current.activePeriod,
          JSON.stringify(u.scoringRules ?? current.scoringRules),
          JSON.stringify(u.tieBreakerCriteria ?? current.tieBreakerCriteria),
          (u.rewardsEnabled ?? current.rewardsEnabled) ? 1 : 0,
          u.rewardsDescription ?? current.rewardsDescription,
          defaultTimer
        );

      const updated = targetDb
        .prepare('SELECT * FROM event_settings WHERE id = 1')
        .get() as Record<string, unknown>;
      return { ok: true, httpStatus: 200, data: mapEventSettingsRow(updated) };
    },

    async listGovernancePlans(): Promise<GovernancePlan[]> {
      const rows = targetDb
        .prepare('SELECT * FROM governance_plans ORDER BY code ASC')
        .all() as Record<string, unknown>[];
      return rows.map(mapGovernancePlanRow);
    },

    async updateGovernancePlan(
      id: string,
      u: UpdateGovernancePlanInput
    ): Promise<RepoResult<GovernancePlan[]>> {
      const row = targetDb
        .prepare('SELECT * FROM governance_plans WHERE id = ?')
        .get(id) as Record<string, unknown> | undefined;
      if (!row) {
        return { ok: false, httpStatus: 404, error: 'Plano de governança não encontrado' };
      }

      const current = mapGovernancePlanRow(row);
      targetDb
        .prepare(`
          UPDATE governance_plans
          SET name = ?, objective = ?, description = ?, responsible = ?,
              indicators = ?, status = ?, related_documents_json = ?
          WHERE id = ?
        `)
        .run(
          u.name ?? current.name,
          u.objective ?? current.objective,
          u.description ?? current.description,
          u.responsible ?? current.responsible,
          u.indicators ?? current.indicators,
          u.status ?? current.status,
          JSON.stringify(u.relatedDocuments ?? current.relatedDocuments),
          id
        );

      const rows = targetDb
        .prepare('SELECT * FROM governance_plans ORDER BY code ASC')
        .all() as Record<string, unknown>[];
      return { ok: true, httpStatus: 200, data: rows.map(mapGovernancePlanRow) };
    },

    async listAdminUsers(roleFilter: UserRole | null): Promise<Participant[]> {
      const rows = roleFilter
        ? (targetDb
            .prepare('SELECT * FROM participants WHERE UPPER(role) = ? ORDER BY LOWER(name) ASC')
            .all(roleFilter) as Record<string, unknown>[])
        : (targetDb
            .prepare(
              `SELECT * FROM participants
               ORDER BY CASE UPPER(role) WHEN 'ADMIN' THEN 1 WHEN 'STARTUP' THEN 2 ELSE 3 END, LOWER(name) ASC`
            )
            .all() as Record<string, unknown>[]);

      return rows.map(mapParticipantRow);
    },

    async createAdminUser(body: CreateAdminUserInput): Promise<RepoResult<Participant>> {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const nickname =
        typeof body.nickname === 'string' && body.nickname.trim().length > 0
          ? body.nickname.trim()
          : name.split(/\s+/)[0] || 'Usuário';
      const role = normalizeAdminUserRoleValue(body.role);
      const status =
        typeof body.status === 'string' && ALLOWED_ADMIN_USER_STATUSES.has(body.status)
          ? body.status
          : 'Ativo';
      const password = typeof body.password === 'string' ? body.password : '';
      const phone = typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim() : null;
      let startupId =
        typeof body.startupId === 'string' && body.startupId.trim().length > 0
          ? body.startupId.trim()
          : null;

      if (name.length < 2) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Informe um nome válido (mínimo 2 caracteres).',
        };
      }
      if (!EMAIL_VALIDATION_REGEX.test(email)) {
        return { ok: false, httpStatus: 400, error: 'Informe um e-mail válido.' };
      }
      if (!role) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Perfil inválido. Use ADMIN, STARTUP ou PARTICIPANT.',
        };
      }
      if (password.length < MIN_ADMIN_USER_PASSWORD_LENGTH) {
        return {
          ok: false,
          httpStatus: 400,
          error: `A senha inicial deve conter no mínimo ${MIN_ADMIN_USER_PASSWORD_LENGTH} caracteres.`,
        };
      }

      if (role === 'STARTUP') {
        if (!startupId) {
          return {
            ok: false,
            httpStatus: 400,
            error: 'Selecione a startup vinculada para o perfil STARTUP.',
          };
        }
        const startupExists = targetDb
          .prepare('SELECT id FROM startups WHERE id = ? LIMIT 1')
          .get(startupId) as { id: string } | undefined;
        if (!startupExists) {
          return { ok: false, httpStatus: 400, error: 'Startup selecionada não encontrada.' };
        }
      } else {
        startupId = null;
      }

      const emailTaken = targetDb
        .prepare('SELECT id FROM participants WHERE LOWER(email) = ? LIMIT 1')
        .get(email) as { id: string } | undefined;
      if (emailTaken) {
        return {
          ok: false,
          httpStatus: 409,
          error: 'Já existe uma conta cadastrada com este e-mail.',
        };
      }

      const id = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const avatar = computeUserInitials(name);
      const passwordHash = hashPassword(password);
      const registeredAt = new Date().toISOString().slice(0, 10);

      targetDb
        .prepare(`
          INSERT INTO participants (
            id, name, nickname, email, phone, password_hash, role, startup_id, avatar,
            points, ranking_position, completed_missions_count, visited_startups_json,
            registered_at, status, show_nickname_in_public_ranking,
            allow_activity_notifications, share_startup_interests, is_current_session
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 999, 0, '[]', ?, ?, 1, 1, 0, 0)
        `)
        .run(
          id,
          name,
          nickname,
          email,
          phone,
          passwordHash,
          role,
          startupId,
          avatar,
          registeredAt,
          status
        );

      const created = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(id) as Record<string, unknown>;
      return { ok: true, httpStatus: 201, data: mapParticipantRow(created) };
    },

    async updateAdminUser(
      id: string,
      actorUserId: string | undefined,
      body: UpdateAdminUserInput
    ): Promise<RepoResult<Participant>> {
      const existing = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(id) as Record<string, unknown> | undefined;

      if (!existing) {
        return { ok: false, httpStatus: 404, error: 'Usuário não encontrado.' };
      }

      const currentRole = normalizeAdminUserRoleValue(existing.role) || 'PARTICIPANT';
      const nextRole =
        body.role !== undefined ? normalizeAdminUserRoleValue(body.role) : currentRole;
      if (!nextRole) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Perfil inválido. Use ADMIN, STARTUP ou PARTICIPANT.',
        };
      }

      const nextStatus =
        body.status !== undefined
          ? ALLOWED_ADMIN_USER_STATUSES.has(body.status)
            ? body.status
            : null
          : String(existing.status || 'Ativo');
      if (!nextStatus) {
        return { ok: false, httpStatus: 400, error: 'Status inválido.' };
      }

      const isSelf = actorUserId === id;
      if (isSelf && (nextRole !== 'ADMIN' || nextStatus !== 'Ativo')) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Você não pode remover seu próprio perfil de administrador nem desativar sua conta.',
        };
      }

      if (currentRole === 'ADMIN' && (nextRole !== 'ADMIN' || nextStatus !== 'Ativo')) {
        if (countOtherActiveAdmins(id) === 0) {
          return {
            ok: false,
            httpStatus: 400,
            error: 'Não é possível alterar ou desativar o único administrador ativo do sistema.',
          };
        }
      }

      const nextName =
        body.name !== undefined ? String(body.name).trim() : String(existing.name || '');
      const nextNickname =
        body.nickname !== undefined && String(body.nickname).trim().length > 0
          ? String(body.nickname).trim()
          : String(existing.nickname || nextName.split(/\s+/)[0] || 'Usuário');
      const nextEmail =
        body.email !== undefined
          ? String(body.email).trim().toLowerCase()
          : String(existing.email || '').toLowerCase();
      const nextPhone =
        body.phone !== undefined
          ? body.phone && String(body.phone).trim()
            ? String(body.phone).trim()
            : null
          : existing.phone
          ? String(existing.phone)
          : null;

      if (nextName.length < 2) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Informe um nome válido (mínimo 2 caracteres).',
        };
      }
      if (!EMAIL_VALIDATION_REGEX.test(nextEmail)) {
        return { ok: false, httpStatus: 400, error: 'Informe um e-mail válido.' };
      }

      const duplicateEmail = targetDb
        .prepare('SELECT id FROM participants WHERE LOWER(email) = ? AND id != ? LIMIT 1')
        .get(nextEmail, id) as { id: string } | undefined;
      if (duplicateEmail) {
        return {
          ok: false,
          httpStatus: 409,
          error: 'Já existe outro usuário cadastrado com este e-mail.',
        };
      }

      let nextStartupId =
        body.startupId !== undefined
          ? body.startupId && String(body.startupId).trim().length > 0
            ? String(body.startupId).trim()
            : null
          : existing.startup_id
          ? String(existing.startup_id)
          : null;

      if (nextRole === 'STARTUP') {
        if (!nextStartupId) {
          return {
            ok: false,
            httpStatus: 400,
            error: 'Selecione a startup vinculada para o perfil STARTUP.',
          };
        }
        const startupExists = targetDb
          .prepare('SELECT id FROM startups WHERE id = ? LIMIT 1')
          .get(nextStartupId) as { id: string } | undefined;
        if (!startupExists) {
          return { ok: false, httpStatus: 400, error: 'Startup selecionada não encontrada.' };
        }
      } else {
        nextStartupId = null;
      }

      let nextPasswordHash = String(existing.password_hash || '');
      let passwordChanged = false;
      if (typeof body.password === 'string' && body.password.length > 0) {
        if (body.password.length < MIN_ADMIN_USER_PASSWORD_LENGTH) {
          return {
            ok: false,
            httpStatus: 400,
            error: `A nova senha deve conter no mínimo ${MIN_ADMIN_USER_PASSWORD_LENGTH} caracteres.`,
          };
        }
        nextPasswordHash = hashPassword(body.password);
        passwordChanged = true;
      }

      const nextAvatar = computeUserInitials(nextName);
      targetDb
        .prepare(`
          UPDATE participants
          SET name = ?, nickname = ?, email = ?, phone = ?, role = ?,
              startup_id = ?, status = ?, avatar = ?, password_hash = ?
          WHERE id = ?
        `)
        .run(
          nextName,
          nextNickname,
          nextEmail,
          nextPhone,
          nextRole,
          nextStartupId,
          nextStatus,
          nextAvatar,
          nextPasswordHash,
          id
        );

      if (passwordChanged || nextRole !== currentRole || nextStatus !== 'Ativo') {
        targetDb.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(id);
      }

      const updated = targetDb
        .prepare('SELECT * FROM participants WHERE id = ? LIMIT 1')
        .get(id) as Record<string, unknown>;
      return { ok: true, httpStatus: 200, data: mapParticipantRow(updated) };
    },

    async deleteAdminUser(
      id: string,
      actorUserId: string | undefined
    ): Promise<RepoResult<{ deleted: true; id: string }>> {
      if (actorUserId === id) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Você não pode excluir a própria conta logada.',
        };
      }

      const existing = targetDb
        .prepare('SELECT id, role FROM participants WHERE id = ? LIMIT 1')
        .get(id) as { id: string; role: string } | undefined;
      if (!existing) {
        return { ok: false, httpStatus: 404, error: 'Usuário não encontrado.' };
      }

      if (String(existing.role).toUpperCase() === 'ADMIN' && countOtherActiveAdmins(id) === 0) {
        return {
          ok: false,
          httpStatus: 400,
          error: 'Não é possível excluir o único administrador ativo do sistema.',
        };
      }

      targetDb.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(id);
      targetDb.prepare('DELETE FROM participants WHERE id = ?').run(id);
      return { ok: true, httpStatus: 200, data: { deleted: true, id } };
    },
  };
}
