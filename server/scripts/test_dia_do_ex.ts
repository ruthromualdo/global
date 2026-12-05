import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { distributeWeightedCircuitPoints } from '../db/circuitScoring';
import { isMissionBeforeAvailableFrom, mapMissionRow } from '../db/database';
import { validateAndDetectEvidenceFile } from '../db/evidenceStorage';
import { seedOfficialCatalog2026InDb } from './seedOfficialCatalog2026';
import {
  DIA_DO_EX_DEFAULT_CHECKIN_AVAILABLE_FROM,
  DIA_DO_EX_STARTUP_ID,
  seedDiaDoExInDb,
} from './seedDiaDoEx';
import { groupValidationsByParticipant } from '../../src/pages/admin/AdminValidationPage';
import { canRenderInlineEvidenceControls } from '../../src/pages/MissionsCenterPage';
import { createSqliteMissionEngineRepository } from '../repositories/missionEngine/missionEngineRepository.sqlite';
import {
  isEffectiveMissionTimerEnabled,
  resolveEventTimersEnabled,
} from '../domain/eventTimerConfig';
import {
  evaluateCircuitCompletion,
  resolveCompletionCelebration,
} from '../../src/utils/completionStatus';
import type { Mission, MissionCompletion, Startup } from '../../src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_PATH = path.resolve(__dirname, '../db/schema.sql');
const SAMPLE_JPEG_PATH = path.resolve(__dirname, '../../public/images/startups/sign.jpeg');
const HISTORICAL_DB_PATH = path.resolve(__dirname, '../db/desafio_global.sqlite');

const historicalHashBefore = fs.existsSync(HISTORICAL_DB_PATH)
  ? crypto.createHash('sha256').update(fs.readFileSync(HISTORICAL_DB_PATH)).digest('hex')
  : null;

function createCatalogMemoryDb(): DatabaseSync {
  const memDb = new DatabaseSync(':memory:');
  memDb.exec(fs.readFileSync(SCHEMA_PATH, 'utf-8'));
  seedOfficialCatalog2026InDb(memDb);
  return memDb;
}

// 1. Teste da distribuição Proposta B sem bônus de velocidade (200/250/300/250 = 1.000)
//    preservando o modo padrão com bônus de velocidade para eventos futuros
{
  const diaDoExDist = distributeWeightedCircuitPoints([20, 25, 30, 25], {
    enableSpeedBonus: false,
  });
  assert.deepEqual(
    diaDoExDist.map((d) => d.totalPotentialPoints),
    [200, 250, 300, 250]
  );
  assert.deepEqual(
    diaDoExDist.map((d) => d.maxSpeedBonus),
    [0, 0, 0, 0]
  );
  assert.equal(
    diaDoExDist.reduce((acc, d) => acc + d.totalPotentialPoints, 0),
    1000
  );

  // Reutilização futura: modo padrão mantém bônus de velocidade (200 pts)
  const futureDist = distributeWeightedCircuitPoints([25, 25, 25, 25]);
  assert.equal(
    futureDist.reduce((acc, d) => acc + d.maxSpeedBonus, 0),
    200
  );
  assert.equal(
    futureDist.reduce((acc, d) => acc + d.totalPotentialPoints, 0),
    1000
  );
  console.log('PASS 1: Proposta B sem bônus (200/250/300/250 = 1.000) + modo padrão preservado');
}

