import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeSha256Hex, restoreConsistentBackup } from './restore';

const REAL_BACKUP_DIR = path.resolve(
  'server/backups/backup-dia-do-ex-pre-cleanup-20261204'
);
const REAL_MANIFEST_PATH = path.join(REAL_BACKUP_DIR, 'manifest.json');
const DIA_DO_EX_PATH = path.resolve('server/db/dia_do_ex.sqlite');
const DESAFIO_GLOBAL_PATH = path.resolve('server/db/desafio_global.sqlite');

function sha256(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

const manifestHashBefore = sha256(REAL_MANIFEST_PATH);
const diaBefore = sha256(DIA_DO_EX_PATH);
const histBefore = sha256(DESAFIO_GLOBAL_PATH);

function createSyntheticBackup(
  baseDir: string,
  opts: {
    dbHashTransform: (h: string) => string;
    evHashTransform: (h: string) => string;
  }
): string {
  const bDir = path.join(baseDir, 'backup');
  const evDir = path.join(bDir, 'evidences');
  fs.mkdirSync(evDir, { recursive: true });

  const dbPath = path.join(bDir, 'database.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE t_probe (id INTEGER PRIMARY KEY, val TEXT); INSERT INTO t_probe VALUES (1, \'ok\');');
  db.close();

  const evName = '11111111-2222-4333-8444-555555555555.jpg';
  const evPath = path.join(evDir, evName);
  fs.writeFileSync(evPath, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));

  const dbSha = sha256(dbPath);
  const evSha = sha256(evPath);

  const manifest = {
    formatVersion: 1,
    createdAt: new Date().toISOString(),
    database: {
      relativePath: 'database.sqlite',
      sizeBytes: fs.statSync(dbPath).size,
      sha256: opts.dbHashTransform(dbSha),
      integrityCheck: 'ok',
      foreignKeyViolations: 0,
    },
    evidences: [
      {
        validationId: 'val-1',
        storedName: evName,
        relativePath: `evidences/${evName}`,
        sizeBytes: fs.statSync(evPath).size,
        sha256: opts.evHashTransform(evSha),
      },
    ],
    counts: {
      participants: 0,
      missions: 0,
      pointsTransactions: 0,
      missionCompletions: 0,
      dailyRankingClosures: 0,
      evidenceFiles: 1,
    },
  };
  fs.writeFileSync(path.join(bDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return bDir;
}

const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'test-restore-p1-'));

