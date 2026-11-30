import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { provisionInitialAdminInDb } from '../db/database';
import { hashPassword, verifyPassword } from '../security/auth';
import { createInMemoryRateLimiter, resolveClientIp } from '../security/rateLimiter';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_PATH = path.resolve(__dirname, '../db/schema.sql');

function createIsolatedMemoryDb(): DatabaseSync {
  const memDb = new DatabaseSync(':memory:');
  memDb.exec(fs.readFileSync(SCHEMA_PATH, 'utf-8'));
  return memDb;
}

async function runBootstrapTests(): Promise<void> {
  // 1. Produção sem variáveis configuradas: NÃO cria nenhuma conta admin fixa
  {
    const memDb = createIsolatedMemoryDb();
    const res = provisionInitialAdminInDb(memDb, { NODE_ENV: 'production' });
    assert.equal(res, 'skipped_unconfigured');
    const admins = memDb
      .prepare("SELECT id, email FROM participants WHERE role = 'ADMIN'")
      .all();
    assert.equal(admins.length, 0, 'Não deve criar admin com senha fixa em produção');
    memDb.close();
    console.log('PASS 1: Sem credencial fixa em produção (0 admins criados sem configuração explícita)');
  }

  // 2. Senha fraca (< 8 caracteres) é rejeitada
  {
    const memDb = createIsolatedMemoryDb();
    const res = provisionInitialAdminInDb(memDb, {
      NODE_ENV: 'production',
      ADMIN_INITIAL_EMAIL: 'admin@evento.test',
      ADMIN_INITIAL_PASSWORD: '123',
    });
    assert.equal(res, 'skipped_weak_password');
    const admins = memDb.prepare("SELECT id FROM participants WHERE role = 'ADMIN'").all();
    assert.equal(admins.length, 0);
    memDb.close();
    console.log('PASS 2: Senha administrativa menor que 8 caracteres é rejeitada');
  }

  // 3. Bootstrap inicial explícito cria conta ADMIN e reinicialização NÃO sobrescreve senha alterada
  {
    const memDb = createIsolatedMemoryDb();
    const initialEnv: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      ADMIN_INITIAL_EMAIL: 'admin@evento.test',
      ADMIN_INITIAL_PASSWORD: 'SenhaInicialSegura!2026',
      ADMIN_INITIAL_NAME: 'Coordenação Geral',
    };

    const firstBoot = provisionInitialAdminInDb(memDb, initialEnv);
    assert.equal(firstBoot, 'created');

    const created = memDb
      .prepare('SELECT id, role, password_hash FROM participants WHERE LOWER(email) = ?')
      .get('admin@evento.test') as { id: string; role: string; password_hash: string };
    assert.equal(created.role, 'ADMIN');
    assert.equal(verifyPassword('SenhaInicialSegura!2026', created.password_hash), true);

    // Simula alteração de senha posterior pelo administrador
    const rotatedHash = hashPassword('NovaSenhaRotacionada#2026');
    memDb
      .prepare('UPDATE participants SET password_hash = ? WHERE id = ?')
      .run(rotatedHash, created.id);

    // Simula reinicialização com as variáveis ainda presentes no ambiente
    const restartBoot = provisionInitialAdminInDb(memDb, initialEnv);
    assert.equal(restartBoot, 'skipped_existing');

    const afterRestart = memDb
      .prepare('SELECT id, role, password_hash FROM participants WHERE id = ?')
      .get(created.id) as { id: string; role: string; password_hash: string };
    assert.equal(afterRestart.password_hash, rotatedHash, 'Senha não pode ser sobrescrita no restart');
    assert.equal(verifyPassword('NovaSenhaRotacionada#2026', afterRestart.password_hash), true);
    assert.equal(verifyPassword('SenhaInicialSegura!2026', afterRestart.password_hash), false);

    memDb.close();
    console.log('PASS 3: Bootstrap cria admin inicial e reinicialização preserva senha alterada');
  }
}