// 2..10. Seed idempotente do Dia do Ex sobre banco com 14 missões antigas (sem atividade)
{
  const memDb = createCatalogMemoryDb();
  // Comportamento padrão de eventos antigos: missões legadas vêm com timer_enabled = 1 por padrão
  const legacyTimedRows = memDb
    .prepare('SELECT * FROM missions WHERE active = 1')
    .all() as Record<string, unknown>[];
  assert.ok(legacyTimedRows.length > 0);
  assert.ok(legacyTimedRows.every((r) => mapMissionRow(r).timerEnabled === true));

  // Seed Dia do Ex com data padrão oficial: 05/12/2026 às 09h30 (horário de Brasília)
  const res = seedDiaDoExInDb(memDb);
  assert.equal(res.applied, true);
  assert.equal(res.missionsConfigured, 4);
  assert.equal(res.totalPoints, 1000);

  // Idempotência: executar uma segunda vez não duplica nem altera totais
  const resAgain = seedDiaDoExInDb(memDb);
  assert.equal(resAgain.applied, true);
  assert.equal(resAgain.missionsConfigured, 4);

  // Ordem correta das 4 missões ativas e cronômetro desativado (timer_enabled = 0)
  const activeMissions = memDb
    .prepare('SELECT * FROM missions WHERE active = 1 ORDER BY sequence_order ASC')
    .all() as Record<string, unknown>[];
  assert.equal(activeMissions.length, 4);
  assert.deepEqual(
    activeMissions.map((m) => m.title),
    [
      'Eu vou ao Dia do Ex!',
      'Quanto custa a minha vida?',
      'Conheça o Tutu!',
      'Check-in: cheguei!',
    ]
  );
  assert.deepEqual(
    activeMissions.map((m) => m.evidence_type),
    ['print', 'text', 'print', 'photo']
  );
  assert.deepEqual(
    activeMissions.map((m) => Number(m.required_evidence_count)),
    [1, 1, 1, 1]
  );
  assert.ok(activeMissions.every((m) => m.startup_id === DIA_DO_EX_STARTUP_ID));
  assert.ok(activeMissions.every((m) => Number(m.max_speed_bonus) === 0));
  assert.ok(activeMissions.every((m) => Number(m.timer_enabled) === 0));
  assert.ok(activeMissions.every((m) => mapMissionRow(m).timerEnabled === false));
  console.log(
    'PASS 2: Ordem, títulos, tipos de evidência (print/text/print/photo), timer_enabled=0 e vínculo Ex Devedor OK'
  );

  // Preservação das 14 missões antigas (com timer_enabled=1 preservado) e startups inativas (sem apagar nada!)
  const inactiveMissions = memDb
    .prepare('SELECT COUNT(*) as total FROM missions WHERE active = 0')
    .get() as { total: number };
  assert.equal(inactiveMissions.total, 14, 'As 14 missões antigas devem permanecer preservadas e inativas');
  const inactiveTimed = memDb
    .prepare('SELECT COUNT(*) as total FROM missions WHERE active = 0 AND timer_enabled = 1')
    .get() as { total: number };
  assert.equal(inactiveTimed.total, 14, 'Missões antigas preservam timer_enabled = 1 por padrão');
  const startups = memDb
    .prepare('SELECT id, active FROM startups')
    .all() as Array<{ id: string; active: number }>;
  assert.equal(startups.length, 3, 'As 3 startups antigas devem permanecer preservadas');
  assert.equal(startups.find((s) => s.id === DIA_DO_EX_STARTUP_ID)?.active, 1);
  assert.equal(startups.filter((s) => s.active === 0).length, 2);
  console.log('PASS 3: 14 missões e startups antigas preservadas como inativas com timer_enabled=1 (zero exclusões)');

  // Validação de imagem real para Missões 1, 3 (print) e 4 (photo)
  const jpegBuf = fs.readFileSync(SAMPLE_JPEG_PATH);
  const ev1 = validateAndDetectEvidenceFile({
    buffer: jpegBuf,
    originalName: 'story-dia-do-ex.jpg',
    declaredMimeType: 'image/jpeg',
    requirementType: 'print',
  });
  const ev3 = validateAndDetectEvidenceFile({
    buffer: jpegBuf,
    originalName: 'cadastro-tutu.jpg',
    declaredMimeType: 'image/jpeg',
    requirementType: 'print',
  });
  const ev4 = validateAndDetectEvidenceFile({
    buffer: jpegBuf,
    originalName: 'checkin-workshop.jpg',
    declaredMimeType: 'image/jpeg',
    requirementType: 'photo',
  });
  assert.equal(ev1.ok, true);
  assert.equal(ev3.ok, true);
  assert.equal(ev4.ok, true);
  console.log('PASS 4: Evidências em imagem (Missão 1, Missão 3 única imagem, Missão 4 check-in foto) validadas');

  // Bloqueio por data/horário da Missão 4 em 05/12/2026 às 09h29 vs. liberação às 09h30 (Brasília, UTC-3)
  const m4Row = activeMissions[3];
  assert.equal(m4Row.available_from, DIA_DO_EX_DEFAULT_CHECKIN_AVAILABLE_FROM);
  assert.equal(m4Row.available_from, '2026-12-05T09:30:00-03:00');

  const at0929Brt = Date.parse('2026-12-05T09:29:00-03:00');
  const at092959Brt = Date.parse('2026-12-05T09:29:59-03:00');
  const at0930Brt = Date.parse('2026-12-05T09:30:00-03:00');
  // Conferência explícita em UTC equivalente (09h30 BRT = 12h30 UTC)
  const at122959Utc = Date.parse('2026-12-05T12:29:59Z');
  const at123000Utc = Date.parse('2026-12-05T12:30:00Z');

  assert.equal(isMissionBeforeAvailableFrom(m4Row.available_from, at0929Brt).blocked, true);
  assert.equal(isMissionBeforeAvailableFrom(m4Row.available_from, at092959Brt).blocked, true);
  assert.equal(isMissionBeforeAvailableFrom(m4Row.available_from, at122959Utc).blocked, true);
  assert.equal(isMissionBeforeAvailableFrom(m4Row.available_from, at0930Brt).blocked, false);
  assert.equal(isMissionBeforeAvailableFrom(m4Row.available_from, at123000Utc).blocked, false);
  assert.equal(isMissionBeforeAvailableFrom(activeMissions[0].available_from, at0929Brt).blocked, false);
  console.log('PASS 5: Missão 4 bloqueada em 05/12/2026 09h29 BRT e liberada em 05/12/2026 09h30 BRT (fuso Brasília OK)');

  // Envio sem iniciar cronômetro (started_at_ms = NULL) em missão com timer_enabled = 0 + proteção hasOfficialCircuitStartedInDb
  memDb.prepare(`
    INSERT INTO participants (
      id, name, nickname, email, password_hash, role, avatar, points,
      ranking_position, completed_missions_count, visited_startups_json,
      registered_at, status, show_nickname_in_public_ranking,
      allow_activity_notifications, share_startup_interests, is_current_session
    ) VALUES ('p-test', 'Participante Teste', 'Teste', 'p@test.local', 'hash', 'PARTICIPANT', 'PT', 0, 1, 0, '[]', '30/11/2026', 'Ativo', 1, 1, 0, 0)
  `).run();
  // Simula conclusão de missão sem timer (started_at_ms = NULL, speed_bonus_awarded = 0)
  memDb.prepare(`
    INSERT INTO participant_missions (
      id, participant_id, mission_id, sequence_order, status,
      started_at_ms, speed_bonus_awarded, completion_points_awarded, unlock_points_awarded, total_points_awarded
    ) VALUES ('pm-1', 'p-test', 'ms-diadoex-01', 1, 'Concluída', NULL, 0, 184, 16, 200)
  `).run();

  const pm1 = memDb
    .prepare('SELECT started_at_ms, speed_bonus_awarded, total_points_awarded FROM participant_missions WHERE id = ?')
    .get('pm-1') as { started_at_ms: number | null; speed_bonus_awarded: number; total_points_awarded: number };
  assert.equal(pm1.started_at_ms, null);
  assert.equal(pm1.speed_bonus_awarded, 0);
  assert.equal(pm1.total_points_awarded, 200);

  const blockedRes = seedDiaDoExInDb(memDb);
  assert.equal(blockedRes.applied, false);
  assert.equal(blockedRes.reason, 'CIRCUIT_ALREADY_STARTED');
  memDb.close();
  console.log('PASS 6: Conclusão sem timer (started_at_ms=NULL, bônus=0) + proteção hasOfficialCircuitStartedInDb OK');
}

