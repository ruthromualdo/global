import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  CURRENT_PRIVACY_NOTICE_VERSION,
  mapParticipantRow,
  validatePrivacyNoticeAcceptance,
} from '../db/database';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_PATH = path.resolve(__dirname, '../db/schema.sql');

function createIsolatedMemoryDb(): DatabaseSync {
  const memDb = new DatabaseSync(':memory:');
  memDb.exec(fs.readFileSync(SCHEMA_PATH, 'utf-8'));
  return memDb;
}

// 1. Cadastro sem aceite do Aviso de Privacidade -> rejeitado pelo backend com 400 PRIVACY_NOTICE_REQUIRED
{
  const resMissing = validatePrivacyNoticeAcceptance({});
  assert.equal(resMissing.ok, false);
  if (!resMissing.ok) {
    assert.equal(resMissing.httpStatus, 400);
    assert.equal(resMissing.code, 'PRIVACY_NOTICE_REQUIRED');
  }

  const resFalse = validatePrivacyNoticeAcceptance({ privacyNoticeAccepted: false });
  assert.equal(resFalse.ok, false);
  if (!resFalse.ok) {
    assert.equal(resFalse.httpStatus, 400);
    assert.equal(resFalse.code, 'PRIVACY_NOTICE_REQUIRED');
  }

  const resString = validatePrivacyNoticeAcceptance({ privacyNoticeAccepted: 'true' });
  assert.equal(resString.ok, false);
  console.log('PASS 1: Cadastro sem aceite booleano true rejeitado com 400 PRIVACY_NOTICE_REQUIRED');
}

// 2. Cadastro com aceite -> grava data/hora ISO do servidor e versão, mantendo imagem independente
{
  const memDb = createIsolatedMemoryDb();
  const beforeMs = Date.now();
  const check = validatePrivacyNoticeAcceptance({
    privacyNoticeAccepted: true,
    privacyNoticeVersion: CURRENT_PRIVACY_NOTICE_VERSION,
  });
  const afterMs = Date.now();

  assert.equal(check.ok, true);
  if (check.ok) {
    assert.equal(check.version, CURRENT_PRIVACY_NOTICE_VERSION);
    const parsedTs = Date.parse(check.acceptedAt);
    assert.ok(parsedTs >= beforeMs - 1000 && parsedTs <= afterMs + 1000);

    memDb
      .prepare(`
        INSERT INTO participants (
          id, name, nickname, email, phone, password_hash, role, avatar, points, ranking_position,
          completed_missions_count, visited_startups_json,
          registered_at, status, show_nickname_in_public_ranking,
          allow_activity_notifications, share_startup_interests, is_current_session,
          privacy_notice_accepted, privacy_notice_accepted_at, privacy_notice_version
        ) VALUES ('part-new-1', 'Maria Clara', 'Maria', 'maria.clara@evento.test', '61999990003', 'hash', 'PARTICIPANT', 'MC', 0, 1, 0, '[]', '30/11/2026 14:55', 'Ativo', 1, 1, 0, 1, 1, ?, ?)
      `)
      .run(check.acceptedAt, check.version);

    const row = memDb
      .prepare('SELECT * FROM participants WHERE id = ?')
      .get('part-new-1') as Record<string, unknown>;
    const mapped = mapParticipantRow(row);

    assert.equal(mapped.privacyNoticeAccepted, true);
    assert.equal(mapped.privacyNoticeAcceptedAt, check.acceptedAt);
    assert.equal(mapped.privacyNoticeVersion, CURRENT_PRIVACY_NOTICE_VERSION);

    // Autorização de divulgação pública de imagem permanece independente e false por padrão
    assert.equal(mapped.imagePublicityConsent, false);
    assert.equal(mapped.imagePublicityConsentUpdatedAt, null);
    assert.equal(mapped.imagePublicityConsentVersion, null);
  }
  memDb.close();
  console.log('PASS 2: Cadastro com aceite grava data/hora/versão e mantém divulgação de imagem independente');
}