try {
  // 0. Validação unitária de normalizeSha256Hex
  const sampleHex = 'a'.repeat(64);
  assert.equal(normalizeSha256Hex(sampleHex.toUpperCase(), 'probe'), sampleHex);
  assert.equal(normalizeSha256Hex(sampleHex, 'probe'), sampleHex);
  assert.throws(() => normalizeSha256Hex('abc123', 'probe'), /malformado/i);
  assert.throws(() => normalizeSha256Hex('z'.repeat(64), 'probe'), /malformado/i);
  assert.throws(() => normalizeSha256Hex('', 'probe'), /malformado/i);
  assert.throws(() => normalizeSha256Hex(null, 'probe'), /inválido/i);

  // 1. Manifesto com hash em letras MAIÚSCULAS (incluindo backup real do Dia do Ex) -> PASS
  {
    const targetDb = path.join(workRoot, 'real-restore', 'restored.sqlite');
    const targetEv = path.join(workRoot, 'real-restore', 'evidences');
    const res = restoreConsistentBackup({
      backupDir: REAL_BACKUP_DIR,
      targetDbPath: targetDb,
      targetEvidenceDir: targetEv,
      overwrite: false,
    });
    assert.equal(res.restoredEvidenceCount, 4);
    assert.equal(res.databaseSha256, sha256(targetDb));

    const verifyDb = new DatabaseSync(targetDb, { readOnly: true });
    try {
      const integ = verifyDb.prepare('PRAGMA integrity_check;').get() as { integrity_check: string };
      assert.equal(integ.integrity_check, 'ok');
      const fk = verifyDb.prepare('PRAGMA foreign_key_check;').all();
      assert.equal(fk.length, 0);
    } finally {
      verifyDb.close();
    }
    assert.equal(fs.readdirSync(targetEv).length, 4);
    console.log('PASS 1: Manifesto com SHA-256 em MAIÚSCULAS (backup real Dia do Ex) restaurado e validado em diretório temporário');
  }

  // 2. Manifesto com hash em letras minúsculas -> PASS
  {
    const dirLower = path.join(workRoot, 'case-lower');
    const bDir = createSyntheticBackup(dirLower, {
      dbHashTransform: (h) => h.toLowerCase(),
      evHashTransform: (h) => h.toLowerCase(),
    });
    const res = restoreConsistentBackup({
      backupDir: bDir,
      targetDbPath: path.join(dirLower, 'out', 'db.sqlite'),
      targetEvidenceDir: path.join(dirLower, 'out', 'ev'),
      overwrite: false,
    });
    assert.equal(res.restoredEvidenceCount, 1);
    console.log('PASS 2: Manifesto com SHA-256 em minúsculas restaurado com sucesso');
  }

  // 3. Hash incorreto (banco e evidência) -> rejeitado
  {
    const dirWrongDb = path.join(workRoot, 'case-wrong-db');
    const bDirDb = createSyntheticBackup(dirWrongDb, {
      dbHashTransform: () => '0'.repeat(64),
      evHashTransform: (h) => h.toLowerCase(),
    });
    assert.throws(
      () =>
        restoreConsistentBackup({
          backupDir: bDirDb,
          targetDbPath: path.join(dirWrongDb, 'out', 'db.sqlite'),
          targetEvidenceDir: path.join(dirWrongDb, 'out', 'ev'),
        }),
      /não confere com o manifesto/i
    );

    const dirWrongEv = path.join(workRoot, 'case-wrong-ev');
    const bDirEv = createSyntheticBackup(dirWrongEv, {
      dbHashTransform: (h) => h.toUpperCase(),
      evHashTransform: () => 'f'.repeat(64),
    });
    assert.throws(
      () =>
        restoreConsistentBackup({
          backupDir: bDirEv,
          targetDbPath: path.join(dirWrongEv, 'out', 'db.sqlite'),
          targetEvidenceDir: path.join(dirWrongEv, 'out', 'ev'),
        }),
      /SHA-256 divergente na evidência/i
    );
    console.log('PASS 3: Hashes SHA-256 incorretos (banco e evidência) rejeitados com segurança');
  }

  // 4. Hash malformado (curto ou não-hex) -> rejeitado
  {
    const dirMalformed = path.join(workRoot, 'case-malformed');
    const bDirMalformed = createSyntheticBackup(dirMalformed, {
      dbHashTransform: () => 'NOT_A_VALID_SHA256_HASH',
      evHashTransform: (h) => h,
    });
    assert.throws(
      () =>
        restoreConsistentBackup({
          backupDir: bDirMalformed,
          targetDbPath: path.join(dirMalformed, 'out', 'db.sqlite'),
          targetEvidenceDir: path.join(dirMalformed, 'out', 'ev'),
        }),
      /malformado/i
    );
    console.log('PASS 4: Hash SHA-256 malformado rejeitado com segurança');
  }

  // 5. Confirmação de preservação do backup e bancos originais
  assert.equal(sha256(REAL_MANIFEST_PATH), manifestHashBefore);
  assert.equal(sha256(DIA_DO_EX_PATH), diaBefore);
  assert.equal(sha256(DESAFIO_GLOBAL_PATH), histBefore);
  console.log('PASS 5: Backup original e bancos SQLite originais 100% preservados');
  console.log('ALL_RESTORE_HASH_TESTS_PASSED');
} finally {
  fs.rmSync(workRoot, { recursive: true, force: true });
}