// 11. Compatibilidade com Painel Admin (agrupamento por participante com texto da Missão 2 + prints 1 e 3)
{
  const validations: MissionCompletion[] = [
    {
      id: 'val-1',
      participantId: 'p1',
      participantName: 'Carla Dias',
      missionId: 'ms-diadoex-01',
      missionTitle: 'Eu vou ao Dia do Ex!',
      startupId: DIA_DO_EX_STARTUP_ID,
      startupName: 'Ex Devedor',
      status: 'Pendente',
      submittedAt: '30/11/2026 10:00',
      evidenceType: 'print',
    },
    {
      id: 'val-2',
      participantId: 'p1',
      participantName: 'Carla Dias',
      missionId: 'ms-diadoex-02',
      missionTitle: 'Quanto custa a minha vida?',
      startupId: DIA_DO_EX_STARTUP_ID,
      startupName: 'Ex Devedor',
      status: 'Pendente',
      submittedAt: '30/11/2026 10:05',
      evidenceType: 'text',
      evidenceDescription: 'Minha estimativa mensal de custos é R$ 3.500.',
    },
  ];
  const grouped = groupValidationsByParticipant(validations);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].participantName, 'Carla Dias');
  assert.equal(grouped[0].pendingCount, 2);
  console.log('PASS 7: Validação administrativa agrupada por participante compatível com texto e prints');
}