// 3. Participantes antigos e migração idempotente (preserva dados históricos e consentimento de imagem)
{
  const memDb = new DatabaseSync(':memory:');
  memDb.exec(`
    CREATE TABLE participants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      nickname TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      password_hash TEXT DEFAULT '',
      role TEXT NOT NULL DEFAULT 'PARTICIPANT',
      startup_id TEXT,
      avatar TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      ranking_position INTEGER NOT NULL DEFAULT 1,
      completed_missions_count INTEGER NOT NULL DEFAULT 0,
      visited_startups_json TEXT NOT NULL DEFAULT '[]',
      registered_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Ativo',
      show_nickname_in_public_ranking INTEGER NOT NULL DEFAULT 1,
      allow_activity_notifications INTEGER NOT NULL DEFAULT 1,
      share_startup_interests INTEGER NOT NULL DEFAULT 0,
      is_current_session INTEGER NOT NULL DEFAULT 0,
      image_publicity_consent INTEGER NOT NULL DEFAULT 0,
      image_publicity_consent_updated_at TEXT,
      image_publicity_consent_version TEXT,
      disqualified_at TEXT,
      disqualified_by TEXT,
      disqualification_reason TEXT
    );
  `);

  memDb
    .prepare(`
      INSERT INTO participants (
        id, name, nickname, email, phone, password_hash, role, avatar, points,
        ranking_position, completed_missions_count, visited_startups_json,
        registered_at, status, show_nickname_in_public_ranking,
        allow_activity_notifications, share_startup_interests, is_current_session,
        image_publicity_consent, image_publicity_consent_updated_at, image_publicity_consent_version
      ) VALUES (
        'part-legacy-1', 'Participante Antigo', 'Antigo', 'antigo@evento.test', '61988887777',
        'hash-legacy', 'PARTICIPANT', 'PA', 450, 1, 3, '["st-ex-devedor-2026"]',
        '25/11/2026 10:00', 'Ativo', 1, 1, 0, 0,
        1, '2026-11-25T13:00:00.000Z', 'v2-2026-11'
      )
    `)
    .run();

  const ensureCol = (col: string, def: string) => {
    const cols = memDb.prepare('PRAGMA table_info(participants)').all() as { name: string }[];
    if (!cols.some((c) => c.name === col)) {
      memDb.exec(`ALTER TABLE participants ADD COLUMN ${col} ${def};`);
    }
  };

  // Executa migração duas vezes para comprovar idempotência
  for (let pass = 0; pass < 2; pass++) {
    ensureCol('privacy_notice_accepted', 'INTEGER NOT NULL DEFAULT 0');
    ensureCol('privacy_notice_accepted_at', 'TEXT');
    ensureCol('privacy_notice_version', 'TEXT');
  }

  const legacyRow = memDb
    .prepare('SELECT * FROM participants WHERE id = ?')
    .get('part-legacy-1') as Record<string, unknown>;
  const mapped = mapParticipantRow(legacyRow);

  assert.equal(mapped.points, 450);
  assert.equal(mapped.imagePublicityConsent, true);
  assert.equal(mapped.imagePublicityConsentUpdatedAt, '2026-11-25T13:00:00.000Z');
  assert.equal(mapped.imagePublicityConsentVersion, 'v2-2026-11');
  assert.equal(mapped.privacyNoticeAccepted, false);
  assert.equal(mapped.privacyNoticeAcceptedAt, null);
  assert.equal(mapped.privacyNoticeVersion, null);
  memDb.close();
  console.log('PASS 3: Migração idempotente e participantes antigos 100% preservados');
}

// 4. Versão padrão aplicada automaticamente quando o cliente não envia privacyNoticeVersion
{
  const check = validatePrivacyNoticeAcceptance({ privacyNoticeAccepted: true });
  assert.equal(check.ok, true);
  if (check.ok) {
    assert.equal(check.version, CURRENT_PRIVACY_NOTICE_VERSION);
  }
  console.log('PASS 4: Fallback para CURRENT_PRIVACY_NOTICE_VERSION garantido no backend');
}

// 5. Versão arbitrária enviada pelo cliente ('versao-falsa-cliente') é ignorada e o banco grava exclusivamente a versão oficial do servidor
{
  const memDb = createIsolatedMemoryDb();
  const check = validatePrivacyNoticeAcceptance({
    privacyNoticeAccepted: true,
    privacyNoticeVersion: 'versao-falsa-cliente',
  });
  assert.equal(check.ok, true);
  if (check.ok) {
    assert.equal(check.version, CURRENT_PRIVACY_NOTICE_VERSION);
    assert.notEqual(check.version, 'versao-falsa-cliente');

    memDb
      .prepare(`
        INSERT INTO participants (
          id, name, nickname, email, phone, password_hash, role, avatar, points, ranking_position,
          completed_missions_count, visited_startups_json,
          registered_at, status, show_nickname_in_public_ranking,
          allow_activity_notifications, share_startup_interests, is_current_session,
          privacy_notice_accepted, privacy_notice_accepted_at, privacy_notice_version
        ) VALUES ('part-spoof-1', 'Teste Spoof', 'Teste', 'spoof@evento.test', '61999990005', 'hash', 'PARTICIPANT', 'TS', 0, 1, 0, '[]', '30/11/2026 15:15', 'Ativo', 1, 1, 0, 1, 1, ?, ?)
      `)
      .run(check.acceptedAt, check.version);

    const row = memDb
      .prepare('SELECT * FROM participants WHERE id = ?')
      .get('part-spoof-1') as Record<string, unknown>;
    const mapped = mapParticipantRow(row);
    assert.equal(mapped.privacyNoticeVersion, CURRENT_PRIVACY_NOTICE_VERSION);
  }
  memDb.close();
  console.log('PASS 5: Versão forjada pelo cliente ignorada; banco registra exclusivamente CURRENT_PRIVACY_NOTICE_VERSION');
}

console.log('ALL_PRIVACY_NOTICE_TESTS_PASSED');