async function sendRequest(
  port: number,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: '/limited', method: 'GET', headers },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, body: JSON.parse(raw) });
          } catch {
            resolve({ status: res.statusCode || 0, body: raw });
          }
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function runRateLimiterTests(): Promise<void> {
  const prevTrustProxy = process.env.TRUST_PROXY;

  try {
    // 4. TRUST_PROXY=true com app.set('trust proxy', 1):
    //    - Participantes distintos atrás do mesmo proxy têm limites independentes
    //    - Cliente tentando forjar primeiro IP em X-Forwarded-For NÃO burla o limite
    process.env.TRUST_PROXY = 'true';
    const appWithProxy = express();
    appWithProxy.set('trust proxy', 1);
    const limiterProxy = createInMemoryRateLimiter({
      routeKey: 'test_proxy',
      windowMs: 60_000,
      maxRequests: 2,
    });
    appWithProxy.get('/limited', limiterProxy, (req, res) => {
      res.json({ ip: resolveClientIp(req) });
    });

    const server1 = await new Promise<http.Server>((resolve) => {
      const s = appWithProxy.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port1 = (server1.address() as { port: number }).port;

    try {
      // Participante A (203.0.113.10) faz 2 requisições -> permitidas
      const a1 = await sendRequest(port1, { 'X-Forwarded-For': '203.0.113.10' });
      const a2 = await sendRequest(port1, { 'X-Forwarded-For': '203.0.113.10' });
      assert.equal(a1.status, 200);
      assert.equal(a1.body.ip, '203.0.113.10');
      assert.equal(a2.status, 200);

      // Participante B (203.0.113.20) atrás do mesmo proxy -> NÃO bloqueado pelo limite de A
      const b1 = await sendRequest(port1, { 'X-Forwarded-For': '203.0.113.20' });
      assert.equal(b1.status, 200);
      assert.equal(b1.body.ip, '203.0.113.20');

      // Participante A tenta forjar X-Forwarded-For diferente à esquerda (proxy anexa 203.0.113.10 à direita)
      const spoofed = await sendRequest(port1, {
        'X-Forwarded-For': '10.99.99.1, 203.0.113.10',
      });
      assert.equal(spoofed.status, 429, 'Spoofing de X-Forwarded-For não deve burlar rate limiter');
      console.log('PASS 4: TRUST_PROXY=true isola participantes distintos e bloqueia spoofing de X-Forwarded-For');
    } finally {
      await new Promise<void>((resolve) => server1.close(() => resolve()));
    }

    // 5. TRUST_PROXY=false: ignora X-Forwarded-For completamente e usa req.socket.remoteAddress
    process.env.TRUST_PROXY = 'false';
    const appNoProxy = express();
    const limiterNoProxy = createInMemoryRateLimiter({
      routeKey: 'test_no_proxy',
      windowMs: 60_000,
      maxRequests: 2,
    });
    appNoProxy.get('/limited', limiterNoProxy, (req, res) => {
      res.json({ ip: resolveClientIp(req) });
    });

    const server2 = await new Promise<http.Server>((resolve) => {
      const s = appNoProxy.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port2 = (server2.address() as { port: number }).port;

    try {
      const r1 = await sendRequest(port2, { 'X-Forwarded-For': '198.51.100.1' });
      const r2 = await sendRequest(port2, { 'X-Forwarded-For': '198.51.100.2' });
      const r3 = await sendRequest(port2, { 'X-Forwarded-For': '198.51.100.3' });
      assert.equal(r1.status, 200);
      assert.notEqual(r1.body.ip, '198.51.100.1');
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429, 'Sem TRUST_PROXY, X-Forwarded-For deve ser ignorado');
      console.log('PASS 5: TRUST_PROXY=false ignora X-Forwarded-For e usa socket.remoteAddress');
    } finally {
      await new Promise<void>((resolve) => server2.close(() => resolve()));
    }
  } finally {
    if (prevTrustProxy === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = prevTrustProxy;
    }
  }
}

await runBootstrapTests();
await runRateLimiterTests();
console.log('ALL_SECURITY_PREDEPLOY_TESTS_PASSED');