// 12. Compatibilidade com conclusão geral das 4 missões do Dia do Ex
{
  const st: Startup[] = [
    {
      id: DIA_DO_EX_STARTUP_ID,
      name: 'Ex Devedor',
      shortName: 'Ex Devedor',
      tagline: '',
      description: '',
      category: '',
      solutionPresentation: '',
      boothNumber: '',
      logoText: 'EXDEV',
      availablePoints: 1000,
      active: true,
    },
  ];
  const ms: Mission[] = [1, 2, 3, 4].map((seq) => ({
    id: `ms-diadoex-0${seq}`,
    title: `Missão ${seq}`,
    description: '',
    startupId: DIA_DO_EX_STARTUP_ID,
    startupName: 'Ex Devedor',
    category: 'Experimentação',
    points: 200,
    estimatedTime: '5 min',
    status: seq < 4 ? 'Concluída' : 'Bloqueada',
    period: 'Dia do Ex',
    completionCriteria: '',
    active: true,
    sequenceOrder: seq,
    trackId: 'dia_do_ex',
  }));

  // 3 de 4 concluídas (Missão 4 ainda bloqueada) -> NÃO dispara conclusão geral
  const eval3 = evaluateCircuitCompletion(ms, st);
  assert.equal(eval3.isCircuitCompleted, false);
  assert.equal(
    resolveCompletionCelebration(eval3, { circuitSeen: false, seenStartupIds: [] }).celebration.kind,
    'none'
  );

  // 4 de 4 concluídas -> dispara conclusão geral do circuito
  ms[3].status = 'Concluída';
  const eval4 = evaluateCircuitCompletion(ms, st);
  assert.equal(eval4.isCircuitCompleted, true);
  assert.equal(
    resolveCompletionCelebration(eval4, { circuitSeen: false, seenStartupIds: [] }).celebration.kind,
    'circuit'
  );
  console.log('PASS 8: Conclusão geral só dispara ao concluir as 4 missões do Dia do Ex');
}

// 13. Verificação do fluxo sequencial guiado na UI + persistência sem cronômetro no backend
{
  const at0929Brt = Date.parse('2026-12-05T09:29:00-03:00');
  const at0930Brt = Date.parse('2026-12-05T09:30:00-03:00');

  // Estado 1 (Abertura): missão 'Disponível' (mesmo sem cronômetro) -> controles de envio OCULTOS (mostra explicação + "Iniciar missão")
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Disponível', timerEnabled: false, availableFrom: null },
      false,
      at0929Brt
    ),
    false
  );

  // Estado 2/3 (Após clicar em "Iniciar missão"): status 'Em andamento' -> controles de envio VISÍVEIS
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Em andamento', timerEnabled: false, availableFrom: null },
      false,
      at0929Brt
    ),
    true
  );

  // Missão 4 agendada (05/12 09h30) -> OCULTA às 09h29 mesmo se 'Em andamento'; VISÍVEL às 09h30 somente em 'Em andamento'
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Em andamento', timerEnabled: false, availableFrom: '2026-12-05T09:30:00-03:00' },
      false,
      at0929Brt
    ),
    false
  );
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Disponível', timerEnabled: false, availableFrom: '2026-12-05T09:30:00-03:00' },
      false,
      at0930Brt
    ),
    false
  );
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Em andamento', timerEnabled: false, availableFrom: '2026-12-05T09:30:00-03:00' },
      false,
      at0930Brt
    ),
    true
  );

  // Evento futuro com cronômetro (timerEnabled: true) -> OCULTO em 'Disponível' e VISÍVEL somente em 'Em andamento'
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Disponível', timerEnabled: true, availableFrom: null },
      false,
      at0930Brt
    ),
    false
  );
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Em andamento', timerEnabled: true, availableFrom: null },
      false,
      at0930Brt
    ),
    true
  );

  // Participante desclassificado ou missão concluída/bloqueada -> sempre OCULTO
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Em andamento', timerEnabled: false, availableFrom: null },
      true,
      at0930Brt
    ),
    false
  );
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Concluída', timerEnabled: false, availableFrom: null },
      false,
      at0930Brt
    ),
    false
  );
  assert.equal(
    canRenderInlineEvidenceControls(
      { status: 'Bloqueada', timerEnabled: false, availableFrom: null },
      false,
      at0930Brt
    ),
    false
  );

  // Política de cronômetros por evento: desativado no evento atual, preservado para eventos futuros
  assert.equal(resolveEventTimersEnabled({ activeMissionTimerFlags: [0, 0, 0, 0], env: {} }), false);
  assert.equal(resolveEventTimersEnabled({ activeMissionTimerFlags: [1, 1], env: {} }), true);
  assert.equal(resolveEventTimersEnabled({ env: { EVENT_TIMERS_ENABLED: 'false' } }), false);
  assert.equal(resolveEventTimersEnabled({ env: { EVENT_TIMERS_ENABLED: 'true' } }), true);
  assert.equal(isEffectiveMissionTimerEnabled(true, false), false);
  assert.equal(isEffectiveMissionTimerEnabled(true, true), true);

  // Fluxo ponta a ponta no repositório SQLite sem cronômetro (abertura -> iniciar -> idempotência -> recarregar -> bloqueio da próxima)
  const flowDb = createCatalogMemoryDb();
  seedDiaDoExInDb(flowDb);
  flowDb.prepare(`
    INSERT INTO participants (
      id, name, nickname, email, password_hash, role, avatar, points,
      ranking_position, completed_missions_count, visited_startups_json,
      registered_at, status, show_nickname_in_public_ranking,
      allow_activity_notifications, share_startup_interests, is_current_session
    ) VALUES ('p-flow', 'Participante Fluxo', 'Fluxo', 'fluxo@test.local', 'hash', 'PARTICIPANT', 'PF', 0, 1, 0, '[]', '30/11/2026', 'Ativo', 1, 1, 0, 0)
  `).run();

  const engine = createSqliteMissionEngineRepository(flowDb);
  const beforeStart = await engine.getParticipantMissions('p-flow', at0929Brt);
  const m1Before = beforeStart.find((m) => m.id === 'ms-diadoex-01')!;
  const m2Before = beforeStart.find((m) => m.id === 'ms-diadoex-02')!;
  assert.equal(m1Before.status, 'Disponível', 'Abrir a tela NÃO pode iniciar automaticamente a missão');
  assert.equal(m1Before.startedAtMs, null);
  assert.equal(m1Before.durationSeconds, 0);
  assert.equal(m2Before.status, 'Bloqueada', 'Missão 2 deve permanecer bloqueada');

  // Tentar iniciar missão bloqueada -> 403 MISSION_LOCKED
  const startBlocked = await engine.startMissionForParticipant('p-flow', 'ms-diadoex-02', at0929Brt);
  assert.equal(startBlocked.ok, false);
  assert.equal(startBlocked.httpStatus, 403);

  // Clicar em "Iniciar missão" -> persiste 'Em andamento' sem iniciar timer
  const startRes1 = await engine.startMissionForParticipant('p-flow', 'ms-diadoex-01', at0929Brt);
  assert.equal(startRes1.ok, true);
  assert.equal(startRes1.data?.status, 'Em andamento');
  assert.equal(startRes1.data?.startedAtMs, null);
  assert.equal(startRes1.data?.durationSeconds, 0);
  assert.equal(startRes1.data?.potentialSpeedBonus, 0);

  // Clique repetido -> idempotente (200 OK, sem erro, sem timer, sem duplicar pontos)
  const startRes2 = await engine.startMissionForParticipant('p-flow', 'ms-diadoex-01', at0929Brt + 1000);
  assert.equal(startRes2.ok, true);
  assert.equal(startRes2.data?.status, 'Em andamento');
  assert.equal(startRes2.data?.startedAtMs, null);

  // Simula recarregamento da página -> preserva 'Em andamento' na Missão 1 e 'Bloqueada' na Missão 2
  const afterReload = await engine.getParticipantMissions('p-flow', at0929Brt + 5000);
  const m1Reload = afterReload.find((m) => m.id === 'ms-diadoex-01')!;
  const m2Reload = afterReload.find((m) => m.id === 'ms-diadoex-02')!;
  assert.equal(m1Reload.status, 'Em andamento');
  assert.equal(m1Reload.startedAtMs, null);
  assert.equal(m1Reload.durationSeconds, 0);
  assert.equal(m1Reload.potentialSpeedBonus, 0);
  assert.equal(m2Reload.status, 'Bloqueada');

  // Conclusão da Missão 1 -> libera Missão 2 em 'Disponível' (NÃO 'Em andamento') e bônus de velocidade = 0
  const comp1 = await engine.completeSequentialMission({
    participantId: 'p-flow',
    missionId: 'ms-diadoex-01',
    sourceType: 'Missão',
    nowMs: at0929Brt + 10000,
  });
  assert.equal(comp1.ok, true);
  if (comp1.ok) {
    assert.equal(comp1.speedBonusAwarded, 0);
  }

  const afterComp1 = await engine.getParticipantMissions('p-flow', at0929Brt + 11000);
  const m1Done = afterComp1.find((m) => m.id === 'ms-diadoex-01')!;
  const m2Next = afterComp1.find((m) => m.id === 'ms-diadoex-02')!;
  assert.equal(m1Done.status, 'Concluída');
  assert.equal(m2Next.status, 'Disponível', 'Próxima missão deve abrir em Disponível (explicação + botão iniciar)');
  assert.equal(canRenderInlineEvidenceControls(m2Next, false, at0929Brt + 11000), false);

  // Tentar reiniciar missão já concluída -> 409 ALREADY_COMPLETED
  const restartDone = await engine.startMissionForParticipant('p-flow', 'ms-diadoex-01', at0929Brt + 12000);
  assert.equal(restartDone.ok, false);
  assert.equal(restartDone.httpStatus, 409);

  flowDb.close();
  console.log('PASS 9: Fluxo sequencial guiado (Disponível -> Iniciar -> Em andamento -> Concluir -> Próxima em Disponível) sem cronômetro validado ponta a ponta');
}

// 14. Verificação de integridade do banco histórico (desafio_global.sqlite 100% intacto)
if (historicalHashBefore) {
  const historicalHashAfter = crypto
    .createHash('sha256')
    .update(fs.readFileSync(HISTORICAL_DB_PATH))
    .digest('hex');
  assert.equal(
    historicalHashAfter,
    historicalHashBefore,
    'O banco histórico desafio_global.sqlite jamais pode ser modificado pelos testes'
  );
  console.log(`PASS 9: Banco histórico intacto (SHA-256: ${historicalHashAfter.slice(0, 16)}...)`);
}

console.log('ALL_DIA_DO_EX_TESTS_PASSED');
