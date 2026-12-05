// server/env.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
var __envDir = path.dirname(fileURLToPath(import.meta.url));
function resolveDefaultEnvPath() {
  const candidates = [
    path.resolve(__envDir, ".env"),
    path.resolve(__envDir, "..", ".env"),
    path.resolve(process.cwd(), ".env")
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
}
function loadEnvFileIfExists(envPath = resolveDefaultEnvPath()) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf-8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!key || process.env[key] !== void 0) continue;
    let value = line.slice(eqIndex + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') || value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}
loadEnvFileIfExists();

// server/index.ts
import express2 from "express";
import cors from "cors";
import crypto7 from "node:crypto";
import fs6 from "node:fs";
import path5 from "node:path";
import { fileURLToPath as fileURLToPath5 } from "node:url";
import zlib from "node:zlib";

// src/utils/formatters.ts
var VALID_BRAZILIAN_DDDS = /* @__PURE__ */ new Set([
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "21",
  "22",
  "24",
  "27",
  "28",
  "31",
  "32",
  "33",
  "34",
  "35",
  "37",
  "38",
  "41",
  "42",
  "43",
  "44",
  "45",
  "46",
  "47",
  "48",
  "49",
  "51",
  "53",
  "54",
  "55",
  "61",
  "62",
  "63",
  "64",
  "65",
  "66",
  "67",
  "68",
  "69",
  "71",
  "73",
  "74",
  "75",
  "77",
  "79",
  "81",
  "82",
  "83",
  "84",
  "85",
  "86",
  "87",
  "88",
  "89",
  "91",
  "92",
  "93",
  "94",
  "95",
  "96",
  "97",
  "98",
  "99"
]);

// server/db/database.ts
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";
import fs4 from "node:fs";
import path4 from "node:path";
import { fileURLToPath as fileURLToPath4 } from "node:url";

// server/db/dbDriver.ts
var DEFAULT_DB_DRIVER = "sqlite";
var ALLOWED_DB_DRIVERS = /* @__PURE__ */ new Set(["sqlite", "postgres"]);
function resolveDbDriver(env = process.env) {
  const raw = env.DB_DRIVER;
  if (raw === void 0 || raw === null || raw.trim() === "") {
    return DEFAULT_DB_DRIVER;
  }
  const normalized = raw.trim().toLowerCase();
  if (ALLOWED_DB_DRIVERS.has(normalized)) {
    return normalized;
  }
  const err = new Error(
    `[DB_DRIVER] Valor inv\xE1lido "${raw}". Valores suportados: "sqlite" (padr\xE3o) ou "postgres".`
  );
  err.code = "INVALID_DB_DRIVER";
  throw err;
}
function isSqliteDriver(env = process.env) {
  return resolveDbDriver(env) === "sqlite";
}
function isPostgresDriver(env = process.env) {
  return resolveDbDriver(env) === "postgres";
}

// server/domain/eventTimerConfig.ts
function parseBooleanFlag(raw) {
  if (raw === null || raw === void 0) return null;
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw !== 0;
  const normalized = String(raw).trim().toLowerCase();
  if (!normalized) return null;
  if (["true", "1", "yes", "on"].includes(normalized)) return true;
  if (["false", "0", "no", "off"].includes(normalized)) return false;
  return null;
}
function resolveEventTimersEnabled(options = {}) {
  const envFlag = parseBooleanFlag((options.env ?? process.env).EVENT_TIMERS_ENABLED);
  if (envFlag !== null) {
    return envFlag;
  }
  const rowFlag = parseBooleanFlag(options.eventSettingsRow?.timers_enabled);
  if (rowFlag !== null) {
    return rowFlag;
  }
  if (options.activeMissionTimerFlags && options.activeMissionTimerFlags.length > 0) {
    const anyMissionTimed = options.activeMissionTimerFlags.some((flag) => {
      const parsed = parseBooleanFlag(flag);
      return parsed === null ? true : parsed;
    });
    return anyMissionTimed;
  }
  return true;
}
function isEffectiveMissionTimerEnabled(missionTimerEnabled, eventTimersEnabled) {
  if (!eventTimersEnabled) return false;
  const parsed = parseBooleanFlag(missionTimerEnabled);
  return parsed === null ? true : parsed;
}

// src/mocks/mockData.ts
var initialEventSettings = {
  eventName: "Desafio Global Summit 2026",
  editionYear: 2026,
  dates: "24, 25 e 26 de novembro de 2026",
  location: "Arena BRB Man\xE9 Garrincha",
  city: "Bras\xEDlia \u2014 DF",
  description: "Plataforma web gamificada oficial para engajar os visitantes do Brasil Global Summit 2026, conectando participantes \xE0s solu\xE7\xF5es inovadoras das startups expositoras.",
  activePeriod: "24/11/2026 09:00 at\xE9 26/11/2026 20:00 (Hor\xE1rio de Bras\xEDlia)",
  scoringRules: [
    "Visita\xE7\xE3o presencial com leitura de QR Code no estande: 150 a 250 pontos.",
    "Experimenta\xE7\xE3o guiada da solu\xE7\xE3o da startup: 300 a 450 pontos.",
    "Conclus\xE3o de Quiz tem\xE1tico com acerto m\xEDnimo de 70%: 200 a 300 pontos.",
    "Compartilhamento validado pela equipe da arena: 150 pontos.",
    "Miss\xE3o surpresa rel\xE2mpago durante pain\xE9is principais: 500 pontos."
  ],
  tieBreakerCriteria: [
    "1\xBA Crit\xE9rio: Maior n\xFAmero de startups distintas visitadas na Arena BRB.",
    "2\xBA Crit\xE9rio: Maior quantidade de miss\xF5es de Experimenta\xE7\xE3o conclu\xEDdas.",
    "3\xBA Crit\xE9rio: Menor tempo total entre o cadastro e a conquista da pontua\xE7\xE3o atual."
  ],
  rewardsEnabled: false,
  rewardsLegalNote: "M\xF3dulo de premia\xE7\xE3o desabilitado por padr\xE3o. A ativa\xE7\xE3o aguarda autoriza\xE7\xE3o formal da comiss\xE3o organizadora do Brasil Global Summit 2026 e parecer de valida\xE7\xE3o jur\xEDdica. Nenhum sorteio autom\xE1tico \xE9 realizado pela plataforma.",
  rewardsDescription: "Reconhecimento oficial por m\xE9rito de engajamento no palco de inova\xE7\xE3o (sujeito \xE0 libera\xE7\xE3o institucional).",
  defaultMissionTimerMinutes: 5
};
var initialStartups = [
  {
    id: "st-tutu",
    name: "Tutu (Ex Devedor)",
    shortName: "Tutu",
    tagline: "Do aperto financeiro \xE0 paz de esp\xEDrito com taxa zero de complica\xE7\xE3o.",
    description: "Plataforma inteligente de sa\xFAde financeira, renegocia\xE7\xE3o justa e educa\xE7\xE3o pr\xE1tica que transforma a rela\xE7\xE3o dos brasileiros com o pr\xF3prio dinheiro e devolve o poder de planejar o futuro.",
    category: "Fintech & Bem-Estar Financeiro",
    solutionPresentation: "Diagn\xF3stico instant\xE2neo de perfil financeiro, simulador de quita\xE7\xE3o inteligente com intelig\xEAncia artificial e trilhas gamificadas de reorganiza\xE7\xE3o de or\xE7amento.",
    boothNumber: "Pavilh\xE3o Inova\xE7\xE3o \u2014 Estande A01",
    logoText: "TUTU",
    availablePoints: 1200,
    active: true,
    website: "https://tutu.exemplo.br"
  },
  {
    id: "st-escrevelab",
    name: "Escreve Lab",
    shortName: "Escreve Lab",
    tagline: "Comunica\xE7\xE3o estrat\xE9gica, escrita criativa e IA autoral para neg\xF3cios.",
    description: "Laborat\xF3rio de tecnologia e linguagem que potencializa fundadores, equipes e criadores a estruturarem narrativas claras, pitches memor\xE1veis e documenta\xE7\xE3o viva de alto impacto.",
    category: "EdTech & Produtividade Criativa",
    solutionPresentation: "Est\xFAdio interativo de co-cria\xE7\xE3o textual com assistentes calibrados para storytelling executivo, estrutura\xE7\xE3o de propostas comerciais e clareza de marca.",
    boothNumber: "Pavilh\xE3o Inova\xE7\xE3o \u2014 Estande B04",
    logoText: "ESCREVE",
    availablePoints: 950,
    active: true,
    website: "https://escrevelab.exemplo.br"
  },
  {
    id: "st-futurize",
    name: "Futurize",
    shortName: "Futurize",
    tagline: "Cen\xE1rios futuros, tend\xEAncias emergentes e inova\xE7\xE3o aplicada hoje.",
    description: "Hub de intelig\xEAncia prospectiva e transforma\xE7\xE3o digital que auxilia empresas e lideran\xE7as a mapearem tecnologias emergentes e desenharem produtos prontos para a pr\xF3xima d\xE9cada.",
    category: "DeepTech & Estrat\xE9gia de Futuro",
    solutionPresentation: "Radar interativo de tend\xEAncias 2026-2035 e simulador de maturidade de inova\xE7\xE3o para tomada de decis\xE3o \xE1gil no ecossistema empreendedor.",
    boothNumber: "Pavilh\xE3o Inova\xE7\xE3o \u2014 Estande C02",
    logoText: "FUTURIZE",
    availablePoints: 1e3,
    active: true,
    website: "https://futurize.exemplo.br"
  },
  {
    id: "st-convidada",
    name: "Startup Convidada (Espa\xE7o Configur\xE1vel)",
    shortName: "Startup Convidada",
    tagline: "Vaga reservada para startup convidada do ecossistema Brasil Global Summit.",
    description: "Posi\xE7\xE3o pr\xE9-estruturada na plataforma para r\xE1pida ativa\xE7\xE3o e personaliza\xE7\xE3o pelo painel administrativo assim que a startup convidada for homologada pela curadoria do evento.",
    category: "Ecossistema Convidado (Configur\xE1vel)",
    solutionPresentation: "Espa\xE7o demonstrativo pronto para receber logotipo, proposta de valor, QR Codes e miss\xF5es exclusivas sem necessidade de altera\xE7\xE3o de c\xF3digo.",
    boothNumber: "Pavilh\xE3o Inova\xE7\xE3o \u2014 Estande D01",
    logoText: "GUEST",
    availablePoints: 800,
    active: true,
    isConfigurableGuest: true,
    website: "https://summit2026.exemplo.br"
  }
];
var initialMissions = [
  {
    id: "ms-01",
    title: "Check-in no Estande Tutu (Ex Devedor)",
    description: "Visite o estande da Tutu na Arena BRB Man\xE9 Garrincha, conhe\xE7a a equipe e escaneie o QR Code oficial do totem de boas-vindas.",
    startupId: "st-tutu",
    startupName: "Tutu (Ex Devedor)",
    category: "Visita\xE7\xE3o",
    points: 200,
    estimatedTime: "3 min",
    status: "Dispon\xEDvel",
    period: "24 a 26/11/2026",
    completionCriteria: "Leitura validada do QR Code TUTU-CHECKIN-2026.",
    active: true,
    qrCodeRequired: "TUTU-2026"
  },
  {
    id: "ms-02",
    title: "Simulador Paz de Esp\xEDrito Tutu",
    description: "Experimente o diagn\xF3stico interativo da Tutu no tablet do estande e descubra seu \xEDndice de liberdade financeira em menos de 5 minutos.",
    startupId: "st-tutu",
    startupName: "Tutu (Ex Devedor)",
    category: "Experimenta\xE7\xE3o",
    points: 400,
    estimatedTime: "5 min",
    status: "Dispon\xEDvel",
    period: "24 a 26/11/2026",
    completionCriteria: "Finalizar a simula\xE7\xE3o guiada e validar o c\xF3digo de conclus\xE3o.",
    active: true,
    qrCodeRequired: "TUTU-SIMULADOR"
  },
  {
    id: "ms-03",
    title: "Quiz: Mitos e Verdades da Taxa Zero",
    description: "Responda 3 perguntas r\xE1pidas sobre educa\xE7\xE3o financeira, renegocia\xE7\xE3o consciente e planejamento para desbloquear pontos imediatos.",
    startupId: "st-tutu",
    startupName: "Tutu (Ex Devedor)",
    category: "Quiz",
    points: 250,
    estimatedTime: "4 min",
    status: "Dispon\xEDvel",
    period: "24 a 26/11/2026",
    completionCriteria: "Acertar pelo menos 2 das 3 quest\xF5es do Quiz Tutu.",
    active: true,
    quizQuestions: [
      {
        question: "Qual \xE9 o primeiro passo recomendado pela metodologia Tutu para sair das d\xEDvidas com paz de esp\xEDrito?",
        options: [
          "Assumir novos empr\xE9stimos sem mapear o or\xE7amento",
          "Mapear a real situa\xE7\xE3o financeira com clareza e priorizar negocia\xE7\xF5es justas",
          "Ignorar as notifica\xE7\xF5es por 6 meses"
        ],
        correctIndex: 1
      },
      {
        question: 'O que representa a cor "Verdinho do Tutu" (#D0FF00) na jornada do participante?',
        options: [
          "Progresso, conquistas desbloqueadas e metas alcan\xE7adas",
          "Apenas avisos de erro do sistema",
          "Bloqueio tempor\xE1rio de conta"
        ],
        correctIndex: 0
      },
      {
        question: "Qual benef\xEDcio a educa\xE7\xE3o financeira cont\xEDnua traz para empreendedores e visitantes do Summit?",
        options: [
          "Reduz a capacidade de investimento",
          "Aumenta a previsibilidade de caixa e a tomada de decis\xE3o consciente",
          "Elimina a necessidade de planejamento estrat\xE9gico"
        ],
        correctIndex: 1
      }
    ]
  },
  {
    id: "ms-04",
    title: "Laborat\xF3rio de Pitch em 60 Segundos",
    description: "Passe pelo estande da Escreve Lab e teste a ferramenta de estrutura\xE7\xE3o de narrativa para criar seu pitch de impacto.",
    startupId: "st-escrevelab",
    startupName: "Escreve Lab",
    category: "Experimenta\xE7\xE3o",
    points: 350,
    estimatedTime: "6 min",
    status: "Dispon\xEDvel",
    period: "24 a 26/11/2026",
    completionCriteria: "Gerar um card de pitch no terminal Escreve Lab.",
    active: true,
    qrCodeRequired: "ESCREVE-PITCH"
  },
  {
    id: "ms-05",
    title: "Quiz: Clareza e Escrita Estrat\xE9gica",
    description: "Teste seus conhecimentos sobre storytelling para neg\xF3cios e comunica\xE7\xE3o objetiva com a curadoria da Escreve Lab.",
    startupId: "st-escrevelab",
    startupName: "Escreve Lab",
    category: "Quiz",
    points: 200,
    estimatedTime: "3 min",
    status: "Dispon\xEDvel",
    period: "24 a 26/11/2026",
    completionCriteria: "Responder ao quiz interativo da Escreve Lab.",
    active: true,
    quizQuestions: [
      {
        question: "Em um pitch de alto impacto, qual elemento deve aparecer nos primeiros 15 segundos?",
        options: [
          "O problema real que sua solu\xE7\xE3o resolve de forma clara",
          "A lista completa de todos os fornecedores secund\xE1rios",
          "O hist\xF3rico escolar detalhado de cada s\xF3cio"
        ],
        correctIndex: 0
      },
      {
        question: "Qual \xE9 o principal objetivo do m\xE9todo Escreve Lab?",
        options: [
          "Substituir completamente a voz humana por textos gen\xE9ricos",
          "Unir clareza estrat\xE9gica, autenticidade e ferramentas inteligentes de escrita",
          "Aumentar o tamanho dos relat\xF3rios corporativos"
        ],
        correctIndex: 1
      }
    ]
  },
  {
    id: "ms-06",
    title: "Radar de Horizontes 2030 \u2014 Futurize",
    description: "Escaneie o QR Code no painel imersivo da Futurize e explore as tend\xEAncias que est\xE3o moldando a pr\xF3xima d\xE9cada.",
    startupId: "st-futurize",
    startupName: "Futurize",
    category: "Visita\xE7\xE3o",
    points: 250,
    estimatedTime: "4 min",
    status: "Dispon\xEDvel",
    period: "24 a 26/11/2026",
    completionCriteria: "Escanear o c\xF3digo FUTURIZE-2030 no estande C02.",
    active: true,
    qrCodeRequired: "FUTURIZE-2030"
  },
  {
    id: "ms-07",
    title: "Insight Compartilhado na Arena BRB",
    description: "Registre seu principal aprendizado com as startups do Summit e envie o c\xF3digo de valida\xE7\xE3o para a curadoria.",
    startupId: "st-futurize",
    startupName: "Futurize",
    category: "Compartilhamento",
    points: 200,
    estimatedTime: "5 min",
    status: "Dispon\xEDvel",
    period: "24 a 26/11/2026",
    completionCriteria: "Valida\xE7\xE3o pela equipe de modera\xE7\xE3o no painel administrativo.",
    active: true
  },
  {
    id: "ms-08",
    title: "Desafio Secreto: Conex\xE3o Ecossistema",
    description: "Miss\xE3o especial desbloqueada ap\xF3s visitar as 3 startups \xE2ncoras e o espa\xE7o da Startup Convidada.",
    startupId: "st-convidada",
    startupName: "Startup Convidada (Espa\xE7o Configur\xE1vel)",
    category: "Miss\xE3o surpresa",
    points: 500,
    estimatedTime: "8 min",
    status: "Bloqueada",
    period: "26/11/2026 (Dia Final)",
    completionCriteria: "Concluir ao menos 4 miss\xF5es anteriores nas startups expositoras.",
    active: true,
    qrCodeRequired: "SUMMIT-SURPRESA"
  }
];
var initialQRCodes = [
  {
    id: "qr-01",
    code: "TUTU-2026",
    label: "Totem Principal \u2014 Estande Tutu",
    startupId: "st-tutu",
    startupName: "Tutu (Ex Devedor)",
    missionId: "ms-01",
    missionTitle: "Check-in no Estande Tutu (Ex Devedor)",
    points: 200,
    scansCount: 0,
    active: true,
    createdAt: "20/11/2026"
  },
  {
    id: "qr-02",
    code: "TUTU-SIMULADOR",
    label: "Bancada de Experimenta\xE7\xE3o \u2014 Simulador Tutu",
    startupId: "st-tutu",
    startupName: "Tutu (Ex Devedor)",
    missionId: "ms-02",
    missionTitle: "Simulador Paz de Esp\xEDrito Tutu",
    points: 400,
    scansCount: 0,
    active: true,
    createdAt: "20/11/2026"
  },
  {
    id: "qr-03",
    code: "ESCREVE-PITCH",
    label: "Esta\xE7\xE3o de Pitch \u2014 Escreve Lab",
    startupId: "st-escrevelab",
    startupName: "Escreve Lab",
    missionId: "ms-04",
    missionTitle: "Laborat\xF3rio de Pitch em 60 Segundos",
    points: 350,
    scansCount: 0,
    active: true,
    createdAt: "20/11/2026"
  },
  {
    id: "qr-04",
    code: "FUTURIZE-2030",
    label: "Painel Imersivo \u2014 Radar Futurize",
    startupId: "st-futurize",
    startupName: "Futurize",
    missionId: "ms-06",
    missionTitle: "Radar de Horizontes 2030 \u2014 Futurize",
    points: 250,
    scansCount: 0,
    active: true,
    createdAt: "20/11/2026"
  },
  {
    id: "qr-05",
    code: "SUMMIT-SURPRESA",
    label: "Totem Especial \u2014 Startup Convidada",
    startupId: "st-convidada",
    startupName: "Startup Convidada (Espa\xE7o Configur\xE1vel)",
    missionId: "ms-08",
    missionTitle: "Desafio Secreto: Conex\xE3o Ecossistema",
    points: 500,
    scansCount: 0,
    active: true,
    createdAt: "21/11/2026"
  }
];
var initialGovernancePlans = Array.from({ length: 12 }, (_, idx) => {
  const num = String(idx + 1).padStart(2, "0");
  return {
    id: `gov-plan-${num}`,
    code: `Plano ${num}`,
    name: `Plano ${num}`,
    objective: "Campo reservado \u2014 aguardando preenchimento conforme documento oficial de governan\xE7a.",
    description: "Estrutura visual preparada para inser\xE7\xE3o da descri\xE7\xE3o oficial do plano de governan\xE7a.",
    responsible: "A definir pela governan\xE7a do projeto",
    indicators: "Indicadores a serem vinculados via documento oficial",
    status: "Aguardando preenchimento oficial",
    relatedDocuments: [`Documento Oficial \u2014 Plano ${num} (Pendente de anexa\xE7\xE3o)`]
  };
});

// server/db/pgClient.ts
import fs2 from "node:fs";
import { Pool } from "pg";
function resolvePgSslConfig(env = process.env) {
  const mode = (env.DATABASE_SSL || "require").trim().toLowerCase();
  if (mode === "disable" || mode === "false" || mode === "off") {
    return false;
  }
  const rejectUnauthorized = (env.DATABASE_SSL_REJECT_UNAUTHORIZED || "true").trim().toLowerCase() !== "false";
  const sslOptions = {
    rejectUnauthorized
  };
  const rawCa = env.DATABASE_SSL_CA?.trim();
  const rawCaBase64 = env.DATABASE_SSL_CA_BASE64?.trim();
  if (rawCa) {
    if (rawCa.includes("-----BEGIN CERTIFICATE-----")) {
      sslOptions.ca = rawCa.replace(/\\n/g, "\n");
    } else if (fs2.existsSync(rawCa)) {
      sslOptions.ca = fs2.readFileSync(rawCa, "utf-8");
    } else {
      throw new Error(
        `DATABASE_SSL_CA configurado com caminho inexistente ou PEM inv\xE1lido: "${rawCa}".`
      );
    }
  } else if (rawCaBase64) {
    const decoded = Buffer.from(rawCaBase64, "base64").toString("utf-8").trim();
    if (!decoded.includes("-----BEGIN CERTIFICATE-----")) {
      throw new Error(
        "DATABASE_SSL_CA_BASE64 inv\xE1lido: o conte\xFAdo decodificado n\xE3o cont\xE9m um certificado PEM."
      );
    }
    sslOptions.ca = decoded;
  }
  return sslOptions;
}
function parsePositiveInt(raw, fallback, min, max) {
  if (!raw || raw.trim() === "") return fallback;
  const parsed = Math.trunc(Number(raw));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}
function createPgPoolConfig(env = process.env) {
  const connectionString = env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL n\xE3o configurada. Defina a string de conex\xE3o do PostgreSQL (Session Pooler) nas vari\xE1veis de ambiente."
    );
  }
  return {
    connectionString,
    ssl: resolvePgSslConfig(env),
    max: parsePositiveInt(env.PG_POOL_MAX, 5, 1, 50),
    idleTimeoutMillis: parsePositiveInt(env.PG_IDLE_TIMEOUT_MS, 3e4, 1e3, 3e5),
    connectionTimeoutMillis: parsePositiveInt(env.PG_CONNECTION_TIMEOUT_MS, 1e4, 1e3, 6e4),
    allowExitOnIdle: false
  };
}
var sharedPool = null;
function createPgPool(env = process.env) {
  const pool = new Pool(createPgPoolConfig(env));
  pool.on("error", (err) => {
    console.error("[PostgreSQL] Erro inesperado em conex\xE3o ociosa do pool:", err.message);
  });
  return pool;
}
function getPgPool(env = process.env) {
  if (!sharedPool) {
    sharedPool = createPgPool(env);
  }
  return sharedPool;
}
async function checkPgHealth(pool = getPgPool()) {
  const startedAt = Date.now();
  const { rows } = await pool.query(
    `SELECT current_database() AS db, to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS now`
  );
  const row = rows[0];
  return {
    ok: true,
    database: row?.db || "unknown",
    serverTimeIso: row?.now || (/* @__PURE__ */ new Date()).toISOString(),
    latencyMs: Date.now() - startedAt
  };
}
async function closePgPoolGracefully() {
  if (!sharedPool) {
    return { closed: true };
  }
  const poolToClose = sharedPool;
  sharedPool = null;
  try {
    await poolToClose.end();
    return { closed: true };
  } catch (err) {
    console.error("[PostgreSQL] Erro ao encerrar pool PostgreSQL:", err);
    return { closed: false };
  }
}

// server/db/pgHelpers.ts
var PG_ERROR_CODE_UNIQUE_VIOLATION = "23505";
var PG_ERROR_CODE_FK_VIOLATION = "23503";
async function withPgTransaction(pool, fn, options = {}) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    const clauses = [];
    if (options.isolationLevel) {
      clauses.push(`ISOLATION LEVEL ${options.isolationLevel}`);
    }
    if (options.readOnly) {
      clauses.push("READ ONLY");
    }
    const beginSql = clauses.length > 0 ? `BEGIN ${clauses.join(" ")}` : "BEGIN";
    await client.query(beginSql);
    transactionStarted = true;
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch {
      }
    }
    throw err;
  } finally {
    client.release();
  }
}
function parseJsonField(value, fallback) {
  if (value === null || value === void 0) {
    return fallback;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return fallback;
    }
    try {
      return JSON.parse(trimmed);
    } catch {
      return fallback;
    }
  }
  if (typeof value === "object") {
    return value;
  }
  return fallback;
}
function toSafeNumber(value, fallback = 0) {
  if (value === null || value === void 0) {
    return fallback;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === "bigint") {
    const converted = Number(value);
    return Number.isFinite(converted) ? converted : fallback;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return fallback;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}
function toBool(value, fallback = false) {
  if (value === null || value === void 0) {
    return fallback;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value !== 0 : fallback;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "t" || normalized === "yes") {
      return true;
    }
    if (normalized === "false" || normalized === "0" || normalized === "f" || normalized === "no") {
      return false;
    }
    return fallback;
  }
  return fallback;
}
function getPgErrorCode(err) {
  if (!err || typeof err !== "object") {
    return null;
  }
  const code = err.code;
  return typeof code === "string" && code.trim() !== "" ? code.trim() : null;
}
function getPgErrorConstraint(err) {
  if (!err || typeof err !== "object") {
    return null;
  }
  const constraint = err.constraint;
  return typeof constraint === "string" && constraint.trim() !== "" ? constraint.trim() : null;
}
function isPgUniqueViolation(err, constraintName) {
  if (getPgErrorCode(err) !== PG_ERROR_CODE_UNIQUE_VIOLATION) {
    return false;
  }
  if (constraintName !== void 0) {
    return getPgErrorConstraint(err) === constraintName;
  }
  return true;
}
function isPgFkViolation(err, constraintName) {
  if (getPgErrorCode(err) !== PG_ERROR_CODE_FK_VIOLATION) {
    return false;
  }
  if (constraintName !== void 0) {
    return getPgErrorConstraint(err) === constraintName;
  }
  return true;
}

// server/security/authCrypto.ts
import crypto from "node:crypto";
var DEFAULT_SESSION_TTL_MS = Number(process.env.SESSION_TTL_MS) || 8 * 60 * 60 * 1e3;
function normalizeUserRole(rawRole) {
  const upper = String(rawRole || "PARTICIPANT").toUpperCase();
  if (upper === "ADMIN") return "ADMIN";
  if (upper === "STARTUP") return "STARTUP";
  return "PARTICIPANT";
}
function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(plainPassword, salt, 64).toString("hex");
  return `scrypt$${salt}$${derivedKey}`;
}
function verifyPassword(plainPassword, storedHash) {
  if (!storedHash || !storedHash.startsWith("scrypt$")) {
    return false;
  }
  const parts = storedHash.split("$");
  if (parts.length !== 3) return false;
  const [, salt, keyHex] = parts;
  const keyBuffer = Buffer.from(keyHex, "hex");
  const derivedBuffer = crypto.scryptSync(plainPassword, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}
function hashSessionToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}
function generateRawSessionToken() {
  return crypto.randomBytes(32).toString("hex");
}

// server/repositories/auth/authRepository.types.ts
var MIN_PASSWORD_LENGTH = 8;

// server/repositories/auth/authRepository.pg.ts
var VALID_SCHEMA_REGEX = /^[a-z_][a-z0-9_]*$/;
function validateOptionalSchema(schemaName) {
  if (!schemaName) return void 0;
  if (!VALID_SCHEMA_REGEX.test(schemaName)) {
    throw new Error(`INVALID_PG_SCHEMA_NAME: "${schemaName}"`);
  }
  return schemaName;
}
function mapPgParticipantRow(row) {
  return {
    id: String(row.id),
    name: String(row.name),
    nickname: String(row.nickname),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: normalizeUserRole(row.role),
    startupId: row.startup_id ? String(row.startup_id) : null,
    avatar: String(row.avatar),
    points: toSafeNumber(row.points, 0),
    rankingPosition: toSafeNumber(row.ranking_position, 0),
    completedMissionsCount: toSafeNumber(row.completed_missions_count, 0),
    visitedStartupsIds: parseJsonField(row.visited_startups_json, []),
    registeredAt: String(row.registered_at),
    status: row.status,
    disqualifiedAt: row.disqualified_at ? String(row.disqualified_at) : null,
    disqualifiedBy: row.disqualified_by ? String(row.disqualified_by) : null,
    disqualificationReason: row.disqualification_reason ? String(row.disqualification_reason) : null,
    privacyPreferences: {
      showNicknameInPublicRanking: toBool(row.show_nickname_in_public_ranking, true),
      allowActivityNotifications: toBool(row.allow_activity_notifications, true),
      shareStartupInterests: toBool(row.share_startup_interests, false)
    },
    imagePublicityConsent: toBool(row.image_publicity_consent, false),
    imagePublicityConsentUpdatedAt: row.image_publicity_consent_updated_at ? String(row.image_publicity_consent_updated_at) : null,
    imagePublicityConsentVersion: row.image_publicity_consent_version ? String(row.image_publicity_consent_version) : null,
    privacyNoticeAccepted: toBool(row.privacy_notice_accepted, false),
    privacyNoticeAcceptedAt: row.privacy_notice_accepted_at ? String(row.privacy_notice_accepted_at) : null,
    privacyNoticeVersion: row.privacy_notice_version ? String(row.privacy_notice_version) : null
  };
}
function toPgAuthUserRecord(row) {
  const participant = mapPgParticipantRow(row);
  return {
    id: participant.id,
    email: participant.email,
    name: participant.name,
    role: participant.role || "PARTICIPANT",
    status: String(row.status || ""),
    passwordHash: String(row.password_hash || ""),
    participant
  };
}
function createPgAuthRepository(pool, options = {}) {
  const schemaName = validateOptionalSchema(options.schemaName);
  async function runTx(fn, txOptions) {
    return withPgTransaction(
      pool,
      async (client) => {
        if (schemaName) {
          await client.query(`SET LOCAL search_path TO "${schemaName}"`);
        }
        return fn(client);
      },
      txOptions
    );
  }
  async function runQuery(sql, values, readOnly = false) {
    if (schemaName) {
      return runTx((client) => client.query(sql, values), { readOnly });
    }
    return pool.query(sql, values);
  }
  return {
    driver: "postgres",
    async createSession(params) {
      const rawToken = generateRawSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const now = params.nowMs ?? Date.now();
      const ttl = params.ttlMs ?? DEFAULT_SESSION_TTL_MS;
      const expiresAt = now + ttl;
      await runTx(async (client) => {
        await client.query("DELETE FROM auth_sessions WHERE expires_at <= $1", [now]);
        await client.query(
          `
            INSERT INTO auth_sessions (
              token_hash, user_id, user_email, role, created_at, expires_at, revoked
            ) VALUES ($1, $2, $3, $4, $5, $6, FALSE)
          `,
          [tokenHash, params.userId, params.email, params.role, now, expiresAt]
        );
      });
      return { token: rawToken, expiresAt };
    },
    async resolveSessionByRawToken(rawToken, nowMs) {
      if (!rawToken) return null;
      const tokenHash = hashSessionToken(rawToken);
      const now = nowMs ?? Date.now();
      const { rows } = await runQuery(
        `
          SELECT
            s.token_hash,
            s.user_id,
            s.expires_at,
            s.revoked,
            p.email,
            p.name,
            p.role,
            p.status
          FROM auth_sessions s
          INNER JOIN participants p ON p.id = s.user_id
          WHERE s.token_hash = $1
          LIMIT 1
        `,
        [tokenHash],
        true
      );
      const row = rows[0];
      if (!row) return null;
      if (toBool(row.revoked, false)) return null;
      const expiresAt = toSafeNumber(row.expires_at, 0);
      if (expiresAt <= now) {
        await runQuery("UPDATE auth_sessions SET revoked = TRUE WHERE token_hash = $1", [
          tokenHash
        ]);
        return null;
      }
      if (String(row.status) === "Inativo") return null;
      return {
        tokenHash: String(row.token_hash),
        userId: String(row.user_id),
        email: String(row.email),
        name: String(row.name),
        role: normalizeUserRole(row.role),
        expiresAt
      };
    },
    async revokeSessionByRawToken(rawToken) {
      if (!rawToken) return false;
      const tokenHash = hashSessionToken(rawToken);
      const result = await runQuery(
        "UPDATE auth_sessions SET revoked = TRUE WHERE token_hash = $1",
        [tokenHash]
      );
      return toSafeNumber(result.rowCount, 0) > 0;
    },
    async revokeAllSessionsForUser(userId) {
      const result = await runQuery(
        "UPDATE auth_sessions SET revoked = TRUE WHERE user_id = $1",
        [userId]
      );
      return toSafeNumber(result.rowCount, 0);
    },
    async clearLegacyCurrentSessionFlag() {
      await runQuery(
        "UPDATE participants SET is_current_session = FALSE WHERE is_current_session = TRUE"
      );
    },
    async findUserForAuthByEmail(cleanEmail) {
      const normalized = cleanEmail.trim().toLowerCase();
      if (!normalized) return null;
      const { rows } = await runQuery(
        "SELECT * FROM participants WHERE LOWER(email) = $1 LIMIT 1",
        [normalized],
        true
      );
      return rows[0] ? toPgAuthUserRecord(rows[0]) : null;
    },
    async findUserForAuthById(userId) {
      const { rows } = await runQuery(
        "SELECT * FROM participants WHERE id = $1 LIMIT 1",
        [userId],
        true
      );
      return rows[0] ? toPgAuthUserRecord(rows[0]) : null;
    },
    async hasAdminAccount() {
      const { rows } = await runQuery(
        "SELECT COUNT(*) AS total FROM participants WHERE UPPER(role) = 'ADMIN'",
        [],
        true
      );
      return toSafeNumber(rows[0]?.total, 0) > 0;
    },
    async countOtherActiveAdmins(excludeUserId) {
      const { rows } = await runQuery(
        "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != $1",
        [excludeUserId],
        true
      );
      return toSafeNumber(rows[0]?.cnt, 0);
    },
    async resetParticipantPassword(params) {
      const minLen = params.minPasswordLength ?? MIN_PASSWORD_LENGTH;
      const newPassword = typeof params.newPassword === "string" ? params.newPassword : "";
      const confirmPassword = typeof params.confirmPassword === "string" ? params.confirmPassword : "";
      if (!newPassword || newPassword.length < minLen) {
        return {
          ok: false,
          httpStatus: 400,
          code: "WEAK_PASSWORD",
          error: `A nova senha deve conter pelo menos ${minLen} caracteres.`
        };
      }
      if (newPassword !== confirmPassword) {
        return {
          ok: false,
          httpStatus: 400,
          code: "PASSWORD_MISMATCH",
          error: "A nova senha e a confirma\xE7\xE3o n\xE3o coincidem."
        };
      }
      const nextPasswordHash = hashPassword(newPassword);
      const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      const txResult = await runTx(async (client) => {
        const targetRes = await client.query(
          "SELECT id, role FROM participants WHERE id = $1 FOR UPDATE",
          [params.participantId]
        );
        const targetRow = targetRes.rows[0];
        if (!targetRow) {
          return {
            ok: false,
            httpStatus: 404,
            code: "PARTICIPANT_NOT_FOUND",
            error: "Participante n\xE3o encontrado."
          };
        }
        if (String(targetRow.role || "").toUpperCase() !== "PARTICIPANT") {
          return {
            ok: false,
            httpStatus: 403,
            code: "ADMIN_PASSWORD_RESET_FORBIDDEN",
            error: "Opera\xE7\xE3o negada: n\xE3o \xE9 permitido redefinir senha de contas administrativas por este endpoint."
          };
        }
        const updateRes = await client.query(
          "UPDATE participants SET password_hash = $1 WHERE id = $2 AND UPPER(role) = 'PARTICIPANT'",
          [nextPasswordHash, targetRow.id]
        );
        if (toSafeNumber(updateRes.rowCount, 0) !== 1) {
          throw new Error("PARTICIPANT_PASSWORD_UPDATE_FAILED");
        }
        const revokeRes = await client.query(
          "UPDATE auth_sessions SET revoked = TRUE WHERE user_id = $1",
          [targetRow.id]
        );
        const sessionsRevoked = toSafeNumber(revokeRes.rowCount, 0);
        return {
          ok: true,
          httpStatus: 200,
          participantId: targetRow.id,
          sessionsRevoked,
          updatedAt,
          message: "Senha do participante redefinida com sucesso e sess\xF5es anteriores revogadas."
        };
      });
      if (txResult.ok) {
        console.log(
          `[AdminAudit] Redefini\xE7\xE3o administrativa de senha executada: adminId=${params.adminId} targetParticipantId=${txResult.participantId} sessionsRevoked=${txResult.sessionsRevoked} timestamp=${txResult.updatedAt}`
        );
      }
      return txResult;
    }
  };
}

// server/repositories/auth/authRepository.sqlite.ts
function toAuthUserRecord(row) {
  const participant = mapParticipantRow(row);
  return {
    id: participant.id,
    email: participant.email,
    name: participant.name,
    role: normalizeUserRole(row.role),
    status: String(row.status || ""),
    passwordHash: String(row.password_hash || ""),
    participant
  };
}
function createSqliteAuthRepository(targetDb = db) {
  return {
    driver: "sqlite",
    async createSession(params) {
      const rawToken = generateRawSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const now = params.nowMs ?? Date.now();
      const ttl = params.ttlMs ?? DEFAULT_SESSION_TTL_MS;
      const expiresAt = now + ttl;
      targetDb.prepare("DELETE FROM auth_sessions WHERE expires_at <= ?").run(now);
      targetDb.prepare(`
          INSERT INTO auth_sessions (token_hash, user_id, user_email, role, created_at, expires_at, revoked)
          VALUES (?, ?, ?, ?, ?, ?, 0)
        `).run(tokenHash, params.userId, params.email, params.role, now, expiresAt);
      return { token: rawToken, expiresAt };
    },
    async resolveSessionByRawToken(rawToken, nowMs) {
      if (!rawToken) return null;
      const tokenHash = hashSessionToken(rawToken);
      const now = nowMs ?? Date.now();
      const row = targetDb.prepare(`
          SELECT
            s.token_hash,
            s.user_id,
            s.expires_at,
            s.revoked,
            p.email,
            p.name,
            p.role,
            p.status
          FROM auth_sessions s
          INNER JOIN participants p ON p.id = s.user_id
          WHERE s.token_hash = ?
          LIMIT 1
        `).get(tokenHash);
      if (!row) return null;
      if (Boolean(row.revoked)) return null;
      if (Number(row.expires_at) <= now) {
        targetDb.prepare("UPDATE auth_sessions SET revoked = 1 WHERE token_hash = ?").run(tokenHash);
        return null;
      }
      if (String(row.status) === "Inativo") return null;
      return {
        tokenHash: String(row.token_hash),
        userId: String(row.user_id),
        email: String(row.email),
        name: String(row.name),
        role: normalizeUserRole(row.role),
        expiresAt: Number(row.expires_at)
      };
    },
    async revokeSessionByRawToken(rawToken) {
      if (!rawToken) return false;
      const tokenHash = hashSessionToken(rawToken);
      const result = targetDb.prepare("UPDATE auth_sessions SET revoked = 1 WHERE token_hash = ?").run(tokenHash);
      return Number(result.changes) > 0;
    },
    async revokeAllSessionsForUser(userId) {
      const result = targetDb.prepare("UPDATE auth_sessions SET revoked = 1 WHERE user_id = ?").run(userId);
      return Number(result.changes || 0);
    },
    async clearLegacyCurrentSessionFlag() {
      targetDb.prepare("UPDATE participants SET is_current_session = 0").run();
    },
    async findUserForAuthByEmail(cleanEmail) {
      const normalized = cleanEmail.trim().toLowerCase();
      if (!normalized) return null;
      const row = targetDb.prepare("SELECT * FROM participants WHERE LOWER(email) = ? LIMIT 1").get(normalized);
      return row ? toAuthUserRecord(row) : null;
    },
    async findUserForAuthById(userId) {
      const row = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(userId);
      return row ? toAuthUserRecord(row) : null;
    },
    async hasAdminAccount() {
      const row = targetDb.prepare("SELECT COUNT(*) as total FROM participants WHERE UPPER(role) = 'ADMIN'").get();
      return Number(row?.total || 0) > 0;
    },
    async countOtherActiveAdmins(excludeUserId) {
      const row = targetDb.prepare(
        "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != ?"
      ).get(excludeUserId);
      return Number(row?.cnt || 0);
    },
    async resetParticipantPassword(params) {
      const minLen = params.minPasswordLength ?? MIN_PASSWORD_LENGTH;
      const newPassword = typeof params.newPassword === "string" ? params.newPassword : "";
      const confirmPassword = typeof params.confirmPassword === "string" ? params.confirmPassword : "";
      if (!newPassword || newPassword.length < minLen) {
        return {
          ok: false,
          httpStatus: 400,
          code: "WEAK_PASSWORD",
          error: `A nova senha deve conter pelo menos ${minLen} caracteres.`
        };
      }
      if (newPassword !== confirmPassword) {
        return {
          ok: false,
          httpStatus: 400,
          code: "PASSWORD_MISMATCH",
          error: "A nova senha e a confirma\xE7\xE3o n\xE3o coincidem."
        };
      }
      const targetRow = targetDb.prepare("SELECT id, role FROM participants WHERE id = ? LIMIT 1").get(params.participantId);
      if (!targetRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: "PARTICIPANT_NOT_FOUND",
          error: "Participante n\xE3o encontrado."
        };
      }
      if (String(targetRow.role || "").toUpperCase() !== "PARTICIPANT") {
        return {
          ok: false,
          httpStatus: 403,
          code: "ADMIN_PASSWORD_RESET_FORBIDDEN",
          error: "Opera\xE7\xE3o negada: n\xE3o \xE9 permitido redefinir senha de contas administrativas por este endpoint."
        };
      }
      const nextPasswordHash = hashPassword(newPassword);
      const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      let sessionsRevoked = 0;
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        const updateRes = targetDb.prepare(
          "UPDATE participants SET password_hash = ? WHERE id = ? AND UPPER(role) = 'PARTICIPANT'"
        ).run(nextPasswordHash, targetRow.id);
        if (Number(updateRes.changes) !== 1) {
          throw new Error("PARTICIPANT_PASSWORD_UPDATE_FAILED");
        }
        const revokeRes = targetDb.prepare("UPDATE auth_sessions SET revoked = 1 WHERE user_id = ?").run(targetRow.id);
        sessionsRevoked = Number(revokeRes.changes || 0);
        targetDb.exec("COMMIT;");
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        throw err;
      }
      console.log(
        `[AdminAudit] Redefini\xE7\xE3o administrativa de senha executada: adminId=${params.adminId} targetParticipantId=${targetRow.id} sessionsRevoked=${sessionsRevoked} timestamp=${updatedAt}`
      );
      return {
        ok: true,
        httpStatus: 200,
        participantId: targetRow.id,
        sessionsRevoked,
        updatedAt,
        message: "Senha do participante redefinida com sucesso e sess\xF5es anteriores revogadas."
      };
    }
  };
}

// server/repositories/auth/authRepository.ts
var cachedSqliteRepo = null;
var cachedPgRepo = null;
function getAuthRepository(env = process.env) {
  const driver = resolveDbDriver(env);
  if (driver === "postgres") {
    if (!cachedPgRepo) {
      cachedPgRepo = createPgAuthRepository(getPgPool(env));
    }
    return cachedPgRepo;
  }
  if (!cachedSqliteRepo) {
    cachedSqliteRepo = createSqliteAuthRepository();
  }
  return cachedSqliteRepo;
}

// server/http/asyncHandler.ts
function asyncHandler(fn) {
  return function expressAsyncWrapper(req, res, next) {
    try {
      Promise.resolve(fn(req, res, next)).catch(next);
    } catch (err) {
      next(err);
    }
  };
}

// server/security/authMiddlewares.ts
function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}
async function resolveSessionWithRepo(req, repo) {
  const rawToken = extractBearerToken(req);
  if (!rawToken) return null;
  return repo.resolveSessionByRawToken(rawToken);
}
function createAuthMiddlewares(resolveRepo) {
  const requireAuth2 = asyncHandler(async (req, res, next) => {
    const session = await resolveSessionWithRepo(req, resolveRepo());
    if (!session) {
      res.status(401).json({
        error: "N\xE3o autenticado. Fa\xE7a login para acessar este recurso.",
        code: "AUTH_REQUIRED"
      });
      return;
    }
    req.authSession = session;
    next();
  });
  const requireParticipant2 = asyncHandler(async (req, res, next) => {
    const session = await resolveSessionWithRepo(req, resolveRepo());
    if (!session) {
      res.status(401).json({
        error: "N\xE3o autenticado. Fa\xE7a login como participante para acessar este recurso.",
        code: "AUTH_REQUIRED"
      });
      return;
    }
    if (session.role !== "PARTICIPANT") {
      res.status(403).json({
        error: "Acesso negado (HTTP 403): opera\xE7\xE3o exclusiva de participantes autenticados.",
        code: "PARTICIPANT_ROLE_REQUIRED"
      });
      return;
    }
    req.authSession = session;
    next();
  });
  const requireAdmin2 = asyncHandler(async (req, res, next) => {
    const session = await resolveSessionWithRepo(req, resolveRepo());
    if (!session) {
      res.status(401).json({
        error: "Acesso restrito. Autentica\xE7\xE3o administrativa obrigat\xF3ria.",
        code: "ADMIN_AUTH_REQUIRED"
      });
      return;
    }
    if (session.role !== "ADMIN") {
      res.status(403).json({
        error: "Acesso negado (HTTP 403): sua conta possui perfil PARTICIPANT e n\xE3o tem permiss\xE3o para executar opera\xE7\xF5es administrativas.",
        code: "FORBIDDEN_ADMIN_ONLY"
      });
      return;
    }
    req.authSession = session;
    next();
  });
  return { requireAuth: requireAuth2, requireParticipant: requireParticipant2, requireAdmin: requireAdmin2 };
}

// server/security/auth.ts
function createAuthMiddlewares2(resolveRepo = () => getAuthRepository()) {
  return createAuthMiddlewares(resolveRepo);
}
var defaultMiddlewares = createAuthMiddlewares2();
var requireAuth = defaultMiddlewares.requireAuth;
var requireParticipant = defaultMiddlewares.requireParticipant;
var requireAdmin = defaultMiddlewares.requireAdmin;

// server/scripts/seedOfficialCatalog2026.ts
import path2 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import { DatabaseSync } from "node:sqlite";

// server/domain/circuitScoringMath.ts
var TOTAL_CIRCUIT_POINTS = 1e3;
var TOTAL_UNLOCK_POINTS = 80;
var TOTAL_COMPLETION_POINTS = 720;
var TOTAL_SPEED_BONUS_POINTS = 200;
function allocateByRelativeWeights(total, weights) {
  if (!Number.isInteger(total) || total < 0) {
    throw new Error(`Total inv\xE1lido para parti\xE7\xE3o ponderada: ${total}`);
  }
  if (!Array.isArray(weights) || weights.length === 0) {
    throw new Error("A lista de pesos relativos deve conter pelo menos 1 item.");
  }
  const normalizedWeights = weights.map((w) => {
    const num = Number(w);
    return Number.isFinite(num) && num > 0 ? num : 1;
  });
  const totalWeight = normalizedWeights.reduce((acc, w) => acc + w, 0);
  const exact = normalizedWeights.map((w) => total * w / totalWeight);
  const floors = exact.map((val) => Math.floor(val));
  let remainder = total - floors.reduce((acc, f) => acc + f, 0);
  const rankedIndices = exact.map((val, idx) => ({ idx, frac: val - floors[idx] })).sort((a, b) => {
    const diff = b.frac - a.frac;
    if (Math.abs(diff) > 1e-12) return diff;
    return a.idx - b.idx;
  });
  const result = [...floors];
  for (let k = 0; k < remainder; k++) {
    result[rankedIndices[k].idx] += 1;
  }
  return result;
}
function distributeWeightedCircuitPoints(weights, options = {}) {
  if (!Array.isArray(weights) || weights.length < 1) {
    throw new Error("A quantidade de miss\xF5es deve ser um n\xFAmero inteiro maior ou igual a 1.");
  }
  const totalPoints = options.totalPoints ?? TOTAL_CIRCUIT_POINTS;
  const enableSpeedBonus = options.enableSpeedBonus ?? true;
  const totalUnlock = options.totalUnlockPoints ?? TOTAL_UNLOCK_POINTS;
  const totalSpeed = enableSpeedBonus ? TOTAL_SPEED_BONUS_POINTS : 0;
  const totalCompletion = totalPoints - totalUnlock - totalSpeed;
  if (totalCompletion < 0) {
    throw new Error("Distribui\xE7\xE3o de pontos inv\xE1lida: totalCompletion negativo.");
  }
  const unlockAlloc = allocateByRelativeWeights(totalUnlock, weights);
  const completionAlloc = allocateByRelativeWeights(totalCompletion, weights);
  const speedBonusAlloc = enableSpeedBonus ? allocateByRelativeWeights(totalSpeed, weights) : weights.map(() => 0);
  const result = [];
  for (let i = 0; i < weights.length; i++) {
    const unlockPoints = unlockAlloc[i];
    const completionPoints = completionAlloc[i];
    const maxSpeedBonus = speedBonusAlloc[i];
    const points = completionPoints;
    const totalPotentialPoints = unlockPoints + completionPoints + maxSpeedBonus;
    result.push({
      sequenceOrder: i + 1,
      unlockPoints,
      completionPoints,
      maxSpeedBonus,
      points,
      totalPotentialPoints
    });
  }
  return result;
}

// server/db/circuitScoring.ts
function getOfficialCircuitActivityCountInDb(database) {
  const query = `
    SELECT (
      (SELECT COUNT(*)
       FROM participant_missions pm
       INNER JOIN missions m ON pm.mission_id = m.id
       WHERE m.sequence_order IS NOT NULL
         AND (
           pm.status IN ('Em andamento', 'Aguardando valida\xE7\xE3o', 'Conclu\xEDda')
           OR pm.started_at_ms IS NOT NULL
           OR pm.completed_at_ms IS NOT NULL
         )
      ) +
      (SELECT COUNT(*)
       FROM mission_completions mc
       INNER JOIN missions m ON mc.mission_id = m.id
       WHERE m.sequence_order IS NOT NULL
      ) +
      (SELECT COUNT(*)
       FROM points_transactions pt
       INNER JOIN missions m ON pt.mission_id = m.id
       WHERE m.sequence_order IS NOT NULL
      ) +
      (SELECT COUNT(*)
       FROM qr_scans qs
       INNER JOIN qr_codes q ON qs.qr_code_id = q.id
       INNER JOIN missions m ON q.mission_id = m.id
       WHERE m.sequence_order IS NOT NULL
      )
    ) AS total_activity
  `;
  const row = database.prepare(query).get();
  return Number(row?.total_activity || 0);
}
function hasOfficialCircuitStartedInDb(database) {
  return getOfficialCircuitActivityCountInDb(database) > 0;
}
function hasActiveInProgressTimerForMissionInDb(database, missionId, nowMs = Date.now()) {
  const row = database.prepare(
    `SELECT COUNT(*) AS count
       FROM participant_missions pm
       WHERE pm.mission_id = ?
         AND pm.status = 'Em andamento'
         AND pm.started_at_ms IS NOT NULL
         AND pm.completed_at_ms IS NULL
         AND (pm.target_end_at_ms IS NULL OR pm.target_end_at_ms > ?)`
  ).get(missionId, nowMs);
  return Number(row?.count || 0) > 0;
}
function hasActiveInProgressTimerForDefaultMissionsInDb(database, nowMs = Date.now()) {
  const row = database.prepare(
    `SELECT COUNT(*) AS count
       FROM participant_missions pm
       INNER JOIN missions m ON m.id = pm.mission_id
       WHERE m.active = 1
         AND m.sequence_order IS NOT NULL
         AND m.timer_minutes IS NULL
         AND pm.status = 'Em andamento'
         AND pm.started_at_ms IS NOT NULL
         AND pm.completed_at_ms IS NULL
         AND (pm.target_end_at_ms IS NULL OR pm.target_end_at_ms > ?)`
  ).get(nowMs);
  return Number(row?.count || 0) > 0;
}
function compactCircuitSequencesInDb(database) {
  database.prepare("UPDATE missions SET sequence_order = NULL WHERE active = 0 AND sequence_order IS NOT NULL").run();
  const activeOfficial = database.prepare(`
      SELECT id, sequence_order, COALESCE(track_id, 'default') AS track_key
      FROM missions
      WHERE active = 1 AND sequence_order IS NOT NULL
      ORDER BY track_key ASC, sequence_order ASC, rowid ASC
    `).all();
  if (activeOfficial.length === 0) {
    return;
  }
  const byTrack = /* @__PURE__ */ new Map();
  for (const row of activeOfficial) {
    const list = byTrack.get(row.track_key) || [];
    list.push({ id: row.id, sequence_order: row.sequence_order });
    byTrack.set(row.track_key, list);
  }
  const updateTemp = database.prepare("UPDATE missions SET sequence_order = ? WHERE id = ?");
  for (const [, list] of byTrack.entries()) {
    for (let i = 0; i < list.length; i++) {
      updateTemp.run(-(i + 1), list[i].id);
    }
  }
  database.prepare("UPDATE missions SET sequence_order = -sequence_order WHERE sequence_order < 0").run();
}
function recalculateCircuitMissionPointsInDb(database) {
  const candidateRows = database.prepare(`
      SELECT id, title, sequence_order, COALESCE(track_id, 'default') AS track_key,
             COALESCE(relative_weight, 10) AS relative_weight,
             active, points, unlock_points, completion_points, max_speed_bonus
      FROM missions
      WHERE active = 1 AND sequence_order IS NOT NULL
      ORDER BY track_key ASC, sequence_order ASC, rowid ASC
    `).all();
  if (candidateRows.length === 0) {
    throw new Error(
      "Nenhuma miss\xE3o oficial ativa encontrada no circuito para redistribui\xE7\xE3o de pontua\xE7\xE3o."
    );
  }
  const n = candidateRows.length;
  const byTrack = /* @__PURE__ */ new Map();
  for (const row of candidateRows) {
    const trackKey = String(row.track_key || "default");
    const list = byTrack.get(trackKey) || [];
    list.push(row);
    byTrack.set(trackKey, list);
  }
  for (const [trackKey, trackRows] of byTrack.entries()) {
    const seenOrders = /* @__PURE__ */ new Set();
    for (const row of trackRows) {
      const seq = Number(row.sequence_order);
      if (!Number.isInteger(seq) || seq < 1) {
        throw new Error(
          `Ordem sequencial inv\xE1lida detectada na miss\xE3o "${row.title}" (ID: ${row.id}, trilha: ${trackKey}): ${row.sequence_order}. Deve ser um n\xFAmero inteiro positivo.`
        );
      }
      if (seenOrders.has(seq)) {
        throw new Error(
          `Ordem sequencial duplicada detectada na trilha "${trackKey}": posi\xE7\xE3o ${seq} utilizada por mais de uma miss\xE3o.`
        );
      }
      seenOrders.add(seq);
    }
    for (let i = 0; i < trackRows.length; i++) {
      const row = trackRows[i];
      const seq = Number(row.sequence_order);
      const expected = i + 1;
      if (seq !== expected) {
        throw new Error(
          `A sequ\xEAncia da trilha "${trackKey}" n\xE3o \xE9 cont\xEDgua a partir de 1: esperava posi\xE7\xE3o ${expected}, mas encontrou posi\xE7\xE3o ${seq} na miss\xE3o "${row.title}" (ID: ${row.id}).`
        );
      }
    }
  }
  const weights = candidateRows.map((row) => {
    const w = Number(row.relative_weight);
    return Number.isFinite(w) && w > 0 ? w : 10;
  });
  const distributions = distributeWeightedCircuitPoints(weights);
  const savepointName = `sp_circuit_recalc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  database.exec(`SAVEPOINT ${savepointName};`);
  try {
    const updateStmt = database.prepare(`
      UPDATE missions
      SET unlock_points = ?,
          completion_points = ?,
          max_speed_bonus = ?,
          points = ?
      WHERE id = ?
    `);
    const updatedMissions = [];
    for (let i = 0; i < n; i++) {
      const row = candidateRows[i];
      const dist = distributions[i];
      updateStmt.run(
        dist.unlockPoints,
        dist.completionPoints,
        dist.maxSpeedBonus,
        dist.points,
        String(row.id)
      );
      updatedMissions.push({
        id: String(row.id),
        title: String(row.title),
        sequenceOrder: Number(row.sequence_order),
        unlockPoints: dist.unlockPoints,
        completionPoints: dist.completionPoints,
        maxSpeedBonus: dist.maxSpeedBonus,
        points: dist.points,
        totalPotentialPoints: dist.totalPotentialPoints
      });
    }
    database.exec(`RELEASE ${savepointName};`);
    return {
      success: true,
      missionCount: n,
      updatedMissions,
      summary: {
        totalUnlock: TOTAL_UNLOCK_POINTS,
        totalCompletion: TOTAL_COMPLETION_POINTS,
        totalSpeedBonus: TOTAL_SPEED_BONUS_POINTS,
        totalCircuitPoints: TOTAL_CIRCUIT_POINTS
      }
    };
  } catch (err) {
    database.exec(`ROLLBACK TO ${savepointName};`);
    database.exec(`RELEASE ${savepointName};`);
    throw err;
  }
}

// server/scripts/seedOfficialCatalog2026.ts
var OFFICIAL_STARTUPS_2026 = [
  {
    id: "st-ex-devedor-2026",
    name: "Ex Devedor",
    shortName: "Ex Devedor",
    tagline: "Educa\xE7\xE3o financeira, tecnologia e autonomia com o assistente inteligente Tutu.",
    description: "A Ex Devedor \xE9 uma escola de educa\xE7\xE3o financeira que transforma a rela\xE7\xE3o das pessoas com o dinheiro por meio da educa\xE7\xE3o, tecnologia e mudan\xE7a de comportamento.\n\nCriamos o Tutu, nosso assistente financeiro inteligente, que ajuda a organizar o or\xE7amento, acompanhar metas e tomar decis\xF5es mais conscientes. Nosso objetivo vai al\xE9m de sair das d\xEDvidas: \xE9 conquistar autonomia financeira e evitar novas reca\xEDdas.",
    category: "Educa\xE7\xE3o Financeira & IA",
    solutionPresentation: "Conhe\xE7a o Tutu, assistente financeiro inteligente para organiza\xE7\xE3o do or\xE7amento, acompanhamento de metas e decis\xF5es financeiras conscientes.",
    boothNumber: "Espa\xE7o Ex Devedor \u2022 Global Summit 2026",
    logoText: "EXDEV",
    website: "https://tutu.exdevedor.com/login",
    instagramUrl: "https://www.instagram.com/exdevedor/",
    logoPath: "/images/startups/ex-devedor.png"
  },
  {
    id: "st-sign-2026",
    name: "Sign",
    shortName: "Sign",
    tagline: "Aprendizagem interativa de Libras com reconhecimento de movimentos no dispositivo.",
    description: "A Sign \xE9 uma plataforma de aprendizagem de Libras que torna o ensino mais interativo, como em um aplicativo de idiomas. Utiliza a c\xE2mera do dispositivo para acompanhar 21 pontos de cada m\xE3o e comparar os movimentos com os de pessoas fluentes em Libras. O reconhecimento acontece no pr\xF3prio dispositivo, sem que o v\xEDdeo precise sair dele.",
    category: "Acessibilidade & EdTech",
    solutionPresentation: "Plataforma interativa de Libras com acompanhamento de 21 pontos em cada m\xE3o diretamente no dispositivo, com total privacidade.",
    boothNumber: "Espa\xE7o Sign \u2022 Global Summit 2026",
    logoText: "SIGN",
    instagramUrl: "https://www.instagram.com/signedu/",
    logoPath: "/images/startups/sign.png"
  },
  {
    id: "st-editora-escreva-2026",
    name: "Editora Escreva",
    shortName: "Editora Escreva",
    tagline: "Toda grande hist\xF3ria come\xE7a com uma ideia. E a pr\xF3xima pode ser sua!",
    description: "A Editora Escreva acredita no poder das hist\xF3rias e da escrita para transformar ideias em conhecimento e experi\xEAncias. Incentiva novos autores e conecta escritores ao universo da publica\xE7\xE3o de livros, oferecendo caminhos para que suas hist\xF3rias cheguem aos leitores.\n\nToda grande hist\xF3ria come\xE7a com uma ideia. E a pr\xF3xima pode ser sua!",
    category: "Publica\xE7\xE3o & Cultura",
    solutionPresentation: "Incentivo a novos autores e caminhos completos para transformar ideias em livros publicados que chegam aos leitores.",
    boothNumber: "Espa\xE7o Editora Escreva \u2022 Global Summit 2026",
    logoText: "ESCREVA",
    instagramUrl: "https://www.instagram.com/editoraescreva/",
    logoPath: "/images/startups/editora-escreva.png"
  }
];
var OFFICIAL_MISSIONS_2026 = [
  // ==================== TRILHA 1: EX DEVEDOR ====================
  {
    id: "ms-2026-exdev-01",
    trackId: "ex_devedor",
    sequenceOrder: 1,
    title: "Ca\xE7ador de oportunidades",
    description: "Encontre o espa\xE7o da Ex Devedor no Global Summit e registre sua visita com uma foto.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: foto da visita ao espa\xE7o da Ex Devedor.",
    startupId: "st-ex-devedor-2026",
    startupName: "Ex Devedor",
    category: "Visita\xE7\xE3o",
    relativeWeight: 10,
    timerMinutes: 2,
    estimatedTime: "2 min",
    requiresEvidence: true,
    evidenceType: "photo",
    active: true
  },
  {
    id: "ms-2026-exdev-02",
    trackId: "ex_devedor",
    sequenceOrder: 2,
    title: "Experimente o Tutu",
    description: "Conhe\xE7a nosso assistente financeiro inteligente. Acesse a plataforma, fa\xE7a seu cadastro e descubra como o Tutu pode ajudar na sua organiza\xE7\xE3o financeira.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: print da confirma\xE7\xE3o do cadastro. Restri\xE7\xE3o: n\xE3o envie prints que exponham dados financeiros ou informa\xE7\xF5es pessoais sens\xEDveis.",
    startupId: "st-ex-devedor-2026",
    startupName: "Ex Devedor",
    category: "Experimenta\xE7\xE3o",
    relativeWeight: 30,
    timerMinutes: 7,
    estimatedTime: "7 min",
    requiresEvidence: true,
    evidenceType: "print",
    externalLink: "https://tutu.exdevedor.com/login",
    active: true
  },
  {
    id: "ms-2026-exdev-03",
    trackId: "ex_devedor",
    sequenceOrder: 3,
    title: "Tutu na pr\xE1tica",
    description: "Fa\xE7a uma pergunta ao Tutu sobre organiza\xE7\xE3o financeira e envie um print da intera\xE7\xE3o com o Tutu.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: print da intera\xE7\xE3o com o Tutu. Restri\xE7\xE3o: n\xE3o exponha dados financeiros ou informa\xE7\xF5es pessoais sens\xEDveis.",
    startupId: "st-ex-devedor-2026",
    startupName: "Ex Devedor",
    category: "Experimenta\xE7\xE3o",
    relativeWeight: 20,
    timerMinutes: 4,
    estimatedTime: "4 min",
    requiresEvidence: true,
    evidenceType: "print",
    externalLink: "https://tutu.exdevedor.com/login",
    active: true
  },
  // ==================== TRILHA 2: SIGN ====================
  {
    id: "ms-2026-sign-01",
    trackId: "sign",
    sequenceOrder: 1,
    title: "Conex\xE3o que transforma",
    description: "Encontre o espa\xE7o da Sign, conhe\xE7a a solu\xE7\xE3o e registre sua visita com uma foto.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: foto da visita ao espa\xE7o da Sign.",
    startupId: "st-sign-2026",
    startupName: "Sign",
    category: "Visita\xE7\xE3o",
    relativeWeight: 10,
    timerMinutes: 2,
    estimatedTime: "2 min",
    requiresEvidence: true,
    evidenceType: "photo",
    active: true
  },
  {
    id: "ms-2026-sign-02",
    trackId: "sign",
    sequenceOrder: 2,
    title: "Meu nome em Libras",
    description: "Com a ajuda da equipe da Sign, aprenda a representar seu nome em Libras e demonstre o que aprendeu.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: foto ou v\xEDdeo demonstrando a representa\xE7\xE3o do seu nome em Libras.",
    startupId: "st-sign-2026",
    startupName: "Sign",
    category: "Experimenta\xE7\xE3o",
    relativeWeight: 30,
    timerMinutes: 5,
    estimatedTime: "5 min",
    requiresEvidence: true,
    evidenceType: "photo_or_video",
    active: true
  },
  {
    id: "ms-2026-sign-03",
    trackId: "sign",
    sequenceOrder: 3,
    title: "Desafio das m\xE3os",
    description: "Aprenda uma nova palavra em Libras com a equipe da Sign e desafie outra pessoa a reproduzi-la!\n\nGrave um v\xEDdeo mostrando voc\xEA apresentando e ensinando o sinal aprendido, enquanto a outra pessoa tenta reproduzi-lo.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: v\xEDdeo de at\xE9 60 segundos (MP4, MOV ou WEBM). N\xE3o \xE9 permitida substitui\xE7\xE3o por foto ou texto.",
    startupId: "st-sign-2026",
    startupName: "Sign",
    category: "Experimenta\xE7\xE3o",
    relativeWeight: 25,
    timerMinutes: 5,
    estimatedTime: "5 min",
    requiresEvidence: true,
    evidenceType: "video",
    maxVideoSeconds: 60,
    active: true
  },
  // ==================== TRILHA 3: EDITORA ESCREVA ====================
  {
    id: "ms-2026-escreva-01",
    trackId: "editora_escreva",
    sequenceOrder: 1,
    title: "Uma hist\xF3ria come\xE7a aqui",
    description: "Encontre o espa\xE7o da Editora Escreva, conhe\xE7a a startup e registre sua visita com uma foto.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: foto da visita ao espa\xE7o da Editora Escreva.",
    startupId: "st-editora-escreva-2026",
    startupName: "Editora Escreva",
    category: "Visita\xE7\xE3o",
    relativeWeight: 10,
    timerMinutes: 2,
    estimatedTime: "2 min",
    requiresEvidence: true,
    evidenceType: "photo",
    active: true
  },
  {
    id: "ms-2026-escreva-02",
    trackId: "editora_escreva",
    sequenceOrder: 2,
    title: "Autor por um minuto",
    description: "Imagine que voc\xEA vai publicar seu pr\xF3prio livro. Qual seria o t\xEDtulo e sobre o que ele falaria?",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: resposta em texto informando o t\xEDtulo e a sinopse do seu livro.",
    startupId: "st-editora-escreva-2026",
    startupName: "Editora Escreva",
    category: "Experimenta\xE7\xE3o",
    relativeWeight: 25,
    timerMinutes: 4,
    estimatedTime: "4 min",
    requiresEvidence: true,
    evidenceType: "text",
    active: true
  },
  {
    id: "ms-2026-escreva-03",
    trackId: "editora_escreva",
    sequenceOrder: 3,
    title: "Desperte o escritor",
    description: "Crie uma frase que poderia abrir o primeiro cap\xEDtulo do livro que voc\xEA gostaria de escrever.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: resposta em texto com a frase de abertura do primeiro cap\xEDtulo.",
    startupId: "st-editora-escreva-2026",
    startupName: "Editora Escreva",
    category: "Experimenta\xE7\xE3o",
    relativeWeight: 25,
    timerMinutes: 4,
    estimatedTime: "4 min",
    requiresEvidence: true,
    evidenceType: "text",
    active: true
  },
  // ==================== TRILHA 4: MISSÕES BÔNUS ====================
  {
    id: "ms-2026-bonus-01",
    trackId: "bonus",
    sequenceOrder: 1,
    title: "Networking que rende",
    description: "Conhe\xE7a algu\xE9m no evento que ainda n\xE3o fa\xE7a parte do seu c\xEDrculo de contatos. Convide essa pessoa para conhecer uma das tr\xEAs startups e tirem uma foto juntos no espa\xE7o da startup escolhida.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: foto dos dois participantes juntos no espa\xE7o de uma das tr\xEAs startups.",
    startupId: "st-ex-devedor-2026",
    startupName: "Miss\xF5es B\xF4nus",
    category: "B\xF4nus",
    relativeWeight: 40,
    timerMinutes: 5,
    estimatedTime: "5 min",
    requiresEvidence: true,
    evidenceType: "photo",
    active: true
  },
  {
    id: "ms-2026-bonus-02",
    trackId: "bonus",
    sequenceOrder: 2,
    title: "Influenciador por um dia",
    description: "Grave um v\xEDdeo de at\xE9 15 segundos contando qual solu\xE7\xE3o mais chamou sua aten\xE7\xE3o durante a din\xE2mica. Publique nos Stories do Instagram e marque os tr\xEAs perfis das startups (@exdevedor, @signedu e @editoraescreva).",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: print do Story publicado marcando @exdevedor, @signedu e @editoraescreva (ou o pr\xF3prio v\xEDdeo publicado de at\xE9 15 segundos).",
    startupId: "st-ex-devedor-2026",
    startupName: "Miss\xF5es B\xF4nus",
    category: "Compartilhamento",
    relativeWeight: 35,
    timerMinutes: 10,
    estimatedTime: "10 min",
    requiresEvidence: true,
    evidenceType: "photo_or_video",
    maxVideoSeconds: 15,
    active: true
  },
  {
    id: "ms-2026-bonus-03",
    trackId: "bonus",
    sequenceOrder: 3,
    title: "Trio de inova\xE7\xE3o",
    description: "Encontre os tr\xEAs representantes das startups e tire uma foto com todos juntos em um \xFAnico registro.\n\nAten\xE7\xE3o: \xE9 necess\xE1rio que os tr\xEAs representantes estejam juntos na mesma foto. N\xE3o vale tirar fotos separadas com um representante de cada startup.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: uma foto in\xE9dita feita especificamente para esta miss\xE3o com os tr\xEAs representantes juntos.",
    startupId: "st-ex-devedor-2026",
    startupName: "Miss\xF5es B\xF4nus",
    category: "B\xF4nus",
    relativeWeight: 40,
    timerMinutes: 7,
    estimatedTime: "7 min",
    requiresEvidence: true,
    evidenceType: "photo",
    allowSharedEvidence: true,
    active: true
  },
  {
    id: "ms-2026-bonus-04",
    trackId: "bonus",
    sequenceOrder: 4,
    title: "Espalhe a novidade",
    description: "Publique um Story mostrando sua participa\xE7\xE3o no Global Summit e na din\xE2mica das startups. Marque os tr\xEAs perfis oficiais (@exdevedor, @signedu e @editoraescreva).",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: print do Story publicado marcando @exdevedor, @signedu e @editoraescreva.",
    startupId: "st-ex-devedor-2026",
    startupName: "Miss\xF5es B\xF4nus",
    category: "Compartilhamento",
    relativeWeight: 25,
    timerMinutes: 7,
    estimatedTime: "7 min",
    requiresEvidence: true,
    evidenceType: "print",
    active: true
  },
  {
    id: "ms-2026-bonus-05",
    trackId: "bonus",
    sequenceOrder: 5,
    title: "Conecte-se com as startups",
    description: "Siga os tr\xEAs perfis oficiais no Instagram (@exdevedor, @signedu e @editoraescreva) e envie um print que demonstre que est\xE1 seguindo todos eles.",
    completionCriteria: "Evid\xEAncia obrigat\xF3ria: um print mostrando os tr\xEAs perfis oficiais seguidos no Instagram.",
    startupId: "st-ex-devedor-2026",
    startupName: "Miss\xF5es B\xF4nus",
    category: "Compartilhamento",
    relativeWeight: 30,
    timerMinutes: 5,
    estimatedTime: "5 min",
    requiresEvidence: true,
    evidenceType: "print",
    active: true
  }
];
function ensureCatalogColumns(database) {
  const ensureCol = (table, col, def) => {
    const cols = database.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name.toLowerCase() === col.toLowerCase())) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
    }
  };
  ensureCol("startups", "instagram_url", "TEXT");
  ensureCol("startups", "logo_path", "TEXT");
  ensureCol("missions", "unlock_points", "INTEGER NOT NULL DEFAULT 20");
  ensureCol("missions", "completion_points", "INTEGER NOT NULL DEFAULT 180");
  ensureCol("missions", "max_speed_bonus", "INTEGER NOT NULL DEFAULT 50");
  ensureCol("missions", "sequence_order", "INTEGER");
  ensureCol("missions", "timer_minutes", "INTEGER");
  ensureCol("missions", "requires_evidence", "INTEGER NOT NULL DEFAULT 0");
  ensureCol("missions", "evidence_type", "TEXT");
  ensureCol("missions", "track_id", "TEXT");
  ensureCol("missions", "relative_weight", "INTEGER NOT NULL DEFAULT 10");
  ensureCol("missions", "max_video_seconds", "INTEGER");
  ensureCol("missions", "allow_shared_evidence", "INTEGER NOT NULL DEFAULT 0");
  ensureCol("missions", "is_surprise", "INTEGER NOT NULL DEFAULT 0");
  ensureCol("missions", "external_link", "TEXT");
  ensureCol("participant_missions", "submitted_at_ms", "INTEGER");
  ensureCol("mission_completions", "rejection_reason", "TEXT");
  ensureCol("mission_completions", "evidence_duration_seconds", "INTEGER");
  ensureCol("participants", "image_publicity_consent_version", "TEXT");
}
function seedOfficialCatalog2026InDb(database) {
  ensureCatalogColumns(database);
  database.exec("BEGIN IMMEDIATE TRANSACTION;");
  try {
    const officialStartupIds = OFFICIAL_STARTUPS_2026.map((s) => s.id);
    const startupPlaceholders = officialStartupIds.map(() => "?").join(", ");
    database.prepare(`UPDATE startups SET active = 0 WHERE id NOT IN (${startupPlaceholders})`).run(...officialStartupIds);
    const upsertStartup = database.prepare(`
      INSERT INTO startups (
        id, name, short_name, tagline, description, category,
        solution_presentation, booth_number, logo_text, available_points,
        active, is_configurable_guest, website, instagram_url, logo_path
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 0, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        short_name = excluded.short_name,
        tagline = excluded.tagline,
        description = excluded.description,
        category = excluded.category,
        solution_presentation = excluded.solution_presentation,
        booth_number = excluded.booth_number,
        logo_text = excluded.logo_text,
        active = 1,
        is_configurable_guest = 0,
        website = excluded.website,
        instagram_url = excluded.instagram_url,
        logo_path = excluded.logo_path
    `);
    for (const st of OFFICIAL_STARTUPS_2026) {
      upsertStartup.run(
        st.id,
        st.name,
        st.shortName,
        st.tagline,
        st.description,
        st.category,
        st.solutionPresentation,
        st.boothNumber,
        st.logoText,
        st.website || null,
        st.instagramUrl,
        st.logoPath
      );
    }
    const officialMissionIds = OFFICIAL_MISSIONS_2026.map((m) => m.id);
    const missionPlaceholders = officialMissionIds.map(() => "?").join(", ");
    database.prepare(
      `UPDATE missions SET active = 0, sequence_order = NULL WHERE id NOT IN (${missionPlaceholders})`
    ).run(...officialMissionIds);
    const upsertMission = database.prepare(`
      INSERT INTO missions (
        id, title, description, startup_id, startup_name, category,
        points, unlock_points, completion_points, max_speed_bonus,
        sequence_order, track_id, relative_weight, estimated_time,
        status, period, completion_criteria, active,
        qr_code_required, quiz_questions_json, timer_minutes,
        requires_evidence, evidence_type, max_video_seconds,
        allow_shared_evidence, external_link
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, ?, ?, ?, '24 a 26/11/2026', ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        startup_id = excluded.startup_id,
        startup_name = excluded.startup_name,
        category = excluded.category,
        sequence_order = excluded.sequence_order,
        track_id = excluded.track_id,
        relative_weight = excluded.relative_weight,
        estimated_time = excluded.estimated_time,
        status = excluded.status,
        completion_criteria = excluded.completion_criteria,
        active = excluded.active,
        timer_minutes = excluded.timer_minutes,
        requires_evidence = excluded.requires_evidence,
        evidence_type = excluded.evidence_type,
        max_video_seconds = excluded.max_video_seconds,
        allow_shared_evidence = excluded.allow_shared_evidence,
        external_link = excluded.external_link
    `);
    for (const m of OFFICIAL_MISSIONS_2026) {
      upsertMission.run(
        m.id,
        m.title,
        m.description,
        m.startupId,
        m.startupName,
        m.category,
        m.sequenceOrder,
        m.trackId,
        m.relativeWeight,
        m.estimatedTime,
        m.sequenceOrder === 1 ? "Dispon\xEDvel" : "Bloqueada",
        m.completionCriteria,
        m.active ? 1 : 0,
        m.timerMinutes,
        m.requiresEvidence ? 1 : 0,
        m.evidenceType,
        m.maxVideoSeconds ?? null,
        m.allowSharedEvidence ? 1 : 0,
        m.externalLink ?? null
      );
    }
    const scoringResult = recalculateCircuitMissionPointsInDb(database);
    const trackToStartup = {
      ex_devedor: "st-ex-devedor-2026",
      sign: "st-sign-2026",
      editora_escreva: "st-editora-escreva-2026"
    };
    for (const [trackId, startupId] of Object.entries(trackToStartup)) {
      const sumRow = database.prepare(
        `SELECT COALESCE(SUM(unlock_points + completion_points + max_speed_bonus), 0) AS total
           FROM missions
           WHERE track_id = ? AND active = 1`
      ).get(trackId);
      database.prepare("UPDATE startups SET available_points = ? WHERE id = ?").run(Number(sumRow.total || 0), startupId);
    }
    database.exec("COMMIT;");
    return {
      ok: true,
      startupsCount: OFFICIAL_STARTUPS_2026.length,
      missionsCount: OFFICIAL_MISSIONS_2026.length,
      activeMissionsCount: scoringResult.missionCount,
      scoringSummary: scoringResult.summary,
      updatedMissions: scoringResult.updatedMissions
    };
  } catch (err) {
    try {
      database.exec("ROLLBACK;");
    } catch {
    }
    throw err;
  }
}
var __filename = fileURLToPath2(import.meta.url);
if (process.argv[1] && path2.basename(process.argv[1]).toLowerCase() === "seedofficialcatalog2026.ts" && path2.resolve(process.argv[1]) === path2.resolve(__filename)) {
  const defaultProdDb = path2.resolve(path2.dirname(__filename), "../db/desafio_global.sqlite");
  const targetDbPath = process.env.DESAFIO_DB_PATH ? path2.resolve(process.env.DESAFIO_DB_PATH) : defaultProdDb;
  const isProdTarget = targetDbPath.toLowerCase() === defaultProdDb.toLowerCase();
  const hasExplicitConfirm = process.argv.includes("--confirm-production");
  if (isProdTarget && !hasExplicitConfirm) {
    console.error(
      "[BLOQUEADO] Para proteger o banco de produ\xE7\xE3o, execute primeiro em uma c\xF3pia via DESAFIO_DB_PATH=... ou passe --confirm-production ap\xF3s autoriza\xE7\xE3o expressa."
    );
    process.exit(1);
  }
  const db2 = new DatabaseSync(targetDbPath);
  try {
    const result = seedOfficialCatalog2026InDb(db2);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    db2.close();
  }
}

// server/db/dailyRanking.ts
var DAILY_AWARD_DAYS = [
  {
    eventDate: "2026-11-24",
    dayLabel: "Dia 1 \u2014 24/11/2026",
    dayStartMs: Date.parse("2026-11-24T00:00:00.000-03:00"),
    scheduledCloseAtMs: Date.parse("2026-11-24T16:30:00.000-03:00"),
    scheduledCloseLabel: "24/11/2026 \xE0s 16h30 (Bras\xEDlia)"
  },
  {
    eventDate: "2026-11-25",
    dayLabel: "Dia 2 \u2014 25/11/2026",
    dayStartMs: Date.parse("2026-11-25T00:00:00.000-03:00"),
    scheduledCloseAtMs: Date.parse("2026-11-25T16:30:00.000-03:00"),
    scheduledCloseLabel: "25/11/2026 \xE0s 16h30 (Bras\xEDlia)"
  },
  {
    eventDate: "2026-11-26",
    dayLabel: "Dia 3 \u2014 26/11/2026",
    dayStartMs: Date.parse("2026-11-26T00:00:00.000-03:00"),
    scheduledCloseAtMs: Date.parse("2026-11-26T16:30:00.000-03:00"),
    scheduledCloseLabel: "26/11/2026 \xE0s 16h30 (Bras\xEDlia)"
  }
];
function ensureDailyRankingSchema(targetDb) {
  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS daily_ranking_closures (
      event_date TEXT PRIMARY KEY,
      day_label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Aberto',
      scheduled_close_at_ms INTEGER NOT NULL,
      closed_at_ms INTEGER,
      winner_participant_id TEXT,
      winner_display_name TEXT,
      winner_avatar TEXT,
      winner_daily_points INTEGER NOT NULL DEFAULT 0,
      winner_last_mission_completed_at_ms INTEGER,
      snapshot_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TRIGGER IF NOT EXISTS trg_daily_ranking_closures_immutable_update
    BEFORE UPDATE ON daily_ranking_closures
    WHEN OLD.status = 'Encerrado'
    BEGIN
      SELECT RAISE(ABORT, 'DAILY_RANKING_ALREADY_CLOSED');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_daily_ranking_closures_immutable_delete
    BEFORE DELETE ON daily_ranking_closures
    WHEN OLD.status = 'Encerrado'
    BEGIN
      SELECT RAISE(ABORT, 'DAILY_RANKING_IMMUTABLE');
    END;
  `);
  const insertDay = targetDb.prepare(`
    INSERT OR IGNORE INTO daily_ranking_closures (
      event_date, day_label, status, scheduled_close_at_ms, snapshot_json
    ) VALUES (?, ?, 'Aberto', ?, '[]')
  `);
  for (const day of DAILY_AWARD_DAYS) {
    insertDay.run(day.eventDate, day.dayLabel, day.scheduledCloseAtMs);
  }
}
function resolveTransactionTimestampMs(createdAtMs, createdAtText) {
  if (createdAtMs !== null && createdAtMs !== void 0 && Number.isFinite(Number(createdAtMs))) {
    return Number(createdAtMs);
  }
  if (!createdAtText) return null;
  const text = String(createdAtText).trim();
  const brMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})[,\s]+(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (brMatch) {
    const [, dd, mm, yyyy, hh, min, sec = "00"] = brMatch;
    const parsed = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}.000-03:00`);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : parsed;
  }
  const isoNaive = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (isoNaive) {
    const [, yyyy, mm, dd, hh, min, sec = "00"] = isoNaive;
    const parsed = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}.000-03:00`);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}
var ELIGIBLE_DAILY_RANKING_SOURCE_TYPES = /* @__PURE__ */ new Set([
  "Miss\xE3o",
  "QR Code"
]);
function computeLiveDailyRanking(targetDb, dayConfig, currentUserId) {
  const participantsRows = targetDb.prepare(`
      SELECT id, name, nickname, avatar, show_nickname_in_public_ranking, status
      FROM participants
      WHERE UPPER(role) = 'PARTICIPANT' AND status = 'Ativo'
    `).all();
  const participantMap = new Map(participantsRows.map((p) => [p.id, p]));
  const extraMissionIds = new Set(
    targetDb.prepare("SELECT id FROM missions WHERE sequence_order IS NULL").all().map((m) => m.id)
  );
  const txRows = targetDb.prepare(`
      SELECT pt.id, pt.participant_id, pt.source_type, pt.points_delta, pt.created_at, pt.created_at_ms, pt.event_key, pt.mission_id
      FROM points_transactions pt
      INNER JOIN participants p ON p.id = pt.participant_id
      WHERE UPPER(p.role) = 'PARTICIPANT' AND p.status = 'Ativo'
    `).all();
  const legacyReversalKeys = /* @__PURE__ */ new Set();
  const reversedTxIds = /* @__PURE__ */ new Set();
  for (const tx of txRows) {
    if (!tx.event_key) continue;
    if (tx.event_key.startsWith("REVERSAL:")) {
      legacyReversalKeys.add(tx.event_key);
    } else if (tx.event_key.startsWith("REVERSAL_SIMULATION:") || tx.event_key.startsWith("REVERSAL_EVIDENCE:")) {
      const parts = tx.event_key.split(":");
      if (parts.length >= 3) {
        reversedTxIds.add(parts.slice(2).join(":"));
      }
    }
  }
  const dailyPointsByParticipant = /* @__PURE__ */ new Map();
  const lastCompletedMsByParticipant = /* @__PURE__ */ new Map();
  const completedCountByParticipant = /* @__PURE__ */ new Map();
  for (const tx of txRows) {
    if (!ELIGIBLE_DAILY_RANKING_SOURCE_TYPES.has(tx.source_type)) continue;
    const delta = Number(tx.points_delta);
    if (delta <= 0) continue;
    if (tx.event_key?.startsWith("REVERSAL")) continue;
    if (reversedTxIds.has(tx.id)) continue;
    if (tx.event_key && tx.event_key.startsWith("UNLOCK:")) {
      const suffix = tx.event_key.slice("UNLOCK:".length);
      if (legacyReversalKeys.has(`REVERSAL:${suffix}`)) continue;
    }
    const txMs = resolveTransactionTimestampMs(tx.created_at_ms, tx.created_at);
    if (txMs === null) continue;
    if (txMs < dayConfig.dayStartMs || txMs >= dayConfig.scheduledCloseAtMs) continue;
    dailyPointsByParticipant.set(
      tx.participant_id,
      (dailyPointsByParticipant.get(tx.participant_id) || 0) + delta
    );
    if (tx.mission_id && extraMissionIds.has(tx.mission_id) && !tx.event_key?.startsWith("UNLOCK") && !tx.event_key?.startsWith("SPEED_BONUS")) {
      const prev = lastCompletedMsByParticipant.get(tx.participant_id);
      if (prev === void 0 || txMs > prev) {
        lastCompletedMsByParticipant.set(tx.participant_id, txMs);
      }
      completedCountByParticipant.set(
        tx.participant_id,
        (completedCountByParticipant.get(tx.participant_id) || 0) + 1
      );
    }
  }
  const pmRows = targetDb.prepare(`
      SELECT pm.participant_id, pm.completed_at_ms
      FROM participant_missions pm
      INNER JOIN participants p ON p.id = pm.participant_id
      WHERE UPPER(p.role) = 'PARTICIPANT'
        AND p.status = 'Ativo'
        AND pm.status = 'Conclu\xEDda'
        AND pm.completed_at_ms IS NOT NULL
        AND pm.completed_at_ms >= ?
        AND pm.completed_at_ms < ?
        AND NOT EXISTS (
          SELECT 1
          FROM mission_completions mc
          WHERE mc.participant_id = pm.participant_id
            AND mc.mission_id = pm.mission_id
            AND mc.status = 'Rejeitada'
            AND mc.reversed_at IS NOT NULL
        )
    `).all(dayConfig.dayStartMs, dayConfig.scheduledCloseAtMs);
  for (const pm of pmRows) {
    const compMs = Number(pm.completed_at_ms);
    const prev = lastCompletedMsByParticipant.get(pm.participant_id);
    if (prev === void 0 || compMs > prev) {
      lastCompletedMsByParticipant.set(pm.participant_id, compMs);
    }
    completedCountByParticipant.set(
      pm.participant_id,
      (completedCountByParticipant.get(pm.participant_id) || 0) + 1
    );
  }
  const entries = [];
  for (const [participantId, dailyPoints] of dailyPointsByParticipant.entries()) {
    if (dailyPoints <= 0) continue;
    const p = participantMap.get(participantId);
    if (!p) continue;
    const displayName = Boolean(p.show_nickname_in_public_ranking) ? p.nickname : p.name;
    entries.push({
      participantId: p.id,
      displayName,
      avatar: p.avatar,
      dailyPoints,
      completedMissionsInDay: completedCountByParticipant.get(p.id) || 0,
      lastMissionCompletedAtMs: lastCompletedMsByParticipant.get(p.id) ?? null,
      isCurrentUser: currentUserId ? p.id === currentUserId : false
    });
  }
  entries.sort((a, b) => {
    if (b.dailyPoints !== a.dailyPoints) {
      return b.dailyPoints - a.dailyPoints;
    }
    const aMs = a.lastMissionCompletedAtMs ?? Number.MAX_SAFE_INTEGER;
    const bMs = b.lastMissionCompletedAtMs ?? Number.MAX_SAFE_INTEGER;
    if (aMs !== bMs) {
      return aMs - bMs;
    }
    return a.participantId.localeCompare(b.participantId);
  });
  return entries.map((entry, idx) => ({
    ...entry,
    position: idx + 1
  }));
}
function ensureDailyRankingsClosedUpTo(targetDb, nowMs = Date.now()) {
  const closedDates = [];
  const daysDue = DAILY_AWARD_DAYS.filter((day) => nowMs >= day.scheduledCloseAtMs);
  if (daysDue.length === 0) {
    return { closedDates };
  }
  const statusRows = targetDb.prepare("SELECT event_date, status FROM daily_ranking_closures").all();
  const statusByDate = new Map(statusRows.map((r) => [r.event_date, r.status]));
  for (const day of daysDue) {
    if (statusByDate.get(day.eventDate) === "Encerrado") {
      continue;
    }
    targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      const existing = targetDb.prepare("SELECT status FROM daily_ranking_closures WHERE event_date = ? LIMIT 1").get(day.eventDate);
      if (existing && existing.status === "Encerrado") {
        targetDb.exec("COMMIT;");
        continue;
      }
      const finalRanking = computeLiveDailyRanking(targetDb, day).map((entry) => ({
        position: entry.position,
        participantId: entry.participantId,
        displayName: entry.displayName,
        avatar: entry.avatar,
        dailyPoints: entry.dailyPoints,
        completedMissionsInDay: entry.completedMissionsInDay,
        lastMissionCompletedAtMs: entry.lastMissionCompletedAtMs
      }));
      const winner = finalRanking[0] || null;
      targetDb.prepare(`
          UPDATE daily_ranking_closures
          SET status = 'Encerrado',
              closed_at_ms = ?,
              winner_participant_id = ?,
              winner_display_name = ?,
              winner_avatar = ?,
              winner_daily_points = ?,
              winner_last_mission_completed_at_ms = ?,
              snapshot_json = ?
          WHERE event_date = ? AND status != 'Encerrado'
        `).run(
        nowMs,
        winner ? winner.participantId : null,
        winner ? winner.displayName : null,
        winner ? winner.avatar : null,
        winner ? winner.dailyPoints : 0,
        winner ? winner.lastMissionCompletedAtMs : null,
        JSON.stringify(finalRanking),
        day.eventDate
      );
      targetDb.exec("COMMIT;");
      closedDates.push(day.eventDate);
    } catch (err) {
      try {
        targetDb.exec("ROLLBACK;");
      } catch (_) {
      }
      throw err;
    }
  }
  return { closedDates };
}
function getDailyRankingsFromDb(targetDb, options) {
  const nowMs = options?.nowMs ?? Date.now();
  const currentUserId = options?.currentUserId;
  ensureDailyRankingsClosedUpTo(targetDb, nowMs);
  const closureRows = targetDb.prepare("SELECT * FROM daily_ranking_closures ORDER BY event_date ASC").all();
  const closureByDate = new Map(closureRows.map((r) => [r.event_date, r]));
  return DAILY_AWARD_DAYS.map((day) => {
    const row = closureByDate.get(day.eventDate);
    const isClosed = row?.status === "Encerrado";
    if (isClosed && row) {
      const parsedSnapshot = JSON.parse(row.snapshot_json || "[]").map(
        (entry) => ({
          ...entry,
          isCurrentUser: currentUserId ? entry.participantId === currentUserId : false
        })
      );
      return {
        eventDate: day.eventDate,
        dayLabel: day.dayLabel,
        status: "Encerrado",
        scheduledCloseAtMs: day.scheduledCloseAtMs,
        scheduledCloseLabel: day.scheduledCloseLabel,
        closedAtMs: row.closed_at_ms,
        winner: row.winner_participant_id ? {
          participantId: row.winner_participant_id,
          displayName: row.winner_display_name || "Participante",
          avatar: row.winner_avatar || "PS",
          dailyPoints: Number(row.winner_daily_points || 0),
          lastMissionCompletedAtMs: row.winner_last_mission_completed_at_ms
        } : null,
        ranking: parsedSnapshot
      };
    }
    const liveRanking = computeLiveDailyRanking(targetDb, day, currentUserId);
    return {
      eventDate: day.eventDate,
      dayLabel: day.dayLabel,
      status: "Aberto",
      scheduledCloseAtMs: day.scheduledCloseAtMs,
      scheduledCloseLabel: day.scheduledCloseLabel,
      closedAtMs: null,
      winner: null,
      ranking: liveRanking
    };
  });
}

// server/db/evidenceStorage.ts
import crypto2 from "node:crypto";
import fs3 from "node:fs";
import path3 from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";
var __filename2 = fileURLToPath3(import.meta.url);
var __dirname = path3.dirname(__filename2);
var DEFAULT_EVIDENCE_DIR = fs3.existsSync(path3.join(__dirname, "schema.sql")) ? path3.resolve(__dirname, "../storage/evidences") : fs3.existsSync(path3.join(__dirname, "server", "db", "schema.sql")) ? path3.resolve(__dirname, "server/storage/evidences") : path3.resolve(process.cwd(), "server/storage/evidences");
var EVIDENCE_STORAGE_DIR = process.env.DESAFIO_EVIDENCE_DIR ? path3.resolve(process.env.DESAFIO_EVIDENCE_DIR) : DEFAULT_EVIDENCE_DIR;
var MAX_EVIDENCE_SIZE_BYTES = 5 * 1024 * 1024;
var MAX_VIDEO_EVIDENCE_SIZE_BYTES = Number(
  process.env.MAX_VIDEO_EVIDENCE_BYTES || 25 * 1024 * 1024
);
var ALLOWED_FORMATS = [
  {
    canonicalExt: "jpg",
    extensions: [".jpg", ".jpeg"],
    mimeTypes: ["image/jpeg", "image/jpg"],
    isImage: true,
    isVideo: false,
    matchesMagicBytes: (buf) => buf.length >= 3 && buf[0] === 255 && buf[1] === 216 && buf[2] === 255
  },
  {
    canonicalExt: "png",
    extensions: [".png"],
    mimeTypes: ["image/png"],
    isImage: true,
    isVideo: false,
    matchesMagicBytes: (buf) => buf.length >= 8 && buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71 && buf[4] === 13 && buf[5] === 10 && buf[6] === 26 && buf[7] === 10
  },
  {
    canonicalExt: "webp",
    extensions: [".webp"],
    mimeTypes: ["image/webp"],
    isImage: true,
    isVideo: false,
    matchesMagicBytes: (buf) => buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP"
  },
  {
    canonicalExt: "pdf",
    extensions: [".pdf"],
    mimeTypes: ["application/pdf"],
    isImage: false,
    isVideo: false,
    matchesMagicBytes: (buf) => buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-"
  },
  {
    canonicalExt: "mp4",
    extensions: [".mp4"],
    mimeTypes: ["video/mp4"],
    isImage: false,
    isVideo: true,
    matchesMagicBytes: (buf) => buf.length >= 12 && buf.subarray(4, 8).toString("ascii") === "ftyp"
  },
  {
    canonicalExt: "mov",
    extensions: [".mov"],
    mimeTypes: ["video/quicktime", "video/mp4"],
    isImage: false,
    isVideo: true,
    matchesMagicBytes: (buf) => buf.length >= 12 && buf.subarray(4, 8).toString("ascii") === "ftyp"
  },
  {
    canonicalExt: "webm",
    extensions: [".webm"],
    mimeTypes: ["video/webm"],
    isImage: false,
    isVideo: true,
    matchesMagicBytes: (buf) => buf.length >= 4 && buf[0] === 26 && buf[1] === 69 && buf[2] === 223 && buf[3] === 163
  }
];
function extractMp4DurationSeconds(buf) {
  const findBox = (start, end, targetType) => {
    let offset = start;
    while (offset + 8 <= end) {
      let size = buf.readUInt32BE(offset);
      const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
      let headerSize = 8;
      if (size === 1) {
        if (offset + 16 > end) return null;
        size = Number(buf.readBigUInt64BE(offset + 8));
        headerSize = 16;
      } else if (size === 0) {
        size = end - offset;
      }
      if (size < headerSize || offset + size > end) return null;
      if (type === targetType) {
        return { dataStart: offset + headerSize, boxEnd: offset + size };
      }
      offset += size;
    }
    return null;
  };
  const moov = findBox(0, buf.length, "moov");
  if (!moov) return null;
  const mvhd = findBox(moov.dataStart, moov.boxEnd, "mvhd");
  if (!mvhd || mvhd.dataStart + 20 > mvhd.boxEnd) return null;
  const version = buf[mvhd.dataStart];
  if (version === 0) {
    const timescale = buf.readUInt32BE(mvhd.dataStart + 12);
    const duration = buf.readUInt32BE(mvhd.dataStart + 16);
    if (timescale <= 0) return null;
    return duration / timescale;
  }
  if (version === 1) {
    if (mvhd.dataStart + 32 > mvhd.boxEnd) return null;
    const timescale = buf.readUInt32BE(mvhd.dataStart + 20);
    const duration = Number(buf.readBigUInt64BE(mvhd.dataStart + 24));
    if (timescale <= 0) return null;
    return duration / timescale;
  }
  return null;
}
function extractWebmDurationSeconds(buf) {
  const readVint = (offset2, maskFirstBit) => {
    if (offset2 >= buf.length) return null;
    const first = buf[offset2];
    if (first === 0) return null;
    let length = 1;
    let mask = 128;
    while (length <= 8 && (first & mask) === 0) {
      mask >>= 1;
      length += 1;
    }
    if (length > 8 || offset2 + length > buf.length) return null;
    let value = maskFirstBit ? first & mask - 1 : first;
    for (let i = 1; i < length; i++) {
      value = value * 256 + buf[offset2 + i];
    }
    return { value, length };
  };
  const scanInfo = (start, end) => {
    let offset2 = start;
    let timecodeScale = 1e6;
    let rawDuration = null;
    while (offset2 < end) {
      const idVint = readVint(offset2, false);
      if (!idVint) break;
      offset2 += idVint.length;
      const sizeVint = readVint(offset2, true);
      if (!sizeVint) break;
      offset2 += sizeVint.length;
      const dataEnd = Math.min(end, offset2 + sizeVint.value);
      if (idVint.value === 2807729 && sizeVint.value > 0 && sizeVint.value <= 8) {
        let scale = 0;
        for (let i = offset2; i < dataEnd; i++) {
          scale = scale * 256 + buf[i];
        }
        if (scale > 0) timecodeScale = scale;
      } else if (idVint.value === 17545) {
        if (sizeVint.value === 4 && offset2 + 4 <= end) {
          rawDuration = buf.readFloatBE(offset2);
        } else if (sizeVint.value === 8 && offset2 + 8 <= end) {
          rawDuration = buf.readDoubleBE(offset2);
        }
      }
      offset2 = dataEnd;
    }
    if (rawDuration === null || !Number.isFinite(rawDuration) || rawDuration <= 0) {
      return null;
    }
    return rawDuration * timecodeScale / 1e9;
  };
  let offset = 0;
  while (offset < buf.length) {
    const idVint = readVint(offset, false);
    if (!idVint) break;
    offset += idVint.length;
    const sizeVint = readVint(offset, true);
    if (!sizeVint) break;
    offset += sizeVint.length;
    const isUnknownSize = sizeVint.value === Math.pow(2, 7 * sizeVint.length) - 1;
    const dataEnd = isUnknownSize ? buf.length : Math.min(buf.length, offset + sizeVint.value);
    if (idVint.value === 408125543) {
      let segOffset = offset;
      while (segOffset < dataEnd) {
        const childId = readVint(segOffset, false);
        if (!childId) break;
        segOffset += childId.length;
        const childSize = readVint(segOffset, true);
        if (!childSize) break;
        segOffset += childSize.length;
        const childEnd = Math.min(dataEnd, segOffset + childSize.value);
        if (childId.value === 357149030) {
          return scanInfo(segOffset, childEnd);
        }
        segOffset = childEnd;
      }
      return null;
    }
    offset = dataEnd;
  }
  return null;
}
function extractVideoDurationSeconds(buf, canonicalExt) {
  if (canonicalExt === "webm") {
    return extractWebmDurationSeconds(buf);
  }
  return extractMp4DurationSeconds(buf);
}
function sanitizeDisplayFileName(rawName) {
  const base = path3.basename(String(rawName || "evidencia")).replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, "_").trim();
  return base.slice(0, 120) || "evidencia";
}
function missionAcceptsVideo(requiredType) {
  return requiredType === "video" || requiredType === "photo_or_video";
}
function validateAndDetectEvidenceFile(params) {
  const { buffer, originalName, declaredMimeType, requiredType, maxVideoSeconds } = params;
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return {
      ok: false,
      httpStatus: 400,
      code: "EMPTY_FILE",
      error: "Nenhum arquivo v\xE1lido foi enviado."
    };
  }
  const safeDisplayName = sanitizeDisplayFileName(originalName);
  const ext = path3.extname(safeDisplayName).toLowerCase();
  const normMime = String(declaredMimeType || "").split(";")[0].trim().toLowerCase();
  const formatByExt = ALLOWED_FORMATS.find((f) => f.extensions.includes(ext));
  if (!formatByExt) {
    return {
      ok: false,
      httpStatus: 400,
      code: "UNSUPPORTED_EXTENSION",
      error: missionAcceptsVideo(requiredType) ? "Formato de arquivo n\xE3o permitido. Utilize MP4, MOV, WEBM, JPG, JPEG, PNG ou WEBP conforme a miss\xE3o." : "Formato de arquivo n\xE3o permitido. Utilize JPG, JPEG, PNG, WEBP ou PDF."
    };
  }
  if ((requiredType === "photo" || requiredType === "print") && !formatByExt.isImage) {
    return {
      ok: false,
      httpStatus: 400,
      code: "PHOTO_REQUIRED",
      error: requiredType === "print" ? "Esta miss\xE3o exige o envio de um print em imagem (JPG, JPEG, PNG ou WEBP)." : "Esta miss\xE3o exige o envio de uma foto (JPG, JPEG, PNG ou WEBP)."
    };
  }
  if (requiredType === "video" && !formatByExt.isVideo) {
    return {
      ok: false,
      httpStatus: 400,
      code: "VIDEO_REQUIRED",
      error: "Esta miss\xE3o exige obrigatoriamente o envio de um v\xEDdeo (MP4, MOV ou WEBM). N\xE3o \xE9 permitido substituir por foto ou texto."
    };
  }
  if (requiredType === "photo_or_video" && !formatByExt.isImage && !formatByExt.isVideo) {
    return {
      ok: false,
      httpStatus: 400,
      code: "PHOTO_OR_VIDEO_REQUIRED",
      error: "Esta miss\xE3o aceita foto/print (JPG, PNG, WEBP) ou v\xEDdeo (MP4, MOV, WEBM)."
    };
  }
  if ((requiredType === "file" || requiredType === "both") && formatByExt.isVideo) {
    return {
      ok: false,
      httpStatus: 400,
      code: "VIDEO_NOT_ALLOWED",
      error: "Esta miss\xE3o n\xE3o aceita v\xEDdeos. Envie JPG, JPEG, PNG, WEBP ou PDF."
    };
  }
  const effectiveMaxBytes = formatByExt.isVideo ? MAX_VIDEO_EVIDENCE_SIZE_BYTES : MAX_EVIDENCE_SIZE_BYTES;
  if (buffer.length > effectiveMaxBytes) {
    const limitMb = Math.round(effectiveMaxBytes / (1024 * 1024));
    return {
      ok: false,
      httpStatus: 413,
      code: "FILE_TOO_LARGE",
      error: `O arquivo excede o limite m\xE1ximo permitido de ${limitMb} MB.`
    };
  }
  if (!formatByExt.mimeTypes.includes(normMime)) {
    return {
      ok: false,
      httpStatus: 400,
      code: "MIME_MISMATCH",
      error: "O tipo MIME do arquivo n\xE3o corresponde \xE0 sua extens\xE3o."
    };
  }
  if (!formatByExt.matchesMagicBytes(buffer)) {
    return {
      ok: false,
      httpStatus: 400,
      code: "INVALID_FILE_SIGNATURE",
      error: "Conte\xFAdo do arquivo inv\xE1lido ou incompat\xEDvel com o formato declarado."
    };
  }
  let durationSeconds = null;
  if (formatByExt.isVideo) {
    const extracted = extractVideoDurationSeconds(
      buffer,
      formatByExt.canonicalExt
    );
    if (extracted !== null && Number.isFinite(extracted) && extracted > 0) {
      durationSeconds = Math.ceil(extracted);
    }
    if (maxVideoSeconds !== null && maxVideoSeconds !== void 0 && maxVideoSeconds > 0) {
      if (extracted === null || !Number.isFinite(extracted) || extracted <= 0) {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_VIDEO_METADATA",
          error: "N\xE3o foi poss\xEDvel verificar a dura\xE7\xE3o do v\xEDdeo enviado. Grave ou exporte o v\xEDdeo em MP4, MOV ou WEBM v\xE1lido."
        };
      }
      if (extracted > maxVideoSeconds + 1) {
        return {
          ok: false,
          httpStatus: 400,
          code: "VIDEO_DURATION_EXCEEDED",
          error: `O v\xEDdeo excede a dura\xE7\xE3o m\xE1xima permitida de ${maxVideoSeconds} segundos (dura\xE7\xE3o detectada: ${Math.ceil(extracted)}s).`
        };
      }
    }
  }
  const storedName = `${crypto2.randomUUID()}.${formatByExt.canonicalExt}`;
  const sha256 = crypto2.createHash("sha256").update(buffer).digest("hex");
  const canonicalMime = formatByExt.mimeTypes[0];
  return {
    ok: true,
    canonicalExt: formatByExt.canonicalExt,
    mimeType: canonicalMime,
    isImage: formatByExt.isImage,
    isVideo: formatByExt.isVideo,
    durationSeconds,
    safeDisplayName,
    storedName,
    sizeBytes: buffer.length,
    sha256
  };
}
function ensureEvidenceStorageDir(storageDir = EVIDENCE_STORAGE_DIR) {
  fs3.mkdirSync(storageDir, { recursive: true });
}
function saveEvidenceFileToDisk(buffer, storedName, storageDir = EVIDENCE_STORAGE_DIR) {
  ensureEvidenceStorageDir(storageDir);
  const fullPath = resolveSafeEvidenceFilePath(storedName, storageDir);
  fs3.writeFileSync(fullPath, buffer, { flag: "wx" });
  return fullPath;
}
function deleteEvidenceFileIfExists(storedName, storageDir = EVIDENCE_STORAGE_DIR) {
  try {
    const fullPath = resolveSafeEvidenceFilePath(storedName, storageDir);
    if (fs3.existsSync(fullPath)) {
      fs3.unlinkSync(fullPath);
    }
  } catch {
  }
}
function resolveSafeEvidenceFilePath(storedName, storageDir = EVIDENCE_STORAGE_DIR) {
  if (!/^[a-f0-9-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$/i.test(storedName)) {
    throw new Error("INVALID_STORED_EVIDENCE_NAME");
  }
  const resolvedDir = path3.resolve(storageDir);
  const fullPath = path3.resolve(resolvedDir, storedName);
  if (!fullPath.startsWith(resolvedDir + path3.sep)) {
    throw new Error("PATH_TRAVERSAL_BLOCKED");
  }
  return fullPath;
}

// server/db/database.ts
var __filename3 = fileURLToPath4(import.meta.url);
var __dirname2 = path4.dirname(__filename3);
var DB_DIR = fs4.existsSync(path4.join(__dirname2, "schema.sql")) ? __dirname2 : fs4.existsSync(path4.join(__dirname2, "server", "db", "schema.sql")) ? path4.join(__dirname2, "server", "db") : path4.resolve(process.cwd(), "server/db");
var DB_FILE_PATH = process.env.DESAFIO_DB_PATH ? path4.resolve(process.env.DESAFIO_DB_PATH) : path4.join(DB_DIR, "desafio_global.sqlite");
var SCHEMA_FILE_PATH = path4.join(DB_DIR, "schema.sql");
var sqliteInstance = null;
var isDatabaseClosed = false;
function getSqliteInstance() {
  if (!sqliteInstance) {
    if (isPostgresDriver(process.env)) {
      throw new Error(
        "[SQLite Guard] Tentativa bloqueada de abrir SQLite com DB_DRIVER=postgres ativo."
      );
    }
    fs4.mkdirSync(path4.dirname(DB_FILE_PATH), { recursive: true });
    sqliteInstance = new DatabaseSync2(DB_FILE_PATH);
    isDatabaseClosed = false;
  }
  return sqliteInstance;
}
var db = new Proxy({}, {
  get(_target, prop) {
    const instance = getSqliteInstance();
    const value = instance[prop];
    return typeof value === "function" ? value.bind(instance) : value;
  }
});
function closeDatabaseGracefully() {
  if (!sqliteInstance || isDatabaseClosed) {
    isDatabaseClosed = true;
    return { checkpointed: true, closed: true };
  }
  let checkpointed = false;
  try {
    sqliteInstance.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    checkpointed = true;
  } catch (err) {
    console.error("[SQLite] Aviso ao executar wal_checkpoint(TRUNCATE) no encerramento:", err);
  }
  try {
    sqliteInstance.close();
    isDatabaseClosed = true;
    return { checkpointed, closed: true };
  } catch (err) {
    console.error("[SQLite] Erro ao fechar conex\xE3o SQLite:", err);
    return { checkpointed, closed: false };
  }
}
var MAX_PARTICIPANT_POINTS = 1e3;
var CURRENT_PRIVACY_NOTICE_VERSION = "v1-2026-11";
function validatePrivacyNoticeAcceptance(payload) {
  if (payload.privacyNoticeAccepted !== true) {
    return {
      ok: false,
      httpStatus: 400,
      code: "PRIVACY_NOTICE_REQUIRED",
      error: "\xC9 obrigat\xF3rio declarar ci\xEAncia do Aviso de Privacidade antes de concluir o cadastro."
    };
  }
  return {
    ok: true,
    acceptedAt: (/* @__PURE__ */ new Date()).toISOString(),
    version: CURRENT_PRIVACY_NOTICE_VERSION
  };
}
var MISSION_UNLOCK_POINTS = 20;
var MISSION_COMPLETION_POINTS = 180;
var MISSION_MAX_SPEED_BONUS = 50;
var DEFAULT_MISSION_TIMER_MINUTES = 5;
var MIN_MISSION_TIMER_MINUTES = 1;
var MAX_MISSION_TIMER_MINUTES = 30;
function ensureColumnExists(tableName, columnName, columnDefinition) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
  const exists = cols.some((c) => c.name.toLowerCase() === columnName.toLowerCase());
  if (!exists) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition};`);
  }
}
function getMissionConfiguredDurationSeconds(missionId) {
  const missionRow = db.prepare("SELECT timer_minutes, timer_enabled FROM missions WHERE id = ? LIMIT 1").get(missionId);
  if (missionRow && missionRow.timer_enabled !== void 0 && missionRow.timer_enabled !== null && Number(missionRow.timer_enabled) === 0) {
    return 0;
  }
  if (missionRow && missionRow.timer_minutes !== null && missionRow.timer_minutes !== void 0) {
    const min = Math.max(
      MIN_MISSION_TIMER_MINUTES,
      Math.min(MAX_MISSION_TIMER_MINUTES, Math.trunc(Number(missionRow.timer_minutes)))
    );
    return min * 60;
  }
  const settingsRow = db.prepare("SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1").get();
  const globalMin = settingsRow?.default_mission_timer_minutes ? Math.max(
    MIN_MISSION_TIMER_MINUTES,
    Math.min(
      MAX_MISSION_TIMER_MINUTES,
      Math.trunc(Number(settingsRow.default_mission_timer_minutes))
    )
  ) : DEFAULT_MISSION_TIMER_MINUTES;
  return globalMin * 60;
}
function isTransactionReversedBySimulation(participantId, transactionId, targetDb = db) {
  const reversal = targetDb.prepare("SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1").get(`REVERSAL_SIMULATION:${participantId}:${transactionId}`);
  return Boolean(reversal);
}
function findActiveTransactionByEventKeys(participantId, eventKeys, targetDb = db) {
  const stmt = targetDb.prepare(
    "SELECT id, points_delta, event_key FROM points_transactions WHERE event_key = ? LIMIT 1"
  );
  for (const key of eventKeys) {
    const tx = stmt.get(key);
    if (tx && !isTransactionReversedBySimulation(participantId, tx.id, targetDb)) {
      return tx;
    }
  }
  return void 0;
}
function resolveNextIdempotentEventKey(participantId, baseEventKey, postReversalEventKey = `${baseEventKey}:POST_SIM_REV`, targetDb = db) {
  const existingBase = targetDb.prepare("SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1").get(baseEventKey);
  if (existingBase && isTransactionReversedBySimulation(participantId, existingBase.id, targetDb)) {
    return postReversalEventKey;
  }
  return baseEventKey;
}
function calculateParticipantReservedPoints(participantId) {
  const partRow = db.prepare("SELECT id, points FROM participants WHERE id = ? LIMIT 1").get(participantId);
  const currentPoints = partRow ? Number(partRow.points || 0) : 0;
  const seqMissions = db.prepare(`
      SELECT id, title, sequence_order, unlock_points, completion_points, max_speed_bonus
      FROM missions
      WHERE sequence_order IS NOT NULL AND active = 1
      ORDER BY sequence_order ASC
    `).all();
  const pmRows = db.prepare("SELECT * FROM participant_missions WHERE participant_id = ?").all(participantId);
  const pmByMissionId = /* @__PURE__ */ new Map();
  for (const pm of pmRows) {
    pmByMissionId.set(String(pm.mission_id), pm);
  }
  let totalReservedPoints = 0;
  const missionBreakdown = [];
  for (const m of seqMissions) {
    const pm = pmByMissionId.get(m.id);
    const seq = Number(m.sequence_order);
    const unlockTx = findActiveTransactionByEventKeys(participantId, [
      `UNLOCK:${participantId}:${m.id}`,
      `UNLOCK:${participantId}:${m.id}:POST_SIM_REV`
    ]);
    const reversalTx = db.prepare("SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1").get(`REVERSAL:${participantId}:${m.id}`);
    const validatedUnlockTx = findActiveTransactionByEventKeys(participantId, [
      `UNLOCK_VALIDATED:${participantId}:${m.id}`,
      `UNLOCK_VALIDATED:${participantId}:${m.id}:POST_SIM_REV`
    ]);
    const completeTx = findActiveTransactionByEventKeys(participantId, [
      `COMPLETE:${participantId}:${m.id}`,
      `COMPLETE:${participantId}:${m.id}:POST_SIM_REV`
    ]);
    const hasEffectiveUnlockPoints = Boolean(unlockTx) && !Boolean(reversalTx) || Boolean(validatedUnlockTx) || pm !== void 0 && Number(pm.unlock_points_awarded || 0) > 0;
    const isCompleted = Boolean(completeTx) || pm !== void 0 && (String(pm.status) === "Conclu\xEDda" || Number(pm.completion_points_awarded || 0) > 0);
    const missionUnlock = m.unlock_points !== null && m.unlock_points !== void 0 ? Number(m.unlock_points) : 0;
    const remainingUnlock = hasEffectiveUnlockPoints ? 0 : missionUnlock;
    const missionCompletion = m.completion_points !== null && m.completion_points !== void 0 ? Number(m.completion_points) : 0;
    const remainingCompletion = isCompleted ? 0 : missionCompletion;
    const maxBonus = m.max_speed_bonus !== null && m.max_speed_bonus !== void 0 ? Number(m.max_speed_bonus) : 0;
    const awardedBonus = pm ? Number(pm.speed_bonus_awarded || 0) : 0;
    const remainingSpeedBonus = isCompleted ? 0 : Math.max(0, maxBonus - awardedBonus);
    const totalMissionReserved = remainingUnlock + remainingCompletion + remainingSpeedBonus;
    totalReservedPoints += totalMissionReserved;
    let computedStatus = "Bloqueada";
    const isAvailableOrUnlocked = seq === 1 || pm !== void 0 && String(pm.status) !== "Bloqueada";
    if (isCompleted) {
      computedStatus = "Conclu\xEDda";
    } else if (isAvailableOrUnlocked) {
      computedStatus = pm ? String(pm.status) : "Dispon\xEDvel";
    }
    missionBreakdown.push({
      missionId: m.id,
      sequenceOrder: seq,
      title: m.title,
      status: computedStatus,
      remainingUnlock,
      remainingCompletion,
      remainingSpeedBonus,
      totalMissionReserved
    });
  }
  const freeMargin = Math.max(0, MAX_PARTICIPANT_POINTS - currentPoints - totalReservedPoints);
  return {
    participantId,
    currentPoints,
    maxPoints: MAX_PARTICIPANT_POINTS,
    totalReservedPoints,
    freeMargin,
    missionBreakdown
  };
}
function ensureParticipantFirstMissionUnlockedInDb(participantId) {
  const savepointName = `sp_unlock_${Date.now()}_${Math.random().toString(36).replace(/[^a-zA-Z0-9_]/g, "")}`;
  db.exec(`SAVEPOINT ${savepointName};`);
  try {
    const partRow = db.prepare("SELECT * FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1").get(participantId);
    if (!partRow) {
      db.exec(`RELEASE ${savepointName};`);
      return;
    }
    const seqMissions = db.prepare(
      "SELECT * FROM missions WHERE sequence_order IS NOT NULL AND active = 1 ORDER BY COALESCE(track_id, 'default') ASC, sequence_order ASC"
    ).all();
    if (seqMissions.length === 0) {
      db.exec(`RELEASE ${savepointName};`);
      return;
    }
    const nowMs = Date.now();
    for (const mRow of seqMissions) {
      const mId = String(mRow.id);
      const seqOrder = Number(mRow.sequence_order);
      if (seqOrder === 1) {
        db.prepare(`
          INSERT INTO participant_missions (
            id, participant_id, mission_id, sequence_order, status,
            unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
            speed_bonus_awarded, total_points_awarded
          ) VALUES (?, ?, ?, 1, 'Dispon\xEDvel', ?, 0, 0, 0, 0)
          ON CONFLICT(participant_id, mission_id) DO UPDATE SET
            status = CASE
              WHEN participant_missions.status IN ('Conclu\xEDda', 'Em andamento', 'Aguardando valida\xE7\xE3o')
                THEN participant_missions.status
              ELSE 'Dispon\xEDvel'
            END,
            unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, excluded.unlocked_at_ms)
        `).run(
          `pm-${participantId}-${mId}`,
          participantId,
          mId,
          nowMs
        );
      } else {
        db.prepare(`
          INSERT INTO participant_missions (
            id, participant_id, mission_id, sequence_order, status,
            unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
            speed_bonus_awarded, total_points_awarded
          ) VALUES (?, ?, ?, ?, 'Bloqueada', NULL, 0, 0, 0, 0)
          ON CONFLICT(participant_id, mission_id) DO NOTHING
        `).run(
          `pm-${participantId}-${mId}`,
          participantId,
          mId,
          seqOrder
        );
      }
    }
    db.exec(`RELEASE ${savepointName};`);
  } catch (err) {
    db.exec(`ROLLBACK TO ${savepointName};`);
    console.error(`[SQLite] Erro ao garantir disponibilidade da 1\xAA miss\xE3o para ${participantId}:`, err);
  }
}
function reconcileLegacyFirstMissionUnlockPointsInDb() {
  const savepointName = `sp_reconcile_${Date.now()}_${Math.random().toString(36).replace(/[^a-zA-Z0-9_]/g, "")}`;
  db.exec(`SAVEPOINT ${savepointName};`);
  try {
    const nowMs = Date.now();
    const nowStr = (/* @__PURE__ */ new Date()).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
    const legacyUnlockTxs = db.prepare(`
      SELECT pt.id as tx_id, pt.participant_id, pt.points_delta, pt.event_key,
             p.name as participant_name, p.points as current_points, p.completed_missions_count
      FROM points_transactions pt
      JOIN participants p ON p.id = pt.participant_id
      WHERE pt.event_key LIKE 'UNLOCK:%:ms-01'
        AND pt.points_delta = 20
        AND UPPER(p.role) = 'PARTICIPANT'
    `).all();
    for (const tx of legacyUnlockTxs) {
      const partId = String(tx.participant_id);
      const reversalEventKey = `REVERSAL:${partId}:ms-01`;
      const existingReversal = db.prepare(
        "SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1"
      ).get(reversalEventKey);
      if (existingReversal) {
        continue;
      }
      const completeTx = db.prepare(
        "SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1"
      ).get(`COMPLETE:${partId}:ms-01`);
      const pmRow = db.prepare(
        "SELECT status, completion_points_awarded FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
      ).get(partId, "ms-01");
      const hasCompletedMission1 = Boolean(completeTx) || pmRow && (String(pmRow.status) === "Conclu\xEDda" || Number(pmRow.completion_points_awarded) > 0);
      if (hasCompletedMission1) {
        continue;
      }
      const freshPart = db.prepare("SELECT id, name, points FROM participants WHERE id = ?").get(partId);
      if (!freshPart) continue;
      const prevBal = Number(freshPart.points || 0);
      const newBal = Math.max(0, prevBal - 20);
      const reversalDelta = newBal - prevBal;
      const reversalTxId = `tx-rev-${nowMs}-${Math.random().toString(36).replace(/[^a-zA-Z0-9_]/g, "").slice(0, 6)}`;
      const revInsertRes = db.prepare(`
        INSERT OR IGNORE INTO points_transactions (
          id, participant_id, participant_name, source_type, source_title,
          points_delta, previous_balance, new_balance, created_at, event_key, mission_id
        ) VALUES (?, ?, ?, 'Ajuste', 'Estorno: Desbloqueio antecipado da Miss\xE3o 1 (Regra Etapa 6)', ?, ?, ?, ?, ?, 'ms-01')
      `).run(
        reversalTxId,
        partId,
        String(freshPart.name),
        reversalDelta,
        prevBal,
        newBal,
        nowStr,
        reversalEventKey
      );
      if (Number(revInsertRes.changes) === 1) {
        db.prepare("UPDATE participants SET points = ? WHERE id = ?").run(newBal, partId);
        db.prepare(`
          UPDATE participant_missions
          SET unlock_points_awarded = 0,
              total_points_awarded = completion_points_awarded + speed_bonus_awarded
          WHERE participant_id = ? AND mission_id = 'ms-01'
        `).run(partId);
      }
    }
    db.exec(`RELEASE ${savepointName};`);
  } catch (err) {
    db.exec(`ROLLBACK TO ${savepointName};`);
    console.error("[SQLite] Erro ao executar estorno de desbloqueios antecipados da Miss\xE3o 1:", err);
    throw err;
  }
}
function provisionInitialAdminInDb(targetDb = db, env = process.env) {
  const envAdminEmail = env.ADMIN_INITIAL_EMAIL?.trim().toLowerCase();
  const envAdminPassword = env.ADMIN_INITIAL_PASSWORD;
  const envAdminName = env.ADMIN_INITIAL_NAME?.trim() || "Administrador Geral";
  if (!envAdminEmail || !envAdminPassword) {
    return "skipped_unconfigured";
  }
  if (envAdminPassword.length < 8) {
    console.warn(
      "[RBAC] ADMIN_INITIAL_PASSWORD deve possuir no m\xEDnimo 8 caracteres. Provisionamento ignorado."
    );
    return "skipped_weak_password";
  }
  const existingUser = targetDb.prepare("SELECT id FROM participants WHERE LOWER(email) = ?").get(envAdminEmail);
  if (existingUser) {
    console.log(
      `[RBAC] Conta existente preservada na inicializa\xE7\xE3o (sem redefini\xE7\xE3o autom\xE1tica de senha): ${envAdminEmail}`
    );
    return "skipped_existing";
  }
  const passwordHash = hashPassword(envAdminPassword);
  const adminId = `admin-${Date.now()}`;
  const initials = envAdminName.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const nowStr = (/* @__PURE__ */ new Date()).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  targetDb.prepare(`
      INSERT INTO participants (
        id, name, nickname, email, password_hash, role, avatar, points,
        ranking_position, completed_missions_count, visited_startups_json,
        registered_at, status,
        show_nickname_in_public_ranking, allow_activity_notifications,
        share_startup_interests, is_current_session
      ) VALUES (?, ?, ?, ?, ?, 'ADMIN', ?, 0, 1, 0, '[]', ?, 'Ativo', 1, 1, 0, 0)
    `).run(
    adminId,
    envAdminName,
    envAdminName.split(/\s+/)[0],
    envAdminEmail,
    passwordHash,
    initials || "AD",
    nowStr
  );
  console.log(`[RBAC] Primeira conta administrativa criada via ambiente: ${envAdminEmail}`);
  return "created";
}
function initializeDatabase() {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  const schemaSql = fs4.readFileSync(SCHEMA_FILE_PATH, "utf-8");
  db.exec(schemaSql);
  db.exec("BEGIN TRANSACTION;");
  try {
    db.prepare(
      "UPDATE participants SET role = 'PARTICIPANT' WHERE LOWER(role) = 'participant' OR role IS NULL OR TRIM(role) = ''"
    ).run();
    db.prepare("UPDATE participants SET role = 'ADMIN' WHERE LOWER(role) = 'admin'").run();
    const participantCols = db.prepare("PRAGMA table_info(participants)").all();
    if (!participantCols.some((c) => c.name === "startup_id")) {
      db.exec("ALTER TABLE participants ADD COLUMN startup_id TEXT;");
    }
    provisionInitialAdminInDb(db, process.env);
    const settingsCount = db.prepare("SELECT COUNT(*) as total FROM event_settings").get().total;
    if (settingsCount === 0) {
      db.prepare(`
        INSERT OR IGNORE INTO event_settings (
          id, event_name, edition_year, dates, location, city, description,
          active_period, scoring_rules_json, tie_breaker_criteria_json,
          rewards_enabled, rewards_legal_note, rewards_description
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        initialEventSettings.eventName,
        initialEventSettings.editionYear,
        initialEventSettings.dates,
        initialEventSettings.location,
        initialEventSettings.city,
        initialEventSettings.description,
        initialEventSettings.activePeriod,
        JSON.stringify(initialEventSettings.scoringRules),
        JSON.stringify(initialEventSettings.tieBreakerCriteria),
        initialEventSettings.rewardsEnabled ? 1 : 0,
        initialEventSettings.rewardsLegalNote,
        initialEventSettings.rewardsDescription
      );
    }
    const startupsCount = db.prepare("SELECT COUNT(*) as total FROM startups").get().total;
    if (startupsCount === 0) {
      const insertStartup = db.prepare(`
        INSERT OR IGNORE INTO startups (
          id, name, short_name, tagline, description, category,
          solution_presentation, booth_number, logo_text, available_points,
          active, is_configurable_guest, website
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of initialStartups) {
        insertStartup.run(
          s.id,
          s.name,
          s.shortName,
          s.tagline,
          s.description,
          s.category,
          s.solutionPresentation,
          s.boothNumber,
          s.logoText,
          s.availablePoints,
          s.active ? 1 : 0,
          s.isConfigurableGuest ? 1 : 0,
          s.website || null
        );
      }
    }
    const missionsCount = db.prepare("SELECT COUNT(*) as total FROM missions").get().total;
    if (missionsCount === 0) {
      const insertMission = db.prepare(`
        INSERT OR IGNORE INTO missions (
          id, title, description, startup_id, startup_name, category,
          points, estimated_time, status, period, completion_criteria,
          active, qr_code_required, quiz_questions_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const m of initialMissions) {
        insertMission.run(
          m.id,
          m.title,
          m.description,
          m.startupId,
          m.startupName,
          m.category,
          m.points,
          m.estimatedTime,
          m.status,
          m.period,
          m.completionCriteria,
          m.active ? 1 : 0,
          m.qrCodeRequired || null,
          m.quizQuestions ? JSON.stringify(m.quizQuestions) : null
        );
      }
    }
    const qrCount = db.prepare("SELECT COUNT(*) as total FROM qr_codes").get().total;
    if (qrCount === 0) {
      const insertQR = db.prepare(`
        INSERT OR IGNORE INTO qr_codes (
          id, code, label, startup_id, startup_name, mission_id,
          mission_title, points, scans_count, active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
      `);
      for (const q of initialQRCodes) {
        insertQR.run(
          q.id,
          q.code,
          q.label,
          q.startupId,
          q.startupName,
          q.missionId,
          q.missionTitle,
          q.points,
          q.active ? 1 : 0,
          q.createdAt
        );
      }
    }
    const govCount = db.prepare("SELECT COUNT(*) as total FROM governance_plans").get().total;
    if (govCount === 0) {
      const insertPlan = db.prepare(`
        INSERT OR IGNORE INTO governance_plans (
          id, code, name, objective, description, responsible,
          indicators, status, related_documents_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const plan of initialGovernancePlans) {
        insertPlan.run(
          plan.id,
          plan.code,
          plan.name,
          plan.objective,
          plan.description,
          plan.responsible,
          plan.indicators,
          plan.status,
          JSON.stringify(plan.relatedDocuments)
        );
      }
    }
    ensureColumnExists("missions", "unlock_points", "INTEGER NOT NULL DEFAULT 20");
    ensureColumnExists("missions", "completion_points", "INTEGER NOT NULL DEFAULT 180");
    ensureColumnExists("missions", "max_speed_bonus", "INTEGER NOT NULL DEFAULT 50");
    ensureColumnExists("missions", "sequence_order", "INTEGER");
    ensureColumnExists("missions", "track_id", "TEXT");
    ensureColumnExists("missions", "relative_weight", "INTEGER NOT NULL DEFAULT 10");
    ensureColumnExists("missions", "max_video_seconds", "INTEGER");
    ensureColumnExists("missions", "allow_shared_evidence", "INTEGER NOT NULL DEFAULT 0");
    ensureColumnExists("missions", "is_surprise", "INTEGER NOT NULL DEFAULT 0");
    ensureColumnExists("missions", "external_link", "TEXT");
    ensureColumnExists("missions", "required_evidence_count", "INTEGER NOT NULL DEFAULT 1");
    ensureColumnExists("missions", "available_from", "TEXT");
    ensureColumnExists("missions", "timer_enabled", "INTEGER NOT NULL DEFAULT 1");
    db.prepare(
      "UPDATE missions SET required_evidence_count = 3 WHERE id = 'ms-2026-bonus-05'"
    ).run();
    db.exec(`
      CREATE TABLE IF NOT EXISTS mission_completion_files (
        id TEXT PRIMARY KEY,
        completion_id TEXT NOT NULL,
        file_order INTEGER NOT NULL DEFAULT 1,
        file_name TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        duration_seconds INTEGER,
        created_at TEXT NOT NULL,
        FOREIGN KEY (completion_id) REFERENCES mission_completions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_mission_completion_files_completion
        ON mission_completion_files(completion_id, file_order);
      CREATE INDEX IF NOT EXISTS idx_mission_completion_files_sha256
        ON mission_completion_files(sha256);
    `);
    ensureColumnExists("startups", "instagram_url", "TEXT");
    ensureColumnExists("startups", "logo_path", "TEXT");
    ensureColumnExists("points_transactions", "event_key", "TEXT");
    ensureColumnExists("points_transactions", "mission_id", "TEXT");
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_points_tx_unique_event
      ON points_transactions(event_key)
      WHERE event_key IS NOT NULL;
    `);
    db.exec(`
      DELETE FROM qr_scans
      WHERE rowid NOT IN (
        SELECT MIN(rowid)
        FROM qr_scans
        GROUP BY qr_code_id, participant_id
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_scans_unique_participant
      ON qr_scans(qr_code_id, participant_id);
    `);
    const hasOfficialTracksCatalog = Number(
      db.prepare("SELECT COUNT(*) as total FROM missions WHERE track_id IS NOT NULL").get()?.total || 0
    ) > 0;
    if (!hasOfficialTracksCatalog) {
      db.prepare(
        "UPDATE startups SET available_points = 250 WHERE id IN ('st-tutu', 'st-escrevelab', 'st-futurize', 'st-convidada')"
      ).run();
      const sequentialMissionsConfig = [
        {
          id: "ms-01",
          seq: 1,
          status: "Dispon\xEDvel",
          criteria: "Miss\xE3o 01/04 \u2022 Desbloqueio: +20 pts | Conclus\xE3o (QR Code TUTU-2026): +180 pts."
        },
        {
          id: "ms-04",
          seq: 2,
          status: "Bloqueada",
          criteria: "Miss\xE3o 02/04 \u2022 Desbloqueada ap\xF3s concluir a Miss\xE3o 01 (+20 pts) | Conclus\xE3o (QR Code ESCREVE-PITCH): +180 pts."
        },
        {
          id: "ms-06",
          seq: 3,
          status: "Bloqueada",
          criteria: "Miss\xE3o 03/04 \u2022 Desbloqueada ap\xF3s concluir a Miss\xE3o 02 (+20 pts) | Conclus\xE3o (QR Code FUTURIZE-2030): +180 pts."
        },
        {
          id: "ms-08",
          seq: 4,
          status: "Bloqueada",
          criteria: "Miss\xE3o 04/04 \u2022 Desbloqueada ap\xF3s concluir a Miss\xE3o 03 (+20 pts) | Conclus\xE3o (QR Code SUMMIT-SURPRESA): +180 pts."
        }
      ];
      for (const cfg of sequentialMissionsConfig) {
        db.prepare(`
          UPDATE missions
          SET sequence_order = ?,
              points = ?,
              unlock_points = ?,
              completion_points = ?,
              max_speed_bonus = ?,
              status = ?,
              completion_criteria = ?,
              active = 1
          WHERE id = ?
        `).run(
          cfg.seq,
          MISSION_COMPLETION_POINTS,
          MISSION_UNLOCK_POINTS,
          MISSION_COMPLETION_POINTS,
          MISSION_MAX_SPEED_BONUS,
          cfg.status,
          cfg.criteria,
          cfg.id
        );
      }
      db.prepare(
        "UPDATE missions SET sequence_order = NULL, active = 0 WHERE id IN ('ms-02', 'ms-03', 'ms-05', 'ms-07')"
      ).run();
      db.prepare("UPDATE qr_codes SET points = ?").run(MISSION_COMPLETION_POINTS);
      db.prepare(
        "UPDATE qr_codes SET mission_id = 'ms-01', mission_title = 'Check-in no Estande Tutu (Ex Devedor)' WHERE id = 'qr-02'"
      ).run();
    }
    ensureColumnExists(
      "event_settings",
      "default_mission_timer_minutes",
      "INTEGER NOT NULL DEFAULT 5"
    );
    ensureColumnExists("participants", "phone", "TEXT");
    ensureColumnExists("participants", "image_publicity_consent", "INTEGER NOT NULL DEFAULT 0");
    ensureColumnExists("participants", "image_publicity_consent_updated_at", "TEXT");
    ensureColumnExists("participants", "image_publicity_consent_version", "TEXT");
    ensureColumnExists("participants", "privacy_notice_accepted", "INTEGER NOT NULL DEFAULT 0");
    ensureColumnExists("participants", "privacy_notice_accepted_at", "TEXT");
    ensureColumnExists("participants", "privacy_notice_version", "TEXT");
    ensureColumnExists("participants", "disqualified_at", "TEXT");
    ensureColumnExists("participants", "disqualified_by", "TEXT");
    ensureColumnExists("participants", "disqualification_reason", "TEXT");
    ensureColumnExists("points_transactions", "created_at_ms", "INTEGER");
    ensureColumnExists("points_transactions", "source_completion_id", "TEXT");
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_points_tx_unique_reversal_evidence
      ON points_transactions(event_key)
      WHERE event_key LIKE 'REVERSAL_EVIDENCE:%';
    `);
    ensureColumnExists("missions", "timer_minutes", "INTEGER");
    ensureColumnExists("missions", "requires_evidence", "INTEGER NOT NULL DEFAULT 0");
    ensureColumnExists("missions", "evidence_type", "TEXT");
    ensureColumnExists("mission_completions", "evidence_file_name", "TEXT");
    ensureColumnExists("mission_completions", "evidence_stored_name", "TEXT");
    ensureColumnExists("mission_completions", "evidence_mime_type", "TEXT");
    ensureColumnExists("mission_completions", "evidence_size_bytes", "INTEGER");
    ensureColumnExists("mission_completions", "evidence_sha256", "TEXT");
    ensureColumnExists("mission_completions", "evidence_duration_seconds", "INTEGER");
    ensureColumnExists("mission_completions", "rejection_reason", "TEXT");
    ensureColumnExists("mission_completions", "reviewed_by", "TEXT");
    ensureColumnExists("mission_completions", "reviewed_at", "TEXT");
    ensureColumnExists("mission_completions", "reversed_points", "INTEGER NOT NULL DEFAULT 0");
    ensureColumnExists("mission_completions", "reversed_at", "TEXT");
    db.exec(`
      CREATE TABLE IF NOT EXISTS winner_homologations (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL CHECK (scope IN ('GERAL', 'DIARIO')),
        event_date TEXT,
        participant_id TEXT NOT NULL,
        participant_name TEXT NOT NULL,
        points INTEGER NOT NULL,
        ranking_position INTEGER NOT NULL,
        evidence_summary_json TEXT NOT NULL,
        data_fingerprint TEXT NOT NULL,
        homologated_by TEXT NOT NULL,
        homologated_at TEXT NOT NULL,
        homologated_at_ms INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'Homologado' CHECK (status IN ('Homologado', 'Invalidado')),
        invalidated_reason TEXT,
        invalidated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_winner_homologations_scope
      ON winner_homologations(scope, event_date, status);
    `);
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_mission_completions_sha256
      ON mission_completions(evidence_sha256)
      WHERE evidence_sha256 IS NOT NULL;
    `);
    const legacyActiveDuplicate = db.prepare(
      `SELECT participant_id, mission_id, COUNT(*) as total
         FROM mission_completions
         WHERE status IN ('Pendente', 'Aprovada')
         GROUP BY participant_id, mission_id
         HAVING total > 1
         LIMIT 1`
    ).get();
    if (!legacyActiveDuplicate) {
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_mission_completions_active_unique
        ON mission_completions(participant_id, mission_id)
        WHERE status IN ('Pendente', 'Aprovada');
      `);
    }
    ensureColumnExists("participant_missions", "duration_seconds", "INTEGER");
    ensureColumnExists("participant_missions", "target_end_at_ms", "INTEGER");
    ensureColumnExists("participant_missions", "submitted_at_ms", "INTEGER");
    db.prepare("UPDATE participants SET points = ? WHERE points > ?").run(
      MAX_PARTICIPANT_POINTS,
      MAX_PARTICIPANT_POINTS
    );
    const existingParticipants = db.prepare("SELECT id FROM participants WHERE UPPER(role) = 'PARTICIPANT'").all();
    for (const p of existingParticipants) {
      ensureParticipantFirstMissionUnlockedInDb(p.id);
    }
    reconcileLegacyFirstMissionUnlockPointsInDb();
    recalculateRankingsInDb();
    db.exec("COMMIT;");
    const officialTracksCount = Number(
      db.prepare("SELECT COUNT(*) as total FROM missions WHERE track_id IS NOT NULL").get()?.total || 0
    );
    if (officialTracksCount === 0) {
      seedOfficialCatalog2026InDb(db);
      db.prepare(
        "UPDATE missions SET required_evidence_count = 3 WHERE id = 'ms-2026-bonus-05'"
      ).run();
      console.log(
        "[SQLite] Cat\xE1logo Oficial 2026 (3 startups e 14 miss\xF5es em 4 trilhas) aplicado automaticamente."
      );
    }
    db.prepare(`
      UPDATE missions
      SET description = ?,
          completion_criteria = ?,
          requires_evidence = 1,
          evidence_type = 'print',
          external_link = COALESCE(external_link, 'https://tutu.exdevedor.com/login')
      WHERE id = 'ms-2026-exdev-03'
        AND (evidence_type = 'text' OR completion_criteria LIKE '%print da tela do Tutu%')
    `).run(
      "Fa\xE7a uma pergunta ao Tutu sobre organiza\xE7\xE3o financeira e envie um print da intera\xE7\xE3o com o Tutu.",
      "Evid\xEAncia obrigat\xF3ria: print da intera\xE7\xE3o com o Tutu. Restri\xE7\xE3o: n\xE3o exponha dados financeiros ou informa\xE7\xF5es pessoais sens\xEDveis."
    );
    ensureDailyRankingSchema(db);
    ensureDailyRankingsClosedUpTo(db);
    ensureEvidenceStorageDir();
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {
    }
    console.error("[SQLite] Erro ao verificar inicializa\xE7\xE3o do banco:", err);
    throw err;
  }
}
function mapParticipantRow(row) {
  const rawRole = String(row.role || "PARTICIPANT").toUpperCase();
  const role = rawRole === "ADMIN" ? "ADMIN" : rawRole === "STARTUP" ? "STARTUP" : "PARTICIPANT";
  return {
    id: String(row.id),
    name: String(row.name),
    nickname: String(row.nickname),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role,
    startupId: row.startup_id ? String(row.startup_id) : null,
    avatar: String(row.avatar),
    points: Number(row.points),
    rankingPosition: Number(row.ranking_position),
    completedMissionsCount: Number(row.completed_missions_count),
    visitedStartupsIds: JSON.parse(String(row.visited_startups_json || "[]")),
    registeredAt: String(row.registered_at),
    status: row.status,
    disqualifiedAt: row.disqualified_at ? String(row.disqualified_at) : null,
    disqualifiedBy: row.disqualified_by ? String(row.disqualified_by) : null,
    disqualificationReason: row.disqualification_reason ? String(row.disqualification_reason) : null,
    privacyPreferences: {
      showNicknameInPublicRanking: Boolean(row.show_nickname_in_public_ranking),
      allowActivityNotifications: Boolean(row.allow_activity_notifications),
      shareStartupInterests: Boolean(row.share_startup_interests)
    },
    imagePublicityConsent: Boolean(row.image_publicity_consent),
    imagePublicityConsentUpdatedAt: row.image_publicity_consent_updated_at ? String(row.image_publicity_consent_updated_at) : null,
    imagePublicityConsentVersion: row.image_publicity_consent_version ? String(row.image_publicity_consent_version) : null,
    privacyNoticeAccepted: Boolean(row.privacy_notice_accepted),
    privacyNoticeAcceptedAt: row.privacy_notice_accepted_at ? String(row.privacy_notice_accepted_at) : null,
    privacyNoticeVersion: row.privacy_notice_version ? String(row.privacy_notice_version) : null
  };
}
function mapStartupRow(row) {
  return {
    id: String(row.id),
    name: String(row.name),
    shortName: String(row.short_name),
    tagline: String(row.tagline),
    description: String(row.description),
    category: String(row.category),
    solutionPresentation: String(row.solution_presentation),
    boothNumber: String(row.booth_number),
    logoText: String(row.logo_text),
    availablePoints: Number(row.available_points),
    active: Boolean(row.active),
    isConfigurableGuest: Boolean(row.is_configurable_guest),
    website: row.website ? String(row.website) : void 0,
    instagramUrl: row.instagram_url ? String(row.instagram_url) : void 0,
    logoPath: row.logo_path ? String(row.logo_path) : void 0
  };
}
function mapMissionRow(row) {
  const validEvidenceTypes = /* @__PURE__ */ new Set([
    "photo",
    "print",
    "video",
    "photo_or_video",
    "text",
    "file",
    "both"
  ]);
  const rawEvType = row.evidence_type ? String(row.evidence_type) : "";
  return {
    id: String(row.id),
    title: String(row.title),
    description: String(row.description),
    startupId: String(row.startup_id),
    startupName: String(row.startup_name),
    category: row.category,
    points: Number(row.points),
    estimatedTime: String(row.estimated_time),
    status: row.status,
    period: String(row.period),
    completionCriteria: String(row.completion_criteria),
    active: Boolean(row.active),
    qrCodeRequired: row.qr_code_required ? String(row.qr_code_required) : void 0,
    quizQuestions: row.quiz_questions_json ? JSON.parse(String(row.quiz_questions_json)) : void 0,
    timerMinutes: row.timer_minutes !== null && row.timer_minutes !== void 0 ? Number(row.timer_minutes) : null,
    timerEnabled: row.timer_enabled === void 0 || row.timer_enabled === null ? true : Boolean(row.timer_enabled),
    sequenceOrder: row.sequence_order !== null && row.sequence_order !== void 0 ? Number(row.sequence_order) : void 0,
    trackId: row.track_id ? String(row.track_id) : null,
    relativeWeight: row.relative_weight !== null && row.relative_weight !== void 0 ? Number(row.relative_weight) : 10,
    unlockPoints: row.unlock_points !== null && row.unlock_points !== void 0 ? Number(row.unlock_points) : void 0,
    completionPoints: row.completion_points !== null && row.completion_points !== void 0 ? Number(row.completion_points) : void 0,
    maxSpeedBonus: row.max_speed_bonus !== null && row.max_speed_bonus !== void 0 ? Number(row.max_speed_bonus) : void 0,
    requiresEvidence: Boolean(row.requires_evidence),
    evidenceType: validEvidenceTypes.has(rawEvType) ? rawEvType : void 0,
    requiredEvidenceCount: row.required_evidence_count !== null && row.required_evidence_count !== void 0 ? Math.max(1, Number(row.required_evidence_count)) : 1,
    maxVideoSeconds: row.max_video_seconds !== null && row.max_video_seconds !== void 0 ? Number(row.max_video_seconds) : null,
    allowSharedEvidence: Boolean(row.allow_shared_evidence),
    externalLink: row.external_link ? String(row.external_link) : void 0,
    availableFrom: row.available_from ? String(row.available_from) : null
  };
}
function isMissionBeforeAvailableFrom(availableFrom, nowMs = Date.now()) {
  if (availableFrom === null || availableFrom === void 0) {
    return { blocked: false, availableFromIso: null, availableFromMs: null };
  }
  const trimmed = String(availableFrom).trim();
  if (!trimmed) {
    return { blocked: false, availableFromIso: null, availableFromMs: null };
  }
  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) {
    return { blocked: false, availableFromIso: trimmed, availableFromMs: null };
  }
  return {
    blocked: nowMs < parsedMs,
    availableFromIso: trimmed,
    availableFromMs: parsedMs
  };
}
function mapQRCodeRow(row) {
  return {
    id: String(row.id),
    code: String(row.code),
    label: String(row.label),
    startupId: String(row.startup_id),
    startupName: String(row.startup_name),
    missionId: String(row.mission_id),
    missionTitle: String(row.mission_title),
    points: Number(row.points),
    scansCount: Number(row.scans_count),
    active: Boolean(row.active),
    createdAt: String(row.created_at)
  };
}
function getEvidenceFilesForCompletions(completionIds, targetDb = db) {
  const result = /* @__PURE__ */ new Map();
  const uniqueIds = Array.from(new Set(completionIds.filter(Boolean)));
  if (uniqueIds.length === 0) return result;
  const placeholders = uniqueIds.map(() => "?").join(", ");
  const rows = targetDb.prepare(
    `SELECT id, completion_id, file_order, file_name, mime_type, size_bytes, duration_seconds, created_at
       FROM mission_completion_files
       WHERE completion_id IN (${placeholders})
       ORDER BY completion_id ASC, file_order ASC, rowid ASC`
  ).all(...uniqueIds);
  for (const r of rows) {
    const completionId = String(r.completion_id);
    const id = String(r.id);
    const list = result.get(completionId) || [];
    list.push({
      id,
      completionId,
      fileOrder: Number(r.file_order || list.length + 1),
      fileName: String(r.file_name),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes || 0),
      durationSeconds: r.duration_seconds !== null && r.duration_seconds !== void 0 ? Number(r.duration_seconds) : null,
      createdAt: r.created_at ? String(r.created_at) : void 0,
      url: `/api/evidences/${completionId}/files/${id}`
    });
    result.set(completionId, list);
  }
  return result;
}
var BRASILIA_DATE_KEY_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});
function resolveSubmissionDateKeyBrasilia(submittedAt, recordId) {
  const text = String(submittedAt || "").trim();
  const brMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    return `${yyyy}-${mm}-${dd}`;
  }
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsedMs = Date.parse(text);
    if (!Number.isNaN(parsedMs)) {
      return BRASILIA_DATE_KEY_FORMATTER.format(new Date(parsedMs));
    }
  }
  const isoDateMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoDateMatch) {
    const [, yyyy, mm, dd] = isoDateMatch;
    return `${yyyy}-${mm}-${dd}`;
  }
  const idMatch = String(recordId || "").match(/^val-(\d{12,14})-/);
  if (idMatch) {
    const ms = Number(idMatch[1]);
    if (Number.isFinite(ms) && ms > 0) {
      return BRASILIA_DATE_KEY_FORMATTER.format(new Date(ms));
    }
  }
  return null;
}
function mapValidationRow(row, evidenceFiles) {
  const files = evidenceFiles && evidenceFiles.length > 0 ? evidenceFiles : void 0;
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
    evidenceFileName: row.evidence_file_name ? String(row.evidence_file_name) : void 0,
    evidenceMimeType: row.evidence_mime_type ? String(row.evidence_mime_type) : void 0,
    evidenceSizeBytes: row.evidence_size_bytes !== null && row.evidence_size_bytes !== void 0 ? Number(row.evidence_size_bytes) : void 0,
    evidenceDurationSeconds: row.evidence_duration_seconds !== null && row.evidence_duration_seconds !== void 0 ? Number(row.evidence_duration_seconds) : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reversedPoints: row.reversed_points !== null && row.reversed_points !== void 0 ? Number(row.reversed_points) : 0,
    reversedAt: row.reversed_at ? String(row.reversed_at) : null,
    trackId: row.track_id ? String(row.track_id) : null,
    hasFile: Boolean(row.evidence_stored_name) || Boolean(files && files.length > 0),
    evidenceFiles: files,
    pointsAwarded: Number(row.points_awarded),
    status: row.status
  };
}
function mapHomologationRow(row) {
  let evidenceSummary = { total: 0, approved: 0, pending: 0, rejected: 0 };
  try {
    const parsed = JSON.parse(String(row.evidence_summary_json || "{}"));
    evidenceSummary = {
      total: Number(parsed.total || 0),
      approved: Number(parsed.approved || 0),
      pending: Number(parsed.pending || 0),
      rejected: Number(parsed.rejected || 0)
    };
  } catch {
  }
  return {
    id: String(row.id),
    scope: String(row.scope),
    eventDate: row.event_date ? String(row.event_date) : null,
    participantId: String(row.participant_id),
    participantName: String(row.participant_name),
    points: Number(row.points || 0),
    rankingPosition: Number(row.ranking_position || 1),
    evidenceSummary,
    dataFingerprint: String(row.data_fingerprint),
    homologatedBy: String(row.homologated_by),
    homologatedAt: String(row.homologated_at),
    homologatedAtMs: Number(row.homologated_at_ms || 0),
    status: String(row.status),
    invalidatedReason: row.invalidated_reason ? String(row.invalidated_reason) : null,
    invalidatedAt: row.invalidated_at ? String(row.invalidated_at) : null
  };
}
function mapTransactionRow(row) {
  return {
    id: String(row.id),
    participantId: String(row.participant_id),
    participantName: String(row.participant_name),
    sourceType: row.source_type,
    sourceTitle: String(row.source_title),
    pointsDelta: Number(row.points_delta),
    previousBalance: Number(row.previous_balance),
    newBalance: Number(row.new_balance),
    createdAt: String(row.created_at)
  };
}
function mapEventSettingsRow(row, activeMissionTimerFlags) {
  return {
    eventName: String(row.event_name),
    editionYear: Number(row.edition_year),
    dates: String(row.dates),
    location: String(row.location),
    city: String(row.city),
    description: String(row.description),
    activePeriod: String(row.active_period),
    scoringRules: JSON.parse(String(row.scoring_rules_json || "[]")),
    tieBreakerCriteria: JSON.parse(String(row.tie_breaker_criteria_json || "[]")),
    rewardsEnabled: Boolean(row.rewards_enabled),
    rewardsLegalNote: String(row.rewards_legal_note),
    rewardsDescription: String(row.rewards_description),
    defaultMissionTimerMinutes: Number(row.default_mission_timer_minutes || 5),
    timersEnabled: resolveEventTimersEnabled({
      eventSettingsRow: row,
      activeMissionTimerFlags
    })
  };
}
function mapGovernancePlanRow(row) {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    objective: String(row.objective),
    description: String(row.description),
    responsible: String(row.responsible),
    indicators: String(row.indicators),
    status: row.status,
    relatedDocuments: JSON.parse(String(row.related_documents_json || "[]"))
  };
}
function recalculateRankingsInDb() {
  const rows = db.prepare(
    "SELECT id FROM participants WHERE UPPER(role) = 'PARTICIPANT' ORDER BY points DESC, completed_missions_count DESC, registered_at ASC"
  ).all();
  const updateRank = db.prepare("UPDATE participants SET ranking_position = ? WHERE id = ?");
  rows.forEach((r, idx) => {
    updateRank.run(idx + 1, r.id);
  });
}
function getPublicRankingFromDb(currentUserId) {
  recalculateRankingsInDb();
  const rows = db.prepare(
    "SELECT * FROM participants WHERE status = 'Ativo' AND UPPER(role) = 'PARTICIPANT' ORDER BY ranking_position ASC"
  ).all();
  return rows.map((row) => {
    const p = mapParticipantRow(row);
    const isCurrentUser = Boolean(currentUserId && p.id === currentUserId);
    return {
      position: p.rankingPosition,
      participantId: p.id,
      displayName: p.privacyPreferences.showNicknameInPublicRanking ? p.nickname : p.name,
      avatar: p.avatar,
      points: p.points,
      completedMissionsCount: p.completedMissionsCount,
      isCurrentUser
    };
  });
}
var OFFICIAL_EVENT_DAYS = [
  { date: "2026-11-24", label: "Dia 1 \u2014 24/11 (Ter)" },
  { date: "2026-11-25", label: "Dia 2 \u2014 25/11 (Qua)" },
  { date: "2026-11-26", label: "Dia 3 \u2014 26/11 (Qui)" }
];
var BRASILIA_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});
function formatMsToBrasiliaDate(ms) {
  if (!Number.isFinite(ms)) return null;
  return BRASILIA_DATE_FORMATTER.format(new Date(ms));
}
function parseStoredDateToBrasiliaIso(raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text) return null;
  const brMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    return `${yyyy}-${mm}-${dd}`;
  }
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsedMs = Date.parse(text);
    return Number.isNaN(parsedMs) ? null : formatMsToBrasiliaDate(parsedMs);
  }
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return `${yyyy}-${mm}-${dd}`;
  }
  return null;
}
function getAdminMetricsFromDb(targetDb = db, nowMs = Date.now()) {
  const allParticipantRows = targetDb.prepare("SELECT * FROM participants WHERE UPPER(role) = 'PARTICIPANT'").all().map(mapParticipantRow);
  const participantIdSet = new Set(allParticipantRows.map((p) => p.id));
  const totalParticipants = allParticipantRows.length;
  const completedMissions = allParticipantRows.reduce(
    (acc, p) => acc + Number(p.completedMissionsCount || 0),
    0
  );
  const totalPointsDistributed = allParticipantRows.reduce(
    (acc, p) => acc + Number(p.points || 0),
    0
  );
  const qrCodesScanned = targetDb.prepare("SELECT COALESCE(SUM(scans_count), 0) as total FROM qr_codes").get().total;
  const registeredStartups = targetDb.prepare("SELECT COUNT(*) as total FROM startups").get().total;
  const missionsRows = targetDb.prepare("SELECT id, title, startup_id, startup_name, track_id, category, points, active FROM missions").all();
  const missionById = new Map(missionsRows.map((m) => [m.id, m]));
  const pmRows = targetDb.prepare(`
      SELECT pm.*
      FROM participant_missions pm
      INNER JOIN participants p ON p.id = pm.participant_id
      WHERE UPPER(p.role) = 'PARTICIPANT'
    `).all();
  const qrScanRows = targetDb.prepare(`
      SELECT qs.participant_id, qs.scanned_at, q.startup_id
      FROM qr_scans qs
      INNER JOIN participants p ON p.id = qs.participant_id
      LEFT JOIN qr_codes q ON q.id = qs.qr_code_id
      WHERE UPPER(p.role) = 'PARTICIPANT'
    `).all();
  const completionRows = targetDb.prepare(`
      SELECT mc.participant_id, mc.startup_id, mc.submitted_at
      FROM mission_completions mc
      INNER JOIN participants p ON p.id = mc.participant_id
      WHERE UPPER(p.role) = 'PARTICIPANT'
    `).all();
  const txRows = targetDb.prepare(`
      SELECT pt.id, pt.participant_id, pt.source_type, pt.points_delta, pt.created_at, pt.event_key, pt.mission_id
      FROM points_transactions pt
      INNER JOIN participants p ON p.id = pt.participant_id
      WHERE UPPER(p.role) = 'PARTICIPANT'
    `).all();
  const legacyReversalKeys = /* @__PURE__ */ new Set();
  const simulationReversedTxIds = /* @__PURE__ */ new Set();
  for (const tx of txRows) {
    if (!tx.event_key) continue;
    if (tx.event_key.startsWith("REVERSAL:")) {
      legacyReversalKeys.add(tx.event_key);
    } else if (tx.event_key.startsWith("REVERSAL_SIMULATION:")) {
      const parts = tx.event_key.split(":");
      if (parts.length >= 3) {
        simulationReversedTxIds.add(parts.slice(2).join(":"));
      }
    }
  }
  const isEffectivePositiveCredit = (tx) => {
    if (Number(tx.points_delta) <= 0) return false;
    if (tx.event_key?.startsWith("REVERSAL")) return false;
    if (simulationReversedTxIds.has(tx.id)) return false;
    if (tx.event_key && tx.event_key.startsWith("UNLOCK:")) {
      const suffix = tx.event_key.slice("UNLOCK:".length);
      if (legacyReversalKeys.has(`REVERSAL:${suffix}`)) return false;
    }
    return true;
  };
  const isMissionExpired = (pm) => {
    if (pm.status === "Bloqueada") return false;
    if (pm.target_end_at_ms === null || pm.target_end_at_ms === void 0) return false;
    const targetEnd = Number(pm.target_end_at_ms);
    if (pm.completed_at_ms !== null && pm.completed_at_ms !== void 0) {
      return Number(pm.completed_at_ms) > targetEnd;
    }
    return pm.status !== "Conclu\xEDda" && nowMs > targetEnd;
  };
  const activeParticipantIds = /* @__PURE__ */ new Set();
  for (const p of allParticipantRows) {
    if (Number(p.points || 0) > 0 || Number(p.completedMissionsCount || 0) > 0) {
      activeParticipantIds.add(p.id);
    }
  }
  for (const pm of pmRows) {
    if (pm.started_at_ms !== null || pm.status === "Conclu\xEDda") {
      activeParticipantIds.add(pm.participant_id);
    }
  }
  for (const scan of qrScanRows) {
    if (participantIdSet.has(scan.participant_id)) {
      activeParticipantIds.add(scan.participant_id);
    }
  }
  for (const comp of completionRows) {
    if (participantIdSet.has(comp.participant_id)) {
      activeParticipantIds.add(comp.participant_id);
    }
  }
  const activeParticipants = activeParticipantIds.size;
  const inactiveParticipants = Math.max(0, totalParticipants - activeParticipants);
  const participationRate = totalParticipants > 0 ? Number((activeParticipants / totalParticipants * 100).toFixed(1)) : 0;
  let startedMissions = 0;
  let completedOfficialMissions = 0;
  let expiredMissions = 0;
  let elapsedSum = 0;
  let elapsedCount = 0;
  let totalSpeedBonusAwarded = 0;
  for (const pm of pmRows) {
    if (pm.started_at_ms !== null) {
      startedMissions += 1;
    }
    if (pm.status === "Conclu\xEDda") {
      completedOfficialMissions += 1;
      if (pm.elapsed_seconds !== null && Number(pm.elapsed_seconds) > 0) {
        elapsedSum += Number(pm.elapsed_seconds);
        elapsedCount += 1;
      }
    }
    if (isMissionExpired(pm)) {
      expiredMissions += 1;
    }
    totalSpeedBonusAwarded += Number(pm.speed_bonus_awarded || 0);
  }
  const missionCompletionRate = startedMissions > 0 ? Number((completedOfficialMissions / startedMissions * 100).toFixed(1)) : 0;
  const averageCompletionSeconds = elapsedCount > 0 ? Math.round(elapsedSum / elapsedCount) : null;
  const startupsRows = targetDb.prepare("SELECT id, name FROM startups WHERE active = 1 ORDER BY rowid ASC").all();
  const participationByStartup = startupsRows.map((st) => {
    const startupMissionIds = new Set(
      missionsRows.filter((m) => m.startup_id === st.id && m.track_id !== "bonus").map((m) => m.id)
    );
    const startupParticipants = /* @__PURE__ */ new Set();
    for (const p of allParticipantRows) {
      if (p.visitedStartupsIds.includes(st.id)) {
        startupParticipants.add(p.id);
      }
    }
    let stStarted = 0;
    let stCompleted = 0;
    let stPending = 0;
    for (const pm of pmRows) {
      if (!startupMissionIds.has(pm.mission_id)) continue;
      if (pm.started_at_ms !== null || pm.status === "Conclu\xEDda") {
        startupParticipants.add(pm.participant_id);
      }
      if (pm.started_at_ms !== null) {
        stStarted += 1;
      }
      if (pm.status === "Conclu\xEDda") {
        stCompleted += 1;
      } else if (pm.status === "Em andamento" || pm.status === "Aguardando valida\xE7\xE3o") {
        stPending += 1;
      }
    }
    for (const scan of qrScanRows) {
      if (scan.startup_id === st.id) {
        startupParticipants.add(scan.participant_id);
      }
    }
    for (const comp of completionRows) {
      if (comp.startup_id === st.id) {
        startupParticipants.add(comp.participant_id);
      }
    }
    let stPointsIssued = 0;
    for (const tx of txRows) {
      if (!tx.mission_id || !startupMissionIds.has(tx.mission_id)) continue;
      if (isEffectivePositiveCredit(tx)) {
        stPointsIssued += Number(tx.points_delta);
      }
    }
    const stCompletionRate = stStarted > 0 ? Number((stCompleted / stStarted * 100).toFixed(1)) : 0;
    return {
      startupId: st.id,
      startupName: st.name,
      visits: startupParticipants.size,
      uniqueParticipants: startupParticipants.size,
      missionsStarted: stStarted,
      missionsCompleted: stCompleted,
      missionsPending: stPending,
      completionRate: stCompletionRate,
      pointsIssued: stPointsIssued
    };
  });
  const dayBuckets = /* @__PURE__ */ new Map();
  for (const d of OFFICIAL_EVENT_DAYS) {
    dayBuckets.set(d.date, {
      date: d.date,
      day: d.label,
      scans: 0,
      missionsStarted: 0,
      missionsCompleted: 0,
      missionsExpired: 0,
      pointsAwarded: 0,
      activeUserIds: /* @__PURE__ */ new Set()
    });
  }
  for (const pm of pmRows) {
    if (pm.started_at_ms !== null) {
      const startDate = formatMsToBrasiliaDate(Number(pm.started_at_ms));
      const bucket = startDate ? dayBuckets.get(startDate) : void 0;
      if (bucket) {
        bucket.missionsStarted += 1;
        bucket.activeUserIds.add(pm.participant_id);
      }
    }
    if (pm.status === "Conclu\xEDda" && pm.completed_at_ms !== null) {
      const compDate = formatMsToBrasiliaDate(Number(pm.completed_at_ms));
      const bucket = compDate ? dayBuckets.get(compDate) : void 0;
      if (bucket) {
        bucket.missionsCompleted += 1;
        bucket.activeUserIds.add(pm.participant_id);
      }
    }
    if (isMissionExpired(pm) && pm.target_end_at_ms !== null) {
      const expDate = formatMsToBrasiliaDate(Number(pm.target_end_at_ms));
      const bucket = expDate ? dayBuckets.get(expDate) : void 0;
      if (bucket) {
        bucket.missionsExpired += 1;
      }
    }
  }
  for (const scan of qrScanRows) {
    const scanDate = parseStoredDateToBrasiliaIso(scan.scanned_at);
    const bucket = scanDate ? dayBuckets.get(scanDate) : void 0;
    if (bucket) {
      bucket.scans += 1;
      bucket.activeUserIds.add(scan.participant_id);
    }
  }
  for (const comp of completionRows) {
    const subDate = parseStoredDateToBrasiliaIso(comp.submitted_at);
    const bucket = subDate ? dayBuckets.get(subDate) : void 0;
    if (bucket) {
      bucket.activeUserIds.add(comp.participant_id);
    }
  }
  for (const tx of txRows) {
    if (!isEffectivePositiveCredit(tx)) continue;
    const txDate = parseStoredDateToBrasiliaIso(tx.created_at);
    const bucket = txDate ? dayBuckets.get(txDate) : void 0;
    if (bucket) {
      bucket.pointsAwarded += Number(tx.points_delta);
      bucket.activeUserIds.add(tx.participant_id);
    }
  }
  const engagementByDay = OFFICIAL_EVENT_DAYS.map((d) => {
    const b = dayBuckets.get(d.date);
    const completionRate = b.missionsStarted > 0 ? Number((b.missionsCompleted / b.missionsStarted * 100).toFixed(1)) : 0;
    return {
      date: b.date,
      day: b.day,
      scans: b.scans,
      missions: b.missionsCompleted,
      missionsStarted: b.missionsStarted,
      missionsCompleted: b.missionsCompleted,
      missionsExpired: b.missionsExpired,
      completionRate,
      pointsAwarded: b.pointsAwarded,
      activeUsers: b.activeUserIds.size
    };
  });
  const missionStatsMap = /* @__PURE__ */ new Map();
  for (const pm of pmRows) {
    const current = missionStatsMap.get(pm.mission_id) || { starts: 0, completions: 0 };
    if (pm.started_at_ms !== null) current.starts += 1;
    if (pm.status === "Conclu\xEDda") current.completions += 1;
    missionStatsMap.set(pm.mission_id, current);
  }
  const missionPerformance = missionsRows.filter((m) => Boolean(m.active)).map((m) => {
    const stats = missionStatsMap.get(m.id) || { starts: 0, completions: 0 };
    return {
      missionId: m.id,
      title: m.title,
      startupName: m.startup_name,
      category: m.category,
      points: Number(m.points),
      starts: stats.starts,
      completions: stats.completions
    };
  }).sort((a, b) => b.completions - a.completions || b.starts - a.starts || a.title.localeCompare(b.title));
  return {
    registeredParticipants: totalParticipants,
    activeParticipants,
    inactiveParticipants,
    startedMissions,
    completedMissions,
    expiredMissions,
    missionCompletionRate,
    averageCompletionSeconds,
    totalSpeedBonusAwarded,
    qrCodesScanned,
    registeredStartups,
    totalPointsDistributed,
    participationRate,
    engagementByDay,
    participationByStartup,
    missionPerformance
  };
}

// server/security/rateLimiter.ts
function resolveClientIp(req) {
  const trustProxy = process.env.TRUST_PROXY === "true" || process.env.TRUST_PROXY === "1";
  if (trustProxy) {
    const expressIp = typeof req.ip === "string" ? req.ip.trim() : "";
    if (expressIp) return expressIp;
  }
  return req.socket?.remoteAddress || "unknown";
}
function createInMemoryRateLimiter(options) {
  const buckets = /* @__PURE__ */ new Map();
  const cleanupIntervalMs = Math.max(1e3, Math.min(options.windowMs, 6e4));
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (now >= bucket.resetAt) {
        buckets.delete(key);
      }
    }
  }, cleanupIntervalMs);
  cleanupTimer.unref();
  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const clientIp = resolveClientIp(req);
    const key = `${options.routeKey}:${clientIp}`;
    const existing = buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      buckets.set(key, {
        count: 1,
        resetAt: now + options.windowMs
      });
      next();
      return;
    }
    existing.count += 1;
    if (existing.count > options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1e3));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        error: options.message || "Muitas tentativas em sequ\xEAncia. Aguarde alguns instantes e tente novamente.",
        code: "RATE_LIMIT_EXCEEDED",
        retryAfterSeconds
      });
      return;
    }
    next();
  };
}

// server/http/migratedRoutes.ts
import express from "express";
import fs5 from "node:fs";

// server/repositories/catalogAdmin/catalogAdminRepository.types.ts
var ALLOWED_ADMIN_USER_ROLES = /* @__PURE__ */ new Set([
  "PARTICIPANT",
  "STARTUP",
  "ADMIN"
]);
var ALLOWED_ADMIN_USER_STATUSES = /* @__PURE__ */ new Set([
  "Ativo",
  "Pendente",
  "Inativo",
  "Desclassificado"
]);
var EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var MIN_ADMIN_USER_PASSWORD_LENGTH = 8;
var MIN_MISSION_TIMER_MINUTES_CFG = 1;
var MAX_MISSION_TIMER_MINUTES_CFG = 30;
function normalizeAdminUserRoleValue(raw) {
  const upper = String(raw || "").trim().toUpperCase();
  return ALLOWED_ADMIN_USER_ROLES.has(upper) ? upper : null;
}
function computeUserInitials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

// server/http/migratedRoutes.ts
var passthroughMiddleware = (_req, _res, next) => next();
function registerMigratedRoutes(app2, deps) {
  const {
    getAuthRepo,
    getCatalogAdminRepo,
    getMissionEngineRepo,
    getEvidenceValidationRepo,
    getRankingHomologationRepo,
    getParticipantsBootstrapRepo,
    authMiddlewares: { requireAuth: requireAuth2, requireAdmin: requireAdmin2, requireParticipant: requireParticipant2 },
    loginRateLimiter: loginRateLimiter2 = passthroughMiddleware,
    adminLoginRateLimiter: adminLoginRateLimiter2 = passthroughMiddleware,
    registerRateLimiter: registerRateLimiter2 = passthroughMiddleware,
    recoverPasswordRateLimiter: recoverPasswordRateLimiter2 = passthroughMiddleware,
    evidenceUploadRateLimiter: evidenceUploadRateLimiter2 = passthroughMiddleware,
    evidenceStorageDir = EVIDENCE_STORAGE_DIR,
    onSqliteLoginRefresh
  } = deps;
  app2.get(
    "/api/auth/session",
    asyncHandler(async (req, res) => {
      const authRepo = getAuthRepo();
      const session = await resolveSessionWithRepo(req, authRepo);
      if (!session) {
        res.status(401).json({
          authenticated: false,
          hasConfiguredAdmin: await authRepo.hasAdminAccount(),
          error: "Sess\xE3o inv\xE1lida, expirada ou n\xE3o autenticada."
        });
        return;
      }
      const userRecord = await authRepo.findUserForAuthById(session.userId);
      if (!userRecord) {
        res.status(401).json({
          authenticated: false,
          hasConfiguredAdmin: await authRepo.hasAdminAccount(),
          error: "Sess\xE3o inv\xE1lida, expirada ou n\xE3o autenticada."
        });
        return;
      }
      res.json({
        authenticated: true,
        session,
        user: userRecord.participant,
        hasConfiguredAdmin: await authRepo.hasAdminAccount()
      });
    })
  );
  app2.post(
    "/api/auth/login",
    loginRateLimiter2,
    asyncHandler(async (req, res) => {
      const { email, password } = req.body || {};
      const cleanEmail = (email || "").trim().toLowerCase();
      if (!cleanEmail || !password) {
        res.status(401).json({
          error: "E-mail ou senha inv\xE1lidos.",
          code: "INVALID_CREDENTIALS"
        });
        return;
      }
      const authRepo = getAuthRepo();
      const userRecord = await authRepo.findUserForAuthByEmail(cleanEmail);
      if (!userRecord || userRecord.status === "Inativo") {
        res.status(401).json({
          error: "E-mail ou senha inv\xE1lidos.",
          code: "INVALID_CREDENTIALS"
        });
        return;
      }
      const storedHash = userRecord.passwordHash;
      if (!storedHash || !storedHash.startsWith("scrypt$") || !verifyPassword(password, storedHash)) {
        res.status(401).json({
          error: "E-mail ou senha inv\xE1lidos.",
          code: "INVALID_CREDENTIALS"
        });
        return;
      }
      let user = userRecord.participant;
      if (onSqliteLoginRefresh) {
        await onSqliteLoginRefresh(userRecord.id);
        const refreshed = await authRepo.findUserForAuthById(userRecord.id);
        if (refreshed) {
          user = refreshed.participant;
        }
      }
      const sessionToken = await authRepo.createSession({
        userId: user.id,
        email: user.email,
        role: user.role || "PARTICIPANT"
      });
      res.json({
        token: sessionToken.token,
        expiresAt: sessionToken.expiresAt,
        user,
        message: `Sess\xE3o autenticada para ${user.name} (${user.role}).`
      });
    })
  );
  app2.post(
    "/api/auth/admin/login",
    adminLoginRateLimiter2,
    asyncHandler(async (req, res) => {
      const { email, password } = req.body || {};
      const cleanEmail = (email || "").trim().toLowerCase();
      if (!cleanEmail || !password) {
        res.status(400).json({
          error: "Informe o e-mail e a senha administrativa."
        });
        return;
      }
      const authRepo = getAuthRepo();
      const userRecord = await authRepo.findUserForAuthByEmail(cleanEmail);
      if (!userRecord) {
        res.status(401).json({
          error: "Credenciais administrativas inv\xE1lidas."
        });
        return;
      }
      if (userRecord.role !== "ADMIN") {
        res.status(403).json({
          error: "Acesso negado (HTTP 403): esta conta possui perfil PARTICIPANT e n\xE3o tem autoriza\xE7\xE3o para acessar o Painel Administrativo.",
          code: "FORBIDDEN_PARTICIPANT_ACCOUNT"
        });
        return;
      }
      if (!verifyPassword(password, userRecord.passwordHash)) {
        res.status(401).json({
          error: "Credenciais administrativas inv\xE1lidas."
        });
        return;
      }
      const adminUser = userRecord.participant;
      const sessionToken = await authRepo.createSession({
        userId: adminUser.id,
        email: adminUser.email,
        role: "ADMIN"
      });
      res.json({
        token: sessionToken.token,
        expiresAt: sessionToken.expiresAt,
        user: adminUser,
        message: `Autentica\xE7\xE3o administrativa confirmada para ${adminUser.name}.`
      });
    })
  );
  app2.post(
    "/api/auth/logout",
    asyncHandler(async (req, res) => {
      const authRepo = getAuthRepo();
      const rawToken = extractBearerToken(req);
      if (rawToken) {
        await authRepo.revokeSessionByRawToken(rawToken);
      }
      await authRepo.clearLegacyCurrentSessionFlag();
      res.json({
        success: true,
        message: "Sess\xE3o encerrada e token invalidado no servidor."
      });
    })
  );
  app2.post(
    "/api/participants/:id/reset-password",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const body = req.body || {};
      const adminId = req.authSession.userId;
      const authRepo = getAuthRepo();
      const result = await authRepo.resetParticipantPassword({
        adminId,
        participantId: id,
        newPassword: body.newPassword,
        confirmPassword: body.confirmPassword
      });
      if (!result.ok) {
        res.status(result.httpStatus).json({
          ok: false,
          error: result.error,
          code: result.code
        });
        return;
      }
      res.status(200).json({
        ok: true,
        participantId: result.participantId,
        sessionsRevoked: result.sessionsRevoked,
        updatedAt: result.updatedAt,
        message: result.message
      });
    })
  );
  app2.get(
    "/api/startups",
    asyncHandler(async (req, res) => {
      const session = await resolveSessionWithRepo(req, getAuthRepo());
      const isAdmin = session?.role === "ADMIN";
      const catalogRepo = getCatalogAdminRepo();
      res.json(await catalogRepo.listStartups(isAdmin));
    })
  );
  app2.post(
    "/api/startups",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      const created = await catalogRepo.createStartup(req.body);
      res.status(201).json(created);
    })
  );
  app2.put(
    "/api/startups/:id",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.updateStartup(id, req.body);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.patch(
    "/api/startups/:id/toggle",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.toggleStartupActive(id);
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }
      res.json(result.data);
    })
  );
  app2.delete(
    "/api/startups/:id",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.deleteStartup(id);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.get(
    "/api/missions",
    asyncHandler(async (req, res) => {
      const session = await resolveSessionWithRepo(req, getAuthRepo());
      const catalogRepo = getCatalogAdminRepo();
      if (session?.role === "ADMIN") {
        res.json(await catalogRepo.listAllMissions());
        return;
      }
      if (session?.role === "PARTICIPANT") {
        const missionRepo = getMissionEngineRepo();
        res.json(await missionRepo.getParticipantMissions(session.userId));
        return;
      }
      res.json(await catalogRepo.listActiveMissions());
    })
  );
  app2.post(
    "/api/missions",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.createMission(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.status(result.httpStatus).json(result.data);
    })
  );
  app2.put(
    "/api/missions/:id",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.updateMission(id, req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.post(
    "/api/missions/:id/start",
    requireParticipant2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const participantId = req.authSession.userId;
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.startMissionForParticipant(participantId, id);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          success: false,
          errorCode: result.errorCode,
          error: result.error
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.get(
    "/api/missions/:id/timer",
    requireParticipant2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const participantId = req.authSession.userId;
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.getMissionTimer(participantId, id);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.patch(
    "/api/missions/:id/status",
    requireParticipant2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const { status } = req.body || {};
      const participantId = req.authSession.userId;
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.updateParticipantMissionStatus(participantId, id, status);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          success: false,
          errorCode: result.code,
          code: result.code,
          error: result.error
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.post(
    "/api/missions/:id/complete",
    requireParticipant2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const participantId = req.authSession.userId;
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.completeSequentialMission({
        participantId,
        missionId: id,
        sourceType: "Miss\xE3o",
        enforceNoEvidenceRequired: true
      });
      if (!result.ok) {
        res.status(result.httpStatus).json({
          success: false,
          status: result.status,
          ...result.code ? { code: result.code } : {},
          ...result.availableFrom ? { availableFrom: result.availableFrom } : {},
          alreadyCompleted: result.alreadyCompleted || false,
          error: result.message,
          message: result.message
        });
        return;
      }
      res.json({
        success: true,
        status: "VALIDATED",
        missionId: result.missionId,
        completionPointsAwarded: result.completionPointsAwarded,
        speedBonusAwarded: result.speedBonusAwarded,
        unlockPointsAwarded: result.unlockPointsAwarded,
        pointsAwarded: result.pointsAwarded,
        nextMissionUnlocked: result.nextMissionUnlocked,
        message: result.message
      });
    })
  );
  app2.patch(
    "/api/missions/:id/toggle",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.toggleMissionActive(id);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.delete(
    "/api/missions/:id",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.deleteMission(id);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.get(
    "/api/admin/users",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const roleFilter = req.query.role ? normalizeAdminUserRoleValue(req.query.role) : null;
      if (req.query.role && !roleFilter) {
        res.status(400).json({ error: "Filtro de perfil inv\xE1lido.", code: "INVALID_ROLE_FILTER" });
        return;
      }
      const catalogRepo = getCatalogAdminRepo();
      res.json(await catalogRepo.listAdminUsers(roleFilter));
    })
  );
  app2.post(
    "/api/admin/users",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.createAdminUser(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.status(result.httpStatus).json(result.data);
    })
  );
  app2.put(
    "/api/admin/users/:id",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.updateAdminUser(id, req.authSession?.userId, req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.delete(
    "/api/admin/users/:id",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.deleteAdminUser(id, req.authSession?.userId);
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.get(
    "/api/admin/settings",
    asyncHandler(async (_req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      const settings = await catalogRepo.getEventSettings();
      if (!settings) {
        res.status(404).json({ error: "Configura\xE7\xF5es do evento n\xE3o encontradas." });
        return;
      }
      res.json(settings);
    })
  );
  app2.put(
    "/api/admin/settings",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.updateEventSettings(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.get(
    "/api/admin/timers",
    requireAdmin2,
    asyncHandler(async (_req, res) => {
      const missionRepo = getMissionEngineRepo();
      res.json(await missionRepo.getAdminTimers());
    })
  );
  app2.put(
    "/api/admin/timers",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const missionRepo = getMissionEngineRepo();
      const result = await missionRepo.updateAdminTimers(req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({
          error: result.error,
          ...result.code ? { code: result.code } : {}
        });
        return;
      }
      res.json(result.data);
    })
  );
  app2.get(
    "/api/admin/governance",
    requireAdmin2,
    asyncHandler(async (_req, res) => {
      const catalogRepo = getCatalogAdminRepo();
      res.json(await catalogRepo.listGovernancePlans());
    })
  );
  app2.put(
    "/api/admin/governance/:id",
    requireAdmin2,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const catalogRepo = getCatalogAdminRepo();
      const result = await catalogRepo.updateGovernancePlan(id, req.body || {});
      if (!result.ok) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }
      res.json(result.data);
    })
  );
  if (getEvidenceValidationRepo) {
    const evidenceRawBodyMiddleware = express.raw({
      type: "application/octet-stream",
      limit: "26mb"
    });
    const evidenceBatchMultipartMiddleware = express.raw({
      type: "multipart/form-data",
      limit: "20mb"
    });
    const sendProtectedEvidenceFile = (res, record) => {
      try {
        const filePath = resolveSafeEvidenceFilePath(record.storedName, evidenceStorageDir);
        if (!fs5.existsSync(filePath)) {
          res.status(404).json({
            error: "Arquivo f\xEDsico de evid\xEAncia n\xE3o encontrado no servidor.",
            code: "EVIDENCE_FILE_MISSING"
          });
          return;
        }
        const mimeType = record.mimeType || "application/octet-stream";
        const rawDisplayName = String(record.displayFileName || "evidencia").replace(/[\r\n\x00-\x1f\x7f]+/g, "_").trim() || "evidencia";
        const asciiFallback = rawDisplayName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "_").replace(/["\\;]/g, "_").trim() || "evidencia";
        const encodedUtf8 = encodeURIComponent(rawDisplayName).replace(
          /['()*]/g,
          (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
        );
        const isPdf = mimeType === "application/pdf";
        res.setHeader("Content-Type", mimeType);
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader(
          "Content-Disposition",
          `${isPdf ? "attachment" : "inline"}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`
        );
        res.sendFile(filePath);
      } catch {
        res.status(400).json({
          error: "Refer\xEAncia de arquivo inv\xE1lida.",
          code: "INVALID_EVIDENCE_REFERENCE"
        });
      }
    };
    app2.post(
      "/api/evidences/upload",
      evidenceUploadRateLimiter2,
      (req, res, next) => {
        evidenceRawBodyMiddleware(req, res, (err) => {
          if (err) {
            if (err.type === "entity.too.large" || err.status === 413 || err.statusCode === 413) {
              res.status(413).json({
                error: "O arquivo excede o limite m\xE1ximo permitido.",
                code: "FILE_TOO_LARGE"
              });
              return;
            }
            res.status(400).json({
              error: "Falha ao processar o arquivo enviado.",
              code: "INVALID_UPLOAD_PAYLOAD"
            });
            return;
          }
          next();
        });
      },
      requireParticipant2,
      asyncHandler(async (req, res) => {
        const session = req.authSession;
        const headerParticipantId = String(req.headers["x-participant-id"] || "").trim();
        if (headerParticipantId && headerParticipantId !== session.userId) {
          res.status(403).json({
            error: "Opera\xE7\xE3o negada: n\xE3o \xE9 permitido enviar evid\xEAncias em nome de outro participante.",
            code: "FORBIDDEN_PARTICIPANT_MISMATCH"
          });
          return;
        }
        const missionId = String(req.headers["x-mission-id"] || "").trim();
        const rawFileNameHeader = String(req.headers["x-file-name"] || "evidencia");
        let decodedFileName = rawFileNameHeader;
        try {
          decodedFileName = decodeURIComponent(rawFileNameHeader);
        } catch {
          decodedFileName = rawFileNameHeader;
        }
        const declaredMimeType = String(req.headers["x-file-mime"] || "").trim();
        const rawDescHeader = String(req.headers["x-evidence-description"] || "");
        let decodedDesc = rawDescHeader;
        try {
          decodedDesc = decodeURIComponent(rawDescHeader);
        } catch {
          decodedDesc = rawDescHeader;
        }
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const repo = getEvidenceValidationRepo();
        const result = await repo.submitEvidenceUpload({
          participantId: session.userId,
          participantName: session.name,
          missionId,
          buffer,
          originalName: decodedFileName,
          declaredMimeType,
          description: decodedDesc,
          storageDir: evidenceStorageDir
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {},
            ...result.availableFrom ? { availableFrom: result.availableFrom } : {}
          });
          return;
        }
        res.status(201).json({
          ok: true,
          validation: result.data,
          message: "Evid\xEAncia registrada com sucesso. Pontua\xE7\xE3o contabilizada e pr\xF3xima miss\xE3o liberada (evid\xEAncia sujeita \xE0 confer\xEAncia final)."
        });
      })
    );
    app2.post(
      "/api/evidences/upload-batch",
      evidenceUploadRateLimiter2,
      (req, res, next) => {
        evidenceBatchMultipartMiddleware(req, res, (err) => {
          if (err) {
            if (err.type === "entity.too.large" || err.status === 413 || err.statusCode === 413) {
              res.status(413).json({
                error: "O conjunto de arquivos excede o limite m\xE1ximo permitido (5 MB por imagem).",
                code: "FILE_TOO_LARGE"
              });
              return;
            }
            res.status(400).json({
              error: "Falha ao processar os arquivos enviados.",
              code: "INVALID_UPLOAD_PAYLOAD"
            });
            return;
          }
          next();
        });
      },
      requireParticipant2,
      asyncHandler(async (req, res) => {
        const session = req.authSession;
        const headerParticipantId = String(req.headers["x-participant-id"] || "").trim();
        if (headerParticipantId && headerParticipantId !== session.userId) {
          res.status(403).json({
            error: "Opera\xE7\xE3o negada: n\xE3o \xE9 permitido enviar evid\xEAncias em nome de outro participante.",
            code: "FORBIDDEN_PARTICIPANT_MISMATCH"
          });
          return;
        }
        const contentType = String(req.headers["content-type"] || "");
        if (!contentType.toLowerCase().includes("multipart/form-data") || !Buffer.isBuffer(req.body)) {
          res.status(400).json({
            error: "Envio inv\xE1lido: utilize multipart/form-data com as imagens exigidas.",
            code: "INVALID_MULTIPART_PAYLOAD"
          });
          return;
        }
        let formData;
        try {
          const parseReq = new Request("http://localhost/api/evidences/upload-batch", {
            method: "POST",
            headers: { "content-type": contentType },
            body: new Uint8Array(req.body)
          });
          formData = await parseReq.formData();
        } catch {
          res.status(400).json({
            error: "N\xE3o foi poss\xEDvel ler os arquivos do formul\xE1rio multipart.",
            code: "INVALID_MULTIPART_PAYLOAD"
          });
          return;
        }
        const missionId = String(
          formData.get("missionId") || req.headers["x-mission-id"] || ""
        ).trim();
        const description = String(formData.get("description") || "").trim();
        const rawEntries = [
          ...formData.getAll("files"),
          ...formData.getAll("files[]"),
          ...formData.getAll("file")
        ];
        const parsedFiles = [];
        for (const entry of rawEntries) {
          if (entry && typeof entry !== "string" && typeof entry.arrayBuffer === "function") {
            const fileObj = entry;
            const arrBuf = await fileObj.arrayBuffer();
            parsedFiles.push({
              buffer: Buffer.from(arrBuf),
              originalName: fileObj.name || `imagem-${parsedFiles.length + 1}.jpg`,
              declaredMimeType: fileObj.type || "application/octet-stream"
            });
          }
        }
        const repo = getEvidenceValidationRepo();
        const result = await repo.submitEvidenceBatch({
          participantId: session.userId,
          participantName: session.name,
          missionId,
          files: parsedFiles,
          description,
          storageDir: evidenceStorageDir
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {},
            ...result.availableFrom ? { availableFrom: result.availableFrom } : {}
          });
          return;
        }
        res.status(201).json({
          ok: true,
          validation: result.data,
          message: "As evid\xEAncias foram registradas com sucesso em uma \xFAnica conclus\xE3o. Pontua\xE7\xE3o contabilizada e miss\xE3o conclu\xEDda (sujeita \xE0 confer\xEAncia final)."
        });
      })
    );
    app2.get(
      "/api/evidences/me",
      requireAuth2,
      asyncHandler(async (req, res) => {
        const repo = getEvidenceValidationRepo();
        res.json(await repo.listParticipantEvidences(req.authSession.userId));
      })
    );
    app2.get(
      "/api/evidences/:id/file",
      requireAuth2,
      asyncHandler(async (req, res) => {
        const session = req.authSession;
        const id = String(req.params.id);
        const repo = getEvidenceValidationRepo();
        const record = await repo.getEvidenceFileForDownload(id);
        if (!record) {
          res.status(404).json({
            error: "Arquivo de evid\xEAncia n\xE3o encontrado.",
            code: "EVIDENCE_FILE_NOT_FOUND"
          });
          return;
        }
        const isOwner = record.participantId === session.userId;
        const isAdminUser = session.role === "ADMIN";
        if (!isOwner && !isAdminUser) {
          res.status(403).json({
            error: "Acesso negado: voc\xEA s\xF3 pode consultar suas pr\xF3prias evid\xEAncias.",
            code: "FORBIDDEN_EVIDENCE_ACCESS"
          });
          return;
        }
        sendProtectedEvidenceFile(res, record);
      })
    );
    app2.get(
      "/api/evidences/:id/files/:fileId",
      requireAuth2,
      asyncHandler(async (req, res) => {
        const session = req.authSession;
        const id = String(req.params.id);
        const fileId = String(req.params.fileId);
        const repo = getEvidenceValidationRepo();
        const record = await repo.getEvidenceBatchFileForDownload(id, fileId);
        if (!record) {
          res.status(404).json({
            error: "Arquivo de evid\xEAncia n\xE3o encontrado.",
            code: "EVIDENCE_FILE_NOT_FOUND"
          });
          return;
        }
        const isOwner = record.participantId === session.userId;
        const isAdminUser = session.role === "ADMIN";
        if (!isOwner && !isAdminUser) {
          res.status(403).json({
            error: "Acesso negado: voc\xEA s\xF3 pode consultar suas pr\xF3prias evid\xEAncias.",
            code: "FORBIDDEN_EVIDENCE_ACCESS"
          });
          return;
        }
        sendProtectedEvidenceFile(res, record);
      })
    );
    app2.get(
      "/api/validations",
      requireAdmin2,
      asyncHandler(async (_req, res) => {
        const repo = getEvidenceValidationRepo();
        res.json(await repo.listAdminValidations());
      })
    );
    app2.post(
      "/api/validations",
      requireParticipant2,
      asyncHandler(async (req, res) => {
        const session = req.authSession;
        const p = req.body || {};
        if (p.participantId !== void 0 && p.participantId !== null && String(p.participantId).trim() !== "" && String(p.participantId) !== session.userId) {
          res.status(403).json({
            error: "Opera\xE7\xE3o negada: n\xE3o \xE9 permitido enviar valida\xE7\xF5es em nome de outro participante.",
            code: "FORBIDDEN_PARTICIPANT_MISMATCH"
          });
          return;
        }
        const repo = getEvidenceValidationRepo();
        const result = await repo.submitTextValidation({
          participantId: session.userId,
          participantName: session.name,
          missionId: String(p.missionId || "").trim(),
          evidenceDescription: p.evidenceDescription ? String(p.evidenceDescription) : void 0,
          evidenceCode: p.evidenceCode ? String(p.evidenceCode) : void 0
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {},
            ...result.status ? { status: result.status } : {},
            ...result.availableFrom ? { availableFrom: result.availableFrom } : {}
          });
          return;
        }
        res.status(201).json(result.data);
      })
    );
    app2.patch(
      "/api/validations/:id/review",
      requireAdmin2,
      asyncHandler(async (req, res) => {
        const id = String(req.params.id);
        const { decision, rejectionReason } = req.body || {};
        const adminReviewer = req.authSession?.email || req.authSession?.userId || "admin";
        const repo = getEvidenceValidationRepo();
        const result = await repo.reviewValidation({
          validationId: id,
          decision: String(decision || ""),
          rejectionReason: rejectionReason ?? null,
          adminReviewer
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {}
          });
          return;
        }
        res.json(result.data);
      })
    );
  }
  if (getRankingHomologationRepo) {
    app2.get(
      "/api/ranking/public",
      asyncHandler(async (req, res) => {
        const session = await resolveSessionWithRepo(req, getAuthRepo());
        const repo = getRankingHomologationRepo();
        res.json(await repo.getPublicRanking(session?.userId));
      })
    );
    app2.get(
      "/api/ranking/transactions",
      requireAdmin2,
      asyncHandler(async (_req, res) => {
        const repo = getRankingHomologationRepo();
        res.json(await repo.listTransactions());
      })
    );
    app2.get(
      "/api/ranking/reservation/:participantId",
      requireAdmin2,
      asyncHandler(async (req, res) => {
        const participantId = String(req.params.participantId);
        const repo = getRankingHomologationRepo();
        const result = await repo.getParticipantReservation(participantId);
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {}
          });
          return;
        }
        res.json(result.data);
      })
    );
    app2.post(
      "/api/ranking/adjust",
      requireAdmin2,
      asyncHandler(async (req, res) => {
        const { participantId, pointsDelta, reason } = req.body || {};
        const repo = getRankingHomologationRepo();
        const result = await repo.adjustParticipantPoints({
          participantId: String(participantId || ""),
          pointsDelta: Number(pointsDelta || 0),
          reason
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {},
            ...result.extra || {}
          });
          return;
        }
        res.json(result.data);
      })
    );
    app2.post(
      "/api/admin/participants/:id/disqualify",
      requireAdmin2,
      asyncHandler(async (req, res) => {
        const id = String(req.params.id);
        const { reason, confirmed } = req.body || {};
        const adminActor = req.authSession?.email || req.authSession?.userId || "admin";
        const repo = getRankingHomologationRepo();
        const result = await repo.disqualifyParticipant({
          participantId: id,
          reason,
          confirmed,
          adminActor
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {}
          });
          return;
        }
        res.json(result.data);
      })
    );
    app2.get(
      "/api/homologations",
      requireAdmin2,
      asyncHandler(async (_req, res) => {
        const repo = getRankingHomologationRepo();
        res.json(await repo.listHomologationsWithSnapshots());
      })
    );
    app2.post(
      "/api/admin/homologations",
      requireAdmin2,
      asyncHandler(async (req, res) => {
        const { scope, eventDate, participantId, conferenceCompleted } = req.body || {};
        const adminActor = req.authSession?.email || req.authSession?.userId || "admin";
        const repo = getRankingHomologationRepo();
        const result = await repo.createHomologation({
          scope: String(scope || ""),
          eventDate: eventDate ?? null,
          participantId,
          conferenceCompleted,
          adminActor
        });
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {},
            ...result.extra || {}
          });
          return;
        }
        res.status(result.httpStatus).json(result.data);
      })
    );
    app2.get(
      "/api/ranking/daily",
      asyncHandler(async (req, res) => {
        const session = await resolveSessionWithRepo(req, getAuthRepo());
        const repo = getRankingHomologationRepo();
        res.json(await repo.getDailyRankings({ currentUserId: session?.userId }));
      })
    );
    app2.get(
      "/api/admin/daily-awards",
      requireAdmin2,
      asyncHandler(async (_req, res) => {
        const repo = getRankingHomologationRepo();
        res.json(await repo.getDailyRankings());
      })
    );
    app2.get(
      "/api/admin/metrics",
      requireAdmin2,
      asyncHandler(async (_req, res) => {
        const repo = getRankingHomologationRepo();
        res.json(await repo.getAdminMetrics());
      })
    );
  }
  if (getParticipantsBootstrapRepo) {
    app2.get(
      "/api/health",
      asyncHandler(async (_req, res) => {
        const repo = getParticipantsBootstrapRepo();
        res.json(await repo.getHealth());
      })
    );
    app2.get(
      "/api/bootstrap",
      asyncHandler(async (req, res) => {
        const session = await resolveSessionWithRepo(req, getAuthRepo());
        const repo = getParticipantsBootstrapRepo();
        res.json(await repo.getBootstrap(session));
      })
    );
    app2.post(
      "/api/auth/register",
      registerRateLimiter2,
      asyncHandler(async (req, res) => {
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.registerParticipant(req.body || {});
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {}
          });
          return;
        }
        res.status(result.httpStatus).json(result.data);
      })
    );
    app2.post(
      "/api/auth/recover-password",
      recoverPasswordRateLimiter2,
      asyncHandler(async (req, res) => {
        const { email } = req.body || {};
        const repo = getParticipantsBootstrapRepo();
        res.json(await repo.recoverPassword(String(email || "")));
      })
    );
    app2.get(
      "/api/participants",
      requireAdmin2,
      asyncHandler(async (_req, res) => {
        const repo = getParticipantsBootstrapRepo();
        res.json(await repo.listParticipants());
      })
    );
    app2.get(
      "/api/participants/me",
      requireAuth2,
      asyncHandler(async (req, res) => {
        const repo = getParticipantsBootstrapRepo();
        const current = await repo.getParticipantById(req.authSession.userId);
        if (!current) {
          res.status(401).json({
            error: "Sess\xE3o inv\xE1lida ou usu\xE1rio n\xE3o encontrado.",
            code: "AUTH_REQUIRED"
          });
          return;
        }
        res.json(current);
      })
    );
    app2.put(
      "/api/participants/me",
      requireAuth2,
      asyncHandler(async (req, res) => {
        const session = req.authSession;
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.updateParticipantProfile(
          session.userId,
          req.body || {},
          { allowAdminFields: session.role === "ADMIN" }
        );
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {}
          });
          return;
        }
        res.json(result.data);
      })
    );
    app2.get(
      "/api/participants/me/image-consent",
      requireAuth2,
      asyncHandler(async (req, res) => {
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.getImageConsent(req.authSession.userId);
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {}
          });
          return;
        }
        res.json(result.data);
      })
    );
    app2.put(
      "/api/participants/me/image-consent",
      requireAuth2,
      asyncHandler(async (req, res) => {
        const { authorized } = req.body || {};
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.updateImageConsent(req.authSession.userId, authorized);
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {}
          });
          return;
        }
        res.json(result.data);
      })
    );
    app2.patch(
      "/api/participants/:id/role",
      requireAdmin2,
      asyncHandler(async (_req, res) => {
        res.status(403).json({
          error: "Opera\xE7\xE3o bloqueada: promo\xE7\xE3o de contas a ADMIN s\xF3 pode ser realizada via script seguro de provisionamento no servidor.",
          code: "ROLE_MUTATION_RESTRICTED"
        });
      })
    );
    app2.patch(
      "/api/participants/:id/status",
      requireAdmin2,
      asyncHandler(async (req, res) => {
        const id = String(req.params.id);
        const { status, role } = req.body || {};
        const repo = getParticipantsBootstrapRepo();
        const result = await repo.updateParticipantStatus(id, String(status || ""), role);
        if (!result.ok) {
          res.status(result.httpStatus).json({
            error: result.error,
            ...result.code ? { code: result.code } : {}
          });
          return;
        }
        res.json(result.data);
      })
    );
  }
}
var apiNotFoundHandler = (_req, res) => {
  res.status(404).json({ error: "Endpoint da API n\xE3o encontrado.", code: "API_NOT_FOUND" });
};
var globalApiErrorHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const status = typeof err?.status === "number" && err.status >= 400 && err.status < 600 ? err.status : typeof err?.statusCode === "number" && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
  const code = err?.code === "CORS_ORIGIN_FORBIDDEN" ? "CORS_ORIGIN_FORBIDDEN" : err?.type === "entity.too.large" || status === 413 ? "FILE_TOO_LARGE" : err?.type === "entity.parse.failed" ? "INVALID_JSON_PAYLOAD" : status >= 500 ? "INTERNAL_SERVER_ERROR" : String(err?.code || "REQUEST_ERROR");
  const safeMessage = code === "CORS_ORIGIN_FORBIDDEN" ? "Origem n\xE3o autorizada pela pol\xEDtica de CORS." : code === "FILE_TOO_LARGE" ? "O arquivo ou payload excede o limite m\xE1ximo permitido." : code === "INVALID_JSON_PAYLOAD" ? "Corpo da requisi\xE7\xE3o JSON inv\xE1lido." : status >= 500 ? "Erro interno no servidor. Tente novamente em instantes." : String(err?.message || "N\xE3o foi poss\xEDvel processar a requisi\xE7\xE3o.");
  if (status >= 500) {
    console.error(`[API Error] status=${status} code=${code} message=${err?.message || "unknown"}`);
  }
  res.status(status).json({
    error: safeMessage,
    code
  });
};

// server/repositories/missionEngine/missionEngineRepository.types.ts
var MISSION_TIMER_MIN_MINUTES = 1;
var MISSION_TIMER_MAX_MINUTES = 30;
var MISSION_TIMER_DEFAULT_MINUTES = 5;
var MAX_PARTICIPANT_POINTS_LIMIT = 1e3;
function checkMissionBeforeAvailableFrom(availableFrom, nowMs = Date.now()) {
  if (availableFrom === null || availableFrom === void 0) {
    return { blocked: false, availableFromIso: null, availableFromMs: null };
  }
  const trimmed = String(availableFrom).trim();
  if (!trimmed) {
    return { blocked: false, availableFromIso: null, availableFromMs: null };
  }
  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) {
    return { blocked: false, availableFromIso: trimmed, availableFromMs: null };
  }
  return {
    blocked: nowMs < parsedMs,
    availableFromIso: trimmed,
    availableFromMs: parsedMs
  };
}
var CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY = 20260304;
var VALID_MISSION_EVIDENCE_TYPES = [
  "photo",
  "print",
  "video",
  "photo_or_video",
  "text",
  "file",
  "both"
];

// server/repositories/catalogAdmin/catalogAdminRepository.pg.ts
var VALID_SCHEMA_REGEX2 = /^[a-z_][a-z0-9_]*$/;
function validateOptionalSchema2(schemaName) {
  if (!schemaName) return void 0;
  if (!VALID_SCHEMA_REGEX2.test(schemaName)) {
    throw new Error(`INVALID_PG_SCHEMA_NAME: "${schemaName}"`);
  }
  return schemaName;
}
function mapPgStartupRow(row) {
  return {
    id: String(row.id),
    name: String(row.name),
    shortName: String(row.short_name),
    tagline: String(row.tagline),
    description: String(row.description),
    category: String(row.category),
    solutionPresentation: String(row.solution_presentation),
    boothNumber: String(row.booth_number),
    logoText: String(row.logo_text),
    availablePoints: toSafeNumber(row.available_points, 0),
    active: toBool(row.active, true),
    isConfigurableGuest: toBool(row.is_configurable_guest, false),
    website: row.website ? String(row.website) : void 0,
    instagramUrl: row.instagram_url ? String(row.instagram_url) : void 0,
    logoPath: row.logo_path ? String(row.logo_path) : void 0
  };
}
var VALID_EVIDENCE_TYPES = /* @__PURE__ */ new Set([
  "photo",
  "print",
  "video",
  "photo_or_video",
  "text",
  "file",
  "both"
]);
function mapPgMissionRow(row) {
  const rawEvType = row.evidence_type ? String(row.evidence_type) : "";
  return {
    id: String(row.id),
    title: String(row.title),
    description: String(row.description),
    startupId: String(row.startup_id),
    startupName: String(row.startup_name),
    category: row.category,
    points: toSafeNumber(row.points, 0),
    estimatedTime: String(row.estimated_time),
    status: row.status,
    period: String(row.period),
    completionCriteria: String(row.completion_criteria),
    active: toBool(row.active, true),
    qrCodeRequired: row.qr_code_required ? String(row.qr_code_required) : void 0,
    quizQuestions: row.quiz_questions_json ? parseJsonField(row.quiz_questions_json, void 0) : void 0,
    timerMinutes: row.timer_minutes !== null && row.timer_minutes !== void 0 ? toSafeNumber(row.timer_minutes, 5) : null,
    timerEnabled: row.timer_enabled === void 0 || row.timer_enabled === null ? true : toBool(row.timer_enabled, true),
    sequenceOrder: row.sequence_order !== null && row.sequence_order !== void 0 ? toSafeNumber(row.sequence_order, 0) : void 0,
    trackId: row.track_id ? String(row.track_id) : null,
    relativeWeight: row.relative_weight !== null && row.relative_weight !== void 0 ? toSafeNumber(row.relative_weight, 10) : 10,
    unlockPoints: row.unlock_points !== null && row.unlock_points !== void 0 ? toSafeNumber(row.unlock_points, 0) : void 0,
    completionPoints: row.completion_points !== null && row.completion_points !== void 0 ? toSafeNumber(row.completion_points, 0) : void 0,
    maxSpeedBonus: row.max_speed_bonus !== null && row.max_speed_bonus !== void 0 ? toSafeNumber(row.max_speed_bonus, 0) : void 0,
    requiresEvidence: toBool(row.requires_evidence, false),
    evidenceType: VALID_EVIDENCE_TYPES.has(rawEvType) ? rawEvType : void 0,
    requiredEvidenceCount: Math.max(1, toSafeNumber(row.required_evidence_count, 1)),
    maxVideoSeconds: row.max_video_seconds !== null && row.max_video_seconds !== void 0 ? toSafeNumber(row.max_video_seconds, 0) : null,
    allowSharedEvidence: toBool(row.allow_shared_evidence, false),
    externalLink: row.external_link ? String(row.external_link) : void 0,
    availableFrom: row.available_from ? String(row.available_from) : null
  };
}
function mapPgEventSettingsRow(row, activeMissionTimerFlags) {
  return {
    eventName: String(row.event_name),
    editionYear: toSafeNumber(row.edition_year, 2026),
    dates: String(row.dates),
    location: String(row.location),
    city: String(row.city),
    description: String(row.description),
    activePeriod: String(row.active_period),
    scoringRules: parseJsonField(row.scoring_rules_json, []),
    tieBreakerCriteria: parseJsonField(
      row.tie_breaker_criteria_json,
      []
    ),
    rewardsEnabled: toBool(row.rewards_enabled, false),
    rewardsLegalNote: String(row.rewards_legal_note),
    rewardsDescription: String(row.rewards_description),
    defaultMissionTimerMinutes: toSafeNumber(row.default_mission_timer_minutes, 5),
    timersEnabled: resolveEventTimersEnabled({
      eventSettingsRow: row,
      activeMissionTimerFlags
    })
  };
}
function mapPgGovernancePlanRow(row) {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    objective: String(row.objective),
    description: String(row.description),
    responsible: String(row.responsible),
    indicators: String(row.indicators),
    status: row.status,
    relatedDocuments: parseJsonField(
      row.related_documents_json,
      []
    )
  };
}
function mapPgParticipantRow2(row) {
  return {
    id: String(row.id),
    name: String(row.name),
    nickname: String(row.nickname),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: normalizeUserRole(row.role),
    startupId: row.startup_id ? String(row.startup_id) : null,
    avatar: String(row.avatar),
    points: toSafeNumber(row.points, 0),
    rankingPosition: toSafeNumber(row.ranking_position, 0),
    completedMissionsCount: toSafeNumber(row.completed_missions_count, 0),
    visitedStartupsIds: parseJsonField(row.visited_startups_json, []),
    registeredAt: String(row.registered_at),
    status: row.status,
    disqualifiedAt: row.disqualified_at ? String(row.disqualified_at) : null,
    disqualifiedBy: row.disqualified_by ? String(row.disqualified_by) : null,
    disqualificationReason: row.disqualification_reason ? String(row.disqualification_reason) : null,
    privacyPreferences: {
      showNicknameInPublicRanking: toBool(row.show_nickname_in_public_ranking, true),
      allowActivityNotifications: toBool(row.allow_activity_notifications, true),
      shareStartupInterests: toBool(row.share_startup_interests, false)
    },
    imagePublicityConsent: toBool(row.image_publicity_consent, false),
    imagePublicityConsentUpdatedAt: row.image_publicity_consent_updated_at ? String(row.image_publicity_consent_updated_at) : null,
    imagePublicityConsentVersion: row.image_publicity_consent_version ? String(row.image_publicity_consent_version) : null,
    privacyNoticeAccepted: toBool(row.privacy_notice_accepted, false),
    privacyNoticeAcceptedAt: row.privacy_notice_accepted_at ? String(row.privacy_notice_accepted_at) : null,
    privacyNoticeVersion: row.privacy_notice_version ? String(row.privacy_notice_version) : null
  };
}
function createPgCatalogAdminRepository(pool, options = {}) {
  const schemaName = validateOptionalSchema2(options.schemaName);
  async function runTx(fn, txOptions) {
    return withPgTransaction(
      pool,
      async (client) => {
        if (schemaName) {
          await client.query(`SET LOCAL search_path TO "${schemaName}"`);
        }
        return fn(client);
      },
      txOptions
    );
  }
  async function runQuery(sql, values, readOnly = false) {
    if (schemaName) {
      return runTx((client) => client.query(sql, values), { readOnly });
    }
    return pool.query(sql, values);
  }
  async function hasOfficialCircuitStartedPg(client) {
    const { rows } = await client.query(`
      SELECT (
        (SELECT COUNT(*)
         FROM participant_missions pm
         INNER JOIN missions m ON pm.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
           AND (
             pm.status IN ('Em andamento', 'Aguardando valida\xE7\xE3o', 'Conclu\xEDda')
             OR pm.started_at_ms IS NOT NULL
             OR pm.completed_at_ms IS NOT NULL
           )
        ) +
        (SELECT COUNT(*)
         FROM mission_completions mc
         INNER JOIN missions m ON mc.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
        ) +
        (SELECT COUNT(*)
         FROM points_transactions pt
         INNER JOIN missions m ON pt.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
        ) +
        (SELECT COUNT(*)
         FROM qr_scans qs
         INNER JOIN qr_codes q ON qs.qr_code_id = q.id
         INNER JOIN missions m ON q.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
        )
      ) AS total_activity
    `);
    return toSafeNumber(rows[0]?.total_activity, 0) > 0;
  }
  async function hasActiveDefaultMissionTimerPg(client, nowMs) {
    const { rows } = await client.query(
      `SELECT COUNT(*) AS count
       FROM participant_missions pm
       INNER JOIN missions m ON m.id = pm.mission_id
       WHERE m.active = TRUE
         AND m.sequence_order IS NOT NULL
         AND m.timer_minutes IS NULL
         AND pm.status = 'Em andamento'
         AND pm.started_at_ms IS NOT NULL
         AND pm.completed_at_ms IS NULL
         AND (pm.target_end_at_ms IS NULL OR pm.target_end_at_ms > $1)`,
      [nowMs]
    );
    return toSafeNumber(rows[0]?.count, 0) > 0;
  }
  async function compactCircuitSequencesPg(client) {
    await client.query(
      "UPDATE missions SET sequence_order = NULL WHERE active = FALSE AND sequence_order IS NOT NULL"
    );
    const activeRes = await client.query(`
      SELECT id, sequence_order, COALESCE(track_id, 'default') AS track_key
      FROM missions
      WHERE active = TRUE AND sequence_order IS NOT NULL
      ORDER BY track_key ASC, sequence_order ASC, id ASC
      FOR UPDATE
    `);
    if (activeRes.rows.length === 0) {
      return;
    }
    const byTrack = /* @__PURE__ */ new Map();
    for (const row of activeRes.rows) {
      const list = byTrack.get(row.track_key) || [];
      list.push({ id: row.id, sequence_order: toSafeNumber(row.sequence_order, 0) });
      byTrack.set(row.track_key, list);
    }
    for (const [, list] of byTrack.entries()) {
      for (let i = 0; i < list.length; i++) {
        await client.query("UPDATE missions SET sequence_order = $1 WHERE id = $2", [
          -(i + 1),
          list[i].id
        ]);
      }
    }
    await client.query(
      "UPDATE missions SET sequence_order = -sequence_order WHERE sequence_order < 0"
    );
  }
  async function recalculateCircuitMissionPointsPg(client) {
    const candidateRes = await client.query(`
      SELECT id, title, sequence_order, COALESCE(track_id, 'default') AS track_key,
             COALESCE(relative_weight, 10) AS relative_weight
      FROM missions
      WHERE active = TRUE AND sequence_order IS NOT NULL
      ORDER BY track_key ASC, sequence_order ASC, id ASC
    `);
    const candidateRows = candidateRes.rows;
    if (candidateRows.length === 0) {
      throw new Error(
        "Nenhuma miss\xE3o oficial ativa encontrada no circuito para redistribui\xE7\xE3o de pontua\xE7\xE3o."
      );
    }
    const byTrack = /* @__PURE__ */ new Map();
    for (const row of candidateRows) {
      const trackKey = String(row.track_key || "default");
      const list = byTrack.get(trackKey) || [];
      list.push(row);
      byTrack.set(trackKey, list);
    }
    for (const [trackKey, trackRows] of byTrack.entries()) {
      const seenOrders = /* @__PURE__ */ new Set();
      for (const row of trackRows) {
        const seq = toSafeNumber(row.sequence_order, -1);
        if (!Number.isInteger(seq) || seq < 1) {
          throw new Error(
            `Ordem sequencial inv\xE1lida detectada na miss\xE3o "${row.title}" (ID: ${row.id}, trilha: ${trackKey}): ${row.sequence_order}. Deve ser um n\xFAmero inteiro positivo.`
          );
        }
        if (seenOrders.has(seq)) {
          throw new Error(
            `Ordem sequencial duplicada detectada na trilha "${trackKey}": posi\xE7\xE3o ${seq} utilizada por mais de uma miss\xE3o.`
          );
        }
        seenOrders.add(seq);
      }
      for (let i = 0; i < trackRows.length; i++) {
        const row = trackRows[i];
        const seq = toSafeNumber(row.sequence_order, -1);
        const expected = i + 1;
        if (seq !== expected) {
          throw new Error(
            `A sequ\xEAncia da trilha "${trackKey}" n\xE3o \xE9 cont\xEDgua a partir de 1: esperava posi\xE7\xE3o ${expected}, mas encontrou posi\xE7\xE3o ${seq} na miss\xE3o "${row.title}" (ID: ${row.id}).`
          );
        }
      }
    }
    const weights = candidateRows.map((row) => {
      const w = toSafeNumber(row.relative_weight, 10);
      return Number.isFinite(w) && w > 0 ? w : 10;
    });
    const distributions = distributeWeightedCircuitPoints(weights);
    for (let i = 0; i < candidateRows.length; i++) {
      const row = candidateRows[i];
      const dist = distributions[i];
      await client.query(
        `
          UPDATE missions
          SET unlock_points = $1,
              completion_points = $2,
              max_speed_bonus = $3,
              points = $4
          WHERE id = $5
        `,
        [dist.unlockPoints, dist.completionPoints, dist.maxSpeedBonus, dist.points, row.id]
      );
    }
  }
  return {
    driver: "postgres",
    async listStartups(includeInactive) {
      const sql = includeInactive ? "SELECT * FROM startups ORDER BY id ASC" : "SELECT * FROM startups WHERE active = TRUE ORDER BY id ASC";
      const { rows } = await runQuery(sql, [], true);
      return rows.map(mapPgStartupRow);
    },
    async createStartup(payload) {
      const newId = `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const { rows } = await runQuery(
        `
          INSERT INTO startups (
            id, event_id, name, short_name, tagline, description, category,
            solution_presentation, booth_number, logo_text, available_points,
            active, is_configurable_guest, website
          ) VALUES ($1, 'default', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          RETURNING *
        `,
        [
          newId,
          payload.name,
          payload.shortName || payload.name,
          payload.tagline || "",
          payload.description || "",
          payload.category || "Ecossistema",
          payload.solutionPresentation || "",
          payload.boothNumber || "Pavilh\xE3o Inova\xE7\xE3o",
          payload.logoText || "START",
          toSafeNumber(payload.availablePoints, 500),
          payload.active === false ? false : true,
          Boolean(payload.isConfigurableGuest),
          payload.website || null
        ]
      );
      return mapPgStartupRow(rows[0]);
    },
    async updateStartup(id, u) {
      return runTx(async (client) => {
        const existingRes = await client.query(
          "SELECT * FROM startups WHERE id = $1 FOR UPDATE",
          [id]
        );
        const existingRow = existingRes.rows[0];
        if (!existingRow) {
          return { ok: false, httpStatus: 404, error: "Startup n\xE3o encontrada" };
        }
        const current = mapPgStartupRow(existingRow);
        await client.query(
          `
            UPDATE startups
            SET name = $1, short_name = $2, tagline = $3, description = $4,
                category = $5, solution_presentation = $6, booth_number = $7,
                logo_text = $8, available_points = $9, active = $10
            WHERE id = $11
          `,
          [
            u.name ?? current.name,
            u.shortName ?? current.shortName,
            u.tagline ?? current.tagline,
            u.description ?? current.description,
            u.category ?? current.category,
            u.solutionPresentation ?? current.solutionPresentation,
            u.boothNumber ?? current.boothNumber,
            u.logoText ?? current.logoText,
            toSafeNumber(u.availablePoints, current.availablePoints),
            Boolean(u.active ?? current.active),
            id
          ]
        );
        const allRes = await client.query(
          "SELECT * FROM startups ORDER BY id ASC"
        );
        return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgStartupRow) };
      });
    },
    async toggleStartupActive(id) {
      return runTx(async (client) => {
        await client.query("UPDATE startups SET active = NOT active WHERE id = $1", [id]);
        const allRes = await client.query(
          "SELECT * FROM startups ORDER BY id ASC"
        );
        return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgStartupRow) };
      });
    },
    async deleteStartup(id) {
      try {
        return await runTx(async (client) => {
          const refRes = await client.query(
            `SELECT (
               (SELECT COUNT(*) FROM missions WHERE startup_id = $1) +
               (SELECT COUNT(*) FROM mission_completions WHERE startup_id = $1) +
               (SELECT COUNT(*) FROM qr_codes WHERE startup_id = $1)
             ) AS total`,
            [id]
          );
          if (toSafeNumber(refRes.rows[0]?.total, 0) > 0) {
            return {
              ok: false,
              httpStatus: 409,
              code: "STARTUP_IN_USE",
              error: "N\xE3o \xE9 poss\xEDvel excluir esta startup pois existem miss\xF5es, QR Codes ou registros hist\xF3ricos vinculados. Desative a startup em vez de exclu\xED-la."
            };
          }
          await client.query("DELETE FROM startups WHERE id = $1", [id]);
          const allRes = await client.query(
            "SELECT * FROM startups ORDER BY id ASC"
          );
          return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgStartupRow) };
        });
      } catch (err) {
        if (isPgFkViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "STARTUP_IN_USE",
            error: "N\xE3o \xE9 poss\xEDvel excluir esta startup pois existem miss\xF5es, QR Codes ou registros hist\xF3ricos vinculados. Desative a startup em vez de exclu\xED-la."
          };
        }
        throw err;
      }
    },
    async listAllMissions() {
      const { rows } = await runQuery(
        `SELECT * FROM missions
         ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC`,
        [],
        true
      );
      return rows.map(mapPgMissionRow);
    },
    async listActiveMissions() {
      const { rows } = await runQuery(
        `SELECT * FROM missions
         WHERE active = TRUE
         ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC`,
        [],
        true
      );
      return rows.map(mapPgMissionRow);
    },
    async toggleMissionActive(id) {
      return runTx(async (client) => {
        await client.query("SELECT pg_advisory_xact_lock($1)", [
          CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY
        ]);
        const res = await client.query("SELECT id, active, sequence_order FROM missions WHERE id = $1 FOR UPDATE", [id]);
        const row = res.rows[0];
        if (!row) {
          return { ok: false, httpStatus: 404, error: "Miss\xE3o n\xE3o encontrada" };
        }
        const isOfficial = row.sequence_order !== null && row.sequence_order !== void 0;
        if (isOfficial && await hasOfficialCircuitStartedPg(client)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "CIRCUIT_LOCKED",
            error: "O circuito oficial j\xE1 foi iniciado por participantes. N\xE3o \xE9 permitido ativar ou desativar miss\xF5es oficiais."
          };
        }
        const nextActive = !toBool(row.active, false);
        const nextSeqOrder = !nextActive && isOfficial ? null : row.sequence_order;
        await client.query(
          "UPDATE missions SET active = $1, sequence_order = $2 WHERE id = $3",
          [nextActive, nextSeqOrder, id]
        );
        const officialCountRes = await client.query(
          "SELECT COUNT(*) AS count FROM missions WHERE active = TRUE AND sequence_order IS NOT NULL"
        );
        if (toSafeNumber(officialCountRes.rows[0]?.count, 0) > 0) {
          await compactCircuitSequencesPg(client);
          await recalculateCircuitMissionPointsPg(client);
        }
        const allRes = await client.query(
          `SELECT * FROM missions
           ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC`
        );
        return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgMissionRow) };
      });
    },
    async getEventSettings() {
      const { rows } = await runQuery(
        "SELECT * FROM event_settings WHERE id = 1 LIMIT 1",
        [],
        true
      );
      if (!rows[0]) return null;
      const activeTimerRes = await runQuery(
        "SELECT timer_enabled FROM missions WHERE active = TRUE",
        [],
        true
      );
      return mapPgEventSettingsRow(
        rows[0],
        activeTimerRes.rows.map((r) => r.timer_enabled)
      );
    },
    async updateEventSettings(u, nowMs = Date.now()) {
      return runTx(async (client) => {
        const res = await client.query(
          "SELECT * FROM event_settings WHERE id = 1 FOR UPDATE"
        );
        const row = res.rows[0];
        if (!row) {
          return { ok: false, httpStatus: 404, error: "Configura\xE7\xF5es do evento n\xE3o encontradas." };
        }
        const current = mapPgEventSettingsRow(row);
        const currentDefaultTimer = toSafeNumber(row.default_mission_timer_minutes, 5);
        const defaultTimer = u.defaultMissionTimerMinutes !== void 0 ? Math.max(
          MIN_MISSION_TIMER_MINUTES_CFG,
          Math.min(
            MAX_MISSION_TIMER_MINUTES_CFG,
            Math.trunc(toSafeNumber(u.defaultMissionTimerMinutes, currentDefaultTimer))
          )
        ) : currentDefaultTimer;
        if (defaultTimer !== currentDefaultTimer && await hasActiveDefaultMissionTimerPg(client, nowMs)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "MISSION_TIMER_IN_PROGRESS",
            error: "H\xE1 participante(s) com cron\xF4metro em andamento em miss\xE3o oficial que utiliza o tempo padr\xE3o global. Aguarde a conclus\xE3o ou expira\xE7\xE3o antes de alterar o tempo padr\xE3o."
          };
        }
        const updatedRes = await client.query(
          `
            UPDATE event_settings
            SET event_name = $1, dates = $2, location = $3, city = $4,
                description = $5, active_period = $6, scoring_rules_json = $7::jsonb,
                tie_breaker_criteria_json = $8::jsonb, rewards_enabled = $9,
                rewards_description = $10, default_mission_timer_minutes = $11
            WHERE id = 1
            RETURNING *
          `,
          [
            u.eventName ?? current.eventName,
            u.dates ?? current.dates,
            u.location ?? current.location,
            u.city ?? current.city,
            u.description ?? current.description,
            u.activePeriod ?? current.activePeriod,
            JSON.stringify(u.scoringRules ?? current.scoringRules),
            JSON.stringify(u.tieBreakerCriteria ?? current.tieBreakerCriteria),
            Boolean(u.rewardsEnabled ?? current.rewardsEnabled),
            u.rewardsDescription ?? current.rewardsDescription,
            defaultTimer
          ]
        );
        return { ok: true, httpStatus: 200, data: mapPgEventSettingsRow(updatedRes.rows[0]) };
      });
    },
    async listGovernancePlans() {
      const { rows } = await runQuery(
        "SELECT * FROM governance_plans ORDER BY code ASC",
        [],
        true
      );
      return rows.map(mapPgGovernancePlanRow);
    },
    async updateGovernancePlan(id, u) {
      return runTx(async (client) => {
        const res = await client.query(
          "SELECT * FROM governance_plans WHERE id = $1 FOR UPDATE",
          [id]
        );
        const row = res.rows[0];
        if (!row) {
          return { ok: false, httpStatus: 404, error: "Plano de governan\xE7a n\xE3o encontrado" };
        }
        const current = mapPgGovernancePlanRow(row);
        await client.query(
          `
            UPDATE governance_plans
            SET name = $1, objective = $2, description = $3, responsible = $4,
                indicators = $5, status = $6, related_documents_json = $7::jsonb
            WHERE id = $8
          `,
          [
            u.name ?? current.name,
            u.objective ?? current.objective,
            u.description ?? current.description,
            u.responsible ?? current.responsible,
            u.indicators ?? current.indicators,
            u.status ?? current.status,
            JSON.stringify(u.relatedDocuments ?? current.relatedDocuments),
            id
          ]
        );
        const allRes = await client.query(
          "SELECT * FROM governance_plans ORDER BY code ASC"
        );
        return { ok: true, httpStatus: 200, data: allRes.rows.map(mapPgGovernancePlanRow) };
      });
    },
    async listAdminUsers(roleFilter) {
      const { rows } = roleFilter ? await runQuery(
        "SELECT * FROM participants WHERE UPPER(role) = $1 ORDER BY LOWER(name) ASC",
        [roleFilter],
        true
      ) : await runQuery(
        `SELECT * FROM participants
             ORDER BY CASE UPPER(role) WHEN 'ADMIN' THEN 1 WHEN 'STARTUP' THEN 2 ELSE 3 END, LOWER(name) ASC`,
        [],
        true
      );
      return rows.map(mapPgParticipantRow2);
    },
    async createAdminUser(body) {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const nickname = typeof body.nickname === "string" && body.nickname.trim().length > 0 ? body.nickname.trim() : name.split(/\s+/)[0] || "Usu\xE1rio";
      const role = normalizeAdminUserRoleValue(body.role);
      const status = typeof body.status === "string" && ALLOWED_ADMIN_USER_STATUSES.has(body.status) ? body.status : "Ativo";
      const password = typeof body.password === "string" ? body.password : "";
      const phone = typeof body.phone === "string" && body.phone.trim() ? body.phone.trim() : null;
      let startupId = typeof body.startupId === "string" && body.startupId.trim().length > 0 ? body.startupId.trim() : null;
      if (name.length < 2) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Informe um nome v\xE1lido (m\xEDnimo 2 caracteres)."
        };
      }
      if (!EMAIL_VALIDATION_REGEX.test(email)) {
        return { ok: false, httpStatus: 400, error: "Informe um e-mail v\xE1lido." };
      }
      if (!role) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Perfil inv\xE1lido. Use ADMIN, STARTUP ou PARTICIPANT."
        };
      }
      if (password.length < MIN_ADMIN_USER_PASSWORD_LENGTH) {
        return {
          ok: false,
          httpStatus: 400,
          error: `A senha inicial deve conter no m\xEDnimo ${MIN_ADMIN_USER_PASSWORD_LENGTH} caracteres.`
        };
      }
      if (role === "STARTUP" && !startupId) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Selecione a startup vinculada para o perfil STARTUP."
        };
      }
      if (role !== "STARTUP") {
        startupId = null;
      }
      const id = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const avatar = computeUserInitials(name);
      const passwordHash = hashPassword(password);
      const registeredAt = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      try {
        return await runTx(async (client) => {
          if (role === "STARTUP" && startupId) {
            const stRes = await client.query(
              "SELECT id FROM startups WHERE id = $1 LIMIT 1",
              [startupId]
            );
            if (!stRes.rows[0]) {
              return { ok: false, httpStatus: 400, error: "Startup selecionada n\xE3o encontrada." };
            }
          }
          const emailRes = await client.query(
            "SELECT id FROM participants WHERE LOWER(email) = $1 LIMIT 1",
            [email]
          );
          if (emailRes.rows[0]) {
            return {
              ok: false,
              httpStatus: 409,
              error: "J\xE1 existe uma conta cadastrada com este e-mail."
            };
          }
          const insertedRes = await client.query(
            `
              INSERT INTO participants (
                id, event_id, name, nickname, email, phone, password_hash, role, startup_id, avatar,
                points, ranking_position, completed_missions_count, visited_startups_json,
                registered_at, status, show_nickname_in_public_ranking,
                allow_activity_notifications, share_startup_interests, is_current_session
              ) VALUES (
                $1, 'default', $2, $3, $4, $5, $6, $7, $8, $9,
                0, 999, 0, '[]'::jsonb,
                $10, $11, TRUE,
                TRUE, FALSE, FALSE
              )
              RETURNING *
            `,
            [id, name, nickname, email, phone, passwordHash, role, startupId, avatar, registeredAt, status]
          );
          return { ok: true, httpStatus: 201, data: mapPgParticipantRow2(insertedRes.rows[0]) };
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            error: "J\xE1 existe uma conta cadastrada com este e-mail."
          };
        }
        throw err;
      }
    },
    async updateAdminUser(id, actorUserId, body) {
      try {
        return await runTx(async (client) => {
          const existingRes = await client.query(
            "SELECT * FROM participants WHERE id = $1 FOR UPDATE",
            [id]
          );
          const existing = existingRes.rows[0];
          if (!existing) {
            return { ok: false, httpStatus: 404, error: "Usu\xE1rio n\xE3o encontrado." };
          }
          const currentRole = normalizeAdminUserRoleValue(existing.role) || "PARTICIPANT";
          const nextRole = body.role !== void 0 ? normalizeAdminUserRoleValue(body.role) : currentRole;
          if (!nextRole) {
            return {
              ok: false,
              httpStatus: 400,
              error: "Perfil inv\xE1lido. Use ADMIN, STARTUP ou PARTICIPANT."
            };
          }
          const nextStatus = body.status !== void 0 ? ALLOWED_ADMIN_USER_STATUSES.has(body.status) ? body.status : null : String(existing.status || "Ativo");
          if (!nextStatus) {
            return { ok: false, httpStatus: 400, error: "Status inv\xE1lido." };
          }
          const isSelf = actorUserId === id;
          if (isSelf && (nextRole !== "ADMIN" || nextStatus !== "Ativo")) {
            return {
              ok: false,
              httpStatus: 400,
              error: "Voc\xEA n\xE3o pode remover seu pr\xF3prio perfil de administrador nem desativar sua conta."
            };
          }
          if (currentRole === "ADMIN" && (nextRole !== "ADMIN" || nextStatus !== "Ativo")) {
            const adminCntRes = await client.query(
              "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != $1",
              [id]
            );
            if (toSafeNumber(adminCntRes.rows[0]?.cnt, 0) === 0) {
              return {
                ok: false,
                httpStatus: 400,
                error: "N\xE3o \xE9 poss\xEDvel alterar ou desativar o \xFAnico administrador ativo do sistema."
              };
            }
          }
          const nextName = body.name !== void 0 ? String(body.name).trim() : String(existing.name || "");
          const nextNickname = body.nickname !== void 0 && String(body.nickname).trim().length > 0 ? String(body.nickname).trim() : String(existing.nickname || nextName.split(/\s+/)[0] || "Usu\xE1rio");
          const nextEmail = body.email !== void 0 ? String(body.email).trim().toLowerCase() : String(existing.email || "").toLowerCase();
          const nextPhone = body.phone !== void 0 ? body.phone && String(body.phone).trim() ? String(body.phone).trim() : null : existing.phone ? String(existing.phone) : null;
          if (nextName.length < 2) {
            return {
              ok: false,
              httpStatus: 400,
              error: "Informe um nome v\xE1lido (m\xEDnimo 2 caracteres)."
            };
          }
          if (!EMAIL_VALIDATION_REGEX.test(nextEmail)) {
            return { ok: false, httpStatus: 400, error: "Informe um e-mail v\xE1lido." };
          }
          const dupRes = await client.query(
            "SELECT id FROM participants WHERE LOWER(email) = $1 AND id != $2 LIMIT 1",
            [nextEmail, id]
          );
          if (dupRes.rows[0]) {
            return {
              ok: false,
              httpStatus: 409,
              error: "J\xE1 existe outro usu\xE1rio cadastrado com este e-mail."
            };
          }
          let nextStartupId = body.startupId !== void 0 ? body.startupId && String(body.startupId).trim().length > 0 ? String(body.startupId).trim() : null : existing.startup_id ? String(existing.startup_id) : null;
          if (nextRole === "STARTUP") {
            if (!nextStartupId) {
              return {
                ok: false,
                httpStatus: 400,
                error: "Selecione a startup vinculada para o perfil STARTUP."
              };
            }
            const stRes = await client.query(
              "SELECT id FROM startups WHERE id = $1 LIMIT 1",
              [nextStartupId]
            );
            if (!stRes.rows[0]) {
              return { ok: false, httpStatus: 400, error: "Startup selecionada n\xE3o encontrada." };
            }
          } else {
            nextStartupId = null;
          }
          let nextPasswordHash = String(existing.password_hash || "");
          let passwordChanged = false;
          if (typeof body.password === "string" && body.password.length > 0) {
            if (body.password.length < MIN_ADMIN_USER_PASSWORD_LENGTH) {
              return {
                ok: false,
                httpStatus: 400,
                error: `A nova senha deve conter no m\xEDnimo ${MIN_ADMIN_USER_PASSWORD_LENGTH} caracteres.`
              };
            }
            nextPasswordHash = hashPassword(body.password);
            passwordChanged = true;
          }
          const nextAvatar = computeUserInitials(nextName);
          const updatedRes = await client.query(
            `
              UPDATE participants
              SET name = $1, nickname = $2, email = $3, phone = $4, role = $5,
                  startup_id = $6, status = $7, avatar = $8, password_hash = $9
              WHERE id = $10
              RETURNING *
            `,
            [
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
            ]
          );
          if (passwordChanged || nextRole !== currentRole || nextStatus !== "Ativo") {
            await client.query("DELETE FROM auth_sessions WHERE user_id = $1", [id]);
          }
          return { ok: true, httpStatus: 200, data: mapPgParticipantRow2(updatedRes.rows[0]) };
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            error: "J\xE1 existe outro usu\xE1rio cadastrado com este e-mail."
          };
        }
        throw err;
      }
    },
    async deleteAdminUser(id, actorUserId) {
      if (actorUserId === id) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Voc\xEA n\xE3o pode excluir a pr\xF3pria conta logada."
        };
      }
      try {
        return await runTx(async (client) => {
          const existingRes = await client.query(
            "SELECT id, role FROM participants WHERE id = $1 FOR UPDATE",
            [id]
          );
          const existing = existingRes.rows[0];
          if (!existing) {
            return { ok: false, httpStatus: 404, error: "Usu\xE1rio n\xE3o encontrado." };
          }
          if (String(existing.role).toUpperCase() === "ADMIN") {
            const adminCntRes = await client.query(
              "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != $1",
              [id]
            );
            if (toSafeNumber(adminCntRes.rows[0]?.cnt, 0) === 0) {
              return {
                ok: false,
                httpStatus: 400,
                error: "N\xE3o \xE9 poss\xEDvel excluir o \xFAnico administrador ativo do sistema."
              };
            }
          }
          await client.query("DELETE FROM auth_sessions WHERE user_id = $1", [id]);
          await client.query("DELETE FROM participants WHERE id = $1", [id]);
          return { ok: true, httpStatus: 200, data: { deleted: true, id } };
        });
      } catch (err) {
        if (isPgFkViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "USER_HAS_AUDIT_HISTORY",
            error: "N\xE3o \xE9 poss\xEDvel excluir este usu\xE1rio pois existem hist\xF3ricos audit\xE1veis vinculados (evid\xEAncias, leituras de QR Code ou transa\xE7\xF5es de pontos). Inative a conta em vez de exclu\xED-la."
          };
        }
        throw err;
      }
    }
  };
}

// server/repositories/catalogAdmin/catalogAdminRepository.sqlite.ts
function createSqliteCatalogAdminRepository(targetDb = db) {
  function countOtherActiveAdmins(excludeUserId) {
    const row = targetDb.prepare(
      "SELECT COUNT(*) AS cnt FROM participants WHERE UPPER(role) = 'ADMIN' AND status = 'Ativo' AND id != ?"
    ).get(excludeUserId);
    return Number(row?.cnt || 0);
  }
  return {
    driver: "sqlite",
    async listStartups(includeInactive) {
      const rows = includeInactive ? targetDb.prepare("SELECT * FROM startups").all() : targetDb.prepare("SELECT * FROM startups WHERE active = 1").all();
      return rows.map(mapStartupRow);
    },
    async createStartup(payload) {
      const newId = `st-${Date.now()}`;
      targetDb.prepare(`
          INSERT INTO startups (
            id, name, short_name, tagline, description, category,
            solution_presentation, booth_number, logo_text, available_points,
            active, is_configurable_guest, website
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
        newId,
        payload.name,
        payload.shortName || payload.name,
        payload.tagline || "",
        payload.description || "",
        payload.category || "Ecossistema",
        payload.solutionPresentation || "",
        payload.boothNumber || "Pavilh\xE3o Inova\xE7\xE3o",
        payload.logoText || "START",
        Number(payload.availablePoints || 500),
        payload.active === false ? 0 : 1,
        payload.isConfigurableGuest ? 1 : 0,
        payload.website || null
      );
      const created = targetDb.prepare("SELECT * FROM startups WHERE id = ?").get(newId);
      return mapStartupRow(created);
    },
    async updateStartup(id, u) {
      const existingRow = targetDb.prepare("SELECT * FROM startups WHERE id = ?").get(id);
      if (!existingRow) {
        return { ok: false, httpStatus: 404, error: "Startup n\xE3o encontrada" };
      }
      const current = mapStartupRow(existingRow);
      targetDb.prepare(`
          UPDATE startups
          SET name = ?, short_name = ?, tagline = ?, description = ?,
              category = ?, solution_presentation = ?, booth_number = ?,
              logo_text = ?, available_points = ?, active = ?
          WHERE id = ?
        `).run(
        u.name ?? current.name,
        u.shortName ?? current.shortName,
        u.tagline ?? current.tagline,
        u.description ?? current.description,
        u.category ?? current.category,
        u.solutionPresentation ?? current.solutionPresentation,
        u.boothNumber ?? current.boothNumber,
        u.logoText ?? current.logoText,
        Number(u.availablePoints ?? current.availablePoints),
        u.active ?? current.active ? 1 : 0,
        id
      );
      const rows = targetDb.prepare("SELECT * FROM startups").all();
      return { ok: true, httpStatus: 200, data: rows.map(mapStartupRow) };
    },
    async toggleStartupActive(id) {
      targetDb.prepare("UPDATE startups SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END WHERE id = ?").run(id);
      const rows = targetDb.prepare("SELECT * FROM startups").all();
      return { ok: true, httpStatus: 200, data: rows.map(mapStartupRow) };
    },
    async deleteStartup(id) {
      targetDb.prepare("DELETE FROM startups WHERE id = ?").run(id);
      const rows = targetDb.prepare("SELECT * FROM startups").all();
      return { ok: true, httpStatus: 200, data: rows.map(mapStartupRow) };
    },
    async listAllMissions() {
      const rows = targetDb.prepare(
        "SELECT * FROM missions ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC"
      ).all();
      return rows.map(mapMissionRow);
    },
    async listActiveMissions() {
      const rows = targetDb.prepare(
        "SELECT * FROM missions WHERE active = 1 ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC"
      ).all();
      return rows.map(mapMissionRow);
    },
    async toggleMissionActive(id) {
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        const row = targetDb.prepare("SELECT id, active, sequence_order FROM missions WHERE id = ?").get(id);
        if (!row) {
          targetDb.exec("ROLLBACK;");
          return { ok: false, httpStatus: 404, error: "Miss\xE3o n\xE3o encontrada" };
        }
        const isOfficial = row.sequence_order !== null && row.sequence_order !== void 0;
        const isStarted = hasOfficialCircuitStartedInDb(targetDb);
        if (isStarted && isOfficial) {
          targetDb.exec("ROLLBACK;");
          return {
            ok: false,
            httpStatus: 409,
            error: "O circuito oficial j\xE1 foi iniciado por participantes. N\xE3o \xE9 permitido ativar ou desativar miss\xF5es oficiais.",
            code: "CIRCUIT_LOCKED"
          };
        }
        const newActive = row.active === 1 ? 0 : 1;
        const newSeqOrder = newActive === 0 && isOfficial ? null : row.sequence_order;
        targetDb.prepare("UPDATE missions SET active = ?, sequence_order = ? WHERE id = ?").run(newActive, newSeqOrder, id);
        const hasOfficial = targetDb.prepare(
          "SELECT COUNT(*) as count FROM missions WHERE active = 1 AND sequence_order IS NOT NULL"
        ).get();
        if (hasOfficial.count > 0) {
          compactCircuitSequencesInDb(targetDb);
          recalculateCircuitMissionPointsInDb(targetDb);
        }
        targetDb.exec("COMMIT;");
        const rows = targetDb.prepare(
          "SELECT * FROM missions ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC"
        ).all();
        return { ok: true, httpStatus: 200, data: rows.map(mapMissionRow) };
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        throw err;
      }
    },
    async getEventSettings() {
      const row = targetDb.prepare("SELECT * FROM event_settings WHERE id = 1").get();
      return row ? mapEventSettingsRow(row) : null;
    },
    async updateEventSettings(u, nowMs = Date.now()) {
      const row = targetDb.prepare("SELECT * FROM event_settings WHERE id = 1").get();
      if (!row) {
        return { ok: false, httpStatus: 404, error: "Configura\xE7\xF5es do evento n\xE3o encontradas." };
      }
      const current = mapEventSettingsRow(row);
      const currentDefaultTimer = Number(row.default_mission_timer_minutes || 5);
      const defaultTimer = u.defaultMissionTimerMinutes !== void 0 ? Math.max(
        MIN_MISSION_TIMER_MINUTES_CFG,
        Math.min(
          MAX_MISSION_TIMER_MINUTES_CFG,
          Math.trunc(Number(u.defaultMissionTimerMinutes))
        )
      ) : currentDefaultTimer;
      if (defaultTimer !== currentDefaultTimer && hasActiveInProgressTimerForDefaultMissionsInDb(targetDb, nowMs)) {
        return {
          ok: false,
          httpStatus: 409,
          error: "H\xE1 participante(s) com cron\xF4metro em andamento em miss\xE3o oficial que utiliza o tempo padr\xE3o global. Aguarde a conclus\xE3o ou expira\xE7\xE3o antes de alterar o tempo padr\xE3o.",
          code: "MISSION_TIMER_IN_PROGRESS"
        };
      }
      targetDb.prepare(`
          UPDATE event_settings
          SET event_name = ?, dates = ?, location = ?, city = ?,
              description = ?, active_period = ?, scoring_rules_json = ?,
              tie_breaker_criteria_json = ?, rewards_enabled = ?, rewards_description = ?,
              default_mission_timer_minutes = ?
          WHERE id = 1
        `).run(
        u.eventName ?? current.eventName,
        u.dates ?? current.dates,
        u.location ?? current.location,
        u.city ?? current.city,
        u.description ?? current.description,
        u.activePeriod ?? current.activePeriod,
        JSON.stringify(u.scoringRules ?? current.scoringRules),
        JSON.stringify(u.tieBreakerCriteria ?? current.tieBreakerCriteria),
        u.rewardsEnabled ?? current.rewardsEnabled ? 1 : 0,
        u.rewardsDescription ?? current.rewardsDescription,
        defaultTimer
      );
      const updated = targetDb.prepare("SELECT * FROM event_settings WHERE id = 1").get();
      return { ok: true, httpStatus: 200, data: mapEventSettingsRow(updated) };
    },
    async listGovernancePlans() {
      const rows = targetDb.prepare("SELECT * FROM governance_plans ORDER BY code ASC").all();
      return rows.map(mapGovernancePlanRow);
    },
    async updateGovernancePlan(id, u) {
      const row = targetDb.prepare("SELECT * FROM governance_plans WHERE id = ?").get(id);
      if (!row) {
        return { ok: false, httpStatus: 404, error: "Plano de governan\xE7a n\xE3o encontrado" };
      }
      const current = mapGovernancePlanRow(row);
      targetDb.prepare(`
          UPDATE governance_plans
          SET name = ?, objective = ?, description = ?, responsible = ?,
              indicators = ?, status = ?, related_documents_json = ?
          WHERE id = ?
        `).run(
        u.name ?? current.name,
        u.objective ?? current.objective,
        u.description ?? current.description,
        u.responsible ?? current.responsible,
        u.indicators ?? current.indicators,
        u.status ?? current.status,
        JSON.stringify(u.relatedDocuments ?? current.relatedDocuments),
        id
      );
      const rows = targetDb.prepare("SELECT * FROM governance_plans ORDER BY code ASC").all();
      return { ok: true, httpStatus: 200, data: rows.map(mapGovernancePlanRow) };
    },
    async listAdminUsers(roleFilter) {
      const rows = roleFilter ? targetDb.prepare("SELECT * FROM participants WHERE UPPER(role) = ? ORDER BY LOWER(name) ASC").all(roleFilter) : targetDb.prepare(
        `SELECT * FROM participants
               ORDER BY CASE UPPER(role) WHEN 'ADMIN' THEN 1 WHEN 'STARTUP' THEN 2 ELSE 3 END, LOWER(name) ASC`
      ).all();
      return rows.map(mapParticipantRow);
    },
    async createAdminUser(body) {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const nickname = typeof body.nickname === "string" && body.nickname.trim().length > 0 ? body.nickname.trim() : name.split(/\s+/)[0] || "Usu\xE1rio";
      const role = normalizeAdminUserRoleValue(body.role);
      const status = typeof body.status === "string" && ALLOWED_ADMIN_USER_STATUSES.has(body.status) ? body.status : "Ativo";
      const password = typeof body.password === "string" ? body.password : "";
      const phone = typeof body.phone === "string" && body.phone.trim() ? body.phone.trim() : null;
      let startupId = typeof body.startupId === "string" && body.startupId.trim().length > 0 ? body.startupId.trim() : null;
      if (name.length < 2) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Informe um nome v\xE1lido (m\xEDnimo 2 caracteres)."
        };
      }
      if (!EMAIL_VALIDATION_REGEX.test(email)) {
        return { ok: false, httpStatus: 400, error: "Informe um e-mail v\xE1lido." };
      }
      if (!role) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Perfil inv\xE1lido. Use ADMIN, STARTUP ou PARTICIPANT."
        };
      }
      if (password.length < MIN_ADMIN_USER_PASSWORD_LENGTH) {
        return {
          ok: false,
          httpStatus: 400,
          error: `A senha inicial deve conter no m\xEDnimo ${MIN_ADMIN_USER_PASSWORD_LENGTH} caracteres.`
        };
      }
      if (role === "STARTUP") {
        if (!startupId) {
          return {
            ok: false,
            httpStatus: 400,
            error: "Selecione a startup vinculada para o perfil STARTUP."
          };
        }
        const startupExists = targetDb.prepare("SELECT id FROM startups WHERE id = ? LIMIT 1").get(startupId);
        if (!startupExists) {
          return { ok: false, httpStatus: 400, error: "Startup selecionada n\xE3o encontrada." };
        }
      } else {
        startupId = null;
      }
      const emailTaken = targetDb.prepare("SELECT id FROM participants WHERE LOWER(email) = ? LIMIT 1").get(email);
      if (emailTaken) {
        return {
          ok: false,
          httpStatus: 409,
          error: "J\xE1 existe uma conta cadastrada com este e-mail."
        };
      }
      const id = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const avatar = computeUserInitials(name);
      const passwordHash = hashPassword(password);
      const registeredAt = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      targetDb.prepare(`
          INSERT INTO participants (
            id, name, nickname, email, phone, password_hash, role, startup_id, avatar,
            points, ranking_position, completed_missions_count, visited_startups_json,
            registered_at, status, show_nickname_in_public_ranking,
            allow_activity_notifications, share_startup_interests, is_current_session
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 999, 0, '[]', ?, ?, 1, 1, 0, 0)
        `).run(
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
      const created = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(id);
      return { ok: true, httpStatus: 201, data: mapParticipantRow(created) };
    },
    async updateAdminUser(id, actorUserId, body) {
      const existing = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(id);
      if (!existing) {
        return { ok: false, httpStatus: 404, error: "Usu\xE1rio n\xE3o encontrado." };
      }
      const currentRole = normalizeAdminUserRoleValue(existing.role) || "PARTICIPANT";
      const nextRole = body.role !== void 0 ? normalizeAdminUserRoleValue(body.role) : currentRole;
      if (!nextRole) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Perfil inv\xE1lido. Use ADMIN, STARTUP ou PARTICIPANT."
        };
      }
      const nextStatus = body.status !== void 0 ? ALLOWED_ADMIN_USER_STATUSES.has(body.status) ? body.status : null : String(existing.status || "Ativo");
      if (!nextStatus) {
        return { ok: false, httpStatus: 400, error: "Status inv\xE1lido." };
      }
      const isSelf = actorUserId === id;
      if (isSelf && (nextRole !== "ADMIN" || nextStatus !== "Ativo")) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Voc\xEA n\xE3o pode remover seu pr\xF3prio perfil de administrador nem desativar sua conta."
        };
      }
      if (currentRole === "ADMIN" && (nextRole !== "ADMIN" || nextStatus !== "Ativo")) {
        if (countOtherActiveAdmins(id) === 0) {
          return {
            ok: false,
            httpStatus: 400,
            error: "N\xE3o \xE9 poss\xEDvel alterar ou desativar o \xFAnico administrador ativo do sistema."
          };
        }
      }
      const nextName = body.name !== void 0 ? String(body.name).trim() : String(existing.name || "");
      const nextNickname = body.nickname !== void 0 && String(body.nickname).trim().length > 0 ? String(body.nickname).trim() : String(existing.nickname || nextName.split(/\s+/)[0] || "Usu\xE1rio");
      const nextEmail = body.email !== void 0 ? String(body.email).trim().toLowerCase() : String(existing.email || "").toLowerCase();
      const nextPhone = body.phone !== void 0 ? body.phone && String(body.phone).trim() ? String(body.phone).trim() : null : existing.phone ? String(existing.phone) : null;
      if (nextName.length < 2) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Informe um nome v\xE1lido (m\xEDnimo 2 caracteres)."
        };
      }
      if (!EMAIL_VALIDATION_REGEX.test(nextEmail)) {
        return { ok: false, httpStatus: 400, error: "Informe um e-mail v\xE1lido." };
      }
      const duplicateEmail = targetDb.prepare("SELECT id FROM participants WHERE LOWER(email) = ? AND id != ? LIMIT 1").get(nextEmail, id);
      if (duplicateEmail) {
        return {
          ok: false,
          httpStatus: 409,
          error: "J\xE1 existe outro usu\xE1rio cadastrado com este e-mail."
        };
      }
      let nextStartupId = body.startupId !== void 0 ? body.startupId && String(body.startupId).trim().length > 0 ? String(body.startupId).trim() : null : existing.startup_id ? String(existing.startup_id) : null;
      if (nextRole === "STARTUP") {
        if (!nextStartupId) {
          return {
            ok: false,
            httpStatus: 400,
            error: "Selecione a startup vinculada para o perfil STARTUP."
          };
        }
        const startupExists = targetDb.prepare("SELECT id FROM startups WHERE id = ? LIMIT 1").get(nextStartupId);
        if (!startupExists) {
          return { ok: false, httpStatus: 400, error: "Startup selecionada n\xE3o encontrada." };
        }
      } else {
        nextStartupId = null;
      }
      let nextPasswordHash = String(existing.password_hash || "");
      let passwordChanged = false;
      if (typeof body.password === "string" && body.password.length > 0) {
        if (body.password.length < MIN_ADMIN_USER_PASSWORD_LENGTH) {
          return {
            ok: false,
            httpStatus: 400,
            error: `A nova senha deve conter no m\xEDnimo ${MIN_ADMIN_USER_PASSWORD_LENGTH} caracteres.`
          };
        }
        nextPasswordHash = hashPassword(body.password);
        passwordChanged = true;
      }
      const nextAvatar = computeUserInitials(nextName);
      targetDb.prepare(`
          UPDATE participants
          SET name = ?, nickname = ?, email = ?, phone = ?, role = ?,
              startup_id = ?, status = ?, avatar = ?, password_hash = ?
          WHERE id = ?
        `).run(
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
      if (passwordChanged || nextRole !== currentRole || nextStatus !== "Ativo") {
        targetDb.prepare("DELETE FROM auth_sessions WHERE user_id = ?").run(id);
      }
      const updated = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(id);
      return { ok: true, httpStatus: 200, data: mapParticipantRow(updated) };
    },
    async deleteAdminUser(id, actorUserId) {
      if (actorUserId === id) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Voc\xEA n\xE3o pode excluir a pr\xF3pria conta logada."
        };
      }
      const existing = targetDb.prepare("SELECT id, role FROM participants WHERE id = ? LIMIT 1").get(id);
      if (!existing) {
        return { ok: false, httpStatus: 404, error: "Usu\xE1rio n\xE3o encontrado." };
      }
      if (String(existing.role).toUpperCase() === "ADMIN" && countOtherActiveAdmins(id) === 0) {
        return {
          ok: false,
          httpStatus: 400,
          error: "N\xE3o \xE9 poss\xEDvel excluir o \xFAnico administrador ativo do sistema."
        };
      }
      targetDb.prepare("DELETE FROM auth_sessions WHERE user_id = ?").run(id);
      targetDb.prepare("DELETE FROM participants WHERE id = ?").run(id);
      return { ok: true, httpStatus: 200, data: { deleted: true, id } };
    }
  };
}

// server/repositories/catalogAdmin/catalogAdminRepository.ts
var cachedSqliteRepo2 = null;
var cachedPgRepo2 = null;
function getCatalogAdminRepository(env = process.env) {
  const driver = resolveDbDriver(env);
  if (driver === "postgres") {
    if (!cachedPgRepo2) {
      cachedPgRepo2 = createPgCatalogAdminRepository(getPgPool(env));
    }
    return cachedPgRepo2;
  }
  if (!cachedSqliteRepo2) {
    cachedSqliteRepo2 = createSqliteCatalogAdminRepository();
  }
  return cachedSqliteRepo2;
}

// server/repositories/missionEngine/missionEngineRepository.pg.ts
var VALID_SCHEMA_REGEX3 = /^[a-z_][a-z0-9_]*$/;
function validateOptionalSchema3(schemaName) {
  if (!schemaName) return void 0;
  if (!VALID_SCHEMA_REGEX3.test(schemaName)) {
    throw new Error(`INVALID_PG_SCHEMA_NAME: "${schemaName}"`);
  }
  return schemaName;
}
function mapPgMissionRow2(row) {
  const rawEvType = row.evidence_type ? String(row.evidence_type) : "";
  return {
    id: String(row.id),
    title: String(row.title),
    description: String(row.description),
    startupId: String(row.startup_id),
    startupName: String(row.startup_name),
    category: row.category,
    points: toSafeNumber(row.points, 0),
    estimatedTime: String(row.estimated_time),
    status: row.status,
    period: String(row.period),
    completionCriteria: String(row.completion_criteria),
    active: toBool(row.active, true),
    qrCodeRequired: row.qr_code_required ? String(row.qr_code_required) : void 0,
    quizQuestions: row.quiz_questions_json ? parseJsonField(row.quiz_questions_json, void 0) : void 0,
    timerMinutes: row.timer_minutes !== null && row.timer_minutes !== void 0 ? toSafeNumber(row.timer_minutes, MISSION_TIMER_DEFAULT_MINUTES) : null,
    timerEnabled: row.timer_enabled === void 0 || row.timer_enabled === null ? true : toBool(row.timer_enabled, true),
    sequenceOrder: row.sequence_order !== null && row.sequence_order !== void 0 ? toSafeNumber(row.sequence_order, 0) : void 0,
    trackId: row.track_id ? String(row.track_id) : null,
    relativeWeight: row.relative_weight !== null && row.relative_weight !== void 0 ? toSafeNumber(row.relative_weight, 10) : 10,
    unlockPoints: row.unlock_points !== null && row.unlock_points !== void 0 ? toSafeNumber(row.unlock_points, 0) : void 0,
    completionPoints: row.completion_points !== null && row.completion_points !== void 0 ? toSafeNumber(row.completion_points, 0) : void 0,
    maxSpeedBonus: row.max_speed_bonus !== null && row.max_speed_bonus !== void 0 ? toSafeNumber(row.max_speed_bonus, 0) : void 0,
    requiresEvidence: toBool(row.requires_evidence, false),
    evidenceType: VALID_MISSION_EVIDENCE_TYPES.includes(rawEvType) ? rawEvType : void 0,
    requiredEvidenceCount: Math.max(1, toSafeNumber(row.required_evidence_count, 1)),
    maxVideoSeconds: row.max_video_seconds !== null && row.max_video_seconds !== void 0 ? toSafeNumber(row.max_video_seconds, 0) : null,
    allowSharedEvidence: toBool(row.allow_shared_evidence, false),
    externalLink: row.external_link ? String(row.external_link) : void 0,
    availableFrom: row.available_from ? String(row.available_from) : null
  };
}
function mapPgParticipantRow3(row, dynamicRank) {
  return {
    id: String(row.id),
    name: String(row.name),
    nickname: String(row.nickname),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: normalizeUserRole(row.role),
    startupId: row.startup_id ? String(row.startup_id) : null,
    avatar: String(row.avatar),
    points: toSafeNumber(row.points, 0),
    rankingPosition: dynamicRank ?? toSafeNumber(row.ranking_position, 0),
    completedMissionsCount: toSafeNumber(row.completed_missions_count, 0),
    visitedStartupsIds: parseJsonField(row.visited_startups_json, []),
    registeredAt: String(row.registered_at),
    status: row.status,
    disqualifiedAt: row.disqualified_at ? String(row.disqualified_at) : null,
    disqualifiedBy: row.disqualified_by ? String(row.disqualified_by) : null,
    disqualificationReason: row.disqualification_reason ? String(row.disqualification_reason) : null,
    privacyPreferences: {
      showNicknameInPublicRanking: toBool(row.show_nickname_in_public_ranking, true),
      allowActivityNotifications: toBool(row.allow_activity_notifications, true),
      shareStartupInterests: toBool(row.share_startup_interests, false)
    },
    imagePublicityConsent: toBool(row.image_publicity_consent, false),
    imagePublicityConsentUpdatedAt: row.image_publicity_consent_updated_at ? String(row.image_publicity_consent_updated_at) : null,
    imagePublicityConsentVersion: row.image_publicity_consent_version ? String(row.image_publicity_consent_version) : null,
    privacyNoticeAccepted: toBool(row.privacy_notice_accepted, false),
    privacyNoticeAcceptedAt: row.privacy_notice_accepted_at ? String(row.privacy_notice_accepted_at) : null,
    privacyNoticeVersion: row.privacy_notice_version ? String(row.privacy_notice_version) : null
  };
}
function createPgMissionEngineRepository(pool, options = {}) {
  const schemaName = validateOptionalSchema3(options.schemaName);
  async function runTx(fn, txOptions) {
    return withPgTransaction(
      pool,
      async (client) => {
        if (schemaName) {
          await client.query(`SET LOCAL search_path TO "${schemaName}"`);
        }
        return fn(client);
      },
      txOptions
    );
  }
  async function acquireCircuitStructuralLock(client) {
    await client.query("SELECT pg_advisory_xact_lock($1)", [CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY]);
  }
  async function acquireCircuitSharedLock(client) {
    await client.query("SELECT pg_advisory_xact_lock_shared($1)", [
      CIRCUIT_STRUCTURAL_ADVISORY_LOCK_KEY
    ]);
  }
  async function computeDynamicRankingPositionPg(client, points, completedCount, registeredAt) {
    const res = await client.query(
      `SELECT COUNT(*) AS ahead
       FROM participants
       WHERE UPPER(role) = 'PARTICIPANT'
         AND (
           points > $1
           OR (points = $1 AND completed_missions_count > $2)
           OR (points = $1 AND completed_missions_count = $2 AND registered_at < $3)
         )`,
      [points, completedCount, registeredAt]
    );
    return toSafeNumber(res.rows[0]?.ahead, 0) + 1;
  }
  async function isTransactionReversedBySimulationPg(client, participantId, transactionId) {
    const res = await client.query(
      "SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1",
      [`REVERSAL_SIMULATION:${participantId}:${transactionId}`]
    );
    return Boolean(res.rows[0]);
  }
  async function findActiveTransactionByEventKeysPg(client, participantId, eventKeys) {
    for (const key of eventKeys) {
      const res = await client.query("SELECT id, points_delta, event_key FROM points_transactions WHERE event_key = $1 LIMIT 1", [
        key
      ]);
      const tx = res.rows[0];
      if (tx && !await isTransactionReversedBySimulationPg(client, participantId, tx.id)) {
        return {
          id: tx.id,
          points_delta: toSafeNumber(tx.points_delta, 0),
          event_key: tx.event_key
        };
      }
    }
    return void 0;
  }
  async function resolveNextIdempotentEventKeyPg(client, participantId, baseEventKey, postReversalEventKey = `${baseEventKey}:POST_SIM_REV`) {
    const res = await client.query(
      "SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1",
      [baseEventKey]
    );
    const existingBase = res.rows[0];
    if (existingBase && await isTransactionReversedBySimulationPg(client, participantId, existingBase.id)) {
      return postReversalEventKey;
    }
    return baseEventKey;
  }
  async function isEventTimersEnabledPg(client) {
    const sRes = await client.query(
      "SELECT * FROM event_settings WHERE id = 1 LIMIT 1"
    );
    return resolveEventTimersEnabled({ eventSettingsRow: sRes.rows[0] });
  }
  async function getMissionConfiguredDurationSecondsPg(client, missionId) {
    if (!await isEventTimersEnabledPg(client)) {
      return 0;
    }
    const mRes = await client.query("SELECT timer_minutes, timer_enabled FROM missions WHERE id = $1 LIMIT 1", [missionId]);
    const missionRow = mRes.rows[0];
    if (missionRow && missionRow.timer_enabled !== null && !toBool(missionRow.timer_enabled, true)) {
      return 0;
    }
    if (missionRow && missionRow.timer_minutes !== null && missionRow.timer_minutes !== void 0) {
      const min = Math.max(
        MISSION_TIMER_MIN_MINUTES,
        Math.min(
          MISSION_TIMER_MAX_MINUTES,
          Math.trunc(toSafeNumber(missionRow.timer_minutes, MISSION_TIMER_DEFAULT_MINUTES))
        )
      );
      return min * 60;
    }
    const sRes = await client.query(
      "SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1"
    );
    const rawGlobal = sRes.rows[0]?.default_mission_timer_minutes;
    const globalMin = rawGlobal !== null && rawGlobal !== void 0 ? Math.max(
      MISSION_TIMER_MIN_MINUTES,
      Math.min(
        MISSION_TIMER_MAX_MINUTES,
        Math.trunc(toSafeNumber(rawGlobal, MISSION_TIMER_DEFAULT_MINUTES))
      )
    ) : MISSION_TIMER_DEFAULT_MINUTES;
    return globalMin * 60;
  }
  async function ensureFirstMissionUnlockedPg(client, participantId, nowMs = Date.now()) {
    const partRes = await client.query(
      "SELECT id FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' LIMIT 1",
      [participantId]
    );
    if (!partRes.rows[0]) return;
    const seqRes = await client.query(`
      SELECT id, sequence_order
      FROM missions
      WHERE sequence_order IS NOT NULL AND active = TRUE
      ORDER BY COALESCE(track_id, 'default') ASC, sequence_order ASC, id ASC
    `);
    if (seqRes.rows.length === 0) return;
    for (const mRow of seqRes.rows) {
      const mId = String(mRow.id);
      const seqOrder = toSafeNumber(mRow.sequence_order, 0);
      if (seqOrder === 1) {
        await client.query(
          `
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
              speed_bonus_awarded, total_points_awarded
            ) VALUES ($1, $2, $3, 1, 'Dispon\xEDvel', $4, 0, 0, 0, 0)
            ON CONFLICT (participant_id, mission_id) DO UPDATE SET
              status = CASE
                WHEN participant_missions.status IN ('Conclu\xEDda', 'Em andamento', 'Aguardando valida\xE7\xE3o')
                  THEN participant_missions.status
                ELSE 'Dispon\xEDvel'
              END,
              unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, EXCLUDED.unlocked_at_ms)
          `,
          [`pm-${participantId}-${mId}`, participantId, mId, nowMs]
        );
      } else {
        await client.query(
          `
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
              speed_bonus_awarded, total_points_awarded
            ) VALUES ($1, $2, $3, $4, 'Bloqueada', NULL, 0, 0, 0, 0)
            ON CONFLICT (participant_id, mission_id) DO NOTHING
          `,
          [`pm-${participantId}-${mId}`, participantId, mId, seqOrder]
        );
      }
    }
  }
  async function calculateReservedPointsPg(client, participantId) {
    const partRes = await client.query(
      "SELECT id, points FROM participants WHERE id = $1 LIMIT 1",
      [participantId]
    );
    const currentPoints = partRes.rows[0] ? toSafeNumber(partRes.rows[0].points, 0) : 0;
    const seqRes = await client.query(`
      SELECT id, title, sequence_order, unlock_points, completion_points, max_speed_bonus
      FROM missions
      WHERE sequence_order IS NOT NULL AND active = TRUE
      ORDER BY sequence_order ASC, id ASC
    `);
    const pmRes = await client.query(
      "SELECT * FROM participant_missions WHERE participant_id = $1",
      [participantId]
    );
    const pmByMissionId = /* @__PURE__ */ new Map();
    for (const pm of pmRes.rows) {
      pmByMissionId.set(String(pm.mission_id), pm);
    }
    let totalReservedPoints = 0;
    const missionBreakdown = [];
    for (const m of seqRes.rows) {
      const pm = pmByMissionId.get(m.id);
      const seq = toSafeNumber(m.sequence_order, 0);
      const unlockTx = await findActiveTransactionByEventKeysPg(client, participantId, [
        `UNLOCK:${participantId}:${m.id}`,
        `UNLOCK:${participantId}:${m.id}:POST_SIM_REV`
      ]);
      const revRes = await client.query(
        "SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1",
        [`REVERSAL:${participantId}:${m.id}`]
      );
      const reversalTx = revRes.rows[0];
      const validatedUnlockTx = await findActiveTransactionByEventKeysPg(client, participantId, [
        `UNLOCK_VALIDATED:${participantId}:${m.id}`,
        `UNLOCK_VALIDATED:${participantId}:${m.id}:POST_SIM_REV`
      ]);
      const completeTx = await findActiveTransactionByEventKeysPg(client, participantId, [
        `COMPLETE:${participantId}:${m.id}`,
        `COMPLETE:${participantId}:${m.id}:POST_SIM_REV`
      ]);
      const hasEffectiveUnlockPoints = Boolean(unlockTx) && !Boolean(reversalTx) || Boolean(validatedUnlockTx) || pm !== void 0 && toSafeNumber(pm.unlock_points_awarded, 0) > 0;
      const isCompleted = Boolean(completeTx) || pm !== void 0 && (String(pm.status) === "Conclu\xEDda" || toSafeNumber(pm.completion_points_awarded, 0) > 0);
      const remainingUnlock = hasEffectiveUnlockPoints ? 0 : toSafeNumber(m.unlock_points, 0);
      const remainingCompletion = isCompleted ? 0 : toSafeNumber(m.completion_points, 0);
      const maxBonus = toSafeNumber(m.max_speed_bonus, 0);
      const awardedBonus = pm ? toSafeNumber(pm.speed_bonus_awarded, 0) : 0;
      const remainingSpeedBonus = isCompleted ? 0 : Math.max(0, maxBonus - awardedBonus);
      const totalMissionReserved = remainingUnlock + remainingCompletion + remainingSpeedBonus;
      totalReservedPoints += totalMissionReserved;
      let computedStatus = "Bloqueada";
      const isAvailableOrUnlocked = seq === 1 || pm !== void 0 && String(pm.status) !== "Bloqueada";
      if (isCompleted) {
        computedStatus = "Conclu\xEDda";
      } else if (isAvailableOrUnlocked) {
        computedStatus = pm ? String(pm.status) : "Dispon\xEDvel";
      }
      missionBreakdown.push({
        missionId: m.id,
        sequenceOrder: seq,
        title: m.title,
        status: computedStatus,
        remainingUnlock,
        remainingCompletion,
        remainingSpeedBonus,
        totalMissionReserved
      });
    }
    const freeMargin = Math.max(
      0,
      MAX_PARTICIPANT_POINTS_LIMIT - currentPoints - totalReservedPoints
    );
    return {
      participantId,
      currentPoints,
      maxPoints: MAX_PARTICIPANT_POINTS_LIMIT,
      totalReservedPoints,
      freeMargin,
      missionBreakdown
    };
  }
  async function creditPointsInTxPg(client, params) {
    const partRes = await client.query(
      "SELECT * FROM participants WHERE id = $1 FOR UPDATE",
      [params.participantId]
    );
    const row = partRes.rows[0];
    if (!row) return null;
    const participant = mapPgParticipantRow3(row);
    if (participant.status === "Desclassificado" && params.sourceType !== "Ajuste Administrativo") {
      return {
        participant,
        effectiveDelta: 0,
        alreadyProcessed: false,
        disqualified: true
      };
    }
    if (params.eventKey) {
      const exRes = await client.query(
        "SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1",
        [params.eventKey]
      );
      if (exRes.rows[0]) {
        return {
          participant,
          effectiveDelta: 0,
          alreadyProcessed: true
        };
      }
    }
    const previousBalance = Math.max(0, Math.min(MAX_PARTICIPANT_POINTS_LIMIT, participant.points));
    let effectiveDelta = 0;
    if (params.pointsDelta >= 0) {
      const remainingCap = Math.max(0, MAX_PARTICIPANT_POINTS_LIMIT - previousBalance);
      effectiveDelta = Math.min(params.pointsDelta, remainingCap);
    } else {
      effectiveDelta = Math.max(params.pointsDelta, -previousBalance);
    }
    const newBalance = previousBalance + effectiveDelta;
    const newMissionCount = params.incrementMissionCount ? participant.completedMissionsCount + 1 : participant.completedMissionsCount;
    const visitedStartups = params.visitedStartupId && !participant.visitedStartupsIds.includes(params.visitedStartupId) ? [...participant.visitedStartupsIds, params.visitedStartupId] : participant.visitedStartupsIds;
    const nowMs = params.nowMs ?? Date.now();
    const nowStr = new Date(nowMs).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
    const updatedRes = await client.query(
      `
        UPDATE participants
        SET points = $1,
            completed_missions_count = $2,
            visited_startups_json = $3::jsonb
        WHERE id = $4
        RETURNING *
      `,
      [newBalance, newMissionCount, JSON.stringify(visitedStartups), participant.id]
    );
    const txId = `tx-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
    await client.query(
      `
        INSERT INTO points_transactions (
          id, event_id, participant_id, participant_name, source_type, source_title,
          points_delta, previous_balance, new_balance, created_at, created_at_ms,
          event_key, mission_id, source_completion_id
        ) VALUES ($1, 'default', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      `,
      [
        txId,
        participant.id,
        participant.name,
        params.sourceType,
        params.sourceTitle,
        effectiveDelta,
        previousBalance,
        newBalance,
        nowStr,
        nowMs,
        params.eventKey || null,
        params.missionId || null,
        params.sourceCompletionId || null
      ]
    );
    const updatedRow = updatedRes.rows[0];
    const dynRank = await computeDynamicRankingPositionPg(
      client,
      newBalance,
      newMissionCount,
      String(updatedRow.registered_at)
    );
    return {
      participant: mapPgParticipantRow3(updatedRow, dynRank),
      effectiveDelta,
      alreadyProcessed: false
    };
  }
  async function buildParticipantMissionsPg(client, participantId, nowMs) {
    const partRes = await client.query(
      "SELECT * FROM participants WHERE id = $1 LIMIT 1",
      [participantId]
    );
    const partRow = partRes.rows[0];
    if (!partRow) return [];
    const participant = mapPgParticipantRow3(partRow);
    if (participant.role === "PARTICIPANT") {
      await ensureFirstMissionUnlockedPg(client, participant.id, nowMs);
    }
    const baseRes = await client.query(
      "SELECT * FROM missions WHERE sequence_order IS NOT NULL AND active = TRUE ORDER BY sequence_order ASC, id ASC"
    );
    const pmRes = await client.query(
      "SELECT * FROM participant_missions WHERE participant_id = $1 ORDER BY sequence_order ASC",
      [participant.id]
    );
    const pmByMissionId = /* @__PURE__ */ new Map();
    for (const r of pmRes.rows) {
      pmByMissionId.set(String(r.mission_id), r);
    }
    const completedTrackSeqs = /* @__PURE__ */ new Set();
    for (const mRow of baseRes.rows) {
      const mId = String(mRow.id);
      const trackKey = String(mRow.track_id || "default");
      const seq = toSafeNumber(mRow.sequence_order, 0);
      const pm = pmByMissionId.get(mId);
      const completeTx = await findActiveTransactionByEventKeysPg(client, participant.id, [
        `COMPLETE:${participant.id}:${mId}`,
        `COMPLETE:${participant.id}:${mId}:POST_SIM_REV`
      ]);
      if (pm && String(pm.status) === "Conclu\xEDda" || completeTx) {
        completedTrackSeqs.add(`${trackKey}:${seq}`);
      }
    }
    const officialMapped = [];
    for (const mRow of baseRes.rows) {
      const m = mapPgMissionRow2(mRow);
      const trackKey = String(mRow.track_id || "default");
      const seq = toSafeNumber(mRow.sequence_order, 0);
      const pm = pmByMissionId.get(m.id);
      const isCompleted = completedTrackSeqs.has(`${trackKey}:${seq}`);
      let computedStatus = "Dispon\xEDvel";
      if (isCompleted) {
        computedStatus = "Conclu\xEDda";
      } else if (seq > 1 && !completedTrackSeqs.has(`${trackKey}:${seq - 1}`)) {
        computedStatus = "Bloqueada";
      } else if (checkMissionBeforeAvailableFrom(mRow.available_from, nowMs).blocked) {
        computedStatus = "Bloqueada";
      } else {
        const pmStatus = pm ? String(pm.status) : "Dispon\xEDvel";
        if (pmStatus === "Aguardando valida\xE7\xE3o") {
          computedStatus = "Aguardando valida\xE7\xE3o";
        } else if (pmStatus === "Em andamento") {
          computedStatus = "Em andamento";
        } else {
          computedStatus = "Dispon\xEDvel";
        }
      }
      const isTimerEnabled = isEffectiveMissionTimerEnabled(
        m.timerEnabled,
        await isEventTimersEnabledPg(client)
      );
      const durationSeconds = !isTimerEnabled ? 0 : pm?.duration_seconds !== null && pm?.duration_seconds !== void 0 ? toSafeNumber(pm.duration_seconds, 0) : await getMissionConfiguredDurationSecondsPg(client, m.id);
      const startedAtMs = isTimerEnabled && pm?.started_at_ms !== null && pm?.started_at_ms !== void 0 ? toSafeNumber(pm.started_at_ms, 0) : null;
      const submittedAtMs = pm?.submitted_at_ms !== null && pm?.submitted_at_ms !== void 0 ? toSafeNumber(pm.submitted_at_ms, 0) : null;
      const targetEndAtMs = !isTimerEnabled ? null : pm?.target_end_at_ms !== null && pm?.target_end_at_ms !== void 0 ? toSafeNumber(pm.target_end_at_ms, 0) : startedAtMs ? startedAtMs + durationSeconds * 1e3 : null;
      const completedAtMs = pm?.completed_at_ms !== null && pm?.completed_at_ms !== void 0 ? toSafeNumber(pm.completed_at_ms, 0) : null;
      const speedBonusAwarded = isTimerEnabled ? toSafeNumber(pm?.speed_bonus_awarded, 0) : 0;
      const rawMaxBonus = toSafeNumber(mRow.max_speed_bonus, 0);
      const missionMaxBonus = isTimerEnabled && Number.isInteger(rawMaxBonus) && rawMaxBonus >= 0 ? rawMaxBonus : 0;
      let elapsedSeconds = 0;
      let remainingSeconds = durationSeconds;
      let isExpired = false;
      let potentialSpeedBonus = missionMaxBonus;
      if (!isTimerEnabled) {
        elapsedSeconds = 0;
        remainingSeconds = 0;
        isExpired = false;
        potentialSpeedBonus = 0;
      } else if (isCompleted) {
        if (startedAtMs && (submittedAtMs || completedAtMs)) {
          const refEndMs = submittedAtMs ?? completedAtMs;
          elapsedSeconds = Math.max(0, Math.round((refEndMs - startedAtMs) / 1e3));
          remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
        } else {
          elapsedSeconds = toSafeNumber(pm?.elapsed_seconds, 0);
          remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
        }
        isExpired = remainingSeconds <= 0;
        potentialSpeedBonus = 0;
      } else if (computedStatus === "Aguardando valida\xE7\xE3o" && startedAtMs && submittedAtMs) {
        elapsedSeconds = Math.max(0, Math.round((submittedAtMs - startedAtMs) / 1e3));
        remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
        isExpired = remainingSeconds <= 0;
        potentialSpeedBonus = isExpired || durationSeconds <= 0 ? 0 : Math.max(
          0,
          Math.min(
            missionMaxBonus,
            Math.round(missionMaxBonus * (remainingSeconds / durationSeconds))
          )
        );
      } else if (startedAtMs && targetEndAtMs) {
        elapsedSeconds = Math.max(0, Math.round((nowMs - startedAtMs) / 1e3));
        remainingSeconds = Math.max(0, Math.ceil((targetEndAtMs - nowMs) / 1e3));
        isExpired = remainingSeconds <= 0;
        potentialSpeedBonus = isExpired || durationSeconds <= 0 ? 0 : Math.max(
          0,
          Math.min(
            missionMaxBonus,
            Math.round(missionMaxBonus * (remainingSeconds / durationSeconds))
          )
        );
      }
      officialMapped.push({
        ...m,
        status: computedStatus,
        durationSeconds,
        startedAtMs,
        submittedAtMs,
        targetEndAtMs,
        completedAtMs,
        elapsedSeconds,
        remainingSeconds,
        isExpired,
        potentialSpeedBonus,
        speedBonusAwarded,
        serverTimeMs: nowMs
      });
    }
    const extraRes = await client.query(
      "SELECT * FROM missions WHERE sequence_order IS NULL AND active = TRUE AND requires_evidence = TRUE ORDER BY id ASC"
    );
    const extraMapped = [];
    for (const mRow of extraRes.rows) {
      const m = mapPgMissionRow2(mRow);
      const pm = pmByMissionId.get(m.id);
      const subRes = await client.query(
        "SELECT status FROM mission_completions WHERE participant_id = $1 AND mission_id = $2 ORDER BY id DESC LIMIT 1",
        [participant.id, m.id]
      );
      const subRow = subRes.rows[0];
      let computedStatus = "Dispon\xEDvel";
      if (pm && String(pm.status) === "Conclu\xEDda" || subRow?.status === "Aprovada") {
        computedStatus = "Conclu\xEDda";
      } else if (subRow?.status === "Pendente") {
        computedStatus = "Aguardando valida\xE7\xE3o";
      }
      extraMapped.push({
        ...m,
        status: computedStatus,
        serverTimeMs: nowMs
      });
    }
    return [...officialMapped, ...extraMapped];
  }
  async function startMissionInTxPg(client, participantId, missionId, nowMs) {
    await acquireCircuitSharedLock(client);
    const partRes = await client.query(
      "SELECT id, status FROM participants WHERE id = $1 FOR UPDATE",
      [participantId]
    );
    const partRow = partRes.rows[0];
    if (partRow && String(partRow.status) === "Desclassificado") {
      return {
        ok: false,
        httpStatus: 403,
        errorCode: "PARTICIPANT_DISQUALIFIED",
        error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
      };
    }
    await ensureFirstMissionUnlockedPg(client, participantId, nowMs);
    const mRes = await client.query(
      "SELECT * FROM missions WHERE id = $1 LIMIT 1",
      [missionId]
    );
    const missionRow = mRes.rows[0];
    if (!missionRow || !toBool(missionRow.active, false) || missionRow.sequence_order === null || missionRow.sequence_order === void 0) {
      return {
        ok: false,
        httpStatus: 404,
        errorCode: "MISSION_NOT_FOUND",
        error: "Miss\xE3o n\xE3o encontrada ou inativa."
      };
    }
    const seqOrder = toSafeNumber(missionRow.sequence_order, 0);
    const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
    if (seqOrder > 1) {
      const prevRes = await client.query(
        "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 AND active = TRUE LIMIT 1",
        [missionTrackKey, seqOrder - 1]
      );
      const prevMission = prevRes.rows[0];
      if (prevMission) {
        const prevCompleteTx = await findActiveTransactionByEventKeysPg(client, participantId, [
          `COMPLETE:${participantId}:${prevMission.id}`,
          `COMPLETE:${participantId}:${prevMission.id}:POST_SIM_REV`
        ]);
        const prevPmRes = await client.query(
          "SELECT status FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1",
          [participantId, prevMission.id]
        );
        const prevPm = prevPmRes.rows[0];
        const isPrevCompleted = Boolean(prevCompleteTx) || prevPm && String(prevPm.status) === "Conclu\xEDda";
        if (!isPrevCompleted) {
          return {
            ok: false,
            httpStatus: 403,
            errorCode: "MISSION_LOCKED",
            error: `Miss\xE3o bloqueada: conclua e aguarde a aprova\xE7\xE3o da Miss\xE3o 0${seqOrder - 1} ("${prevMission.title}") para desbloquear esta miss\xE3o.`
          };
        }
      }
    }
    const availabilityCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
    if (availabilityCheck.blocked) {
      return {
        ok: false,
        httpStatus: 403,
        errorCode: "MISSION_NOT_AVAILABLE_YET",
        error: `Esta miss\xE3o estar\xE1 dispon\xEDvel somente a partir do hor\xE1rio autorizado (${availabilityCheck.availableFromIso}).`
      };
    }
    const eventTimersEnabled = await isEventTimersEnabledPg(client);
    const isTimerEnabled = isEffectiveMissionTimerEnabled(
      missionRow.timer_enabled,
      eventTimersEnabled
    );
    if (!isTimerEnabled) {
      const curPmRes2 = await client.query(
        "SELECT * FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 FOR UPDATE",
        [participantId, missionId]
      );
      const currentPm2 = curPmRes2.rows[0];
      if (currentPm2 && String(currentPm2.status) === "Conclu\xEDda") {
        return {
          ok: false,
          httpStatus: 409,
          errorCode: "ALREADY_COMPLETED",
          error: "Esta miss\xE3o j\xE1 foi conclu\xEDda anteriormente."
        };
      }
      if (currentPm2 && String(currentPm2.status) === "Aguardando valida\xE7\xE3o") {
        return {
          ok: false,
          httpStatus: 409,
          errorCode: "AWAITING_VALIDATION",
          error: "Sua evid\xEAncia j\xE1 foi enviada e est\xE1 aguardando an\xE1lise administrativa."
        };
      }
      if (!currentPm2) {
        const pmId = `pm-${participantId}-${missionId}`;
        await client.query(
          `
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              started_at_ms, speed_bonus_awarded
            ) VALUES ($1, $2, $3, $4, 'Em andamento', NULL, 0)
            ON CONFLICT (participant_id, mission_id) DO NOTHING
          `,
          [pmId, participantId, missionId, seqOrder]
        );
      }
      await client.query(
        `
          UPDATE participant_missions
          SET status = 'Em andamento',
              started_at_ms = NULL
          WHERE participant_id = $1
            AND mission_id = $2
            AND status IN ('Dispon\xEDvel', 'Em andamento')
        `,
        [participantId, missionId]
      );
      return {
        ok: true,
        httpStatus: 200,
        data: {
          success: true,
          missionId,
          status: "Em andamento",
          startedAtMs: null,
          durationSeconds: 0,
          targetEndAtMs: null,
          elapsedSeconds: 0,
          remainingSeconds: 0,
          isExpired: false,
          potentialSpeedBonus: 0,
          serverTimeMs: nowMs
        }
      };
    }
    const otherRes = await client.query(
      `
        SELECT pm.mission_id, pm.target_end_at_ms, m.title
        FROM participant_missions pm
        INNER JOIN missions m ON m.id = pm.mission_id
        WHERE pm.participant_id = $1
          AND pm.status = 'Em andamento'
          AND pm.started_at_ms IS NOT NULL
          AND pm.mission_id != $2
          AND m.active = TRUE
        LIMIT 1
      `,
      [participantId, missionId]
    );
    const otherActivePm = otherRes.rows[0];
    if (otherActivePm) {
      const otherTargetEnd = otherActivePm.target_end_at_ms !== null && otherActivePm.target_end_at_ms !== void 0 ? toSafeNumber(otherActivePm.target_end_at_ms, 0) : null;
      const otherIsStillRunning = otherTargetEnd === null || nowMs < otherTargetEnd;
      if (otherIsStillRunning) {
        return {
          ok: false,
          httpStatus: 409,
          errorCode: "ACTIVE_TIMER_CONFLICT",
          error: `Voc\xEA j\xE1 possui uma miss\xE3o em andamento ("${otherActivePm.title}"). Envie a evid\xEAncia dela antes de iniciar outra miss\xE3o.`
        };
      }
    }
    const curPmRes = await client.query(
      "SELECT * FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 FOR UPDATE",
      [participantId, missionId]
    );
    const currentPm = curPmRes.rows[0];
    if (currentPm && String(currentPm.status) === "Conclu\xEDda") {
      return {
        ok: false,
        httpStatus: 409,
        errorCode: "ALREADY_COMPLETED",
        error: "Esta miss\xE3o j\xE1 foi conclu\xEDda anteriormente."
      };
    }
    if (currentPm && String(currentPm.status) === "Aguardando valida\xE7\xE3o") {
      return {
        ok: false,
        httpStatus: 409,
        errorCode: "AWAITING_VALIDATION",
        error: "Sua evid\xEAncia j\xE1 foi enviada e est\xE1 aguardando an\xE1lise administrativa."
      };
    }
    const rawBonus = missionRow.max_speed_bonus;
    if (rawBonus === null || rawBonus === void 0 || !Number.isInteger(Number(rawBonus)) || Number(rawBonus) < 0) {
      return {
        ok: false,
        httpStatus: 500,
        errorCode: "INVALID_CIRCUIT_SCORING",
        error: `Erro cont\xE1bil: a miss\xE3o oficial "${missionRow.title}" n\xE3o possui max_speed_bonus din\xE2mico v\xE1lido no banco.`
      };
    }
    const missionMaxBonus = toSafeNumber(rawBonus, 0);
    const durationSeconds = currentPm?.duration_seconds !== null && currentPm?.duration_seconds !== void 0 ? toSafeNumber(currentPm.duration_seconds, 0) : await getMissionConfiguredDurationSecondsPg(client, missionId);
    const targetEndAtMs = currentPm?.target_end_at_ms !== null && currentPm?.target_end_at_ms !== void 0 ? toSafeNumber(currentPm.target_end_at_ms, 0) : nowMs + durationSeconds * 1e3;
    const updRes = await client.query(
      `
        UPDATE participant_missions
        SET status = 'Em andamento',
            started_at_ms = COALESCE(started_at_ms, $1),
            duration_seconds = COALESCE(duration_seconds, $2),
            target_end_at_ms = COALESCE(target_end_at_ms, $3)
        WHERE participant_id = $4 AND mission_id = $5
        RETURNING *
      `,
      [nowMs, durationSeconds, targetEndAtMs, participantId, missionId]
    );
    const updatedPm = updRes.rows[0];
    const effectiveStartedAtMs = toSafeNumber(updatedPm?.started_at_ms, nowMs);
    const effectiveDurationSeconds = toSafeNumber(updatedPm?.duration_seconds, durationSeconds);
    const effectiveTargetEndAtMs = toSafeNumber(updatedPm?.target_end_at_ms, targetEndAtMs);
    const elapsedSeconds = Math.max(0, Math.round((nowMs - effectiveStartedAtMs) / 1e3));
    const remainingSeconds = Math.max(0, Math.ceil((effectiveTargetEndAtMs - nowMs) / 1e3));
    const isExpired = remainingSeconds <= 0;
    const potentialSpeedBonus = isExpired || effectiveDurationSeconds <= 0 ? 0 : Math.max(
      0,
      Math.min(
        missionMaxBonus,
        Math.round(missionMaxBonus * (remainingSeconds / effectiveDurationSeconds))
      )
    );
    return {
      ok: true,
      httpStatus: 200,
      data: {
        success: true,
        missionId,
        status: "Em andamento",
        startedAtMs: effectiveStartedAtMs,
        durationSeconds: effectiveDurationSeconds,
        targetEndAtMs: effectiveTargetEndAtMs,
        serverTimeMs: nowMs,
        elapsedSeconds,
        remainingSeconds,
        potentialSpeedBonus,
        isExpired,
        message: `Miss\xE3o "${missionRow.title}" iniciada! Tempo de execu\xE7\xE3o: ${Math.round(effectiveDurationSeconds / 60)} min.`
      }
    };
  }
  async function listAllMissionsPg(client) {
    const { rows } = await client.query(
      `SELECT * FROM missions
       ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC`
    );
    return rows.map(mapPgMissionRow2);
  }
  async function hasOfficialCircuitStartedPg(client) {
    const { rows } = await client.query(`
      SELECT (
        (SELECT COUNT(*)
         FROM participant_missions pm
         INNER JOIN missions m ON pm.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
           AND (
             pm.status IN ('Em andamento', 'Aguardando valida\xE7\xE3o', 'Conclu\xEDda')
             OR pm.started_at_ms IS NOT NULL
             OR pm.completed_at_ms IS NOT NULL
           )
        ) +
        (SELECT COUNT(*)
         FROM mission_completions mc
         INNER JOIN missions m ON mc.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
        ) +
        (SELECT COUNT(*)
         FROM points_transactions pt
         INNER JOIN missions m ON pt.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
        ) +
        (SELECT COUNT(*)
         FROM qr_scans qs
         INNER JOIN qr_codes q ON qs.qr_code_id = q.id
         INNER JOIN missions m ON q.mission_id = m.id
         WHERE m.sequence_order IS NOT NULL
        )
      ) AS total_activity
    `);
    return toSafeNumber(rows[0]?.total_activity, 0) > 0;
  }
  async function hasActiveTimerForMissionPg(client, missionId, nowMs) {
    const { rows } = await client.query(
      `SELECT COUNT(*) AS count
       FROM participant_missions pm
       WHERE pm.mission_id = $1
         AND pm.status = 'Em andamento'
         AND pm.started_at_ms IS NOT NULL
         AND pm.completed_at_ms IS NULL
         AND (pm.target_end_at_ms IS NULL OR pm.target_end_at_ms > $2)`,
      [missionId, nowMs]
    );
    return toSafeNumber(rows[0]?.count, 0) > 0;
  }
  async function hasActiveTimerForDefaultMissionsPg(client, nowMs) {
    const { rows } = await client.query(
      `SELECT COUNT(*) AS count
       FROM participant_missions pm
       INNER JOIN missions m ON m.id = pm.mission_id
       WHERE m.active = TRUE
         AND m.sequence_order IS NOT NULL
         AND m.timer_minutes IS NULL
         AND pm.status = 'Em andamento'
         AND pm.started_at_ms IS NOT NULL
         AND pm.completed_at_ms IS NULL
         AND (pm.target_end_at_ms IS NULL OR pm.target_end_at_ms > $1)`,
      [nowMs]
    );
    return toSafeNumber(rows[0]?.count, 0) > 0;
  }
  async function compactCircuitSequencesPg(client) {
    await client.query(
      "UPDATE missions SET sequence_order = NULL WHERE active = FALSE AND sequence_order IS NOT NULL"
    );
    const activeRes = await client.query(`
      SELECT id, sequence_order, COALESCE(track_id, 'default') AS track_key
      FROM missions
      WHERE active = TRUE AND sequence_order IS NOT NULL
      ORDER BY track_key ASC, sequence_order ASC, id ASC
      FOR UPDATE
    `);
    if (activeRes.rows.length === 0) {
      return;
    }
    const byTrack = /* @__PURE__ */ new Map();
    for (const row of activeRes.rows) {
      const list = byTrack.get(row.track_key) || [];
      list.push({ id: row.id, sequence_order: toSafeNumber(row.sequence_order, 0) });
      byTrack.set(row.track_key, list);
    }
    for (const [, list] of byTrack.entries()) {
      for (let i = 0; i < list.length; i++) {
        await client.query("UPDATE missions SET sequence_order = $1 WHERE id = $2", [
          -(i + 1),
          list[i].id
        ]);
      }
    }
    await client.query(
      "UPDATE missions SET sequence_order = -sequence_order WHERE sequence_order < 0"
    );
  }
  async function recalculateCircuitMissionPointsPg(client) {
    const candidateRes = await client.query(`
      SELECT id, title, sequence_order, COALESCE(track_id, 'default') AS track_key,
             COALESCE(relative_weight, 10) AS relative_weight
      FROM missions
      WHERE active = TRUE AND sequence_order IS NOT NULL
      ORDER BY track_key ASC, sequence_order ASC, id ASC
    `);
    const candidateRows = candidateRes.rows;
    if (candidateRows.length === 0) {
      throw new Error(
        "Nenhuma miss\xE3o oficial ativa encontrada no circuito para redistribui\xE7\xE3o de pontua\xE7\xE3o."
      );
    }
    const byTrack = /* @__PURE__ */ new Map();
    for (const row of candidateRows) {
      const trackKey = String(row.track_key || "default");
      const list = byTrack.get(trackKey) || [];
      list.push(row);
      byTrack.set(trackKey, list);
    }
    for (const [trackKey, trackRows] of byTrack.entries()) {
      const seenOrders = /* @__PURE__ */ new Set();
      for (const row of trackRows) {
        const seq = toSafeNumber(row.sequence_order, -1);
        if (!Number.isInteger(seq) || seq < 1) {
          throw new Error(
            `Ordem sequencial inv\xE1lida detectada na miss\xE3o "${row.title}" (ID: ${row.id}, trilha: ${trackKey}): ${row.sequence_order}. Deve ser um n\xFAmero inteiro positivo.`
          );
        }
        if (seenOrders.has(seq)) {
          throw new Error(
            `Ordem sequencial duplicada detectada na trilha "${trackKey}": posi\xE7\xE3o ${seq} utilizada por mais de uma miss\xE3o.`
          );
        }
        seenOrders.add(seq);
      }
      for (let i = 0; i < trackRows.length; i++) {
        const row = trackRows[i];
        const seq = toSafeNumber(row.sequence_order, -1);
        const expected = i + 1;
        if (seq !== expected) {
          throw new Error(
            `A sequ\xEAncia da trilha "${trackKey}" n\xE3o \xE9 cont\xEDgua a partir de 1: esperava posi\xE7\xE3o ${expected}, mas encontrou posi\xE7\xE3o ${seq} na miss\xE3o "${row.title}" (ID: ${row.id}).`
          );
        }
      }
    }
    const weights = candidateRows.map((row) => {
      const w = toSafeNumber(row.relative_weight, 10);
      return Number.isFinite(w) && w > 0 ? w : 10;
    });
    const distributions = distributeWeightedCircuitPoints(weights);
    for (let i = 0; i < candidateRows.length; i++) {
      const row = candidateRows[i];
      const dist = distributions[i];
      await client.query(
        `
          UPDATE missions
          SET unlock_points = $1,
              completion_points = $2,
              max_speed_bonus = $3,
              points = $4
          WHERE id = $5
        `,
        [dist.unlockPoints, dist.completionPoints, dist.maxSpeedBonus, dist.points, row.id]
      );
    }
  }
  async function readAdminTimersPg(client) {
    const settingsRes = await client.query(
      "SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1"
    );
    const defaultTimerMinutes = toSafeNumber(
      settingsRes.rows[0]?.default_mission_timer_minutes,
      MISSION_TIMER_DEFAULT_MINUTES
    );
    const missionsRes = await client.query(`
      SELECT id, title, sequence_order, timer_minutes
      FROM missions
      WHERE active = TRUE
      ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, id ASC
    `);
    return {
      defaultTimerMinutes,
      minMinutes: MISSION_TIMER_MIN_MINUTES,
      maxMinutes: MISSION_TIMER_MAX_MINUTES,
      missions: missionsRes.rows.map((m) => {
        const seqOrder = m.sequence_order !== null && m.sequence_order !== void 0 ? toSafeNumber(m.sequence_order, 0) : null;
        const timerMin = m.timer_minutes !== null && m.timer_minutes !== void 0 ? toSafeNumber(m.timer_minutes, defaultTimerMinutes) : null;
        return {
          id: m.id,
          title: m.title,
          sequenceOrder: seqOrder,
          timerMinutes: timerMin,
          effectiveTimerMinutes: timerMin !== null ? timerMin : defaultTimerMinutes,
          source: timerMin !== null ? "individual" : "global"
        };
      })
    };
  }
  return {
    driver: "postgres",
    async createMission(p) {
      const isOfficial = p.missionType === "official" || p.missionType !== "extra" && p.sequenceOrder !== null && p.sequenceOrder !== void 0 && p.sequenceOrder !== "";
      return runTx(async (client) => {
        await acquireCircuitStructuralLock(client);
        let sequenceOrder = null;
        if (isOfficial) {
          if (await hasOfficialCircuitStartedPg(client)) {
            return {
              ok: false,
              httpStatus: 409,
              error: "O circuito oficial j\xE1 foi iniciado por participantes. A cria\xE7\xE3o de novas miss\xF5es oficiais est\xE1 bloqueada.",
              code: "CIRCUIT_LOCKED"
            };
          }
          const parsedSeq = Number(p.sequenceOrder);
          if (!Number.isInteger(parsedSeq) || parsedSeq < 1) {
            return {
              ok: false,
              httpStatus: 400,
              error: "A ordem sequencial \xE9 obrigat\xF3ria e deve ser um n\xFAmero inteiro positivo para miss\xF5es do circuito oficial.",
              code: "INVALID_SEQUENCE_ORDER"
            };
          }
          const trackKeyForInsert = p.trackId ? String(p.trackId).trim() : null;
          const existingSeqRes = await client.query(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 LIMIT 1",
            [trackKeyForInsert || "default", parsedSeq]
          );
          const existingSeq = existingSeqRes.rows[0];
          if (existingSeq) {
            return {
              ok: false,
              httpStatus: 409,
              error: `A posi\xE7\xE3o ${parsedSeq} j\xE1 est\xE1 ocupada pela miss\xE3o "${existingSeq.title}". Escolha outra ordem sequencial.`,
              code: "SEQUENCE_ORDER_DUPLICATE"
            };
          }
          sequenceOrder = parsedSeq;
        }
        const parsedTimerMinutes = p.timerMinutes !== null && p.timerMinutes !== void 0 && p.timerMinutes !== "" ? Math.max(
          MISSION_TIMER_MIN_MINUTES,
          Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(p.timerMinutes)))
        ) : null;
        const parsedRelativeWeight = p.relativeWeight !== null && p.relativeWeight !== void 0 && p.relativeWeight !== "" ? Math.max(1, Math.trunc(Number(p.relativeWeight))) : 10;
        const parsedMaxVideoSeconds = p.maxVideoSeconds !== null && p.maxVideoSeconds !== void 0 && p.maxVideoSeconds !== "" ? Math.max(1, Math.min(300, Math.trunc(Number(p.maxVideoSeconds)))) : null;
        const trackIdValue = p.trackId ? String(p.trackId).trim() : null;
        const allowSharedEvidence = Boolean(p.allowSharedEvidence);
        const externalLink = p.externalLink ? String(p.externalLink).trim() : null;
        const points = isOfficial ? 0 : toSafeNumber(p.points, 200);
        const unlockPoints = 0;
        const completionPoints = isOfficial ? 0 : points;
        const maxSpeedBonus = 0;
        const requiresEvidence = Boolean(p.requiresEvidence);
        const rawEvidenceType = String(p.evidenceType || "").toLowerCase();
        const evidenceType = requiresEvidence ? VALID_MISSION_EVIDENCE_TYPES.includes(rawEvidenceType) ? rawEvidenceType : "photo" : null;
        const newId = `ms-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const isActive = p.active !== false;
        const timerEnabledVal = p.timerEnabled !== false;
        const availableFromVal = p.availableFrom && String(p.availableFrom).trim() ? String(p.availableFrom).trim() : null;
        await client.query(
          `
            INSERT INTO missions (
              id, event_id, title, description, startup_id, startup_name, category,
              points, estimated_time, status, period, completion_criteria,
              active, qr_code_required, quiz_questions_json,
              sequence_order, track_id, relative_weight, timer_minutes,
              unlock_points, completion_points, max_speed_bonus,
              requires_evidence, evidence_type, max_video_seconds,
              allow_shared_evidence, external_link, available_from, timer_enabled
            ) VALUES (
              $1, 'default', $2, $3, $4, $5, $6,
              $7, $8, $9, $10, $11,
              $12, $13, $14::jsonb,
              $15, $16, $17, $18,
              $19, $20, $21,
              $22, $23, $24,
              $25, $26, $27, $28
            )
          `,
          [
            newId,
            p.title,
            p.description,
            p.startupId,
            p.startupName,
            p.category,
            points,
            p.estimatedTime || "4 min",
            p.status || "Dispon\xEDvel",
            p.period || "24 a 26/11/2026",
            p.completionCriteria || "",
            isActive,
            p.qrCodeRequired || null,
            p.quizQuestions ? JSON.stringify(p.quizQuestions) : null,
            sequenceOrder,
            trackIdValue,
            parsedRelativeWeight,
            parsedTimerMinutes,
            unlockPoints,
            completionPoints,
            maxSpeedBonus,
            requiresEvidence,
            evidenceType,
            parsedMaxVideoSeconds,
            allowSharedEvidence,
            externalLink,
            availableFromVal,
            timerEnabledVal
          ]
        );
        if (isOfficial && isActive) {
          await compactCircuitSequencesPg(client);
          await recalculateCircuitMissionPointsPg(client);
        }
        const createdRes = await client.query(
          "SELECT * FROM missions WHERE id = $1 LIMIT 1",
          [newId]
        );
        return { ok: true, httpStatus: 201, data: mapPgMissionRow2(createdRes.rows[0]) };
      });
    },
    async updateMission(id, u, nowMs = Date.now()) {
      return runTx(async (client) => {
        await acquireCircuitStructuralLock(client);
        const existingRes = await client.query(
          "SELECT * FROM missions WHERE id = $1 FOR UPDATE",
          [id]
        );
        const row = existingRes.rows[0];
        if (!row) {
          return { ok: false, httpStatus: 404, error: "Miss\xE3o n\xE3o encontrada" };
        }
        const current = mapPgMissionRow2(row);
        const currentIsOfficial = current.sequenceOrder !== null && current.sequenceOrder !== void 0;
        const isStarted = await hasOfficialCircuitStartedPg(client);
        if (isStarted) {
          if (currentIsOfficial) {
            if (u.missionType === "extra" || u.sequenceOrder === null && u.missionType !== "official") {
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. N\xE3o \xE9 permitido rebaixar uma miss\xE3o oficial para extra.",
                code: "CIRCUIT_LOCKED"
              };
            }
            if (u.sequenceOrder !== void 0 && u.sequenceOrder !== null && Number(u.sequenceOrder) !== current.sequenceOrder) {
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. A ordem sequencial das miss\xF5es oficiais est\xE1 bloqueada.",
                code: "CIRCUIT_LOCKED"
              };
            }
            if (u.active !== void 0 && Boolean(u.active) !== Boolean(current.active)) {
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. N\xE3o \xE9 permitido desativar ou alterar o status ativo de miss\xF5es oficiais.",
                code: "CIRCUIT_LOCKED"
              };
            }
            let nextOfficialTimerMinutes = current.timerMinutes ?? null;
            if (u.timerMinutes !== void 0) {
              const requestedTimerMinutes = u.timerMinutes === null || u.timerMinutes === "" ? null : Math.trunc(Number(u.timerMinutes));
              if (requestedTimerMinutes !== null && (isNaN(requestedTimerMinutes) || requestedTimerMinutes < MISSION_TIMER_MIN_MINUTES || requestedTimerMinutes > MISSION_TIMER_MAX_MINUTES)) {
                return {
                  ok: false,
                  httpStatus: 400,
                  error: `O tempo do cron\xF4metro deve ser um n\xFAmero inteiro entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos (ou vazio para herdar o padr\xE3o global).`
                };
              }
              if (requestedTimerMinutes !== (current.timerMinutes ?? null)) {
                if (await hasActiveTimerForMissionPg(client, id, nowMs)) {
                  return {
                    ok: false,
                    httpStatus: 409,
                    error: "H\xE1 participante(s) com o cron\xF4metro desta miss\xE3o em andamento neste momento. Aguarde a conclus\xE3o ou expira\xE7\xE3o antes de alterar o tempo.",
                    code: "MISSION_TIMER_IN_PROGRESS"
                  };
                }
                nextOfficialTimerMinutes = requestedTimerMinutes;
              }
            }
            if (u.completionCriteria !== void 0 && String(u.completionCriteria).trim() !== String(current.completionCriteria).trim()) {
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. Os crit\xE9rios de conclus\xE3o das miss\xF5es oficiais est\xE3o bloqueados.",
                code: "CIRCUIT_LOCKED"
              };
            }
            if (u.requiresEvidence !== void 0 && Boolean(u.requiresEvidence) !== Boolean(current.requiresEvidence) || u.evidenceType !== void 0 && (u.evidenceType || void 0) !== (current.evidenceType || void 0)) {
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. A configura\xE7\xE3o de evid\xEAncia das miss\xF5es oficiais est\xE1 bloqueada.",
                code: "CIRCUIT_LOCKED"
              };
            }
            if (u.points !== void 0 && Number(u.points) !== current.points) {
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. A pontua\xE7\xE3o das miss\xF5es oficiais \xE9 gerenciada dinamicamente pelo sistema.",
                code: "CIRCUIT_LOCKED"
              };
            }
            await client.query(
              "UPDATE missions SET title = $1, description = $2, timer_minutes = $3 WHERE id = $4",
              [
                u.title ?? current.title,
                u.description ?? current.description,
                nextOfficialTimerMinutes,
                id
              ]
            );
            return { ok: true, httpStatus: 200, data: await listAllMissionsPg(client) };
          } else {
            const wantsOfficial = u.missionType === "official" || u.sequenceOrder !== void 0 && u.sequenceOrder !== null && u.sequenceOrder !== "";
            if (wantsOfficial) {
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. N\xE3o \xE9 permitido promover miss\xF5es extras para o circuito oficial.",
                code: "CIRCUIT_LOCKED"
              };
            }
            const parsedTimerMinutes2 = u.timerMinutes !== void 0 ? u.timerMinutes !== null && u.timerMinutes !== "" ? Math.max(
              MISSION_TIMER_MIN_MINUTES,
              Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(u.timerMinutes)))
            ) : null : current.timerMinutes ?? null;
            const nextExtraRequiresEvidence = u.requiresEvidence !== void 0 ? Boolean(u.requiresEvidence) : Boolean(current.requiresEvidence);
            const rawExtraEvType = String(u.evidenceType ?? current.evidenceType ?? "").toLowerCase();
            const nextExtraEvidenceType = nextExtraRequiresEvidence ? rawExtraEvType === "photo" || rawExtraEvType === "file" || rawExtraEvType === "both" ? rawExtraEvType : "photo" : null;
            await client.query(
              `
                UPDATE missions
                SET title = $1, description = $2, startup_id = $3, startup_name = $4,
                    category = $5, points = $6, estimated_time = $7, status = $8,
                    period = $9, completion_criteria = $10, active = $11,
                    sequence_order = NULL, timer_minutes = $12,
                    requires_evidence = $13, evidence_type = $14
                WHERE id = $15
              `,
              [
                u.title ?? current.title,
                u.description ?? current.description,
                u.startupId ?? current.startupId,
                u.startupName ?? current.startupName,
                u.category ?? current.category,
                toSafeNumber(u.points, current.points),
                u.estimatedTime ?? current.estimatedTime,
                u.status ?? current.status,
                u.period ?? current.period,
                u.completionCriteria ?? current.completionCriteria,
                Boolean(u.active ?? current.active),
                parsedTimerMinutes2,
                nextExtraRequiresEvidence,
                nextExtraEvidenceType,
                id
              ]
            );
            return { ok: true, httpStatus: 200, data: await listAllMissionsPg(client) };
          }
        }
        let newSequenceOrder = current.sequenceOrder ?? null;
        if (u.missionType === "extra") {
          newSequenceOrder = null;
        } else if (u.missionType === "official" || u.sequenceOrder !== void 0 && u.sequenceOrder !== null && u.sequenceOrder !== "") {
          const parsedSeq = Number(u.sequenceOrder);
          if (!Number.isInteger(parsedSeq) || parsedSeq < 1) {
            return {
              ok: false,
              httpStatus: 400,
              error: "A ordem sequencial deve ser um n\xFAmero inteiro positivo para miss\xF5es do circuito oficial.",
              code: "INVALID_SEQUENCE_ORDER"
            };
          }
          const nextTrackKey = u.trackId !== void 0 ? String(u.trackId || "default") : String(current.trackId || "default");
          const dupRes = await client.query(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 AND id != $3 LIMIT 1",
            [nextTrackKey, parsedSeq, id]
          );
          const duplicate = dupRes.rows[0];
          if (duplicate) {
            return {
              ok: false,
              httpStatus: 409,
              error: `A posi\xE7\xE3o ${parsedSeq} j\xE1 est\xE1 ocupada pela miss\xE3o "${duplicate.title}". Escolha outra ordem sequencial.`,
              code: "SEQUENCE_ORDER_DUPLICATE"
            };
          }
          newSequenceOrder = parsedSeq;
        }
        const parsedTimerMinutes = u.timerMinutes !== void 0 ? u.timerMinutes !== null && u.timerMinutes !== "" ? Math.max(
          MISSION_TIMER_MIN_MINUTES,
          Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(u.timerMinutes)))
        ) : null : current.timerMinutes ?? null;
        const parsedRelativeWeight = u.relativeWeight !== void 0 && u.relativeWeight !== null && u.relativeWeight !== "" ? Math.max(1, Math.trunc(Number(u.relativeWeight))) : current.relativeWeight ?? 10;
        const parsedMaxVideoSeconds = u.maxVideoSeconds !== void 0 ? u.maxVideoSeconds !== null && u.maxVideoSeconds !== "" ? Math.max(1, Math.min(300, Math.trunc(Number(u.maxVideoSeconds)))) : null : current.maxVideoSeconds ?? null;
        const nextTrackId = u.trackId !== void 0 ? u.trackId ? String(u.trackId).trim() : null : current.trackId ?? null;
        const willBeActive = Boolean(u.active ?? current.active);
        if (!willBeActive && newSequenceOrder !== null) {
          newSequenceOrder = null;
        }
        const nextRequiresEvidence = u.requiresEvidence !== void 0 ? Boolean(u.requiresEvidence) : Boolean(current.requiresEvidence);
        const rawNextEvType = String(u.evidenceType ?? current.evidenceType ?? "").toLowerCase();
        const nextEvidenceType = nextRequiresEvidence ? VALID_MISSION_EVIDENCE_TYPES.includes(rawNextEvType) ? rawNextEvType : "photo" : null;
        const nextAvailableFrom = u.availableFrom !== void 0 ? u.availableFrom && String(u.availableFrom).trim() ? String(u.availableFrom).trim() : null : current.availableFrom ?? null;
        const nextTimerEnabled = u.timerEnabled !== void 0 ? u.timerEnabled !== false : current.timerEnabled !== false;
        await client.query(
          `
            UPDATE missions
            SET title = $1, description = $2, startup_id = $3, startup_name = $4,
                category = $5, points = $6, estimated_time = $7, status = $8,
                period = $9, completion_criteria = $10, active = $11,
                sequence_order = $12, track_id = $13, relative_weight = $14, timer_minutes = $15,
                requires_evidence = $16, evidence_type = $17, max_video_seconds = $18,
                available_from = $19, timer_enabled = $20
            WHERE id = $21
          `,
          [
            u.title ?? current.title,
            u.description ?? current.description,
            u.startupId ?? current.startupId,
            u.startupName ?? current.startupName,
            u.category ?? current.category,
            toSafeNumber(u.points, current.points),
            u.estimatedTime ?? current.estimatedTime,
            u.status ?? current.status,
            u.period ?? current.period,
            u.completionCriteria ?? current.completionCriteria,
            willBeActive,
            newSequenceOrder,
            nextTrackId,
            parsedRelativeWeight,
            parsedTimerMinutes,
            nextRequiresEvidence,
            nextEvidenceType,
            parsedMaxVideoSeconds,
            nextAvailableFrom,
            nextTimerEnabled,
            id
          ]
        );
        const officialCountRes = await client.query(
          "SELECT COUNT(*) AS count FROM missions WHERE active = TRUE AND sequence_order IS NOT NULL"
        );
        if (toSafeNumber(officialCountRes.rows[0]?.count, 0) > 0) {
          await compactCircuitSequencesPg(client);
          await recalculateCircuitMissionPointsPg(client);
        }
        return { ok: true, httpStatus: 200, data: await listAllMissionsPg(client) };
      });
    },
    async deleteMission(id) {
      try {
        return await runTx(async (client) => {
          await acquireCircuitStructuralLock(client);
          const res = await client.query("SELECT id, active, sequence_order FROM missions WHERE id = $1 FOR UPDATE", [id]);
          const row = res.rows[0];
          if (!row) {
            return { ok: false, httpStatus: 404, error: "Miss\xE3o n\xE3o encontrada" };
          }
          const isOfficial = row.sequence_order !== null && row.sequence_order !== void 0;
          if (isOfficial && await hasOfficialCircuitStartedPg(client)) {
            return {
              ok: false,
              httpStatus: 409,
              error: "O circuito oficial j\xE1 foi iniciado por participantes. A exclus\xE3o de miss\xF5es oficiais est\xE1 bloqueada.",
              code: "CIRCUIT_LOCKED"
            };
          }
          await client.query("DELETE FROM missions WHERE id = $1", [id]);
          if (isOfficial) {
            await compactCircuitSequencesPg(client);
            const officialCountRes = await client.query(
              "SELECT COUNT(*) AS count FROM missions WHERE active = TRUE AND sequence_order IS NOT NULL"
            );
            if (toSafeNumber(officialCountRes.rows[0]?.count, 0) > 0) {
              await recalculateCircuitMissionPointsPg(client);
            }
          }
          return { ok: true, httpStatus: 200, data: await listAllMissionsPg(client) };
        });
      } catch (err) {
        if (isPgFkViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "MISSION_HAS_AUDIT_HISTORY",
            error: "N\xE3o \xE9 poss\xEDvel excluir esta miss\xE3o pois existem registros hist\xF3ricos audit\xE1veis vinculados (evid\xEAncias ou transa\xE7\xF5es). Desative a miss\xE3o em vez de exclu\xED-la."
          };
        }
        throw err;
      }
    },
    async getAdminTimers() {
      return runTx((client) => readAdminTimersPg(client), { readOnly: true });
    },
    async updateAdminTimers(body, nowMs = Date.now()) {
      return runTx(async (client) => {
        await acquireCircuitStructuralLock(client);
        let pendingDefaultMin = null;
        if (body.defaultTimerMinutes !== void 0) {
          const defMin = Math.trunc(Number(body.defaultTimerMinutes));
          if (isNaN(defMin) || defMin < MISSION_TIMER_MIN_MINUTES || defMin > MISSION_TIMER_MAX_MINUTES) {
            return {
              ok: false,
              httpStatus: 400,
              error: `O tempo padr\xE3o deve ser um n\xFAmero inteiro entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos.`
            };
          }
          const settingsRes = await client.query("SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 FOR UPDATE");
          const currentDef = toSafeNumber(
            settingsRes.rows[0]?.default_mission_timer_minutes,
            MISSION_TIMER_DEFAULT_MINUTES
          );
          if (defMin !== currentDef && await hasActiveTimerForDefaultMissionsPg(client, nowMs)) {
            return {
              ok: false,
              httpStatus: 409,
              error: "H\xE1 participante(s) com cron\xF4metro em andamento em miss\xE3o oficial que utiliza o tempo padr\xE3o global. Aguarde a conclus\xE3o ou expira\xE7\xE3o antes de alterar o tempo padr\xE3o.",
              code: "MISSION_TIMER_IN_PROGRESS"
            };
          }
          pendingDefaultMin = defMin;
        }
        const pendingMissionUpdates = [];
        if (body.missionTimers && typeof body.missionTimers === "object") {
          for (const [mId, val] of Object.entries(body.missionTimers)) {
            const mRes = await client.query(
              "SELECT id, title, sequence_order, timer_minutes FROM missions WHERE id = $1 FOR UPDATE",
              [mId]
            );
            const mMission = mRes.rows[0];
            if (!mMission) continue;
            const isOfficial = mMission.sequence_order !== null && mMission.sequence_order !== void 0;
            const currentVal = mMission.timer_minutes !== null && mMission.timer_minutes !== void 0 ? toSafeNumber(mMission.timer_minutes, MISSION_TIMER_DEFAULT_MINUTES) : null;
            const targetVal = val === null || val === void 0 || String(val) === "" ? null : Math.trunc(Number(val));
            if (isOfficial && targetVal !== currentVal && await hasActiveTimerForMissionPg(client, mId, nowMs)) {
              return {
                ok: false,
                httpStatus: 409,
                error: `H\xE1 participante(s) com o cron\xF4metro da miss\xE3o "${mMission.title}" em andamento neste momento. Aguarde a conclus\xE3o ou expira\xE7\xE3o antes de alterar este tempo.`,
                code: "MISSION_TIMER_IN_PROGRESS"
              };
            }
            if (targetVal !== null) {
              if (isNaN(targetVal) || targetVal < MISSION_TIMER_MIN_MINUTES || targetVal > MISSION_TIMER_MAX_MINUTES) {
                return {
                  ok: false,
                  httpStatus: 400,
                  error: `O tempo individual da miss\xE3o ${mId} deve estar entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos (ou nulo para herdar o padr\xE3o global).`
                };
              }
            }
            pendingMissionUpdates.push({ id: mId, timerMinutes: targetVal });
          }
        }
        if (pendingDefaultMin !== null) {
          await client.query(
            "UPDATE event_settings SET default_mission_timer_minutes = $1 WHERE id = 1",
            [pendingDefaultMin]
          );
        }
        for (const upd of pendingMissionUpdates) {
          if (upd.timerMinutes === null) {
            await client.query("UPDATE missions SET timer_minutes = NULL WHERE id = $1", [upd.id]);
          } else {
            await client.query("UPDATE missions SET timer_minutes = $1 WHERE id = $2", [
              upd.timerMinutes,
              upd.id
            ]);
          }
        }
        const payload = await readAdminTimersPg(client);
        return {
          ok: true,
          httpStatus: 200,
          data: {
            success: true,
            message: "Configura\xE7\xF5es de cron\xF4metro atualizadas com sucesso!",
            ...payload
          }
        };
      });
    },
    // ========================================================================
    // ETAPA 3.4B — Progresso e Cronômetros (PostgreSQL)
    // ========================================================================
    async ensureParticipantFirstMissionUnlocked(participantId) {
      await runTx(async (client) => {
        await acquireCircuitSharedLock(client);
        await client.query("SELECT id FROM participants WHERE id = $1 FOR UPDATE", [participantId]);
        await ensureFirstMissionUnlockedPg(client, participantId);
      });
    },
    async getMissionConfiguredDurationSeconds(missionId) {
      return runTx((client) => getMissionConfiguredDurationSecondsPg(client, missionId), {
        readOnly: true
      });
    },
    async getParticipantMissions(participantId, nowMs = Date.now()) {
      return runTx(async (client) => {
        await acquireCircuitSharedLock(client);
        return buildParticipantMissionsPg(client, participantId, nowMs);
      });
    },
    async startMissionForParticipant(participantId, missionId, nowMs = Date.now()) {
      return runTx((client) => startMissionInTxPg(client, participantId, missionId, nowMs));
    },
    async getMissionTimer(participantId, missionId, nowMs = Date.now()) {
      return runTx(
        async (client) => {
          const pmRes = await client.query(
            "SELECT * FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1",
            [participantId, missionId]
          );
          const pm = pmRes.rows[0];
          const mRes = await client.query(
            "SELECT * FROM missions WHERE id = $1 LIMIT 1",
            [missionId]
          );
          const missionRow = mRes.rows[0];
          if (!missionRow) {
            return { ok: false, httpStatus: 404, error: "Miss\xE3o n\xE3o encontrada" };
          }
          const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
          const rawMaxBonus = missionRow.max_speed_bonus;
          if (isOfficial && (rawMaxBonus === null || rawMaxBonus === void 0 || !Number.isInteger(Number(rawMaxBonus)) || Number(rawMaxBonus) < 0)) {
            return {
              ok: false,
              httpStatus: 500,
              code: "INVALID_CIRCUIT_SCORING",
              error: `Erro cont\xE1bil: a miss\xE3o oficial "${missionRow.title}" n\xE3o possui max_speed_bonus din\xE2mico v\xE1lido no banco.`
            };
          }
          const isTimerEnabled = isEffectiveMissionTimerEnabled(
            missionRow.timer_enabled,
            await isEventTimersEnabledPg(client)
          );
          const missionMaxBonus = !isTimerEnabled ? 0 : isOfficial ? toSafeNumber(rawMaxBonus, 0) : Number.isInteger(Number(rawMaxBonus)) && Number(rawMaxBonus) >= 0 ? toSafeNumber(rawMaxBonus, 0) : 0;
          const durationSeconds = !isTimerEnabled ? 0 : pm?.duration_seconds !== null && pm?.duration_seconds !== void 0 ? toSafeNumber(pm.duration_seconds, 0) : await getMissionConfiguredDurationSecondsPg(client, missionId);
          if (!isTimerEnabled || !pm || pm.started_at_ms === null || pm.started_at_ms === void 0) {
            return {
              ok: true,
              httpStatus: 200,
              data: {
                missionId,
                status: pm ? String(pm.status) : "Dispon\xEDvel",
                startedAtMs: null,
                submittedAtMs: pm?.submitted_at_ms !== null && pm?.submitted_at_ms !== void 0 ? toSafeNumber(pm.submitted_at_ms, 0) : null,
                durationSeconds,
                targetEndAtMs: null,
                serverTimeMs: nowMs,
                elapsedSeconds: 0,
                remainingSeconds: durationSeconds,
                potentialSpeedBonus: missionMaxBonus,
                speedBonusAwarded: 0,
                isExpired: false
              }
            };
          }
          const startedAtMs = toSafeNumber(pm.started_at_ms, 0);
          const submittedAtMs = pm.submitted_at_ms !== null && pm.submitted_at_ms !== void 0 ? toSafeNumber(pm.submitted_at_ms, 0) : null;
          const targetEndAtMs = pm.target_end_at_ms !== null && pm.target_end_at_ms !== void 0 ? toSafeNumber(pm.target_end_at_ms, 0) : startedAtMs + durationSeconds * 1e3;
          const pmStatus = String(pm.status);
          const isCompleted = pmStatus === "Conclu\xEDda";
          const isAwaitingValidation = pmStatus === "Aguardando valida\xE7\xE3o";
          let elapsedSeconds = 0;
          let remainingSeconds = durationSeconds;
          if (isCompleted && (submittedAtMs || pm.completed_at_ms)) {
            const refEndMs = submittedAtMs ?? toSafeNumber(pm.completed_at_ms, nowMs);
            elapsedSeconds = Math.max(0, Math.round((refEndMs - startedAtMs) / 1e3));
            remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
          } else if (isAwaitingValidation && submittedAtMs) {
            elapsedSeconds = Math.max(0, Math.round((submittedAtMs - startedAtMs) / 1e3));
            remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
          } else {
            elapsedSeconds = Math.max(0, Math.round((nowMs - startedAtMs) / 1e3));
            remainingSeconds = Math.max(0, Math.ceil((targetEndAtMs - nowMs) / 1e3));
          }
          const isExpired = remainingSeconds <= 0;
          const potentialSpeedBonus = isCompleted || isExpired || durationSeconds <= 0 ? 0 : Math.max(
            0,
            Math.min(
              missionMaxBonus,
              Math.round(missionMaxBonus * (remainingSeconds / durationSeconds))
            )
          );
          return {
            ok: true,
            httpStatus: 200,
            data: {
              missionId,
              status: pmStatus,
              startedAtMs,
              submittedAtMs,
              durationSeconds,
              targetEndAtMs,
              serverTimeMs: nowMs,
              elapsedSeconds,
              remainingSeconds,
              potentialSpeedBonus,
              speedBonusAwarded: toSafeNumber(pm.speed_bonus_awarded, 0),
              isExpired
            }
          };
        },
        { readOnly: true }
      );
    },
    async updateParticipantMissionStatus(participantId, missionId, status, nowMs = Date.now()) {
      return runTx(async (client) => {
        const partRes = await client.query(
          "SELECT id, status FROM participants WHERE id = $1 LIMIT 1",
          [participantId]
        );
        const partRow = partRes.rows[0];
        if (!partRow) {
          return {
            ok: false,
            httpStatus: 401,
            code: "AUTH_REQUIRED",
            error: "Sess\xE3o de participante inv\xE1lida."
          };
        }
        if (String(partRow.status) === "Desclassificado") {
          return {
            ok: false,
            httpStatus: 403,
            code: "PARTICIPANT_DISQUALIFIED",
            error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
          };
        }
        if (status !== "Em andamento") {
          return {
            ok: false,
            httpStatus: 403,
            code: "DIRECT_UNLOCK_FORBIDDEN",
            error: "Opera\xE7\xE3o bloqueada: n\xE3o \xE9 permitido desbloquear ou concluir miss\xF5es diretamente. Siga a sequ\xEAncia obrigat\xF3ria."
          };
        }
        const startRes = await startMissionInTxPg(client, participantId, missionId, nowMs);
        if (!startRes.ok) {
          return {
            ok: false,
            httpStatus: startRes.httpStatus,
            code: startRes.errorCode,
            error: startRes.error
          };
        }
        const missions = await buildParticipantMissionsPg(client, participantId, nowMs);
        return {
          ok: true,
          httpStatus: 200,
          data: missions.find((m) => m.id === missionId) || null
        };
      });
    },
    // ========================================================================
    // ETAPA 3.4C — Reserva, Crédito e Conclusão Atômica (PostgreSQL)
    // ========================================================================
    async calculateParticipantReservedPoints(participantId) {
      return runTx((client) => calculateReservedPointsPg(client, participantId), {
        readOnly: true
      });
    },
    async creditPoints(input) {
      return runTx((client) => creditPointsInTxPg(client, input));
    },
    async completeSequentialMission(params) {
      const nowMs = params.nowMs ?? Date.now();
      const exec = async (client) => {
        await acquireCircuitSharedLock(client);
        const partLockRes = await client.query(
          "SELECT * FROM participants WHERE id = $1 FOR UPDATE",
          [params.participantId]
        );
        const partLockRow = partLockRes.rows[0];
        if (!partLockRow) {
          return {
            ok: false,
            httpStatus: 404,
            status: "PARTICIPANT_NOT_FOUND",
            message: "Participante n\xE3o encontrado."
          };
        }
        if (String(partLockRow.status) === "Desclassificado") {
          return {
            ok: false,
            httpStatus: 403,
            status: "PARTICIPANT_DISQUALIFIED",
            code: "PARTICIPANT_DISQUALIFIED",
            message: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
          };
        }
        await ensureFirstMissionUnlockedPg(client, params.participantId, nowMs);
        const mRes = await client.query(
          "SELECT * FROM missions WHERE id = $1 LIMIT 1",
          [params.missionId]
        );
        const missionRow = mRes.rows[0];
        if (!missionRow) {
          return {
            ok: false,
            httpStatus: 404,
            status: "INVALID_MISSION",
            message: "Miss\xE3o n\xE3o encontrada no banco de dados."
          };
        }
        const mission = mapPgMissionRow2(missionRow);
        if (params.enforceNoEvidenceRequired) {
          const availCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
          if (availCheck.blocked) {
            return {
              ok: false,
              httpStatus: 403,
              status: "MISSION_NOT_AVAILABLE_YET",
              code: "MISSION_NOT_AVAILABLE_YET",
              availableFrom: availCheck.availableFromIso,
              message: `A miss\xE3o "${mission.title}" s\xF3 ser\xE1 liberada no hor\xE1rio autorizado do evento.`
            };
          }
          if (mission.requiresEvidence) {
            return {
              ok: false,
              httpStatus: 400,
              status: "EVIDENCE_REQUIRED",
              message: `A miss\xE3o "${mission.title}" exige o envio e a aprova\xE7\xE3o administrativa de evid\xEAncia antes da conclus\xE3o.`
            };
          }
        }
        const seqOrder = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0 ? toSafeNumber(missionRow.sequence_order, 0) : null;
        if (!mission.active || seqOrder === null) {
          return {
            ok: false,
            httpStatus: 400,
            status: "INVALID_MISSION",
            message: `A miss\xE3o "${mission.title}" n\xE3o faz parte da trilha ativa no momento.`
          };
        }
        const baseCompleteEventKey = `COMPLETE:${params.participantId}:${mission.id}`;
        const completeEventKey = await resolveNextIdempotentEventKeyPg(
          client,
          params.participantId,
          baseCompleteEventKey
        );
        const existingCompleteTx = await findActiveTransactionByEventKeysPg(
          client,
          params.participantId,
          [baseCompleteEventKey, `${baseCompleteEventKey}:POST_SIM_REV`]
        );
        const pmRes = await client.query(
          "SELECT * FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 FOR UPDATE",
          [params.participantId, mission.id]
        );
        const pmRow = pmRes.rows[0];
        if (existingCompleteTx || pmRow && String(pmRow.status) === "Conclu\xEDda") {
          return {
            ok: false,
            httpStatus: 409,
            status: "ALREADY_USED",
            alreadyUsed: true,
            alreadyCompleted: true,
            message: `A miss\xE3o "${mission.title}" j\xE1 foi conclu\xEDda anteriormente e seus pontos j\xE1 foram creditados.`
          };
        }
        const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
        if (seqOrder > 1) {
          const prevRes = await client.query(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 AND active = TRUE LIMIT 1",
            [missionTrackKey, seqOrder - 1]
          );
          const prevMissionRow = prevRes.rows[0];
          if (prevMissionRow) {
            const prevCompleteTx = await findActiveTransactionByEventKeysPg(
              client,
              params.participantId,
              [
                `COMPLETE:${params.participantId}:${prevMissionRow.id}`,
                `COMPLETE:${params.participantId}:${prevMissionRow.id}:POST_SIM_REV`
              ]
            );
            const prevPmRes = await client.query(
              "SELECT status FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1",
              [params.participantId, prevMissionRow.id]
            );
            const prevPm = prevPmRes.rows[0];
            const isPrevCompleted = Boolean(prevCompleteTx) || prevPm && String(prevPm.status) === "Conclu\xEDda";
            if (!isPrevCompleted) {
              return {
                ok: false,
                httpStatus: 403,
                status: "MISSION_LOCKED",
                message: `Bloqueio sequencial: conclua primeiro a Miss\xE3o 0${seqOrder - 1} ("${prevMissionRow.title}") antes de realizar a Miss\xE3o 0${seqOrder}.`
              };
            }
          }
        }
        const rawUnlock = missionRow.unlock_points;
        const rawCompletion = missionRow.completion_points;
        const rawBonus = missionRow.max_speed_bonus;
        if (rawUnlock === null || rawUnlock === void 0 || rawCompletion === null || rawCompletion === void 0 || rawBonus === null || rawBonus === void 0 || !Number.isInteger(Number(rawUnlock)) || Number(rawUnlock) < 0 || !Number.isInteger(Number(rawCompletion)) || Number(rawCompletion) <= 0 || !Number.isInteger(Number(rawBonus)) || Number(rawBonus) < 0) {
          return {
            ok: false,
            httpStatus: 500,
            status: "INVALID_CIRCUIT_SCORING",
            message: `Erro cont\xE1bil: a miss\xE3o oficial "${mission.title}" (ID: ${mission.id}) n\xE3o possui valores din\xE2micos v\xE1lidos de pontua\xE7\xE3o no banco.`
          };
        }
        const nextRes = await client.query(
          "SELECT * FROM missions WHERE COALESCE(track_id, 'default') = $1 AND sequence_order = $2 AND active = TRUE LIMIT 1",
          [missionTrackKey, seqOrder + 1]
        );
        const nextMissionRow = nextRes.rows[0];
        if (nextMissionRow) {
          const rawNextUnlock = nextMissionRow.unlock_points;
          if (rawNextUnlock === null || rawNextUnlock === void 0 || !Number.isInteger(Number(rawNextUnlock)) || Number(rawNextUnlock) < 0) {
            return {
              ok: false,
              httpStatus: 500,
              status: "INVALID_CIRCUIT_SCORING",
              message: `Erro cont\xE1bil: a pr\xF3xima miss\xE3o oficial "${nextMissionRow.title}" n\xE3o possui pontua\xE7\xE3o din\xE2mica de desbloqueio v\xE1lida.`
            };
          }
        }
        if (params.qrCodeRow) {
          const scanEx = await client.query(
            "SELECT id FROM qr_scans WHERE qr_code_id = $1 AND participant_id = $2 LIMIT 1",
            [params.qrCodeRow.id, params.participantId]
          );
          if (scanEx.rows[0]) {
            return {
              ok: false,
              httpStatus: 409,
              status: "ALREADY_USED",
              alreadyUsed: true,
              alreadyCompleted: true,
              message: `C\xF3digo ${params.qrCodeRow.code} j\xE1 utilizado! Voc\xEA j\xE1 concluiu a miss\xE3o "${mission.title}".`
            };
          }
          await client.query(
            "UPDATE qr_codes SET scans_count = scans_count + 1 WHERE id = $1",
            [params.qrCodeRow.id]
          );
          await client.query(
            "INSERT INTO qr_scans (id, qr_code_id, participant_id, scanned_at) VALUES ($1, $2, $3, $4)",
            [
              `scan-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
              params.qrCodeRow.id,
              params.participantId,
              new Date(nowMs).toISOString()
            ]
          );
        }
        const missionUnlockPoints = toSafeNumber(rawUnlock, 0);
        const missionCompletionPoints = toSafeNumber(rawCompletion, 0);
        const missionMaxSpeedBonus = toSafeNumber(rawBonus, 0);
        const missionTimerEnabled = isEffectiveMissionTimerEnabled(
          missionRow.timer_enabled,
          await isEventTimersEnabledPg(client)
        );
        const startedAtMs = missionTimerEnabled && pmRow?.started_at_ms !== null && pmRow?.started_at_ms !== void 0 ? toSafeNumber(pmRow.started_at_ms, 0) : null;
        const submittedAtMs = pmRow?.submitted_at_ms !== null && pmRow?.submitted_at_ms !== void 0 ? toSafeNumber(pmRow.submitted_at_ms, 0) : null;
        const durationSeconds = !missionTimerEnabled ? 0 : pmRow?.duration_seconds !== null && pmRow?.duration_seconds !== void 0 ? toSafeNumber(pmRow.duration_seconds, 0) : await getMissionConfiguredDurationSecondsPg(client, mission.id);
        let elapsedSeconds = 0;
        let speedBonus = 0;
        if (missionTimerEnabled && startedAtMs && missionMaxSpeedBonus > 0) {
          const effectiveEndMs = submittedAtMs ?? nowMs;
          elapsedSeconds = Math.max(0, Math.round((effectiveEndMs - startedAtMs) / 1e3));
          const remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
          if (remainingSeconds > 0 && durationSeconds > 0) {
            speedBonus = Math.round(missionMaxSpeedBonus * (remainingSeconds / durationSeconds));
            speedBonus = Math.max(0, Math.min(missionMaxSpeedBonus, speedBonus));
          }
        }
        let awardedUnlockPoints = 0;
        let newlyCreditedUnlockPoints = 0;
        {
          const legacyUnlockTx = await findActiveTransactionByEventKeysPg(
            client,
            params.participantId,
            [
              `UNLOCK:${params.participantId}:${mission.id}`,
              `UNLOCK:${params.participantId}:${mission.id}:POST_SIM_REV`
            ]
          );
          const revRes = await client.query(
            "SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1",
            [`REVERSAL:${params.participantId}:${mission.id}`]
          );
          const reversalTx = revRes.rows[0];
          const validatedUnlockTx = await findActiveTransactionByEventKeysPg(
            client,
            params.participantId,
            [
              `UNLOCK_VALIDATED:${params.participantId}:${mission.id}`,
              `UNLOCK_VALIDATED:${params.participantId}:${mission.id}:POST_SIM_REV`
            ]
          );
          const hasEffectiveUnlock = Boolean(legacyUnlockTx) && !Boolean(reversalTx) || Boolean(validatedUnlockTx);
          if (!hasEffectiveUnlock) {
            const baseUnlockKey = Boolean(reversalTx) ? `UNLOCK_VALIDATED:${params.participantId}:${mission.id}` : `UNLOCK:${params.participantId}:${mission.id}`;
            const unlockEventKey = await resolveNextIdempotentEventKeyPg(
              client,
              params.participantId,
              baseUnlockKey
            );
            const unlockCredit = await creditPointsInTxPg(client, {
              participantId: params.participantId,
              pointsDelta: missionUnlockPoints,
              sourceType: "Miss\xE3o",
              sourceTitle: `Desbloqueio: ${mission.title}`,
              incrementMissionCount: false,
              eventKey: unlockEventKey,
              missionId: mission.id,
              sourceCompletionId: params.sourceCompletionId,
              nowMs
            });
            newlyCreditedUnlockPoints = unlockCredit?.effectiveDelta ?? 0;
            awardedUnlockPoints = newlyCreditedUnlockPoints;
          } else {
            awardedUnlockPoints = validatedUnlockTx ? validatedUnlockTx.points_delta : legacyUnlockTx?.points_delta ?? missionUnlockPoints;
          }
        }
        const completionSourceTitle = params.qrCodeRow ? `Conclus\xE3o (${params.qrCodeRow.code}): ${mission.title}` : `Conclus\xE3o: ${mission.title}`;
        const completionCredit = await creditPointsInTxPg(client, {
          participantId: params.participantId,
          pointsDelta: missionCompletionPoints,
          sourceType: params.sourceType,
          sourceTitle: completionSourceTitle,
          visitedStartupId: mission.startupId,
          incrementMissionCount: true,
          eventKey: completeEventKey,
          missionId: mission.id,
          sourceCompletionId: params.sourceCompletionId,
          nowMs
        });
        const awardedCompletionPoints = completionCredit?.effectiveDelta ?? 0;
        let awardedSpeedBonus = 0;
        if (speedBonus > 0) {
          const speedBonusEventKey = await resolveNextIdempotentEventKeyPg(
            client,
            params.participantId,
            `SPEED_BONUS:${params.participantId}:${mission.id}`
          );
          const bonusCredit = await creditPointsInTxPg(client, {
            participantId: params.participantId,
            pointsDelta: speedBonus,
            sourceType: "Miss\xE3o",
            sourceTitle: `B\xF4nus de Velocidade (+${speedBonus} pts): ${mission.title}`,
            incrementMissionCount: false,
            eventKey: speedBonusEventKey,
            missionId: mission.id,
            sourceCompletionId: params.sourceCompletionId,
            nowMs
          });
          awardedSpeedBonus = bonusCredit?.effectiveDelta ?? 0;
        }
        const totalAwardedOnPm = awardedUnlockPoints + awardedCompletionPoints + awardedSpeedBonus;
        await client.query(
          `
              UPDATE participant_missions
              SET status = 'Conclu\xEDda',
                  completed_at_ms = $1,
                  elapsed_seconds = $2,
                  unlock_points_awarded = $3,
                  completion_points_awarded = $4,
                  speed_bonus_awarded = $5,
                  total_points_awarded = $6
              WHERE participant_id = $7 AND mission_id = $8
            `,
          [
            nowMs,
            elapsedSeconds,
            awardedUnlockPoints,
            awardedCompletionPoints,
            awardedSpeedBonus,
            totalAwardedOnPm,
            params.participantId,
            mission.id
          ]
        );
        let nextMissionUnlockedTitle = null;
        if (nextMissionRow) {
          const nextMissionId = String(nextMissionRow.id);
          nextMissionUnlockedTitle = String(nextMissionRow.title);
          await client.query(
            `
                INSERT INTO participant_missions (
                  id, participant_id, mission_id, sequence_order, status,
                  unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
                  speed_bonus_awarded, total_points_awarded
                ) VALUES ($1, $2, $3, $4, 'Dispon\xEDvel', $5, 0, 0, 0, 0)
                ON CONFLICT (participant_id, mission_id) DO UPDATE SET
                  status = CASE WHEN participant_missions.status = 'Conclu\xEDda' THEN 'Conclu\xEDda' ELSE 'Dispon\xEDvel' END,
                  unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, EXCLUDED.unlocked_at_ms)
              `,
            [
              `pm-${params.participantId}-${nextMissionId}`,
              params.participantId,
              nextMissionId,
              seqOrder + 1,
              nowMs
            ]
          );
        }
        const finalPartRes = await client.query(
          "SELECT * FROM participants WHERE id = $1 LIMIT 1",
          [params.participantId]
        );
        const finalPartRow = finalPartRes.rows[0];
        const dynRank = await computeDynamicRankingPositionPg(
          client,
          toSafeNumber(finalPartRow.points, 0),
          toSafeNumber(finalPartRow.completed_missions_count, 0),
          String(finalPartRow.registered_at)
        );
        const totalMissionPoints = newlyCreditedUnlockPoints + awardedCompletionPoints + awardedSpeedBonus;
        return {
          ok: true,
          httpStatus: 200,
          status: "VALIDATED",
          missionId: mission.id,
          missionTitle: mission.title,
          completionPointsAwarded: awardedCompletionPoints,
          speedBonusAwarded: awardedSpeedBonus,
          unlockPointsAwarded: 0,
          initialUnlockPointsAwarded: newlyCreditedUnlockPoints,
          missionPointsAwarded: totalMissionPoints,
          pointsAwarded: totalMissionPoints,
          nextMissionUnlocked: nextMissionUnlockedTitle,
          participant: mapPgParticipantRow3(finalPartRow, dynRank),
          message: `Miss\xE3o "${mission.title}" conclu\xEDda (+${awardedCompletionPoints} pts)${newlyCreditedUnlockPoints > 0 ? ` +${newlyCreditedUnlockPoints} pts de desbloqueio` : ""}.`
        };
      };
      if (params.existingClient) {
        return await exec(params.existingClient);
      }
      try {
        return await runTx(exec);
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            status: "ALREADY_USED",
            alreadyUsed: true,
            alreadyCompleted: true,
            message: "Esta opera\xE7\xE3o j\xE1 foi registrada anteriormente (prote\xE7\xE3o contra duplicidade)."
          };
        }
        throw err;
      }
    },
    async completeExtraMission(params) {
      const nowMs = params.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const exec = async (client) => {
        await acquireCircuitSharedLock(client);
        const partRes = await client.query(
          "SELECT * FROM participants WHERE id = $1 FOR UPDATE",
          [params.participantId]
        );
        const participantRow = partRes.rows[0];
        if (!participantRow) {
          return { ok: false, httpStatus: 404, error: "Participante n\xE3o encontrado para conclus\xE3o." };
        }
        if (String(participantRow.status) === "Desclassificado") {
          return {
            ok: false,
            httpStatus: 403,
            code: "PARTICIPANT_DISQUALIFIED",
            error: "Participante desclassificado n\xE3o pode acumular pontos competitivos."
          };
        }
        const mRes = await client.query(
          "SELECT * FROM missions WHERE id = $1 LIMIT 1",
          [params.missionId]
        );
        const missionRow = mRes.rows[0];
        if (!missionRow) {
          return { ok: false, httpStatus: 404, error: "Miss\xE3o extra n\xE3o encontrada." };
        }
        const baseEventKey = `COMPLETE:${params.participantId}:${params.missionId}`;
        const existingTx = await findActiveTransactionByEventKeysPg(client, params.participantId, [
          baseEventKey,
          `${baseEventKey}:POST_SIM_REV`
        ]);
        const prevPoints = toSafeNumber(participantRow.points, 0);
        const requestedPts = Math.max(0, Math.trunc(toSafeNumber(missionRow.points, 0)));
        const reservation = await calculateReservedPointsPg(client, params.participantId);
        const maxAllowedByReserve = Math.max(0, reservation.freeMargin);
        const pointsDelta = existingTx ? 0 : Math.max(
          0,
          Math.min(requestedPts, maxAllowedByReserve, MAX_PARTICIPANT_POINTS_LIMIT - prevPoints)
        );
        const newPoints = prevPoints + pointsDelta;
        const exPmRes = await client.query(
          "SELECT id FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1",
          [params.participantId, params.missionId]
        );
        const existingPm = exPmRes.rows[0];
        if (existingPm) {
          await client.query(
            `UPDATE participant_missions
             SET status = 'Conclu\xEDda', completed_at_ms = $1, completion_points_awarded = $2, total_points_awarded = $3
             WHERE id = $4`,
            [nowMs, pointsDelta, pointsDelta, existingPm.id]
          );
        } else {
          await client.query(
            `INSERT INTO participant_missions (
               id, participant_id, mission_id, sequence_order, status, unlocked_at_ms, completed_at_ms,
               completion_points_awarded, total_points_awarded
             ) VALUES ($1, $2, $3, 0, 'Conclu\xEDda', $4, $5, $6, $7)`,
            [
              `pm-${params.participantId}-${params.missionId}`,
              params.participantId,
              params.missionId,
              nowMs,
              nowMs,
              pointsDelta,
              pointsDelta
            ]
          );
        }
        if (pointsDelta > 0) {
          const eventKey = await resolveNextIdempotentEventKeyPg(
            client,
            params.participantId,
            baseEventKey
          );
          const visitedList = parseJsonField(participantRow.visited_startups_json, []);
          const nextVisited = [...visitedList];
          const startupId = String(missionRow.startup_id || "");
          if (startupId && !nextVisited.includes(startupId)) {
            nextVisited.push(startupId);
          }
          await client.query(
            `UPDATE participants
             SET points = $1, completed_missions_count = completed_missions_count + 1, visited_startups_json = $2::jsonb
             WHERE id = $3`,
            [newPoints, JSON.stringify(nextVisited), params.participantId]
          );
          await client.query(
            `INSERT INTO points_transactions (
               id, event_id, participant_id, participant_name, source_type, source_title,
               points_delta, previous_balance, new_balance, created_at, created_at_ms,
               event_key, mission_id, source_completion_id
             ) VALUES ($1, 'default', $2, $3, 'Miss\xE3o', $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [
              `tx-${nowMs}-${Math.floor(Math.random() * 1e4)}`,
              params.participantId,
              String(participantRow.name),
              `Miss\xE3o Extra: ${String(missionRow.title || "Miss\xE3o Extra")}`,
              pointsDelta,
              prevPoints,
              newPoints,
              nowIso,
              nowMs,
              eventKey,
              params.missionId,
              params.sourceCompletionId || null
            ]
          );
        }
        return { ok: true, httpStatus: 200, pointsAwarded: pointsDelta };
      };
      if (params.existingClient) {
        return await exec(params.existingClient);
      }
      return runTx(exec);
    }
  };
}

// server/repositories/missionEngine/missionEngineRepository.sqlite.ts
function createSqliteMissionEngineRepository(targetDb = db) {
  function listAllMissionsSync() {
    const rows = targetDb.prepare(
      "SELECT * FROM missions ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC"
    ).all();
    return rows.map(mapMissionRow);
  }
  function readAdminTimersSync() {
    const settingsRow = targetDb.prepare("SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1").get();
    const defaultTimerMinutes = Number(
      settingsRow?.default_mission_timer_minutes || MISSION_TIMER_DEFAULT_MINUTES
    );
    const missionsRows = targetDb.prepare(
      "SELECT id, title, sequence_order, timer_minutes FROM missions WHERE active = 1 ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC"
    ).all();
    return {
      defaultTimerMinutes,
      minMinutes: MISSION_TIMER_MIN_MINUTES,
      maxMinutes: MISSION_TIMER_MAX_MINUTES,
      missions: missionsRows.map((m) => ({
        id: m.id,
        title: m.title,
        sequenceOrder: m.sequence_order,
        timerMinutes: m.timer_minutes !== null ? Number(m.timer_minutes) : null,
        effectiveTimerMinutes: m.timer_minutes !== null ? Number(m.timer_minutes) : defaultTimerMinutes,
        source: m.timer_minutes !== null ? "individual" : "global"
      }))
    };
  }
  return {
    driver: "sqlite",
    async createMission(p) {
      const isOfficial = p.missionType === "official" || p.missionType !== "extra" && p.sequenceOrder !== null && p.sequenceOrder !== void 0 && p.sequenceOrder !== "";
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        let sequenceOrder = null;
        if (isOfficial) {
          if (hasOfficialCircuitStartedInDb(targetDb)) {
            targetDb.exec("ROLLBACK;");
            return {
              ok: false,
              httpStatus: 409,
              error: "O circuito oficial j\xE1 foi iniciado por participantes. A cria\xE7\xE3o de novas miss\xF5es oficiais est\xE1 bloqueada.",
              code: "CIRCUIT_LOCKED"
            };
          }
          const parsedSeq = Number(p.sequenceOrder);
          if (!Number.isInteger(parsedSeq) || parsedSeq < 1) {
            targetDb.exec("ROLLBACK;");
            return {
              ok: false,
              httpStatus: 400,
              error: "A ordem sequencial \xE9 obrigat\xF3ria e deve ser um n\xFAmero inteiro positivo para miss\xF5es do circuito oficial.",
              code: "INVALID_SEQUENCE_ORDER"
            };
          }
          const trackKeyForInsert = p.trackId ? String(p.trackId).trim() : null;
          const existingSeq = targetDb.prepare(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? LIMIT 1"
          ).get(trackKeyForInsert || "default", parsedSeq);
          if (existingSeq) {
            targetDb.exec("ROLLBACK;");
            return {
              ok: false,
              httpStatus: 409,
              error: `A posi\xE7\xE3o ${parsedSeq} j\xE1 est\xE1 ocupada pela miss\xE3o "${existingSeq.title}". Escolha outra ordem sequencial.`,
              code: "SEQUENCE_ORDER_DUPLICATE"
            };
          }
          sequenceOrder = parsedSeq;
        }
        const parsedTimerMinutes = p.timerMinutes !== null && p.timerMinutes !== void 0 && p.timerMinutes !== "" ? Math.max(
          MISSION_TIMER_MIN_MINUTES,
          Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(p.timerMinutes)))
        ) : null;
        const parsedRelativeWeight = p.relativeWeight !== null && p.relativeWeight !== void 0 && p.relativeWeight !== "" ? Math.max(1, Math.trunc(Number(p.relativeWeight))) : 10;
        const parsedMaxVideoSeconds = p.maxVideoSeconds !== null && p.maxVideoSeconds !== void 0 && p.maxVideoSeconds !== "" ? Math.max(1, Math.min(300, Math.trunc(Number(p.maxVideoSeconds)))) : null;
        const trackIdValue = p.trackId ? String(p.trackId).trim() : null;
        const allowSharedEvidence = Boolean(p.allowSharedEvidence) ? 1 : 0;
        const externalLink = p.externalLink ? String(p.externalLink).trim() : null;
        const points = isOfficial ? 0 : Number(p.points || 200);
        const unlockPoints = 0;
        const completionPoints = isOfficial ? 0 : points;
        const maxSpeedBonus = 0;
        const requiresEvidence = Boolean(p.requiresEvidence) ? 1 : 0;
        const rawEvidenceType = String(p.evidenceType || "").toLowerCase();
        const evidenceType = requiresEvidence ? VALID_MISSION_EVIDENCE_TYPES.includes(rawEvidenceType) ? rawEvidenceType : "photo" : null;
        const newId = `ms-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const timerEnabledVal = p.timerEnabled === false ? 0 : 1;
        const availableFromVal = p.availableFrom && String(p.availableFrom).trim() ? String(p.availableFrom).trim() : null;
        targetDb.prepare(`
            INSERT INTO missions (
              id, title, description, startup_id, startup_name, category,
              points, estimated_time, status, period, completion_criteria,
              active, qr_code_required, quiz_questions_json,
              sequence_order, track_id, relative_weight, timer_minutes,
              unlock_points, completion_points, max_speed_bonus,
              requires_evidence, evidence_type, max_video_seconds,
              allow_shared_evidence, external_link, available_from, timer_enabled
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
          newId,
          p.title,
          p.description,
          p.startupId,
          p.startupName,
          p.category,
          points,
          p.estimatedTime || "4 min",
          p.status || "Dispon\xEDvel",
          p.period || "24 a 26/11/2026",
          p.completionCriteria || "",
          p.active === false ? 0 : 1,
          p.qrCodeRequired || null,
          p.quizQuestions ? JSON.stringify(p.quizQuestions) : null,
          sequenceOrder,
          trackIdValue,
          parsedRelativeWeight,
          parsedTimerMinutes,
          unlockPoints,
          completionPoints,
          maxSpeedBonus,
          requiresEvidence,
          evidenceType,
          parsedMaxVideoSeconds,
          allowSharedEvidence,
          externalLink,
          availableFromVal,
          timerEnabledVal
        );
        if (isOfficial && p.active !== false) {
          compactCircuitSequencesInDb(targetDb);
          recalculateCircuitMissionPointsInDb(targetDb);
        }
        targetDb.exec("COMMIT;");
        const created = targetDb.prepare("SELECT * FROM missions WHERE id = ?").get(newId);
        return { ok: true, httpStatus: 201, data: mapMissionRow(created) };
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        throw err;
      }
    },
    async updateMission(id, u, nowMs = Date.now()) {
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        const row = targetDb.prepare("SELECT * FROM missions WHERE id = ?").get(id);
        if (!row) {
          targetDb.exec("ROLLBACK;");
          return { ok: false, httpStatus: 404, error: "Miss\xE3o n\xE3o encontrada" };
        }
        const current = mapMissionRow(row);
        const currentIsOfficial = current.sequenceOrder !== null && current.sequenceOrder !== void 0;
        const isStarted = hasOfficialCircuitStartedInDb(targetDb);
        if (isStarted) {
          if (currentIsOfficial) {
            if (u.missionType === "extra" || u.sequenceOrder === null && u.missionType !== "official") {
              targetDb.exec("ROLLBACK;");
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. N\xE3o \xE9 permitido rebaixar uma miss\xE3o oficial para extra.",
                code: "CIRCUIT_LOCKED"
              };
            }
            if (u.sequenceOrder !== void 0 && u.sequenceOrder !== null && Number(u.sequenceOrder) !== current.sequenceOrder) {
              targetDb.exec("ROLLBACK;");
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. A ordem sequencial das miss\xF5es oficiais est\xE1 bloqueada.",
                code: "CIRCUIT_LOCKED"
              };
            }
            if (u.active !== void 0 && Boolean(u.active) !== Boolean(current.active)) {
              targetDb.exec("ROLLBACK;");
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. N\xE3o \xE9 permitido desativar ou alterar o status ativo de miss\xF5es oficiais.",
                code: "CIRCUIT_LOCKED"
              };
            }
            let nextOfficialTimerMinutes = current.timerMinutes ?? null;
            if (u.timerMinutes !== void 0) {
              const requestedTimerMinutes = u.timerMinutes === null || u.timerMinutes === "" ? null : Math.trunc(Number(u.timerMinutes));
              if (requestedTimerMinutes !== null && (isNaN(requestedTimerMinutes) || requestedTimerMinutes < MISSION_TIMER_MIN_MINUTES || requestedTimerMinutes > MISSION_TIMER_MAX_MINUTES)) {
                targetDb.exec("ROLLBACK;");
                return {
                  ok: false,
                  httpStatus: 400,
                  error: `O tempo do cron\xF4metro deve ser um n\xFAmero inteiro entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos (ou vazio para herdar o padr\xE3o global).`
                };
              }
              if (requestedTimerMinutes !== (current.timerMinutes ?? null)) {
                if (hasActiveInProgressTimerForMissionInDb(targetDb, id, nowMs)) {
                  targetDb.exec("ROLLBACK;");
                  return {
                    ok: false,
                    httpStatus: 409,
                    error: "H\xE1 participante(s) com o cron\xF4metro desta miss\xE3o em andamento neste momento. Aguarde a conclus\xE3o ou expira\xE7\xE3o antes de alterar o tempo.",
                    code: "MISSION_TIMER_IN_PROGRESS"
                  };
                }
                nextOfficialTimerMinutes = requestedTimerMinutes;
              }
            }
            if (u.completionCriteria !== void 0 && String(u.completionCriteria).trim() !== String(current.completionCriteria).trim()) {
              targetDb.exec("ROLLBACK;");
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. Os crit\xE9rios de conclus\xE3o das miss\xF5es oficiais est\xE3o bloqueados.",
                code: "CIRCUIT_LOCKED"
              };
            }
            if (u.requiresEvidence !== void 0 && Boolean(u.requiresEvidence) !== Boolean(current.requiresEvidence) || u.evidenceType !== void 0 && (u.evidenceType || void 0) !== (current.evidenceType || void 0)) {
              targetDb.exec("ROLLBACK;");
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. A configura\xE7\xE3o de evid\xEAncia das miss\xF5es oficiais est\xE1 bloqueada.",
                code: "CIRCUIT_LOCKED"
              };
            }
            if (u.points !== void 0 && Number(u.points) !== current.points) {
              targetDb.exec("ROLLBACK;");
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. A pontua\xE7\xE3o das miss\xF5es oficiais \xE9 gerenciada dinamicamente pelo sistema.",
                code: "CIRCUIT_LOCKED"
              };
            }
            targetDb.prepare(`
                UPDATE missions
                SET title = ?, description = ?, timer_minutes = ?
                WHERE id = ?
              `).run(
              u.title ?? current.title,
              u.description ?? current.description,
              nextOfficialTimerMinutes,
              id
            );
            targetDb.exec("COMMIT;");
            return { ok: true, httpStatus: 200, data: listAllMissionsSync() };
          } else {
            const wantsOfficial = u.missionType === "official" || u.sequenceOrder !== void 0 && u.sequenceOrder !== null && u.sequenceOrder !== "";
            if (wantsOfficial) {
              targetDb.exec("ROLLBACK;");
              return {
                ok: false,
                httpStatus: 409,
                error: "O circuito oficial j\xE1 foi iniciado por participantes. N\xE3o \xE9 permitido promover miss\xF5es extras para o circuito oficial.",
                code: "CIRCUIT_LOCKED"
              };
            }
            const parsedTimerMinutes2 = u.timerMinutes !== void 0 ? u.timerMinutes !== null && u.timerMinutes !== "" ? Math.max(
              MISSION_TIMER_MIN_MINUTES,
              Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(u.timerMinutes)))
            ) : null : current.timerMinutes ?? null;
            const nextExtraRequiresEvidence = u.requiresEvidence !== void 0 ? Boolean(u.requiresEvidence) ? 1 : 0 : current.requiresEvidence ? 1 : 0;
            const rawExtraEvType = String(u.evidenceType ?? current.evidenceType ?? "").toLowerCase();
            const nextExtraEvidenceType = nextExtraRequiresEvidence ? rawExtraEvType === "photo" || rawExtraEvType === "file" || rawExtraEvType === "both" ? rawExtraEvType : "photo" : null;
            targetDb.prepare(`
                UPDATE missions
                SET title = ?, description = ?, startup_id = ?, startup_name = ?,
                    category = ?, points = ?, estimated_time = ?, status = ?,
                    period = ?, completion_criteria = ?, active = ?,
                    sequence_order = NULL, timer_minutes = ?,
                    requires_evidence = ?, evidence_type = ?
                WHERE id = ?
              `).run(
              u.title ?? current.title,
              u.description ?? current.description,
              u.startupId ?? current.startupId,
              u.startupName ?? current.startupName,
              u.category ?? current.category,
              Number(u.points ?? current.points),
              u.estimatedTime ?? current.estimatedTime,
              u.status ?? current.status,
              u.period ?? current.period,
              u.completionCriteria ?? current.completionCriteria,
              u.active ?? current.active ? 1 : 0,
              parsedTimerMinutes2,
              nextExtraRequiresEvidence,
              nextExtraEvidenceType,
              id
            );
            targetDb.exec("COMMIT;");
            return { ok: true, httpStatus: 200, data: listAllMissionsSync() };
          }
        }
        let newSequenceOrder = current.sequenceOrder ?? null;
        if (u.missionType === "extra") {
          newSequenceOrder = null;
        } else if (u.missionType === "official" || u.sequenceOrder !== void 0 && u.sequenceOrder !== null && u.sequenceOrder !== "") {
          const parsedSeq = Number(u.sequenceOrder);
          if (!Number.isInteger(parsedSeq) || parsedSeq < 1) {
            targetDb.exec("ROLLBACK;");
            return {
              ok: false,
              httpStatus: 400,
              error: "A ordem sequencial deve ser um n\xFAmero inteiro positivo para miss\xF5es do circuito oficial.",
              code: "INVALID_SEQUENCE_ORDER"
            };
          }
          const nextTrackKey = u.trackId !== void 0 ? String(u.trackId || "default") : String(current.trackId || "default");
          const duplicate = targetDb.prepare(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND id != ? LIMIT 1"
          ).get(nextTrackKey, parsedSeq, id);
          if (duplicate) {
            targetDb.exec("ROLLBACK;");
            return {
              ok: false,
              httpStatus: 409,
              error: `A posi\xE7\xE3o ${parsedSeq} j\xE1 est\xE1 ocupada pela miss\xE3o "${duplicate.title}". Escolha outra ordem sequencial.`,
              code: "SEQUENCE_ORDER_DUPLICATE"
            };
          }
          newSequenceOrder = parsedSeq;
        }
        const parsedTimerMinutes = u.timerMinutes !== void 0 ? u.timerMinutes !== null && u.timerMinutes !== "" ? Math.max(
          MISSION_TIMER_MIN_MINUTES,
          Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(u.timerMinutes)))
        ) : null : current.timerMinutes ?? null;
        const parsedRelativeWeight = u.relativeWeight !== void 0 && u.relativeWeight !== null && u.relativeWeight !== "" ? Math.max(1, Math.trunc(Number(u.relativeWeight))) : current.relativeWeight ?? 10;
        const parsedMaxVideoSeconds = u.maxVideoSeconds !== void 0 ? u.maxVideoSeconds !== null && u.maxVideoSeconds !== "" ? Math.max(1, Math.min(300, Math.trunc(Number(u.maxVideoSeconds)))) : null : current.maxVideoSeconds ?? null;
        const nextTrackId = u.trackId !== void 0 ? u.trackId ? String(u.trackId).trim() : null : current.trackId ?? null;
        const willBeActive = u.active ?? current.active ? 1 : 0;
        if (willBeActive === 0 && newSequenceOrder !== null) {
          newSequenceOrder = null;
        }
        const nextRequiresEvidence = u.requiresEvidence !== void 0 ? Boolean(u.requiresEvidence) ? 1 : 0 : current.requiresEvidence ? 1 : 0;
        const rawNextEvType = String(u.evidenceType ?? current.evidenceType ?? "").toLowerCase();
        const nextEvidenceType = nextRequiresEvidence ? VALID_MISSION_EVIDENCE_TYPES.includes(rawNextEvType) ? rawNextEvType : "photo" : null;
        const nextAvailableFrom = u.availableFrom !== void 0 ? u.availableFrom && String(u.availableFrom).trim() ? String(u.availableFrom).trim() : null : current.availableFrom ?? null;
        const nextTimerEnabled = u.timerEnabled !== void 0 ? u.timerEnabled === false ? 0 : 1 : current.timerEnabled === false ? 0 : 1;
        targetDb.prepare(`
            UPDATE missions
            SET title = ?, description = ?, startup_id = ?, startup_name = ?,
                category = ?, points = ?, estimated_time = ?, status = ?,
                period = ?, completion_criteria = ?, active = ?,
                sequence_order = ?, track_id = ?, relative_weight = ?, timer_minutes = ?,
                requires_evidence = ?, evidence_type = ?, max_video_seconds = ?, available_from = ?,
                timer_enabled = ?
            WHERE id = ?
          `).run(
          u.title ?? current.title,
          u.description ?? current.description,
          u.startupId ?? current.startupId,
          u.startupName ?? current.startupName,
          u.category ?? current.category,
          Number(u.points ?? current.points),
          u.estimatedTime ?? current.estimatedTime,
          u.status ?? current.status,
          u.period ?? current.period,
          u.completionCriteria ?? current.completionCriteria,
          willBeActive,
          newSequenceOrder,
          nextTrackId,
          parsedRelativeWeight,
          parsedTimerMinutes,
          nextRequiresEvidence,
          nextEvidenceType,
          parsedMaxVideoSeconds,
          nextAvailableFrom,
          nextTimerEnabled,
          id
        );
        const hasOfficial = targetDb.prepare(
          "SELECT COUNT(*) as count FROM missions WHERE active = 1 AND sequence_order IS NOT NULL"
        ).get();
        if (hasOfficial.count > 0) {
          compactCircuitSequencesInDb(targetDb);
          recalculateCircuitMissionPointsInDb(targetDb);
        }
        targetDb.exec("COMMIT;");
        return { ok: true, httpStatus: 200, data: listAllMissionsSync() };
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        throw err;
      }
    },
    async deleteMission(id) {
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        const row = targetDb.prepare("SELECT id, active, sequence_order FROM missions WHERE id = ?").get(id);
        if (!row) {
          targetDb.exec("ROLLBACK;");
          return { ok: false, httpStatus: 404, error: "Miss\xE3o n\xE3o encontrada" };
        }
        const isOfficial = row.sequence_order !== null && row.sequence_order !== void 0;
        const isStarted = hasOfficialCircuitStartedInDb(targetDb);
        if (isStarted && isOfficial) {
          targetDb.exec("ROLLBACK;");
          return {
            ok: false,
            httpStatus: 409,
            error: "O circuito oficial j\xE1 foi iniciado por participantes. A exclus\xE3o de miss\xF5es oficiais est\xE1 bloqueada.",
            code: "CIRCUIT_LOCKED"
          };
        }
        targetDb.prepare("DELETE FROM missions WHERE id = ?").run(id);
        if (isOfficial) {
          compactCircuitSequencesInDb(targetDb);
          const hasOfficial = targetDb.prepare(
            "SELECT COUNT(*) as count FROM missions WHERE active = 1 AND sequence_order IS NOT NULL"
          ).get();
          if (hasOfficial.count > 0) {
            recalculateCircuitMissionPointsInDb(targetDb);
          }
        }
        targetDb.exec("COMMIT;");
        return { ok: true, httpStatus: 200, data: listAllMissionsSync() };
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        throw err;
      }
    },
    async getAdminTimers() {
      return readAdminTimersSync();
    },
    async updateAdminTimers(body, nowMs = Date.now()) {
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        if (body.defaultTimerMinutes !== void 0) {
          const defMin = Math.trunc(Number(body.defaultTimerMinutes));
          if (isNaN(defMin) || defMin < MISSION_TIMER_MIN_MINUTES || defMin > MISSION_TIMER_MAX_MINUTES) {
            targetDb.exec("ROLLBACK;");
            return {
              ok: false,
              httpStatus: 400,
              error: `O tempo padr\xE3o deve ser um n\xFAmero inteiro entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos.`
            };
          }
          const settingsRowCurrent = targetDb.prepare(
            "SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1"
          ).get();
          const currentDef = Number(
            settingsRowCurrent?.default_mission_timer_minutes || MISSION_TIMER_DEFAULT_MINUTES
          );
          if (defMin !== currentDef && hasActiveInProgressTimerForDefaultMissionsInDb(targetDb, nowMs)) {
            targetDb.exec("ROLLBACK;");
            return {
              ok: false,
              httpStatus: 409,
              error: "H\xE1 participante(s) com cron\xF4metro em andamento em miss\xE3o oficial que utiliza o tempo padr\xE3o global. Aguarde a conclus\xE3o ou expira\xE7\xE3o antes de alterar o tempo padr\xE3o.",
              code: "MISSION_TIMER_IN_PROGRESS"
            };
          }
          targetDb.prepare("UPDATE event_settings SET default_mission_timer_minutes = ? WHERE id = 1").run(defMin);
        }
        if (body.missionTimers && typeof body.missionTimers === "object") {
          const updateMissionTimer = targetDb.prepare(
            "UPDATE missions SET timer_minutes = ? WHERE id = ?"
          );
          for (const [mId, val] of Object.entries(body.missionTimers)) {
            const mMission = targetDb.prepare("SELECT id, title, sequence_order, timer_minutes FROM missions WHERE id = ?").get(mId);
            if (!mMission) continue;
            const isOfficial = mMission.sequence_order !== null && mMission.sequence_order !== void 0;
            const currentVal = mMission.timer_minutes;
            const targetVal = val === null || val === void 0 || String(val) === "" ? null : Math.trunc(Number(val));
            if (isOfficial && targetVal !== currentVal && hasActiveInProgressTimerForMissionInDb(targetDb, mId, nowMs)) {
              targetDb.exec("ROLLBACK;");
              return {
                ok: false,
                httpStatus: 409,
                error: `H\xE1 participante(s) com o cron\xF4metro da miss\xE3o "${mMission.title}" em andamento neste momento. Aguarde a conclus\xE3o ou expira\xE7\xE3o antes de alterar este tempo.`,
                code: "MISSION_TIMER_IN_PROGRESS"
              };
            }
            if (targetVal === null) {
              updateMissionTimer.run(null, mId);
            } else {
              if (isNaN(targetVal) || targetVal < MISSION_TIMER_MIN_MINUTES || targetVal > MISSION_TIMER_MAX_MINUTES) {
                targetDb.exec("ROLLBACK;");
                return {
                  ok: false,
                  httpStatus: 400,
                  error: `O tempo individual da miss\xE3o ${mId} deve estar entre ${MISSION_TIMER_MIN_MINUTES} e ${MISSION_TIMER_MAX_MINUTES} minutos (ou nulo para herdar o padr\xE3o global).`
                };
              }
              updateMissionTimer.run(targetVal, mId);
            }
          }
        }
        targetDb.exec("COMMIT;");
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        throw err;
      }
      const payload = readAdminTimersSync();
      return {
        ok: true,
        httpStatus: 200,
        data: {
          success: true,
          message: "Configura\xE7\xF5es de cron\xF4metro atualizadas com sucesso!",
          ...payload
        }
      };
    },
    // ========================================================================
    // ETAPA 3.4B — Progresso e Cronômetros (SQLite)
    // ========================================================================
    async ensureParticipantFirstMissionUnlocked(participantId) {
      ensureFirstMissionUnlockedSync(targetDb, participantId);
    },
    async getMissionConfiguredDurationSeconds(missionId) {
      return getMissionConfiguredDurationSecondsSync(targetDb, missionId);
    },
    async getParticipantMissions(participantId, nowMs = Date.now()) {
      return getParticipantMissionsSync(targetDb, participantId, nowMs);
    },
    async startMissionForParticipant(participantId, missionId, nowMs = Date.now()) {
      return startMissionSync(targetDb, participantId, missionId, nowMs);
    },
    async getMissionTimer(participantId, missionId, nowMs = Date.now()) {
      return getMissionTimerSync(targetDb, participantId, missionId, nowMs);
    },
    async updateParticipantMissionStatus(participantId, missionId, status, nowMs = Date.now()) {
      const partRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(participantId);
      if (!partRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o de participante inv\xE1lida."
        };
      }
      if (String(partRow.status) === "Desclassificado") {
        return {
          ok: false,
          httpStatus: 403,
          code: "PARTICIPANT_DISQUALIFIED",
          error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
        };
      }
      ensureFirstMissionUnlockedSync(targetDb, participantId);
      if (status !== "Em andamento") {
        return {
          ok: false,
          httpStatus: 403,
          code: "DIRECT_UNLOCK_FORBIDDEN",
          error: "Opera\xE7\xE3o bloqueada: n\xE3o \xE9 permitido desbloquear ou concluir miss\xF5es diretamente. Siga a sequ\xEAncia obrigat\xF3ria."
        };
      }
      const startRes = startMissionSync(targetDb, participantId, missionId, nowMs);
      if (!startRes.ok) {
        return {
          ok: false,
          httpStatus: startRes.httpStatus,
          code: startRes.errorCode,
          error: startRes.error
        };
      }
      const missions = getParticipantMissionsSync(targetDb, participantId, nowMs);
      return {
        ok: true,
        httpStatus: 200,
        data: missions.find((m) => m.id === missionId) || null
      };
    },
    // ========================================================================
    // ETAPA 3.4C — Reserva, Crédito e Conclusão (SQLite)
    // ========================================================================
    async calculateParticipantReservedPoints(participantId) {
      return calculateReservedPointsSync(targetDb, participantId);
    },
    async creditPoints(input) {
      return creditPointsSync(targetDb, input);
    },
    async completeSequentialMission(input) {
      return completeSequentialMissionSync(targetDb, input);
    },
    async completeExtraMission(input) {
      return completeExtraMissionSync(targetDb, input);
    }
  };
}
function recalculateRankingsSync(targetDb) {
  const rows = targetDb.prepare(
    "SELECT id FROM participants WHERE UPPER(role) = 'PARTICIPANT' ORDER BY points DESC, completed_missions_count DESC, registered_at ASC"
  ).all();
  const updateRank = targetDb.prepare("UPDATE participants SET ranking_position = ? WHERE id = ?");
  rows.forEach((r, idx) => {
    updateRank.run(idx + 1, r.id);
  });
}
function getMissionConfiguredDurationSecondsSync(targetDb, missionId) {
  const missionRow = targetDb.prepare("SELECT timer_minutes, timer_enabled FROM missions WHERE id = ? LIMIT 1").get(missionId);
  if (missionRow && missionRow.timer_enabled !== void 0 && missionRow.timer_enabled !== null && Number(missionRow.timer_enabled) === 0) {
    return 0;
  }
  if (missionRow && missionRow.timer_minutes !== null && missionRow.timer_minutes !== void 0) {
    const min = Math.max(
      MISSION_TIMER_MIN_MINUTES,
      Math.min(MISSION_TIMER_MAX_MINUTES, Math.trunc(Number(missionRow.timer_minutes)))
    );
    return min * 60;
  }
  const settingsRow = targetDb.prepare("SELECT default_mission_timer_minutes FROM event_settings WHERE id = 1 LIMIT 1").get();
  const globalMin = settingsRow?.default_mission_timer_minutes ? Math.max(
    MISSION_TIMER_MIN_MINUTES,
    Math.min(
      MISSION_TIMER_MAX_MINUTES,
      Math.trunc(Number(settingsRow.default_mission_timer_minutes))
    )
  ) : MISSION_TIMER_DEFAULT_MINUTES;
  return globalMin * 60;
}
function ensureFirstMissionUnlockedSync(targetDb, participantId) {
  const savepointName = `sp_unlock_${Date.now()}_${Math.random().toString(36).replace(/[^a-zA-Z0-9_]/g, "")}`;
  targetDb.exec(`SAVEPOINT ${savepointName};`);
  try {
    const partRow = targetDb.prepare("SELECT id FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1").get(participantId);
    if (!partRow) {
      targetDb.exec(`RELEASE ${savepointName};`);
      return;
    }
    const seqMissions = targetDb.prepare(
      "SELECT id, sequence_order FROM missions WHERE sequence_order IS NOT NULL AND active = 1 ORDER BY COALESCE(track_id, 'default') ASC, sequence_order ASC"
    ).all();
    if (seqMissions.length === 0) {
      targetDb.exec(`RELEASE ${savepointName};`);
      return;
    }
    const nowMs = Date.now();
    for (const mRow of seqMissions) {
      const mId = String(mRow.id);
      const seqOrder = Number(mRow.sequence_order);
      if (seqOrder === 1) {
        targetDb.prepare(`
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
              speed_bonus_awarded, total_points_awarded
            ) VALUES (?, ?, ?, 1, 'Dispon\xEDvel', ?, 0, 0, 0, 0)
            ON CONFLICT(participant_id, mission_id) DO UPDATE SET
              status = CASE
                WHEN participant_missions.status IN ('Conclu\xEDda', 'Em andamento', 'Aguardando valida\xE7\xE3o')
                  THEN participant_missions.status
                ELSE 'Dispon\xEDvel'
              END,
              unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, excluded.unlocked_at_ms)
          `).run(`pm-${participantId}-${mId}`, participantId, mId, nowMs);
      } else {
        targetDb.prepare(`
            INSERT INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
              speed_bonus_awarded, total_points_awarded
            ) VALUES (?, ?, ?, ?, 'Bloqueada', NULL, 0, 0, 0, 0)
            ON CONFLICT(participant_id, mission_id) DO NOTHING
          `).run(`pm-${participantId}-${mId}`, participantId, mId, seqOrder);
      }
    }
    targetDb.exec(`RELEASE ${savepointName};`);
  } catch (err) {
    targetDb.exec(`ROLLBACK TO ${savepointName};`);
    throw err;
  }
}
function calculateReservedPointsSync(targetDb, participantId) {
  const partRow = targetDb.prepare("SELECT id, points FROM participants WHERE id = ? LIMIT 1").get(participantId);
  const currentPoints = partRow ? Number(partRow.points || 0) : 0;
  const seqMissions = targetDb.prepare(`
      SELECT id, title, sequence_order, unlock_points, completion_points, max_speed_bonus
      FROM missions
      WHERE sequence_order IS NOT NULL AND active = 1
      ORDER BY sequence_order ASC
    `).all();
  const pmRows = targetDb.prepare("SELECT * FROM participant_missions WHERE participant_id = ?").all(participantId);
  const pmByMissionId = /* @__PURE__ */ new Map();
  for (const pm of pmRows) {
    pmByMissionId.set(String(pm.mission_id), pm);
  }
  let totalReservedPoints = 0;
  const missionBreakdown = [];
  for (const m of seqMissions) {
    const pm = pmByMissionId.get(m.id);
    const seq = Number(m.sequence_order);
    const unlockTx = findActiveTransactionByEventKeys(
      participantId,
      [`UNLOCK:${participantId}:${m.id}`, `UNLOCK:${participantId}:${m.id}:POST_SIM_REV`],
      targetDb
    );
    const reversalTx = targetDb.prepare("SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1").get(`REVERSAL:${participantId}:${m.id}`);
    const validatedUnlockTx = findActiveTransactionByEventKeys(
      participantId,
      [
        `UNLOCK_VALIDATED:${participantId}:${m.id}`,
        `UNLOCK_VALIDATED:${participantId}:${m.id}:POST_SIM_REV`
      ],
      targetDb
    );
    const completeTx = findActiveTransactionByEventKeys(
      participantId,
      [`COMPLETE:${participantId}:${m.id}`, `COMPLETE:${participantId}:${m.id}:POST_SIM_REV`],
      targetDb
    );
    const hasEffectiveUnlockPoints = Boolean(unlockTx) && !Boolean(reversalTx) || Boolean(validatedUnlockTx) || pm !== void 0 && Number(pm.unlock_points_awarded || 0) > 0;
    const isCompleted = Boolean(completeTx) || pm !== void 0 && (String(pm.status) === "Conclu\xEDda" || Number(pm.completion_points_awarded || 0) > 0);
    const remainingUnlock = hasEffectiveUnlockPoints ? 0 : Number(m.unlock_points ?? 0);
    const remainingCompletion = isCompleted ? 0 : Number(m.completion_points ?? 0);
    const maxBonus = Number(m.max_speed_bonus ?? 0);
    const awardedBonus = pm ? Number(pm.speed_bonus_awarded || 0) : 0;
    const remainingSpeedBonus = isCompleted ? 0 : Math.max(0, maxBonus - awardedBonus);
    const totalMissionReserved = remainingUnlock + remainingCompletion + remainingSpeedBonus;
    totalReservedPoints += totalMissionReserved;
    let computedStatus = "Bloqueada";
    const isAvailableOrUnlocked = seq === 1 || pm !== void 0 && String(pm.status) !== "Bloqueada";
    if (isCompleted) {
      computedStatus = "Conclu\xEDda";
    } else if (isAvailableOrUnlocked) {
      computedStatus = pm ? String(pm.status) : "Dispon\xEDvel";
    }
    missionBreakdown.push({
      missionId: m.id,
      sequenceOrder: seq,
      title: m.title,
      status: computedStatus,
      remainingUnlock,
      remainingCompletion,
      remainingSpeedBonus,
      totalMissionReserved
    });
  }
  const freeMargin = Math.max(
    0,
    MAX_PARTICIPANT_POINTS_LIMIT - currentPoints - totalReservedPoints
  );
  return {
    participantId,
    currentPoints,
    maxPoints: MAX_PARTICIPANT_POINTS_LIMIT,
    totalReservedPoints,
    freeMargin,
    missionBreakdown
  };
}
function creditPointsSync(targetDb, params) {
  const row = targetDb.prepare("SELECT * FROM participants WHERE id = ?").get(params.participantId);
  if (!row) return null;
  const participant = mapParticipantRow(row);
  if (participant.status === "Desclassificado" && params.sourceType !== "Ajuste Administrativo") {
    return {
      participant,
      effectiveDelta: 0,
      alreadyProcessed: false,
      disqualified: true
    };
  }
  if (params.eventKey) {
    const existingTx = targetDb.prepare("SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1").get(params.eventKey);
    if (existingTx) {
      return {
        participant,
        effectiveDelta: 0,
        alreadyProcessed: true
      };
    }
  }
  const previousBalance = Math.max(0, Math.min(MAX_PARTICIPANT_POINTS_LIMIT, participant.points));
  let effectiveDelta = 0;
  if (params.pointsDelta >= 0) {
    const remainingCap = Math.max(0, MAX_PARTICIPANT_POINTS_LIMIT - previousBalance);
    effectiveDelta = Math.min(params.pointsDelta, remainingCap);
  } else {
    effectiveDelta = Math.max(params.pointsDelta, -previousBalance);
  }
  const newBalance = previousBalance + effectiveDelta;
  const newMissionCount = params.incrementMissionCount ? participant.completedMissionsCount + 1 : participant.completedMissionsCount;
  const visitedStartups = params.visitedStartupId && !participant.visitedStartupsIds.includes(params.visitedStartupId) ? [...participant.visitedStartupsIds, params.visitedStartupId] : participant.visitedStartupsIds;
  const nowMs = params.nowMs ?? Date.now();
  const nowStr = new Date(nowMs).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  targetDb.prepare(`
      UPDATE participants
      SET points = ?, completed_missions_count = ?, visited_startups_json = ?
      WHERE id = ?
    `).run(newBalance, newMissionCount, JSON.stringify(visitedStartups), participant.id);
  const txId = `tx-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
  targetDb.prepare(`
      INSERT INTO points_transactions (
        id, participant_id, participant_name, source_type, source_title,
        points_delta, previous_balance, new_balance, created_at, created_at_ms,
        event_key, mission_id, source_completion_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
    txId,
    participant.id,
    participant.name,
    params.sourceType,
    params.sourceTitle,
    effectiveDelta,
    previousBalance,
    newBalance,
    nowStr,
    nowMs,
    params.eventKey || null,
    params.missionId || null,
    params.sourceCompletionId || null
  );
  recalculateRankingsSync(targetDb);
  const updatedRow = targetDb.prepare("SELECT * FROM participants WHERE id = ?").get(participant.id);
  return {
    participant: mapParticipantRow(updatedRow),
    effectiveDelta,
    alreadyProcessed: false
  };
}
function isEventTimersEnabledSync(targetDb) {
  const settingsRow = targetDb.prepare("SELECT * FROM event_settings WHERE id = 1 LIMIT 1").get();
  return resolveEventTimersEnabled({ eventSettingsRow: settingsRow });
}
function getParticipantMissionsSync(targetDb, participantId, nowMs) {
  const partRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(participantId);
  if (!partRow) return [];
  const participant = mapParticipantRow(partRow);
  if (participant.role === "PARTICIPANT") {
    ensureFirstMissionUnlockedSync(targetDb, participant.id);
  }
  const baseMissionsRows = targetDb.prepare(
    "SELECT * FROM missions WHERE sequence_order IS NOT NULL AND active = 1 ORDER BY sequence_order ASC"
  ).all();
  const pmRows = targetDb.prepare("SELECT * FROM participant_missions WHERE participant_id = ? ORDER BY sequence_order ASC").all(participant.id);
  const pmByMissionId = /* @__PURE__ */ new Map();
  for (const r of pmRows) {
    pmByMissionId.set(String(r.mission_id), r);
  }
  const completedTrackSeqs = /* @__PURE__ */ new Set();
  for (const mRow of baseMissionsRows) {
    const mId = String(mRow.id);
    const trackKey = String(mRow.track_id || "default");
    const seq = Number(mRow.sequence_order);
    const pm = pmByMissionId.get(mId);
    const completeTx = findActiveTransactionByEventKeys(
      participant.id,
      [`COMPLETE:${participant.id}:${mId}`, `COMPLETE:${participant.id}:${mId}:POST_SIM_REV`],
      targetDb
    );
    if (pm && String(pm.status) === "Conclu\xEDda" || completeTx) {
      completedTrackSeqs.add(`${trackKey}:${seq}`);
    }
  }
  const officialMapped = baseMissionsRows.map((mRow) => {
    const m = mapMissionRow(mRow);
    const trackKey = String(mRow.track_id || "default");
    const seq = Number(mRow.sequence_order);
    const pm = pmByMissionId.get(m.id);
    const isCompleted = completedTrackSeqs.has(`${trackKey}:${seq}`);
    let computedStatus = "Dispon\xEDvel";
    if (isCompleted) {
      computedStatus = "Conclu\xEDda";
    } else if (seq > 1 && !completedTrackSeqs.has(`${trackKey}:${seq - 1}`)) {
      computedStatus = "Bloqueada";
    } else if (checkMissionBeforeAvailableFrom(mRow.available_from, nowMs).blocked) {
      computedStatus = "Bloqueada";
    } else {
      const pmStatus = pm ? String(pm.status) : "Dispon\xEDvel";
      if (pmStatus === "Aguardando valida\xE7\xE3o") {
        computedStatus = "Aguardando valida\xE7\xE3o";
      } else if (pmStatus === "Em andamento") {
        computedStatus = "Em andamento";
      } else {
        computedStatus = "Dispon\xEDvel";
      }
    }
    const isTimerEnabled = isEffectiveMissionTimerEnabled(
      m.timerEnabled,
      isEventTimersEnabledSync(targetDb)
    );
    const durationSeconds = !isTimerEnabled ? 0 : pm?.duration_seconds ? Number(pm.duration_seconds) : getMissionConfiguredDurationSecondsSync(targetDb, m.id);
    const startedAtMs = isTimerEnabled && pm?.started_at_ms ? Number(pm.started_at_ms) : null;
    const submittedAtMs = pm?.submitted_at_ms ? Number(pm.submitted_at_ms) : null;
    const targetEndAtMs = !isTimerEnabled ? null : pm?.target_end_at_ms ? Number(pm.target_end_at_ms) : startedAtMs ? startedAtMs + durationSeconds * 1e3 : null;
    const completedAtMs = pm?.completed_at_ms ? Number(pm.completed_at_ms) : null;
    const speedBonusAwarded = isTimerEnabled ? Number(pm?.speed_bonus_awarded || 0) : 0;
    const rawMaxBonus = Number(mRow.max_speed_bonus);
    const missionMaxBonus = isTimerEnabled && Number.isInteger(rawMaxBonus) && rawMaxBonus >= 0 ? rawMaxBonus : 0;
    let elapsedSeconds = 0;
    let remainingSeconds = durationSeconds;
    let isExpired = false;
    let potentialSpeedBonus = missionMaxBonus;
    if (!isTimerEnabled) {
      elapsedSeconds = 0;
      remainingSeconds = 0;
      isExpired = false;
      potentialSpeedBonus = 0;
    } else if (isCompleted) {
      if (startedAtMs && (submittedAtMs || completedAtMs)) {
        const refEndMs = submittedAtMs ?? completedAtMs;
        elapsedSeconds = Math.max(0, Math.round((refEndMs - startedAtMs) / 1e3));
        remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
      } else {
        elapsedSeconds = Number(pm?.elapsed_seconds || 0);
        remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
      }
      isExpired = remainingSeconds <= 0;
      potentialSpeedBonus = 0;
    } else if (computedStatus === "Aguardando valida\xE7\xE3o" && startedAtMs && submittedAtMs) {
      elapsedSeconds = Math.max(0, Math.round((submittedAtMs - startedAtMs) / 1e3));
      remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
      isExpired = remainingSeconds <= 0;
      potentialSpeedBonus = isExpired || durationSeconds <= 0 ? 0 : Math.max(
        0,
        Math.min(
          missionMaxBonus,
          Math.round(missionMaxBonus * (remainingSeconds / durationSeconds))
        )
      );
    } else if (startedAtMs && targetEndAtMs) {
      elapsedSeconds = Math.max(0, Math.round((nowMs - startedAtMs) / 1e3));
      remainingSeconds = Math.max(0, Math.ceil((targetEndAtMs - nowMs) / 1e3));
      isExpired = remainingSeconds <= 0;
      potentialSpeedBonus = isExpired || durationSeconds <= 0 ? 0 : Math.max(
        0,
        Math.min(
          missionMaxBonus,
          Math.round(missionMaxBonus * (remainingSeconds / durationSeconds))
        )
      );
    }
    return {
      ...m,
      status: computedStatus,
      durationSeconds,
      startedAtMs,
      submittedAtMs,
      targetEndAtMs,
      completedAtMs,
      elapsedSeconds,
      remainingSeconds,
      isExpired,
      potentialSpeedBonus,
      speedBonusAwarded,
      serverTimeMs: nowMs
    };
  });
  const extraEvidenceRows = targetDb.prepare(
    "SELECT * FROM missions WHERE sequence_order IS NULL AND active = 1 AND requires_evidence = 1 ORDER BY rowid ASC"
  ).all();
  const extraMapped = extraEvidenceRows.map((mRow) => {
    const m = mapMissionRow(mRow);
    const pm = pmByMissionId.get(m.id);
    const subRow = targetDb.prepare(
      "SELECT status FROM mission_completions WHERE participant_id = ? AND mission_id = ? ORDER BY rowid DESC LIMIT 1"
    ).get(participant.id, m.id);
    let computedStatus = "Dispon\xEDvel";
    if (pm && String(pm.status) === "Conclu\xEDda" || subRow?.status === "Aprovada") {
      computedStatus = "Conclu\xEDda";
    } else if (subRow?.status === "Pendente") {
      computedStatus = "Aguardando valida\xE7\xE3o";
    }
    return {
      ...m,
      status: computedStatus,
      serverTimeMs: nowMs
    };
  });
  return [...officialMapped, ...extraMapped];
}
function startMissionSync(targetDb, participantId, missionId, nowMs) {
  targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
  try {
    const partRow = targetDb.prepare("SELECT status FROM participants WHERE id = ? LIMIT 1").get(participantId);
    if (partRow && String(partRow.status) === "Desclassificado") {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 403,
        errorCode: "PARTICIPANT_DISQUALIFIED",
        error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
      };
    }
    ensureFirstMissionUnlockedSync(targetDb, participantId);
    const missionRow = targetDb.prepare("SELECT * FROM missions WHERE id = ? LIMIT 1").get(missionId);
    if (!missionRow || !missionRow.active || missionRow.sequence_order === null) {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 404,
        errorCode: "MISSION_NOT_FOUND",
        error: "Miss\xE3o n\xE3o encontrada ou inativa."
      };
    }
    const seqOrder = Number(missionRow.sequence_order);
    const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
    if (seqOrder > 1) {
      const prevMission = targetDb.prepare(
        "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
      ).get(missionTrackKey, seqOrder - 1);
      if (prevMission) {
        const prevCompleteTx = findActiveTransactionByEventKeys(
          participantId,
          [
            `COMPLETE:${participantId}:${prevMission.id}`,
            `COMPLETE:${participantId}:${prevMission.id}:POST_SIM_REV`
          ],
          targetDb
        );
        const prevPm = targetDb.prepare(
          "SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
        ).get(participantId, prevMission.id);
        const isPrevCompleted = Boolean(prevCompleteTx) || prevPm && String(prevPm.status) === "Conclu\xEDda";
        if (!isPrevCompleted) {
          targetDb.exec("ROLLBACK;");
          return {
            ok: false,
            httpStatus: 403,
            errorCode: "MISSION_LOCKED",
            error: `Miss\xE3o bloqueada: conclua e aguarde a aprova\xE7\xE3o da Miss\xE3o 0${seqOrder - 1} ("${prevMission.title}") para desbloquear esta miss\xE3o.`
          };
        }
      }
    }
    const availabilityCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
    if (availabilityCheck.blocked) {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 403,
        errorCode: "MISSION_NOT_AVAILABLE_YET",
        error: `Esta miss\xE3o estar\xE1 dispon\xEDvel somente a partir do hor\xE1rio autorizado (${availabilityCheck.availableFromIso}).`
      };
    }
    const eventTimersEnabled = isEventTimersEnabledSync(targetDb);
    const isTimerEnabled = isEffectiveMissionTimerEnabled(
      missionRow.timer_enabled,
      eventTimersEnabled
    );
    if (!isTimerEnabled) {
      const currentPm2 = targetDb.prepare(
        "SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
      ).get(participantId, missionId);
      if (currentPm2 && String(currentPm2.status) === "Conclu\xEDda") {
        targetDb.exec("ROLLBACK;");
        return {
          ok: false,
          httpStatus: 409,
          errorCode: "ALREADY_COMPLETED",
          error: "Esta miss\xE3o j\xE1 foi conclu\xEDda anteriormente."
        };
      }
      if (currentPm2 && String(currentPm2.status) === "Aguardando valida\xE7\xE3o") {
        targetDb.exec("ROLLBACK;");
        return {
          ok: false,
          httpStatus: 409,
          errorCode: "AWAITING_VALIDATION",
          error: "Sua evid\xEAncia j\xE1 foi enviada e est\xE1 aguardando an\xE1lise administrativa."
        };
      }
      if (!currentPm2) {
        targetDb.prepare(`
            INSERT OR IGNORE INTO participant_missions (
              id, participant_id, mission_id, sequence_order, status,
              started_at_ms, speed_bonus_awarded
            ) VALUES (?, ?, ?, ?, 'Em andamento', NULL, 0)
          `).run(`pm-${participantId}-${missionId}`, participantId, missionId, seqOrder);
      }
      targetDb.prepare(`
          UPDATE participant_missions
          SET status = 'Em andamento',
              started_at_ms = NULL
          WHERE participant_id = ?
            AND mission_id = ?
            AND status IN ('Dispon\xEDvel', 'Em andamento')
        `).run(participantId, missionId);
      targetDb.exec("COMMIT;");
      return {
        ok: true,
        httpStatus: 200,
        data: {
          success: true,
          missionId,
          status: "Em andamento",
          startedAtMs: null,
          durationSeconds: 0,
          targetEndAtMs: null,
          elapsedSeconds: 0,
          remainingSeconds: 0,
          isExpired: false,
          potentialSpeedBonus: 0,
          serverTimeMs: nowMs
        }
      };
    }
    const otherActivePm = targetDb.prepare(`
        SELECT pm.mission_id, pm.target_end_at_ms, m.title
        FROM participant_missions pm
        INNER JOIN missions m ON m.id = pm.mission_id
        WHERE pm.participant_id = ?
          AND pm.status = 'Em andamento'
          AND pm.started_at_ms IS NOT NULL
          AND pm.mission_id != ?
          AND m.active = 1
        LIMIT 1
      `).get(participantId, missionId);
    if (otherActivePm) {
      const otherTargetEnd = otherActivePm.target_end_at_ms ? Number(otherActivePm.target_end_at_ms) : null;
      const otherIsStillRunning = otherTargetEnd === null || nowMs < otherTargetEnd;
      if (otherIsStillRunning) {
        targetDb.exec("ROLLBACK;");
        return {
          ok: false,
          httpStatus: 409,
          errorCode: "ACTIVE_TIMER_CONFLICT",
          error: `Voc\xEA j\xE1 possui uma miss\xE3o em andamento ("${otherActivePm.title}"). Envie a evid\xEAncia dela antes de iniciar outra miss\xE3o.`
        };
      }
    }
    const currentPm = targetDb.prepare(
      "SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
    ).get(participantId, missionId);
    if (currentPm && String(currentPm.status) === "Conclu\xEDda") {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 409,
        errorCode: "ALREADY_COMPLETED",
        error: "Esta miss\xE3o j\xE1 foi conclu\xEDda anteriormente."
      };
    }
    if (currentPm && String(currentPm.status) === "Aguardando valida\xE7\xE3o") {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 409,
        errorCode: "AWAITING_VALIDATION",
        error: "Sua evid\xEAncia j\xE1 foi enviada e est\xE1 aguardando an\xE1lise administrativa."
      };
    }
    const durationSeconds = currentPm?.duration_seconds ? Number(currentPm.duration_seconds) : getMissionConfiguredDurationSecondsSync(targetDb, missionId);
    const targetEndAtMs = currentPm?.target_end_at_ms ? Number(currentPm.target_end_at_ms) : nowMs + durationSeconds * 1e3;
    targetDb.prepare(`
        UPDATE participant_missions
        SET status = 'Em andamento',
            started_at_ms = COALESCE(started_at_ms, ?),
            duration_seconds = COALESCE(duration_seconds, ?),
            target_end_at_ms = COALESCE(target_end_at_ms, ?)
        WHERE participant_id = ? AND mission_id = ?
      `).run(nowMs, durationSeconds, targetEndAtMs, participantId, missionId);
    const updatedPm = targetDb.prepare(
      "SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
    ).get(participantId, missionId);
    const effectiveStartedAtMs = Number(updatedPm.started_at_ms || nowMs);
    const effectiveDurationSeconds = Number(updatedPm.duration_seconds || durationSeconds);
    const effectiveTargetEndAtMs = Number(updatedPm.target_end_at_ms || targetEndAtMs);
    const elapsedSeconds = Math.max(0, Math.round((nowMs - effectiveStartedAtMs) / 1e3));
    const remainingSeconds = Math.max(0, Math.ceil((effectiveTargetEndAtMs - nowMs) / 1e3));
    const isExpired = remainingSeconds <= 0;
    const rawBonus = missionRow.max_speed_bonus;
    if (rawBonus === null || rawBonus === void 0 || !Number.isInteger(Number(rawBonus)) || Number(rawBonus) < 0) {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 500,
        errorCode: "INVALID_CIRCUIT_SCORING",
        error: `Erro cont\xE1bil: a miss\xE3o oficial "${missionRow.title}" n\xE3o possui max_speed_bonus din\xE2mico v\xE1lido no banco.`
      };
    }
    const missionMaxBonus = Number(rawBonus);
    const potentialSpeedBonus = isExpired || effectiveDurationSeconds <= 0 ? 0 : Math.max(
      0,
      Math.min(
        missionMaxBonus,
        Math.round(missionMaxBonus * (remainingSeconds / effectiveDurationSeconds))
      )
    );
    targetDb.exec("COMMIT;");
    return {
      ok: true,
      httpStatus: 200,
      data: {
        success: true,
        missionId,
        status: "Em andamento",
        startedAtMs: effectiveStartedAtMs,
        durationSeconds: effectiveDurationSeconds,
        targetEndAtMs: effectiveTargetEndAtMs,
        serverTimeMs: nowMs,
        elapsedSeconds,
        remainingSeconds,
        potentialSpeedBonus,
        isExpired,
        message: `Miss\xE3o "${missionRow.title}" iniciada! Tempo de execu\xE7\xE3o: ${Math.round(effectiveDurationSeconds / 60)} min.`
      }
    };
  } catch (err) {
    try {
      targetDb.exec("ROLLBACK;");
    } catch {
    }
    throw err;
  }
}
function getMissionTimerSync(targetDb, participantId, missionId, nowMs) {
  const pm = targetDb.prepare(
    "SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
  ).get(participantId, missionId);
  const missionRow = targetDb.prepare("SELECT * FROM missions WHERE id = ? LIMIT 1").get(missionId);
  if (!missionRow) {
    return { ok: false, httpStatus: 404, error: "Miss\xE3o n\xE3o encontrada" };
  }
  const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
  const rawMaxBonus = missionRow.max_speed_bonus;
  if (isOfficial && (rawMaxBonus === null || rawMaxBonus === void 0 || !Number.isInteger(Number(rawMaxBonus)) || Number(rawMaxBonus) < 0)) {
    return {
      ok: false,
      httpStatus: 500,
      code: "INVALID_CIRCUIT_SCORING",
      error: `Erro cont\xE1bil: a miss\xE3o oficial "${missionRow.title}" n\xE3o possui max_speed_bonus din\xE2mico v\xE1lido no banco.`
    };
  }
  const isTimerEnabled = isEffectiveMissionTimerEnabled(
    missionRow.timer_enabled,
    isEventTimersEnabledSync(targetDb)
  );
  const missionMaxBonus = !isTimerEnabled ? 0 : isOfficial ? Number(rawMaxBonus) : Number.isInteger(Number(rawMaxBonus)) && Number(rawMaxBonus) >= 0 ? Number(rawMaxBonus) : 0;
  const durationSeconds = !isTimerEnabled ? 0 : pm?.duration_seconds ? Number(pm.duration_seconds) : getMissionConfiguredDurationSecondsSync(targetDb, missionId);
  if (!isTimerEnabled || !pm || !pm.started_at_ms) {
    return {
      ok: true,
      httpStatus: 200,
      data: {
        missionId,
        status: pm ? String(pm.status) : "Dispon\xEDvel",
        startedAtMs: null,
        submittedAtMs: pm?.submitted_at_ms ? Number(pm.submitted_at_ms) : null,
        durationSeconds,
        targetEndAtMs: null,
        serverTimeMs: nowMs,
        elapsedSeconds: 0,
        remainingSeconds: durationSeconds,
        potentialSpeedBonus: missionMaxBonus,
        speedBonusAwarded: 0,
        isExpired: false
      }
    };
  }
  const startedAtMs = Number(pm.started_at_ms);
  const submittedAtMs = pm.submitted_at_ms ? Number(pm.submitted_at_ms) : null;
  const targetEndAtMs = pm.target_end_at_ms ? Number(pm.target_end_at_ms) : startedAtMs + durationSeconds * 1e3;
  const pmStatus = String(pm.status);
  const isCompleted = pmStatus === "Conclu\xEDda";
  const isAwaitingValidation = pmStatus === "Aguardando valida\xE7\xE3o";
  let elapsedSeconds = 0;
  let remainingSeconds = durationSeconds;
  if (isCompleted && (submittedAtMs || pm.completed_at_ms)) {
    const refEndMs = submittedAtMs ?? Number(pm.completed_at_ms);
    elapsedSeconds = Math.max(0, Math.round((refEndMs - startedAtMs) / 1e3));
    remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
  } else if (isAwaitingValidation && submittedAtMs) {
    elapsedSeconds = Math.max(0, Math.round((submittedAtMs - startedAtMs) / 1e3));
    remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
  } else {
    elapsedSeconds = Math.max(0, Math.round((nowMs - startedAtMs) / 1e3));
    remainingSeconds = Math.max(0, Math.ceil((targetEndAtMs - nowMs) / 1e3));
  }
  const isExpired = remainingSeconds <= 0;
  const potentialSpeedBonus = isCompleted || isExpired || durationSeconds <= 0 ? 0 : Math.max(
    0,
    Math.min(
      missionMaxBonus,
      Math.round(missionMaxBonus * (remainingSeconds / durationSeconds))
    )
  );
  return {
    ok: true,
    httpStatus: 200,
    data: {
      missionId,
      status: pmStatus,
      startedAtMs,
      submittedAtMs,
      durationSeconds,
      targetEndAtMs,
      serverTimeMs: nowMs,
      elapsedSeconds,
      remainingSeconds,
      potentialSpeedBonus,
      speedBonusAwarded: Number(pm.speed_bonus_awarded || 0),
      isExpired
    }
  };
}
function completeSequentialMissionSync(targetDb, params) {
  const nowMs = params.nowMs ?? Date.now();
  targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
  try {
    const partRow = targetDb.prepare("SELECT status FROM participants WHERE id = ? LIMIT 1").get(params.participantId);
    if (partRow && String(partRow.status) === "Desclassificado") {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 403,
        status: "PARTICIPANT_DISQUALIFIED",
        code: "PARTICIPANT_DISQUALIFIED",
        message: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
      };
    }
    ensureFirstMissionUnlockedSync(targetDb, params.participantId);
    const missionRow = targetDb.prepare("SELECT * FROM missions WHERE id = ? LIMIT 1").get(params.missionId);
    if (!missionRow) {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 404,
        status: "INVALID_MISSION",
        message: "Miss\xE3o n\xE3o encontrada no banco SQLite."
      };
    }
    const mission = mapMissionRow(missionRow);
    if (params.enforceNoEvidenceRequired) {
      const availCheck = checkMissionBeforeAvailableFrom(missionRow.available_from, nowMs);
      if (availCheck.blocked) {
        targetDb.exec("ROLLBACK;");
        return {
          ok: false,
          httpStatus: 403,
          status: "MISSION_NOT_AVAILABLE_YET",
          code: "MISSION_NOT_AVAILABLE_YET",
          availableFrom: availCheck.availableFromIso,
          message: `A miss\xE3o "${mission.title}" s\xF3 ser\xE1 liberada no hor\xE1rio autorizado do evento.`
        };
      }
      if (mission.requiresEvidence) {
        targetDb.exec("ROLLBACK;");
        return {
          ok: false,
          httpStatus: 400,
          status: "EVIDENCE_REQUIRED",
          message: `A miss\xE3o "${mission.title}" exige o envio e a aprova\xE7\xE3o administrativa de evid\xEAncia antes da conclus\xE3o.`
        };
      }
    }
    const seqOrder = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0 ? Number(missionRow.sequence_order) : null;
    if (!mission.active || seqOrder === null) {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 400,
        status: "INVALID_MISSION",
        message: `A miss\xE3o "${mission.title}" n\xE3o faz parte da trilha ativa no momento.`
      };
    }
    const baseCompleteEventKey = `COMPLETE:${params.participantId}:${mission.id}`;
    const completeEventKey = resolveNextIdempotentEventKey(
      params.participantId,
      baseCompleteEventKey,
      `${baseCompleteEventKey}:POST_SIM_REV`,
      targetDb
    );
    const existingCompleteTx = findActiveTransactionByEventKeys(
      params.participantId,
      [baseCompleteEventKey, `${baseCompleteEventKey}:POST_SIM_REV`],
      targetDb
    );
    const pmRow = targetDb.prepare(
      "SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
    ).get(params.participantId, mission.id);
    if (existingCompleteTx || pmRow && String(pmRow.status) === "Conclu\xEDda") {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 409,
        status: "ALREADY_USED",
        alreadyUsed: true,
        alreadyCompleted: true,
        message: `A miss\xE3o "${mission.title}" j\xE1 foi conclu\xEDda anteriormente e seus pontos j\xE1 foram creditados.`
      };
    }
    const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
    if (seqOrder > 1) {
      const prevMissionRow = targetDb.prepare(
        "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
      ).get(missionTrackKey, seqOrder - 1);
      if (prevMissionRow) {
        const prevCompleteTx = findActiveTransactionByEventKeys(
          params.participantId,
          [
            `COMPLETE:${params.participantId}:${prevMissionRow.id}`,
            `COMPLETE:${params.participantId}:${prevMissionRow.id}:POST_SIM_REV`
          ],
          targetDb
        );
        const prevPm = targetDb.prepare(
          "SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
        ).get(params.participantId, prevMissionRow.id);
        const isPrevCompleted = Boolean(prevCompleteTx) || prevPm && String(prevPm.status) === "Conclu\xEDda";
        if (!isPrevCompleted) {
          targetDb.exec("ROLLBACK;");
          return {
            ok: false,
            httpStatus: 403,
            status: "MISSION_LOCKED",
            message: `Bloqueio sequencial: conclua primeiro a Miss\xE3o 0${seqOrder - 1} ("${prevMissionRow.title}") antes de realizar a Miss\xE3o 0${seqOrder}.`
          };
        }
      }
    }
    if (params.qrCodeRow) {
      const existingScan = targetDb.prepare("SELECT id FROM qr_scans WHERE qr_code_id = ? AND participant_id = ? LIMIT 1").get(params.qrCodeRow.id, params.participantId);
      if (existingScan) {
        targetDb.exec("ROLLBACK;");
        return {
          ok: false,
          httpStatus: 409,
          status: "ALREADY_USED",
          alreadyUsed: true,
          alreadyCompleted: true,
          message: `C\xF3digo ${params.qrCodeRow.code} j\xE1 utilizado! Voc\xEA j\xE1 concluiu a miss\xE3o "${mission.title}".`
        };
      }
      targetDb.prepare("UPDATE qr_codes SET scans_count = scans_count + 1 WHERE id = ?").run(params.qrCodeRow.id);
      targetDb.prepare(
        "INSERT INTO qr_scans (id, qr_code_id, participant_id, scanned_at) VALUES (?, ?, ?, ?)"
      ).run(
        `scan-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        params.qrCodeRow.id,
        params.participantId,
        new Date(nowMs).toISOString()
      );
    }
    const completionSourceTitle = params.qrCodeRow ? `Conclus\xE3o (${params.qrCodeRow.code}): ${mission.title}` : `Conclus\xE3o: ${mission.title}`;
    const rawUnlock = missionRow.unlock_points;
    const rawCompletion = missionRow.completion_points;
    const rawBonus = missionRow.max_speed_bonus;
    if (rawUnlock === null || rawUnlock === void 0 || rawCompletion === null || rawCompletion === void 0 || rawBonus === null || rawBonus === void 0 || !Number.isInteger(Number(rawUnlock)) || Number(rawUnlock) < 0 || !Number.isInteger(Number(rawCompletion)) || Number(rawCompletion) <= 0 || !Number.isInteger(Number(rawBonus)) || Number(rawBonus) < 0) {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 500,
        status: "INVALID_CIRCUIT_SCORING",
        message: `Erro cont\xE1bil: a miss\xE3o oficial "${mission.title}" (ID: ${mission.id}) n\xE3o possui valores din\xE2micos v\xE1lidos de pontua\xE7\xE3o no banco.`
      };
    }
    const missionUnlockPoints = Number(rawUnlock);
    const missionCompletionPoints = Number(rawCompletion);
    const missionMaxSpeedBonus = Number(rawBonus);
    const missionTimerEnabled = isEffectiveMissionTimerEnabled(
      missionRow.timer_enabled,
      isEventTimersEnabledSync(targetDb)
    );
    const startedAtMs = missionTimerEnabled && pmRow?.started_at_ms ? Number(pmRow.started_at_ms) : null;
    const submittedAtMs = pmRow?.submitted_at_ms ? Number(pmRow.submitted_at_ms) : null;
    const durationSeconds = !missionTimerEnabled ? 0 : pmRow?.duration_seconds ? Number(pmRow.duration_seconds) : getMissionConfiguredDurationSecondsSync(targetDb, mission.id);
    let elapsedSeconds = 0;
    let speedBonus = 0;
    if (missionTimerEnabled && startedAtMs && missionMaxSpeedBonus > 0) {
      const effectiveEndMs = submittedAtMs ?? nowMs;
      elapsedSeconds = Math.max(0, Math.round((effectiveEndMs - startedAtMs) / 1e3));
      const remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
      if (remainingSeconds > 0 && durationSeconds > 0) {
        speedBonus = Math.round(missionMaxSpeedBonus * (remainingSeconds / durationSeconds));
        speedBonus = Math.max(0, Math.min(missionMaxSpeedBonus, speedBonus));
      }
    }
    let awardedUnlockPoints = 0;
    let newlyCreditedUnlockPoints = 0;
    {
      const legacyUnlockTx = findActiveTransactionByEventKeys(
        params.participantId,
        [
          `UNLOCK:${params.participantId}:${mission.id}`,
          `UNLOCK:${params.participantId}:${mission.id}:POST_SIM_REV`
        ],
        targetDb
      );
      const reversalTx = targetDb.prepare("SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1").get(`REVERSAL:${params.participantId}:${mission.id}`);
      const validatedUnlockTx = findActiveTransactionByEventKeys(
        params.participantId,
        [
          `UNLOCK_VALIDATED:${params.participantId}:${mission.id}`,
          `UNLOCK_VALIDATED:${params.participantId}:${mission.id}:POST_SIM_REV`
        ],
        targetDb
      );
      const hasEffectiveUnlock = Boolean(legacyUnlockTx) && !Boolean(reversalTx) || Boolean(validatedUnlockTx);
      if (!hasEffectiveUnlock) {
        const baseUnlockKey = Boolean(reversalTx) ? `UNLOCK_VALIDATED:${params.participantId}:${mission.id}` : `UNLOCK:${params.participantId}:${mission.id}`;
        const unlockEventKey = resolveNextIdempotentEventKey(
          params.participantId,
          baseUnlockKey,
          `${baseUnlockKey}:POST_SIM_REV`,
          targetDb
        );
        const unlockCredit = creditPointsSync(targetDb, {
          participantId: params.participantId,
          pointsDelta: missionUnlockPoints,
          sourceType: "Miss\xE3o",
          sourceTitle: `Desbloqueio: ${mission.title}`,
          incrementMissionCount: false,
          eventKey: unlockEventKey,
          missionId: mission.id,
          sourceCompletionId: params.sourceCompletionId,
          nowMs
        });
        newlyCreditedUnlockPoints = unlockCredit?.effectiveDelta ?? 0;
        awardedUnlockPoints = newlyCreditedUnlockPoints;
      } else {
        awardedUnlockPoints = validatedUnlockTx ? Number(validatedUnlockTx.points_delta) : Number(legacyUnlockTx?.points_delta || missionUnlockPoints);
      }
    }
    const completionCredit = creditPointsSync(targetDb, {
      participantId: params.participantId,
      pointsDelta: missionCompletionPoints,
      sourceType: params.sourceType,
      sourceTitle: completionSourceTitle,
      visitedStartupId: mission.startupId,
      incrementMissionCount: true,
      eventKey: completeEventKey,
      missionId: mission.id,
      sourceCompletionId: params.sourceCompletionId,
      nowMs
    });
    const awardedCompletionPoints = completionCredit?.effectiveDelta ?? 0;
    let awardedSpeedBonus = 0;
    if (speedBonus > 0) {
      const speedBonusEventKey = resolveNextIdempotentEventKey(
        params.participantId,
        `SPEED_BONUS:${params.participantId}:${mission.id}`,
        `SPEED_BONUS:${params.participantId}:${mission.id}:POST_SIM_REV`,
        targetDb
      );
      const bonusCredit = creditPointsSync(targetDb, {
        participantId: params.participantId,
        pointsDelta: speedBonus,
        sourceType: "Miss\xE3o",
        sourceTitle: `B\xF4nus de Velocidade (+${speedBonus} pts): ${mission.title}`,
        incrementMissionCount: false,
        eventKey: speedBonusEventKey,
        missionId: mission.id,
        sourceCompletionId: params.sourceCompletionId,
        nowMs
      });
      awardedSpeedBonus = bonusCredit?.effectiveDelta ?? 0;
    }
    targetDb.prepare(`
        UPDATE participant_missions
        SET status = 'Conclu\xEDda',
            completed_at_ms = ?,
            elapsed_seconds = ?,
            unlock_points_awarded = ?,
            completion_points_awarded = ?,
            speed_bonus_awarded = ?,
            total_points_awarded = ? + ? + ?
        WHERE participant_id = ? AND mission_id = ?
      `).run(
      nowMs,
      elapsedSeconds,
      awardedUnlockPoints,
      awardedCompletionPoints,
      awardedSpeedBonus,
      awardedUnlockPoints,
      awardedCompletionPoints,
      awardedSpeedBonus,
      params.participantId,
      mission.id
    );
    let nextMissionUnlockedTitle = null;
    const nextMissionRow = targetDb.prepare(
      "SELECT * FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
    ).get(missionTrackKey, seqOrder + 1);
    if (nextMissionRow) {
      const nextMissionId = String(nextMissionRow.id);
      const nextMissionTitle = String(nextMissionRow.title);
      const rawNextUnlock = nextMissionRow.unlock_points;
      if (rawNextUnlock === null || rawNextUnlock === void 0 || !Number.isInteger(Number(rawNextUnlock)) || Number(rawNextUnlock) < 0) {
        targetDb.exec("ROLLBACK;");
        return {
          ok: false,
          httpStatus: 500,
          status: "INVALID_CIRCUIT_SCORING",
          message: `Erro cont\xE1bil: a pr\xF3xima miss\xE3o oficial "${nextMissionTitle}" n\xE3o possui pontua\xE7\xE3o din\xE2mica de desbloqueio v\xE1lida.`
        };
      }
      nextMissionUnlockedTitle = nextMissionTitle;
      targetDb.prepare(`
          INSERT INTO participant_missions (
            id, participant_id, mission_id, sequence_order, status,
            unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
            speed_bonus_awarded, total_points_awarded
          ) VALUES (?, ?, ?, ?, 'Dispon\xEDvel', ?, 0, 0, 0, 0)
          ON CONFLICT(participant_id, mission_id) DO UPDATE SET
            status = CASE WHEN participant_missions.status = 'Conclu\xEDda' THEN 'Conclu\xEDda' ELSE 'Dispon\xEDvel' END,
            unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, excluded.unlocked_at_ms)
        `).run(`pm-${params.participantId}-${nextMissionId}`, params.participantId, nextMissionId, seqOrder + 1, nowMs);
    }
    targetDb.exec("COMMIT;");
    const updatedParticipant = targetDb.prepare("SELECT * FROM participants WHERE id = ?").get(params.participantId);
    const totalMissionPoints = newlyCreditedUnlockPoints + awardedCompletionPoints + awardedSpeedBonus;
    return {
      ok: true,
      httpStatus: 200,
      status: "VALIDATED",
      missionId: mission.id,
      missionTitle: mission.title,
      completionPointsAwarded: awardedCompletionPoints,
      speedBonusAwarded: awardedSpeedBonus,
      unlockPointsAwarded: 0,
      initialUnlockPointsAwarded: newlyCreditedUnlockPoints,
      missionPointsAwarded: totalMissionPoints,
      pointsAwarded: totalMissionPoints,
      nextMissionUnlocked: nextMissionUnlockedTitle,
      participant: mapParticipantRow(updatedParticipant),
      message: `Miss\xE3o "${mission.title}" conclu\xEDda (+${awardedCompletionPoints} pts)${newlyCreditedUnlockPoints > 0 ? ` +${newlyCreditedUnlockPoints} pts de desbloqueio` : ""}.`
    };
  } catch (err) {
    try {
      targetDb.exec("ROLLBACK;");
    } catch {
    }
    if (String(err?.message || "").includes("UNIQUE constraint failed")) {
      return {
        ok: false,
        httpStatus: 409,
        status: "ALREADY_USED",
        alreadyUsed: true,
        alreadyCompleted: true,
        message: "Esta opera\xE7\xE3o j\xE1 foi registrada anteriormente (prote\xE7\xE3o contra duplicidade)."
      };
    }
    throw err;
  }
}
function completeExtraMissionSync(targetDb, params) {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
  try {
    const missionRow = targetDb.prepare("SELECT * FROM missions WHERE id = ? LIMIT 1").get(params.missionId);
    if (!missionRow) {
      targetDb.exec("ROLLBACK;");
      return { ok: false, httpStatus: 404, error: "Miss\xE3o extra n\xE3o encontrada." };
    }
    const participantRow = targetDb.prepare(
      "SELECT id, name, status, points, completed_missions_count, visited_startups_json FROM participants WHERE id = ? LIMIT 1"
    ).get(params.participantId);
    if (!participantRow) {
      targetDb.exec("ROLLBACK;");
      return { ok: false, httpStatus: 404, error: "Participante n\xE3o encontrado para conclus\xE3o." };
    }
    if (String(participantRow.status) === "Desclassificado") {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 403,
        code: "PARTICIPANT_DISQUALIFIED",
        error: "Participante desclassificado n\xE3o pode acumular pontos competitivos."
      };
    }
    const baseEventKey = `COMPLETE:${params.participantId}:${params.missionId}`;
    const existingTx = findActiveTransactionByEventKeys(
      params.participantId,
      [baseEventKey, `${baseEventKey}:POST_SIM_REV`],
      targetDb
    );
    const prevPoints = Number(participantRow.points || 0);
    const requestedPts = Math.max(0, Math.trunc(Number(missionRow.points || 0)));
    const reservation = calculateReservedPointsSync(targetDb, params.participantId);
    const maxAllowedByReserve = Math.max(0, reservation.freeMargin);
    const pointsDelta = existingTx ? 0 : Math.max(
      0,
      Math.min(requestedPts, maxAllowedByReserve, MAX_PARTICIPANT_POINTS_LIMIT - prevPoints)
    );
    const newPoints = prevPoints + pointsDelta;
    const existingPm = targetDb.prepare(
      "SELECT id FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
    ).get(params.participantId, params.missionId);
    if (existingPm) {
      targetDb.prepare(
        `UPDATE participant_missions
           SET status = 'Conclu\xEDda', completed_at_ms = ?, completion_points_awarded = ?, total_points_awarded = ?
           WHERE id = ?`
      ).run(nowMs, pointsDelta, pointsDelta, existingPm.id);
    } else {
      targetDb.prepare(
        `INSERT INTO participant_missions (
             id, participant_id, mission_id, sequence_order, status, unlocked_at_ms, completed_at_ms,
             completion_points_awarded, total_points_awarded
           ) VALUES (?, ?, ?, 0, 'Conclu\xEDda', ?, ?, ?, ?)`
      ).run(
        `pm-${params.participantId}-${params.missionId}`,
        params.participantId,
        params.missionId,
        nowMs,
        nowMs,
        pointsDelta,
        pointsDelta
      );
    }
    if (pointsDelta > 0) {
      const eventKey = resolveNextIdempotentEventKey(
        params.participantId,
        baseEventKey,
        `${baseEventKey}:POST_SIM_REV`,
        targetDb
      );
      const visitedList = (() => {
        try {
          const parsed = JSON.parse(participantRow.visited_startups_json || "[]");
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      })();
      const startupId = String(missionRow.startup_id || "");
      if (startupId && !visitedList.includes(startupId)) {
        visitedList.push(startupId);
      }
      targetDb.prepare(
        `UPDATE participants
           SET points = ?, completed_missions_count = completed_missions_count + 1, visited_startups_json = ?
           WHERE id = ?`
      ).run(newPoints, JSON.stringify(visitedList), params.participantId);
      targetDb.prepare(
        `INSERT INTO points_transactions (
             id, participant_id, participant_name, source_type, source_title,
             points_delta, previous_balance, new_balance, created_at, created_at_ms,
             event_key, mission_id, source_completion_id
           ) VALUES (?, ?, ?, 'Miss\xE3o', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `tx-${nowMs}-${Math.floor(Math.random() * 1e4)}`,
        params.participantId,
        participantRow.name,
        `Miss\xE3o Extra: ${String(missionRow.title || "Miss\xE3o Extra")}`,
        pointsDelta,
        prevPoints,
        newPoints,
        nowIso,
        nowMs,
        eventKey,
        params.missionId,
        params.sourceCompletionId || null
      );
      recalculateRankingsSync(targetDb);
    }
    targetDb.exec("COMMIT;");
    return { ok: true, httpStatus: 200, pointsAwarded: pointsDelta };
  } catch (err) {
    try {
      targetDb.exec("ROLLBACK;");
    } catch {
    }
    throw err;
  }
}

// server/repositories/missionEngine/missionEngineRepository.ts
var cachedSqliteRepo3 = null;
var cachedPgRepo3 = null;
function getMissionEngineRepository(env = process.env) {
  const driver = resolveDbDriver(env);
  if (driver === "postgres") {
    if (!cachedPgRepo3) {
      cachedPgRepo3 = createPgMissionEngineRepository(getPgPool(env));
    }
    return cachedPgRepo3;
  }
  if (!cachedSqliteRepo3) {
    cachedSqliteRepo3 = createSqliteMissionEngineRepository();
  }
  return cachedSqliteRepo3;
}

// server/repositories/rankingHomologation/rankingHomologationRepository.pg.ts
import crypto3 from "node:crypto";

// server/domain/dailyRankingRules.ts
var DAILY_AWARD_DAYS2 = [
  {
    eventDate: "2026-11-24",
    dayLabel: "Dia 1 \u2014 24/11/2026",
    shortLabel: "Dia 1 \u2014 24/11 (Ter)",
    dayStartMs: Date.parse("2026-11-24T00:00:00.000-03:00"),
    scheduledCloseAtMs: Date.parse("2026-11-24T16:30:00.000-03:00"),
    scheduledCloseLabel: "24/11/2026 \xE0s 16h30 (Bras\xEDlia)"
  },
  {
    eventDate: "2026-11-25",
    dayLabel: "Dia 2 \u2014 25/11/2026",
    shortLabel: "Dia 2 \u2014 25/11 (Qua)",
    dayStartMs: Date.parse("2026-11-25T00:00:00.000-03:00"),
    scheduledCloseAtMs: Date.parse("2026-11-25T16:30:00.000-03:00"),
    scheduledCloseLabel: "25/11/2026 \xE0s 16h30 (Bras\xEDlia)"
  },
  {
    eventDate: "2026-11-26",
    dayLabel: "Dia 3 \u2014 26/11/2026",
    shortLabel: "Dia 3 \u2014 26/11 (Qui)",
    dayStartMs: Date.parse("2026-11-26T00:00:00.000-03:00"),
    scheduledCloseAtMs: Date.parse("2026-11-26T16:30:00.000-03:00"),
    scheduledCloseLabel: "26/11/2026 \xE0s 16h30 (Bras\xEDlia)"
  }
];
var ELIGIBLE_DAILY_RANKING_SOURCE_TYPES2 = /* @__PURE__ */ new Set([
  "Miss\xE3o",
  "QR Code"
]);
var BRASILIA_DATE_FORMATTER2 = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});
function formatMsToBrasiliaDate2(ms) {
  if (!Number.isFinite(ms)) return null;
  return BRASILIA_DATE_FORMATTER2.format(new Date(ms));
}
function parseStoredDateToBrasiliaIso2(raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text) return null;
  const brMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    return `${yyyy}-${mm}-${dd}`;
  }
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsedMs = Date.parse(text);
    return Number.isNaN(parsedMs) ? null : formatMsToBrasiliaDate2(parsedMs);
  }
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return `${yyyy}-${mm}-${dd}`;
  }
  return null;
}
function resolveTransactionTimestampMs2(createdAtMs, createdAtText) {
  if (createdAtMs !== null && createdAtMs !== void 0 && Number.isFinite(Number(createdAtMs))) {
    return Number(createdAtMs);
  }
  if (!createdAtText) return null;
  const text = String(createdAtText).trim();
  const brMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})[,\s]+(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (brMatch) {
    const [, dd, mm, yyyy, hh, min, sec = "00"] = brMatch;
    const parsed = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}.000-03:00`);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : parsed;
  }
  const isoNaive = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (isoNaive) {
    const [, yyyy, mm, dd, hh, min, sec = "00"] = isoNaive;
    const parsed = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}.000-03:00`);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}
function sortDailyRankingEntries(entries) {
  const sorted = [...entries].sort((a, b) => {
    if (b.dailyPoints !== a.dailyPoints) {
      return b.dailyPoints - a.dailyPoints;
    }
    const aMs = a.lastMissionCompletedAtMs ?? Number.MAX_SAFE_INTEGER;
    const bMs = b.lastMissionCompletedAtMs ?? Number.MAX_SAFE_INTEGER;
    if (aMs !== bMs) {
      return aMs - bMs;
    }
    return a.participantId.localeCompare(b.participantId);
  });
  return sorted.map((entry, idx) => ({
    ...entry,
    position: idx + 1
  }));
}

// server/repositories/rankingHomologation/rankingHomologationRepository.pg.ts
var TxAbortWithResult = class extends Error {
  result;
  constructor(result) {
    super("TX_ABORT_WITH_RESULT");
    this.result = result;
  }
};
function formatNowBr(nowMs) {
  return new Date(nowMs).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}
function mapPgParticipantRow4(row, dynamicRank) {
  return {
    id: String(row.id),
    name: String(row.name),
    nickname: String(row.nickname),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: normalizeUserRole(row.role),
    startupId: row.startup_id ? String(row.startup_id) : null,
    avatar: String(row.avatar),
    points: toSafeNumber(row.points, 0),
    rankingPosition: dynamicRank ?? toSafeNumber(row.ranking_position, 0),
    completedMissionsCount: toSafeNumber(row.completed_missions_count, 0),
    visitedStartupsIds: parseJsonField(row.visited_startups_json, []),
    registeredAt: String(row.registered_at),
    status: row.status,
    disqualifiedAt: row.disqualified_at ? String(row.disqualified_at) : null,
    disqualifiedBy: row.disqualified_by ? String(row.disqualified_by) : null,
    disqualificationReason: row.disqualification_reason ? String(row.disqualification_reason) : null,
    privacyPreferences: {
      showNicknameInPublicRanking: toBool(row.show_nickname_in_public_ranking, true),
      allowActivityNotifications: toBool(row.allow_activity_notifications, true),
      shareStartupInterests: toBool(row.share_startup_interests, false)
    },
    imagePublicityConsent: toBool(row.image_publicity_consent, false),
    imagePublicityConsentUpdatedAt: row.image_publicity_consent_updated_at ? String(row.image_publicity_consent_updated_at) : null,
    imagePublicityConsentVersion: row.image_publicity_consent_version ? String(row.image_publicity_consent_version) : null,
    privacyNoticeAccepted: toBool(row.privacy_notice_accepted, false),
    privacyNoticeAcceptedAt: row.privacy_notice_accepted_at ? String(row.privacy_notice_accepted_at) : null,
    privacyNoticeVersion: row.privacy_notice_version ? String(row.privacy_notice_version) : null
  };
}
function mapPgTransactionRow(row) {
  return {
    id: String(row.id),
    participantId: String(row.participant_id),
    participantName: String(row.participant_name),
    sourceType: row.source_type,
    sourceTitle: String(row.source_title),
    pointsDelta: toSafeNumber(row.points_delta, 0),
    previousBalance: toSafeNumber(row.previous_balance, 0),
    newBalance: toSafeNumber(row.new_balance, 0),
    createdAt: String(row.created_at)
  };
}
function mapPgHomologationRow(row) {
  const parsed = parseJsonField(row.evidence_summary_json, {});
  return {
    id: String(row.id),
    scope: String(row.scope),
    eventDate: row.event_date ? String(row.event_date) : null,
    participantId: String(row.participant_id),
    participantName: String(row.participant_name),
    points: toSafeNumber(row.points, 0),
    rankingPosition: toSafeNumber(row.ranking_position, 1),
    evidenceSummary: {
      total: toSafeNumber(parsed.total, 0),
      approved: toSafeNumber(parsed.approved, 0),
      pending: toSafeNumber(parsed.pending, 0),
      rejected: toSafeNumber(parsed.rejected, 0)
    },
    dataFingerprint: String(row.data_fingerprint),
    homologatedBy: String(row.homologated_by),
    homologatedAt: String(row.homologated_at),
    homologatedAtMs: toSafeNumber(row.homologated_at_ms, 0),
    status: String(row.status),
    invalidatedReason: row.invalidated_reason ? String(row.invalidated_reason) : null,
    invalidatedAt: row.invalidated_at ? String(row.invalidated_at) : null
  };
}
async function computeLiveDailyRankingPg(client, dayConfig, currentUserId) {
  const partRes = await client.query(
    `SELECT id, name, nickname, avatar, show_nickname_in_public_ranking, status
     FROM participants
     WHERE UPPER(role) = 'PARTICIPANT' AND status = 'Ativo'`
  );
  const extraRes = await client.query(
    "SELECT id FROM missions WHERE sequence_order IS NULL"
  );
  const txRes = await client.query(
    `SELECT pt.id, pt.participant_id, pt.source_type, pt.points_delta, pt.created_at, pt.created_at_ms, pt.event_key, pt.mission_id
     FROM points_transactions pt
     INNER JOIN participants p ON p.id = pt.participant_id
     WHERE UPPER(p.role) = 'PARTICIPANT' AND p.status = 'Ativo'`
  );
  const pmRes = await client.query(
    `SELECT pm.participant_id, pm.completed_at_ms
     FROM participant_missions pm
     INNER JOIN participants p ON p.id = pm.participant_id
     WHERE UPPER(p.role) = 'PARTICIPANT'
       AND p.status = 'Ativo'
       AND pm.status = 'Conclu\xEDda'
       AND pm.completed_at_ms IS NOT NULL
       AND pm.completed_at_ms >= $1
       AND pm.completed_at_ms < $2
       AND NOT EXISTS (
         SELECT 1
         FROM mission_completions mc
         WHERE mc.participant_id = pm.participant_id
           AND mc.mission_id = pm.mission_id
           AND mc.status = 'Rejeitada'
           AND mc.reversed_at IS NOT NULL
       )`,
    [dayConfig.dayStartMs, dayConfig.scheduledCloseAtMs]
  );
  const participantMap = new Map(partRes.rows.map((p) => [p.id, p]));
  const extraMissionIds = new Set(extraRes.rows.map((m) => m.id));
  const legacyReversalKeys = /* @__PURE__ */ new Set();
  const reversedTxIds = /* @__PURE__ */ new Set();
  for (const tx of txRes.rows) {
    if (!tx.event_key) continue;
    if (tx.event_key.startsWith("REVERSAL:")) {
      legacyReversalKeys.add(tx.event_key);
    } else if (tx.event_key.startsWith("REVERSAL_SIMULATION:") || tx.event_key.startsWith("REVERSAL_EVIDENCE:")) {
      const parts = tx.event_key.split(":");
      if (parts.length >= 3) {
        reversedTxIds.add(parts.slice(2).join(":"));
      }
    }
  }
  const dailyPointsByParticipant = /* @__PURE__ */ new Map();
  const lastCompletedMsByParticipant = /* @__PURE__ */ new Map();
  const completedCountByParticipant = /* @__PURE__ */ new Map();
  for (const tx of txRes.rows) {
    if (!ELIGIBLE_DAILY_RANKING_SOURCE_TYPES2.has(tx.source_type)) continue;
    const delta = toSafeNumber(tx.points_delta, 0);
    if (delta <= 0) continue;
    if (tx.event_key?.startsWith("REVERSAL")) continue;
    if (reversedTxIds.has(tx.id)) continue;
    if (tx.event_key && tx.event_key.startsWith("UNLOCK:")) {
      const suffix = tx.event_key.slice("UNLOCK:".length);
      if (legacyReversalKeys.has(`REVERSAL:${suffix}`)) continue;
    }
    const txMs = resolveTransactionTimestampMs2(tx.created_at_ms, tx.created_at);
    if (txMs === null) continue;
    if (txMs < dayConfig.dayStartMs || txMs >= dayConfig.scheduledCloseAtMs) continue;
    dailyPointsByParticipant.set(
      tx.participant_id,
      (dailyPointsByParticipant.get(tx.participant_id) || 0) + delta
    );
    if (tx.mission_id && extraMissionIds.has(tx.mission_id) && !tx.event_key?.startsWith("UNLOCK") && !tx.event_key?.startsWith("SPEED_BONUS")) {
      const prev = lastCompletedMsByParticipant.get(tx.participant_id);
      if (prev === void 0 || txMs > prev) {
        lastCompletedMsByParticipant.set(tx.participant_id, txMs);
      }
      completedCountByParticipant.set(
        tx.participant_id,
        (completedCountByParticipant.get(tx.participant_id) || 0) + 1
      );
    }
  }
  for (const pm of pmRes.rows) {
    const compMs = toSafeNumber(pm.completed_at_ms, 0);
    const prev = lastCompletedMsByParticipant.get(pm.participant_id);
    if (prev === void 0 || compMs > prev) {
      lastCompletedMsByParticipant.set(pm.participant_id, compMs);
    }
    completedCountByParticipant.set(
      pm.participant_id,
      (completedCountByParticipant.get(pm.participant_id) || 0) + 1
    );
  }
  const entries = [];
  for (const [participantId, dailyPoints] of dailyPointsByParticipant.entries()) {
    if (dailyPoints <= 0) continue;
    const p = participantMap.get(participantId);
    if (!p) continue;
    const displayName = toBool(p.show_nickname_in_public_ranking, true) ? p.nickname : p.name;
    entries.push({
      participantId: p.id,
      displayName,
      avatar: p.avatar,
      dailyPoints,
      completedMissionsInDay: completedCountByParticipant.get(p.id) || 0,
      lastMissionCompletedAtMs: lastCompletedMsByParticipant.get(p.id) ?? null,
      isCurrentUser: currentUserId ? p.id === currentUserId : false
    });
  }
  return sortDailyRankingEntries(entries);
}
async function computeHomologationSnapshotPg(client, scope, eventDate) {
  if (scope === "GERAL") {
    const rankRes = await client.query(
      `SELECT id, name, nickname, points, ranking_position, completed_missions_count
       FROM participants
       WHERE UPPER(role) = 'PARTICIPANT' AND status = 'Ativo'
       ORDER BY points DESC, completed_missions_count DESC, id ASC`
    );
    const ranking = rankRes.rows.map((row, idx) => ({
      participantId: row.id,
      participantName: row.name,
      points: toSafeNumber(row.points, 0),
      position: idx + 1
    }));
    const leader2 = ranking[0] || null;
    const leaderEvidences = leader2 ? (await client.query(
      `SELECT id, mission_id, status, points_awarded, reversed_points
             FROM mission_completions
             WHERE participant_id = $1
             ORDER BY id ASC`,
      [leader2.participantId]
    )).rows : [];
    const evidenceSummary2 = {
      total: leaderEvidences.length,
      approved: leaderEvidences.filter((e) => e.status === "Aprovada").length,
      pending: leaderEvidences.filter((e) => e.status === "Pendente").length,
      rejected: leaderEvidences.filter((e) => e.status === "Rejeitada").length
    };
    const canonicalPayload2 = {
      scope: "GERAL",
      eventDate: null,
      leader: leader2,
      topThree: ranking.slice(0, 3),
      leaderEvidences: leaderEvidences.map((e) => ({
        id: e.id,
        missionId: e.mission_id,
        status: e.status,
        pointsAwarded: toSafeNumber(e.points_awarded, 0),
        reversedPoints: toSafeNumber(e.reversed_points, 0)
      }))
    };
    const dataFingerprint2 = crypto3.createHash("sha256").update(JSON.stringify(canonicalPayload2)).digest("hex");
    return {
      scope: "GERAL",
      eventDate: null,
      leader: leader2,
      evidenceSummary: evidenceSummary2,
      dataFingerprint: dataFingerprint2
    };
  }
  const dayConfig = DAILY_AWARD_DAYS2.find((d) => d.eventDate === eventDate);
  if (!dayConfig) {
    return {
      scope: "DIARIO",
      eventDate,
      leader: null,
      evidenceSummary: { total: 0, approved: 0, pending: 0, rejected: 0 },
      dataFingerprint: crypto3.createHash("sha256").update(JSON.stringify({ scope: "DIARIO", eventDate, leader: null })).digest("hex")
    };
  }
  const liveDayRanking = await computeLiveDailyRankingPg(client, dayConfig);
  const topEntry = liveDayRanking[0] || null;
  let leader = null;
  if (topEntry) {
    const pRes = await client.query(
      "SELECT name FROM participants WHERE id = $1 LIMIT 1",
      [topEntry.participantId]
    );
    leader = {
      participantId: topEntry.participantId,
      participantName: pRes.rows[0]?.name || topEntry.displayName,
      points: topEntry.dailyPoints,
      position: topEntry.position,
      lastMissionCompletedAtMs: topEntry.lastMissionCompletedAtMs
    };
  }
  const dayMissionIds = leader ? (await client.query(
    `SELECT DISTINCT mission_id
           FROM points_transactions
           WHERE participant_id = $1
             AND mission_id IS NOT NULL
             AND created_at_ms IS NOT NULL
             AND created_at_ms >= $2
             AND created_at_ms < $3`,
    [leader.participantId, dayConfig.dayStartMs, dayConfig.scheduledCloseAtMs]
  )).rows.map((r) => r.mission_id) : [];
  const leaderDayEvidences = leader && dayMissionIds.length > 0 ? (await client.query(
    `SELECT id, mission_id, status, points_awarded, reversed_points
             FROM mission_completions
             WHERE participant_id = $1
               AND mission_id = ANY($2::text[])
             ORDER BY id ASC`,
    [leader.participantId, dayMissionIds]
  )).rows : [];
  const evidenceSummary = {
    total: leaderDayEvidences.length,
    approved: leaderDayEvidences.filter((e) => e.status === "Aprovada").length,
    pending: leaderDayEvidences.filter((e) => e.status === "Pendente").length,
    rejected: leaderDayEvidences.filter((e) => e.status === "Rejeitada").length
  };
  const canonicalPayload = {
    scope: "DIARIO",
    eventDate: dayConfig.eventDate,
    leader,
    topThree: liveDayRanking.slice(0, 3).map((e) => ({
      participantId: e.participantId,
      dailyPoints: e.dailyPoints,
      position: e.position,
      lastMissionCompletedAtMs: e.lastMissionCompletedAtMs
    })),
    leaderEvidences: leaderDayEvidences.map((e) => ({
      id: e.id,
      missionId: e.mission_id,
      status: e.status,
      pointsAwarded: toSafeNumber(e.points_awarded, 0),
      reversedPoints: toSafeNumber(e.reversed_points, 0)
    }))
  };
  const dataFingerprint = crypto3.createHash("sha256").update(JSON.stringify(canonicalPayload)).digest("hex");
  return {
    scope: "DIARIO",
    eventDate: dayConfig.eventDate,
    leader,
    evidenceSummary,
    dataFingerprint
  };
}
async function revalidateActiveHomologationsPg(client, triggerReason, nowMs = Date.now()) {
  const activeRes = await client.query(
    `SELECT * FROM winner_homologations
     WHERE status = 'Homologado'
     ORDER BY scope ASC, COALESCE(event_date, 'ALL') ASC, id ASC`
  );
  if (activeRes.rows.length === 0) return 0;
  let invalidatedCount = 0;
  const nowIso = new Date(nowMs).toISOString();
  for (const row of activeRes.rows) {
    const scope = String(row.scope);
    const eventDate = row.event_date ? String(row.event_date) : null;
    const lockKey = `HOMOLOGATION:${scope}:${eventDate || "ALL"}`;
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [lockKey]);
    const savedFingerprint = String(row.data_fingerprint || "");
    const currentSnapshot = await computeHomologationSnapshotPg(client, scope, eventDate);
    if (currentSnapshot.dataFingerprint !== savedFingerprint) {
      const upd = await client.query(
        `UPDATE winner_homologations
         SET status = 'Invalidado',
             invalidated_reason = $1,
             invalidated_at = $2
         WHERE id = $3 AND status = 'Homologado'`,
        [triggerReason, nowIso, String(row.id)]
      );
      if ((upd.rowCount || 0) > 0) {
        invalidatedCount += 1;
      }
    }
  }
  return invalidatedCount;
}
function createPgRankingHomologationRepository(pool, options = {}) {
  const schemaName = options.schemaName;
  if (schemaName && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error(`Nome de schema PostgreSQL inv\xE1lido: "${schemaName}"`);
  }
  const missionEngineRepo = createPgMissionEngineRepository(pool, { schemaName });
  async function runTx(fn) {
    return withPgTransaction(pool, async (client) => {
      if (schemaName) {
        await client.query(`SET LOCAL search_path TO "${schemaName}"`);
      }
      return fn(client);
    });
  }
  async function runRead(fn) {
    if (!schemaName) {
      return fn(pool);
    }
    return runTx(fn);
  }
  async function getPublicRankingPg(client, currentUserId) {
    const res = await client.query(
      `SELECT
         id,
         name,
         nickname,
         avatar,
         points,
         completed_missions_count,
         show_nickname_in_public_ranking,
         ROW_NUMBER() OVER (
           ORDER BY points DESC, completed_missions_count DESC, registered_at ASC
         ) AS position
       FROM participants
       WHERE status = 'Ativo' AND UPPER(role) = 'PARTICIPANT'
       ORDER BY position ASC`
    );
    return res.rows.map((row) => {
      const id = String(row.id);
      const showNick = toBool(row.show_nickname_in_public_ranking, true);
      return {
        position: toSafeNumber(row.position, 1),
        participantId: id,
        displayName: showNick ? String(row.nickname) : String(row.name),
        avatar: String(row.avatar),
        points: toSafeNumber(row.points, 0),
        completedMissionsCount: toSafeNumber(row.completed_missions_count, 0),
        isCurrentUser: Boolean(currentUserId && id === currentUserId)
      };
    });
  }
  async function listTransactionsPg(client) {
    const res = await client.query(
      "SELECT * FROM points_transactions ORDER BY created_at_ms DESC NULLS LAST, id DESC"
    );
    return res.rows.map(mapPgTransactionRow);
  }
  async function ensureDailyClosureSeedRowsPg(client) {
    for (const day of DAILY_AWARD_DAYS2) {
      await client.query(
        `INSERT INTO daily_ranking_closures (
           event_date, event_id, day_label, status, scheduled_close_at_ms, snapshot_json
         ) VALUES ($1, 'default', $2, 'Aberto', $3, '[]'::jsonb)
         ON CONFLICT DO NOTHING`,
        [day.eventDate, day.dayLabel, day.scheduledCloseAtMs]
      );
    }
  }
  async function calculateReservedPointsInClient(client, participantId, currentPoints) {
    const missionsRes = await client.query(
      `SELECT id, sequence_order, title, unlock_points, completion_points, max_speed_bonus
       FROM missions
       WHERE active = TRUE AND sequence_order IS NOT NULL
       ORDER BY sequence_order ASC`
    );
    const pmRes = await client.query(
      `SELECT mission_id, status, unlock_points_awarded, completion_points_awarded, speed_bonus_awarded
       FROM participant_missions
       WHERE participant_id = $1`,
      [participantId]
    );
    const pmByMission = new Map(pmRes.rows.map((r) => [r.mission_id, r]));
    const txRes = await client.query(
      `SELECT event_key
       FROM points_transactions
       WHERE participant_id = $1 AND event_key IS NOT NULL`,
      [participantId]
    );
    const txEventKeys = new Set(txRes.rows.map((r) => String(r.event_key || "")));
    let totalReservedPoints = 0;
    const missionBreakdown = [];
    for (const m of missionsRes.rows) {
      const pm = pmByMission.get(m.id);
      const status = pm ? String(pm.status) : "Bloqueada";
      const maxUnlock = toSafeNumber(m.unlock_points, 0);
      const maxCompletion = toSafeNumber(m.completion_points, 0);
      const maxSpeed = toSafeNumber(m.max_speed_bonus, 0);
      const isCompleted = status === "Conclu\xEDda" || txEventKeys.has(`COMPLETE:${participantId}:${m.id}`);
      const remainingUnlock = isCompleted ? 0 : Math.max(0, maxUnlock - toSafeNumber(pm?.unlock_points_awarded, 0));
      const remainingCompletion = isCompleted ? 0 : Math.max(0, maxCompletion - toSafeNumber(pm?.completion_points_awarded, 0));
      const remainingSpeedBonus = isCompleted ? 0 : Math.max(0, maxSpeed - toSafeNumber(pm?.speed_bonus_awarded, 0));
      const totalMissionReserved = remainingUnlock + remainingCompletion + remainingSpeedBonus;
      totalReservedPoints += totalMissionReserved;
      missionBreakdown.push({
        missionId: m.id,
        sequenceOrder: toSafeNumber(m.sequence_order, 0),
        title: m.title,
        status,
        remainingUnlock,
        remainingCompletion,
        remainingSpeedBonus,
        totalMissionReserved
      });
    }
    const freeMargin = Math.max(0, TOTAL_CIRCUIT_POINTS - currentPoints - totalReservedPoints);
    return {
      participantId,
      currentPoints,
      maxPoints: TOTAL_CIRCUIT_POINTS,
      totalReservedPoints,
      freeMargin,
      missionBreakdown
    };
  }
  async function ensureDailyRankingsClosedUpToImpl(nowMs = Date.now()) {
    const closedDates = [];
    const daysDue = DAILY_AWARD_DAYS2.filter((day) => nowMs >= day.scheduledCloseAtMs);
    if (daysDue.length === 0) {
      return { closedDates };
    }
    const statusMap = await runRead(async (client) => {
      const res = await client.query(
        "SELECT event_date, status FROM daily_ranking_closures"
      );
      return new Map(res.rows.map((r) => [r.event_date, r.status]));
    });
    for (const day of daysDue) {
      if (statusMap.get(day.eventDate) === "Encerrado") {
        continue;
      }
      const closed = await runTx(async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('DAILY_CLOSE:' || $1))", [
          day.eventDate
        ]);
        await ensureDailyClosureSeedRowsPg(client);
        const existingRes = await client.query(
          "SELECT status FROM daily_ranking_closures WHERE event_date = $1 FOR UPDATE",
          [day.eventDate]
        );
        if (existingRes.rows[0]?.status === "Encerrado") {
          return false;
        }
        const finalRanking = (await computeLiveDailyRankingPg(client, day)).map((entry) => ({
          position: entry.position,
          participantId: entry.participantId,
          displayName: entry.displayName,
          avatar: entry.avatar,
          dailyPoints: entry.dailyPoints,
          completedMissionsInDay: entry.completedMissionsInDay,
          lastMissionCompletedAtMs: entry.lastMissionCompletedAtMs
        }));
        const winner = finalRanking[0] || null;
        const upd = await client.query(
          `UPDATE daily_ranking_closures
           SET status = 'Encerrado',
               closed_at_ms = $1,
               winner_participant_id = $2,
               winner_display_name = $3,
               winner_avatar = $4,
               winner_daily_points = $5,
               winner_last_mission_completed_at_ms = $6,
               snapshot_json = $7::jsonb
           WHERE event_date = $8 AND status != 'Encerrado'`,
          [
            nowMs,
            winner ? winner.participantId : null,
            winner ? winner.displayName : null,
            winner ? winner.avatar : null,
            winner ? winner.dailyPoints : 0,
            winner ? winner.lastMissionCompletedAtMs : null,
            JSON.stringify(finalRanking),
            day.eventDate
          ]
        );
        return (upd.rowCount || 0) > 0;
      });
      if (closed) {
        closedDates.push(day.eventDate);
      }
    }
    return { closedDates };
  }
  async function getDailyRankingsImpl(options2) {
    const nowMs = options2?.nowMs ?? Date.now();
    const currentUserId = options2?.currentUserId;
    await ensureDailyRankingsClosedUpToImpl(nowMs);
    return runRead(async (client) => {
      const closureRes = await client.query("SELECT * FROM daily_ranking_closures ORDER BY event_date ASC");
      const closureByDate = new Map(closureRes.rows.map((r) => [r.event_date, r]));
      const summaries = [];
      for (const day of DAILY_AWARD_DAYS2) {
        const row = closureByDate.get(day.eventDate);
        const isClosed = row?.status === "Encerrado";
        if (isClosed && row) {
          const parsedSnapshot = parseJsonField(row.snapshot_json, []).map(
            (entry) => ({
              ...entry,
              isCurrentUser: currentUserId ? entry.participantId === currentUserId : false
            })
          );
          summaries.push({
            eventDate: day.eventDate,
            dayLabel: day.dayLabel,
            status: "Encerrado",
            scheduledCloseAtMs: day.scheduledCloseAtMs,
            scheduledCloseLabel: day.scheduledCloseLabel,
            closedAtMs: row.closed_at_ms !== null && row.closed_at_ms !== void 0 ? toSafeNumber(row.closed_at_ms, 0) : null,
            winner: row.winner_participant_id ? {
              participantId: row.winner_participant_id,
              displayName: row.winner_display_name || "Participante",
              avatar: row.winner_avatar || "PS",
              dailyPoints: toSafeNumber(row.winner_daily_points, 0),
              lastMissionCompletedAtMs: row.winner_last_mission_completed_at_ms !== null && row.winner_last_mission_completed_at_ms !== void 0 ? toSafeNumber(row.winner_last_mission_completed_at_ms, 0) : null
            } : null,
            ranking: parsedSnapshot
          });
          continue;
        }
        const liveRanking = await computeLiveDailyRankingPg(client, day, currentUserId);
        summaries.push({
          eventDate: day.eventDate,
          dayLabel: day.dayLabel,
          status: "Aberto",
          scheduledCloseAtMs: day.scheduledCloseAtMs,
          scheduledCloseLabel: day.scheduledCloseLabel,
          closedAtMs: null,
          winner: null,
          ranking: liveRanking
        });
      }
      return summaries;
    });
  }
  return {
    driver: "postgres",
    async getPublicRanking(currentUserId) {
      return runRead((client) => getPublicRankingPg(client, currentUserId));
    },
    async listTransactions() {
      return runRead((client) => listTransactionsPg(client));
    },
    async getParticipantReservation(participantId) {
      const exists = await runRead(async (client) => {
        const res = await client.query(
          "SELECT id FROM participants WHERE id = $1 LIMIT 1",
          [participantId]
        );
        return Boolean(res.rows[0]);
      });
      if (!exists) {
        return { ok: false, httpStatus: 404, error: "Participante n\xE3o encontrado." };
      }
      await missionEngineRepo.ensureParticipantFirstMissionUnlocked(participantId);
      const reservation = await missionEngineRepo.calculateParticipantReservedPoints(participantId);
      return { ok: true, httpStatus: 200, data: reservation };
    },
    async adjustParticipantPoints(input) {
      const numericDelta = Math.trunc(Number(input.pointsDelta) || 0);
      if (numericDelta === 0) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Informe um delta de pontua\xE7\xE3o diferente de zero."
        };
      }
      const nowMs = input.nowMs ?? Date.now();
      const nowStr = formatNowBr(nowMs);
      if (numericDelta > 0) {
        await missionEngineRepo.ensureParticipantFirstMissionUnlocked(input.participantId);
      }
      try {
        const data = await runTx(async (client) => {
          const partRes = await client.query(
            "SELECT * FROM participants WHERE id = $1 FOR UPDATE",
            [input.participantId]
          );
          const targetRow = partRes.rows[0];
          if (!targetRow) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 404,
              error: "Participante n\xE3o encontrado."
            });
          }
          const currentPoints = toSafeNumber(targetRow.points, 0);
          if (numericDelta > 0) {
            const reservation2 = await calculateReservedPointsInClient(
              client,
              input.participantId,
              currentPoints
            );
            if (currentPoints >= TOTAL_CIRCUIT_POINTS) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: 400,
                code: "MAX_POINTS_LIMIT_REACHED",
                error: `Limite global atingido: o participante j\xE1 possui ${TOTAL_CIRCUIT_POINTS} pontos (pontua\xE7\xE3o m\xE1xima permitida).`,
                extra: {
                  currentPoints,
                  maxPoints: TOTAL_CIRCUIT_POINTS,
                  reservation: reservation2
                }
              });
            }
            if (numericDelta > reservation2.freeMargin) {
              throw new TxAbortWithResult({
                ok: false,
                httpStatus: 400,
                code: "POINTS_RESERVED_FOR_MISSIONS",
                error: `Ajuste administrativo positivo bloqueado: existem ${reservation2.totalReservedPoints} pontos reservados para as miss\xF5es e b\xF4nus de velocidade planejados. Saldo livre dispon\xEDvel para ajustes: ${reservation2.freeMargin} ponto(s) (m\xE1ximo permitido: +${reservation2.freeMargin}).`,
                extra: {
                  currentPoints,
                  totalReservedPoints: reservation2.totalReservedPoints,
                  freeMargin: reservation2.freeMargin,
                  requestedDelta: numericDelta,
                  maxPoints: TOTAL_CIRCUIT_POINTS,
                  reservation: reservation2
                }
              });
            }
          }
          if (numericDelta < 0 && currentPoints <= 0) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 400,
              code: "MIN_POINTS_LIMIT_REACHED",
              error: "O participante j\xE1 possui 0 pontos. Ajustes negativos n\xE3o podem reduzir o saldo abaixo de zero."
            });
          }
          const clampedNewPoints = Math.min(
            TOTAL_CIRCUIT_POINTS,
            Math.max(0, currentPoints + numericDelta)
          );
          const effectiveDelta = clampedNewPoints - currentPoints;
          await client.query("UPDATE participants SET points = $1 WHERE id = $2", [
            clampedNewPoints,
            input.participantId
          ]);
          const txId = `tx-adj-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
          await client.query(
            `INSERT INTO points_transactions (
               id, event_id, participant_id, participant_name, source_type, source_title,
               points_delta, previous_balance, new_balance, created_at, created_at_ms
             ) VALUES ($1, 'default', $2, $3, 'Ajuste Administrativo', $4, $5, $6, $7, $8, $9)`,
            [
              txId,
              input.participantId,
              String(targetRow.name),
              input.reason || "Ajuste manual de auditoria",
              effectiveDelta,
              currentPoints,
              clampedNewPoints,
              nowStr,
              nowMs
            ]
          );
          await revalidateActiveHomologationsPg(
            client,
            "Ajuste administrativo manual de pontua\xE7\xE3o",
            nowMs
          );
          const publicRanking = await getPublicRankingPg(client);
          const transactions = await listTransactionsPg(client);
          const reservation = await calculateReservedPointsInClient(
            client,
            input.participantId,
            clampedNewPoints
          );
          return { publicRanking, transactions, reservation };
        });
        return { ok: true, httpStatus: 200, data };
      } catch (err) {
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        throw err;
      }
    },
    ensureDailyRankingsClosedUpTo: ensureDailyRankingsClosedUpToImpl,
    getDailyRankings: getDailyRankingsImpl,
    async disqualifyParticipant(input) {
      const normalizedReason = typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";
      if (normalizedReason.length < 5) {
        return {
          ok: false,
          httpStatus: 400,
          code: "DISQUALIFICATION_REASON_REQUIRED",
          error: "Informe uma justificativa administrativa obrigat\xF3ria (m\xEDnimo de 5 caracteres) para desclassifica\xE7\xE3o."
        };
      }
      if (input.confirmed !== true) {
        return {
          ok: false,
          httpStatus: 400,
          code: "DISQUALIFICATION_CONFIRMATION_REQUIRED",
          error: "A desclassifica\xE7\xE3o exige confirma\xE7\xE3o administrativa expl\xEDcita."
        };
      }
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      try {
        const resultData = await runTx(async (client) => {
          const partRes = await client.query(
            "SELECT * FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' FOR UPDATE",
            [input.participantId]
          );
          const targetRow = partRes.rows[0];
          if (!targetRow) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 404,
              error: "Participante n\xE3o encontrado."
            });
          }
          if (String(targetRow.status) === "Desclassificado") {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 409,
              code: "ALREADY_DISQUALIFIED",
              error: "Este participante j\xE1 est\xE1 desclassificado."
            });
          }
          const updRes = await client.query(
            `UPDATE participants
             SET status = 'Desclassificado',
                 disqualified_at = $1,
                 disqualified_by = $2,
                 disqualification_reason = $3
             WHERE id = $4 AND UPPER(role) = 'PARTICIPANT'
             RETURNING *`,
            [nowIso, input.adminActor, normalizedReason, input.participantId]
          );
          await revalidateActiveHomologationsPg(
            client,
            `Desclassifica\xE7\xE3o administrativa de ${String(targetRow.name)}`,
            nowMs
          );
          const publicRanking = await getPublicRankingPg(client);
          return {
            participant: mapPgParticipantRow4(updRes.rows[0]),
            publicRanking
          };
        });
        const dailyRankings = await getDailyRankingsImpl({ nowMs });
        return {
          ok: true,
          httpStatus: 200,
          data: {
            ok: true,
            participant: resultData.participant,
            publicRanking: resultData.publicRanking,
            dailyRankings
          }
        };
      } catch (err) {
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        throw err;
      }
    },
    async listHomologationsWithSnapshots() {
      return runRead(async (client) => {
        const res = await client.query(
          "SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC"
        );
        const homologations = res.rows.map(mapPgHomologationRow);
        const generalSnapshot = await computeHomologationSnapshotPg(client, "GERAL", null);
        const dailySnapshots = [];
        for (const day of DAILY_AWARD_DAYS2) {
          const snap = await computeHomologationSnapshotPg(client, "DIARIO", day.eventDate);
          dailySnapshots.push({
            ...snap,
            eventDate: day.eventDate,
            dayLabel: day.dayLabel
          });
        }
        return {
          homologations,
          snapshots: {
            general: generalSnapshot,
            daily: dailySnapshots
          }
        };
      });
    },
    async createHomologation(input) {
      if (input.scope !== "GERAL" && input.scope !== "DIARIO") {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_HOMOLOGATION_SCOPE",
          error: 'Escopo inv\xE1lido. Utilize "GERAL" ou "DIARIO".'
        };
      }
      const normalizedEventDate = input.scope === "DIARIO" && typeof input.eventDate === "string" ? input.eventDate.trim() : null;
      if (input.scope === "DIARIO" && !DAILY_AWARD_DAYS2.some((d) => d.eventDate === normalizedEventDate)) {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_EVENT_DATE",
          error: "Data do ranking di\xE1rio inv\xE1lida ou n\xE3o cadastrada no evento."
        };
      }
      if (input.conferenceCompleted !== true) {
        return {
          ok: false,
          httpStatus: 400,
          code: "CONFERENCE_CONFIRMATION_REQUIRED",
          error: "\xC9 obrigat\xF3rio confirmar que a confer\xEAncia das evid\xEAncias foi conclu\xEDda antes de homologar."
        };
      }
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const newId = `hom-${input.scope.toLowerCase()}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const lockKey = `HOMOLOGATION:${input.scope}:${normalizedEventDate || "ALL"}`;
      try {
        const data = await runTx(async (client) => {
          await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [lockKey]);
          const snapshot = await computeHomologationSnapshotPg(
            client,
            input.scope,
            normalizedEventDate
          );
          if (!snapshot.leader) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 400,
              code: "NO_ELIGIBLE_LEADER",
              error: "N\xE3o h\xE1 participante eleg\xEDvel em 1\xBA lugar para homologa\xE7\xE3o neste ranking."
            });
          }
          if (input.participantId && input.participantId !== snapshot.leader.participantId) {
            throw new TxAbortWithResult({
              ok: false,
              httpStatus: 409,
              code: "LEADER_CHANGED",
              error: "A classifica\xE7\xE3o mudou durante a confer\xEAncia: o participante informado n\xE3o \xE9 mais o atual 1\xBA colocado eleg\xEDvel. Atualize e confira o novo l\xEDder.",
              extra: { currentLeader: snapshot.leader }
            });
          }
          if (input.scope === "GERAL") {
            await client.query(
              `UPDATE winner_homologations
               SET status = 'Invalidado',
                   invalidated_reason = COALESCE(invalidated_reason, 'Substitu\xEDda por nova homologa\xE7\xE3o administrativa'),
                   invalidated_at = COALESCE(invalidated_at, $1)
               WHERE scope = 'GERAL' AND status = 'Homologado'`,
              [nowIso]
            );
          } else {
            await client.query(
              `UPDATE winner_homologations
               SET status = 'Invalidado',
                   invalidated_reason = COALESCE(invalidated_reason, 'Substitu\xEDda por nova homologa\xE7\xE3o administrativa'),
                   invalidated_at = COALESCE(invalidated_at, $1)
               WHERE scope = 'DIARIO' AND event_date = $2 AND status = 'Homologado'`,
              [nowIso, normalizedEventDate]
            );
          }
          const insertedRes = await client.query(
            `INSERT INTO winner_homologations (
               id, event_id, scope, event_date, participant_id, participant_name, points, ranking_position,
               evidence_summary_json, data_fingerprint, homologated_by, homologated_at, homologated_at_ms, status
             ) VALUES (
               $1, 'default', $2, $3, $4, $5, $6, $7,
               $8::jsonb, $9, $10, $11, $12, 'Homologado'
             ) RETURNING *`,
            [
              newId,
              input.scope,
              normalizedEventDate,
              snapshot.leader.participantId,
              snapshot.leader.participantName,
              snapshot.leader.points,
              snapshot.leader.position,
              JSON.stringify(snapshot.evidenceSummary),
              snapshot.dataFingerprint,
              input.adminActor,
              nowIso,
              nowMs
            ]
          );
          const allRes = await client.query(
            "SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC"
          );
          return {
            ok: true,
            homologation: mapPgHomologationRow(insertedRes.rows[0]),
            homologations: allRes.rows.map(mapPgHomologationRow)
          };
        });
        return { ok: true, httpStatus: 201, data };
      } catch (err) {
        if (err instanceof TxAbortWithResult) {
          return err.result;
        }
        throw err;
      }
    },
    async revalidateActiveHomologations(triggerReason) {
      return runTx((client) => revalidateActiveHomologationsPg(client, triggerReason));
    },
    async getAdminMetrics(nowMs = Date.now()) {
      return runRead(async (client) => {
        const partRes = await client.query(
          "SELECT * FROM participants WHERE UPPER(role) = 'PARTICIPANT'"
        );
        const qrSumRes = await client.query(
          "SELECT COALESCE(SUM(scans_count), 0) AS total FROM qr_codes"
        );
        const stCountRes = await client.query(
          "SELECT COUNT(*) AS total FROM startups"
        );
        const missionsRes = await client.query("SELECT id, title, startup_id, startup_name, track_id, category, points, active FROM missions");
        const pmRes = await client.query(
          `SELECT pm.participant_id, pm.mission_id, pm.status, pm.started_at_ms, pm.completed_at_ms,
                  pm.elapsed_seconds, pm.speed_bonus_awarded, pm.total_points_awarded, pm.target_end_at_ms
           FROM participant_missions pm
           INNER JOIN participants p ON p.id = pm.participant_id
           WHERE UPPER(p.role) = 'PARTICIPANT'`
        );
        const qrScanRes = await client.query(
          `SELECT qs.participant_id, qs.scanned_at, q.startup_id
           FROM qr_scans qs
           INNER JOIN participants p ON p.id = qs.participant_id
           LEFT JOIN qr_codes q ON q.id = qs.qr_code_id
           WHERE UPPER(p.role) = 'PARTICIPANT'`
        );
        const compRes = await client.query(
          `SELECT mc.participant_id, mc.startup_id, mc.submitted_at
           FROM mission_completions mc
           INNER JOIN participants p ON p.id = mc.participant_id
           WHERE UPPER(p.role) = 'PARTICIPANT'`
        );
        const txRes = await client.query(
          `SELECT pt.id, pt.participant_id, pt.source_type, pt.points_delta, pt.created_at, pt.event_key, pt.mission_id
           FROM points_transactions pt
           INNER JOIN participants p ON p.id = pt.participant_id
           WHERE UPPER(p.role) = 'PARTICIPANT'`
        );
        const activeStartupsRes = await client.query(
          "SELECT id, name FROM startups WHERE active = TRUE ORDER BY id ASC"
        );
        const allParticipants = partRes.rows.map((r) => mapPgParticipantRow4(r));
        const participantIdSet = new Set(allParticipants.map((p) => p.id));
        const totalParticipants = allParticipants.length;
        const completedMissions = allParticipants.reduce(
          (acc, p) => acc + Number(p.completedMissionsCount || 0),
          0
        );
        const totalPointsDistributed = allParticipants.reduce(
          (acc, p) => acc + Number(p.points || 0),
          0
        );
        const qrCodesScanned = toSafeNumber(qrSumRes.rows[0]?.total, 0);
        const registeredStartups = toSafeNumber(stCountRes.rows[0]?.total, 0);
        const legacyReversalKeys = /* @__PURE__ */ new Set();
        const simulationReversedTxIds = /* @__PURE__ */ new Set();
        for (const tx of txRes.rows) {
          if (!tx.event_key) continue;
          if (tx.event_key.startsWith("REVERSAL:")) {
            legacyReversalKeys.add(tx.event_key);
          } else if (tx.event_key.startsWith("REVERSAL_SIMULATION:")) {
            const parts = tx.event_key.split(":");
            if (parts.length >= 3) {
              simulationReversedTxIds.add(parts.slice(2).join(":"));
            }
          }
        }
        const isEffectivePositiveCredit = (tx) => {
          if (toSafeNumber(tx.points_delta, 0) <= 0) return false;
          if (tx.event_key?.startsWith("REVERSAL")) return false;
          if (simulationReversedTxIds.has(tx.id)) return false;
          if (tx.event_key && tx.event_key.startsWith("UNLOCK:")) {
            const suffix = tx.event_key.slice("UNLOCK:".length);
            if (legacyReversalKeys.has(`REVERSAL:${suffix}`)) return false;
          }
          return true;
        };
        const isMissionExpired = (pm) => {
          if (pm.status === "Bloqueada") return false;
          if (pm.target_end_at_ms === null || pm.target_end_at_ms === void 0) return false;
          const targetEnd = toSafeNumber(pm.target_end_at_ms, 0);
          if (pm.completed_at_ms !== null && pm.completed_at_ms !== void 0) {
            return toSafeNumber(pm.completed_at_ms, 0) > targetEnd;
          }
          return pm.status !== "Conclu\xEDda" && nowMs > targetEnd;
        };
        const activeParticipantIds = /* @__PURE__ */ new Set();
        for (const p of allParticipants) {
          if (Number(p.points || 0) > 0 || Number(p.completedMissionsCount || 0) > 0) {
            activeParticipantIds.add(p.id);
          }
        }
        for (const pm of pmRes.rows) {
          if (pm.started_at_ms !== null || pm.status === "Conclu\xEDda") {
            activeParticipantIds.add(pm.participant_id);
          }
        }
        for (const scan of qrScanRes.rows) {
          if (participantIdSet.has(scan.participant_id)) {
            activeParticipantIds.add(scan.participant_id);
          }
        }
        for (const comp of compRes.rows) {
          if (participantIdSet.has(comp.participant_id)) {
            activeParticipantIds.add(comp.participant_id);
          }
        }
        const activeParticipants = activeParticipantIds.size;
        const inactiveParticipants = Math.max(0, totalParticipants - activeParticipants);
        const participationRate = totalParticipants > 0 ? Number((activeParticipants / totalParticipants * 100).toFixed(1)) : 0;
        let startedMissions = 0;
        let completedOfficialMissions = 0;
        let expiredMissions = 0;
        let elapsedSum = 0;
        let elapsedCount = 0;
        let totalSpeedBonusAwarded = 0;
        for (const pm of pmRes.rows) {
          if (pm.started_at_ms !== null) startedMissions += 1;
          if (pm.status === "Conclu\xEDda") {
            completedOfficialMissions += 1;
            const elapsed = toSafeNumber(pm.elapsed_seconds, 0);
            if (pm.elapsed_seconds !== null && elapsed > 0) {
              elapsedSum += elapsed;
              elapsedCount += 1;
            }
          }
          if (isMissionExpired(pm)) expiredMissions += 1;
          totalSpeedBonusAwarded += toSafeNumber(pm.speed_bonus_awarded, 0);
        }
        const missionCompletionRate = startedMissions > 0 ? Number((completedOfficialMissions / startedMissions * 100).toFixed(1)) : 0;
        const averageCompletionSeconds = elapsedCount > 0 ? Math.round(elapsedSum / elapsedCount) : null;
        const participationByStartup = activeStartupsRes.rows.map((st) => {
          const startupMissionIds = new Set(
            missionsRes.rows.filter((m) => m.startup_id === st.id && m.track_id !== "bonus").map((m) => m.id)
          );
          const startupParticipants = /* @__PURE__ */ new Set();
          for (const p of allParticipants) {
            if (p.visitedStartupsIds.includes(st.id)) {
              startupParticipants.add(p.id);
            }
          }
          let stStarted = 0;
          let stCompleted = 0;
          let stPending = 0;
          for (const pm of pmRes.rows) {
            if (!startupMissionIds.has(pm.mission_id)) continue;
            if (pm.started_at_ms !== null || pm.status === "Conclu\xEDda") {
              startupParticipants.add(pm.participant_id);
            }
            if (pm.started_at_ms !== null) stStarted += 1;
            if (pm.status === "Conclu\xEDda") stCompleted += 1;
            else if (pm.status === "Em andamento" || pm.status === "Aguardando valida\xE7\xE3o") {
              stPending += 1;
            }
          }
          for (const scan of qrScanRes.rows) {
            if (scan.startup_id === st.id) startupParticipants.add(scan.participant_id);
          }
          for (const comp of compRes.rows) {
            if (comp.startup_id === st.id) startupParticipants.add(comp.participant_id);
          }
          let stPointsIssued = 0;
          for (const tx of txRes.rows) {
            if (!tx.mission_id || !startupMissionIds.has(tx.mission_id)) continue;
            if (isEffectivePositiveCredit(tx)) {
              stPointsIssued += toSafeNumber(tx.points_delta, 0);
            }
          }
          const stCompletionRate = stStarted > 0 ? Number((stCompleted / stStarted * 100).toFixed(1)) : 0;
          return {
            startupId: st.id,
            startupName: st.name,
            visits: startupParticipants.size,
            uniqueParticipants: startupParticipants.size,
            missionsStarted: stStarted,
            missionsCompleted: stCompleted,
            missionsPending: stPending,
            completionRate: stCompletionRate,
            pointsIssued: stPointsIssued
          };
        });
        const dayBuckets = /* @__PURE__ */ new Map();
        for (const d of DAILY_AWARD_DAYS2) {
          dayBuckets.set(d.eventDate, {
            date: d.eventDate,
            day: d.shortLabel,
            scans: 0,
            missionsStarted: 0,
            missionsCompleted: 0,
            missionsExpired: 0,
            pointsAwarded: 0,
            activeUserIds: /* @__PURE__ */ new Set()
          });
        }
        for (const pm of pmRes.rows) {
          if (pm.started_at_ms !== null) {
            const startDate = formatMsToBrasiliaDate2(toSafeNumber(pm.started_at_ms, 0));
            const bucket = startDate ? dayBuckets.get(startDate) : void 0;
            if (bucket) {
              bucket.missionsStarted += 1;
              bucket.activeUserIds.add(pm.participant_id);
            }
          }
          if (pm.status === "Conclu\xEDda" && pm.completed_at_ms !== null) {
            const compDate = formatMsToBrasiliaDate2(toSafeNumber(pm.completed_at_ms, 0));
            const bucket = compDate ? dayBuckets.get(compDate) : void 0;
            if (bucket) {
              bucket.missionsCompleted += 1;
              bucket.activeUserIds.add(pm.participant_id);
            }
          }
          if (isMissionExpired(pm) && pm.target_end_at_ms !== null) {
            const expDate = formatMsToBrasiliaDate2(toSafeNumber(pm.target_end_at_ms, 0));
            const bucket = expDate ? dayBuckets.get(expDate) : void 0;
            if (bucket) {
              bucket.missionsExpired += 1;
            }
          }
        }
        for (const scan of qrScanRes.rows) {
          const scanDate = parseStoredDateToBrasiliaIso2(scan.scanned_at);
          const bucket = scanDate ? dayBuckets.get(scanDate) : void 0;
          if (bucket) {
            bucket.scans += 1;
            bucket.activeUserIds.add(scan.participant_id);
          }
        }
        for (const comp of compRes.rows) {
          const subDate = parseStoredDateToBrasiliaIso2(comp.submitted_at);
          const bucket = subDate ? dayBuckets.get(subDate) : void 0;
          if (bucket) {
            bucket.activeUserIds.add(comp.participant_id);
          }
        }
        for (const tx of txRes.rows) {
          if (!isEffectivePositiveCredit(tx)) continue;
          const txDate = parseStoredDateToBrasiliaIso2(tx.created_at);
          const bucket = txDate ? dayBuckets.get(txDate) : void 0;
          if (bucket) {
            bucket.pointsAwarded += toSafeNumber(tx.points_delta, 0);
            bucket.activeUserIds.add(tx.participant_id);
          }
        }
        const engagementByDay = DAILY_AWARD_DAYS2.map((d) => {
          const b = dayBuckets.get(d.eventDate);
          const completionRate = b.missionsStarted > 0 ? Number((b.missionsCompleted / b.missionsStarted * 100).toFixed(1)) : 0;
          return {
            date: b.date,
            day: b.day,
            scans: b.scans,
            missions: b.missionsCompleted,
            missionsStarted: b.missionsStarted,
            missionsCompleted: b.missionsCompleted,
            missionsExpired: b.missionsExpired,
            completionRate,
            pointsAwarded: b.pointsAwarded,
            activeUsers: b.activeUserIds.size
          };
        });
        const missionStatsMap = /* @__PURE__ */ new Map();
        for (const pm of pmRes.rows) {
          const current = missionStatsMap.get(pm.mission_id) || { starts: 0, completions: 0 };
          if (pm.started_at_ms !== null) current.starts += 1;
          if (pm.status === "Conclu\xEDda") current.completions += 1;
          missionStatsMap.set(pm.mission_id, current);
        }
        const missionPerformance = missionsRes.rows.filter((m) => toBool(m.active, false)).map((m) => {
          const stats = missionStatsMap.get(m.id) || { starts: 0, completions: 0 };
          return {
            missionId: m.id,
            title: m.title,
            startupName: m.startup_name,
            category: m.category,
            points: toSafeNumber(m.points, 0),
            starts: stats.starts,
            completions: stats.completions
          };
        }).sort(
          (a, b) => b.completions - a.completions || b.starts - a.starts || a.title.localeCompare(b.title)
        );
        return {
          registeredParticipants: totalParticipants,
          activeParticipants,
          inactiveParticipants,
          startedMissions,
          completedMissions,
          expiredMissions,
          missionCompletionRate,
          averageCompletionSeconds,
          totalSpeedBonusAwarded,
          qrCodesScanned,
          registeredStartups,
          totalPointsDistributed,
          participationRate,
          engagementByDay,
          participationByStartup,
          missionPerformance
        };
      });
    }
  };
}

// server/repositories/evidenceValidation/evidenceValidationRepository.pg.ts
var VALID_EVIDENCE_TYPES2 = [
  "photo",
  "print",
  "video",
  "photo_or_video",
  "text",
  "file",
  "both"
];
var TxAbortWithResult2 = class extends Error {
  result;
  constructor(result) {
    super("TX_ABORT_WITH_RESULT");
    this.result = result;
  }
};
function resolveSubmissionDateKeyBrasilia2(submittedAtStr, completionId) {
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
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(new Date(ms));
      return parts;
    }
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(/* @__PURE__ */ new Date());
}
function checkMissionBeforeAvailableFrom2(availableFrom, nowMs = Date.now()) {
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
    availableFromIso: new Date(parsed).toISOString()
  };
}
function mapPgValidationRow(row, evidenceFiles) {
  const files = evidenceFiles && evidenceFiles.length > 0 ? evidenceFiles : void 0;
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
    submittedDate: resolveSubmissionDateKeyBrasilia2(submittedAtStr, String(row.id)),
    evidenceDescription: String(row.evidence_description),
    evidenceCode: String(row.evidence_code),
    evidenceFileName: row.evidence_file_name ? String(row.evidence_file_name) : void 0,
    evidenceMimeType: row.evidence_mime_type ? String(row.evidence_mime_type) : void 0,
    evidenceSizeBytes: row.evidence_size_bytes !== null && row.evidence_size_bytes !== void 0 ? toSafeNumber(row.evidence_size_bytes, 0) : void 0,
    evidenceDurationSeconds: row.evidence_duration_seconds !== null && row.evidence_duration_seconds !== void 0 ? toSafeNumber(row.evidence_duration_seconds, 0) : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reversedPoints: row.reversed_points !== null && row.reversed_points !== void 0 ? toSafeNumber(row.reversed_points, 0) : 0,
    reversedAt: row.reversed_at ? String(row.reversed_at) : null,
    trackId: row.track_id ? String(row.track_id) : null,
    hasFile: Boolean(row.evidence_stored_name) || Boolean(files && files.length > 0),
    evidenceFiles: files,
    pointsAwarded: toSafeNumber(row.points_awarded, 0),
    status: row.status
  };
}
function formatNowBr2(nowMs) {
  return new Date(nowMs).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}
function createPgEvidenceValidationRepository(pool, options = {}) {
  const schemaName = options.schemaName;
  if (schemaName && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error(`Nome de schema PostgreSQL inv\xE1lido: "${schemaName}"`);
  }
  const missionEngineRepo = createPgMissionEngineRepository(pool, { schemaName });
  async function runTx(fn) {
    return withPgTransaction(pool, async (client) => {
      if (schemaName) {
        await client.query(`SET LOCAL search_path TO "${schemaName}"`);
      }
      return fn(client);
    });
  }
  async function runRead(fn) {
    if (!schemaName) {
      return fn(pool);
    }
    return runTx(fn);
  }
  async function getEvidenceFilesMapPg(client, completionIds) {
    const map = /* @__PURE__ */ new Map();
    if (completionIds.length === 0) return map;
    const res = await client.query(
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
        durationSeconds: row.duration_seconds !== null && row.duration_seconds !== void 0 ? toSafeNumber(row.duration_seconds, 0) : null,
        url: `/api/evidences/${compId}/files/${fileId}`
      });
      map.set(compId, list);
    }
    return map;
  }
  async function listEnrichedAdminValidationsPg(client) {
    const res = await client.query(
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
      participantImageConsentVersion: r.participant_image_consent_version ? String(r.participant_image_consent_version) : null
    }));
  }
  async function isTransactionReversedBySimulationPg(client, participantId, transactionId) {
    const res = await client.query(
      "SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1",
      [`REVERSAL_SIMULATION:${participantId}:${transactionId}`]
    );
    return Boolean(res.rows[0]);
  }
  async function findActiveTransactionByEventKeysPg(client, participantId, eventKeys) {
    for (const key of eventKeys) {
      const res = await client.query("SELECT id, points_delta, event_key FROM points_transactions WHERE event_key = $1 LIMIT 1", [
        key
      ]);
      const tx = res.rows[0];
      if (tx && !await isTransactionReversedBySimulationPg(client, participantId, tx.id)) {
        return {
          id: tx.id,
          points_delta: toSafeNumber(tx.points_delta, 0),
          event_key: tx.event_key
        };
      }
    }
    return void 0;
  }
  async function checkSha256DuplicityPg(client, params) {
    const sameComp = await client.query(
      `SELECT id, mission_id, mission_title
       FROM mission_completions
       WHERE evidence_sha256 = $1
         AND participant_id = $2
         AND status IN ('Pendente', 'Aprovada')
       LIMIT 1`,
      [params.sha256, params.participantId]
    );
    const sameFile = sameComp.rows[0] || (await client.query(
      `SELECT mc.id, mc.mission_id, mc.mission_title
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.sha256 = $1
             AND mc.participant_id = $2
             AND mc.status IN ('Pendente', 'Aprovada')
           LIMIT 1`,
      [params.sha256, params.participantId]
    )).rows[0];
    if (sameFile) {
      return {
        ok: false,
        error: `Este arquivo j\xE1 foi utilizado por voc\xEA na miss\xE3o "${sameFile.mission_title}". Envie uma evid\xEAncia in\xE9dita.`
      };
    }
    const otherComp = await client.query(
      `SELECT id, mission_id, mission_title, participant_id
       FROM mission_completions
       WHERE evidence_sha256 = $1
         AND participant_id != $2
         AND status IN ('Pendente', 'Aprovada')
       LIMIT 1`,
      [params.sha256, params.participantId]
    );
    const otherFile = otherComp.rows[0] || (await client.query(
      `SELECT mc.id, mc.mission_id, mc.mission_title, mc.participant_id
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.sha256 = $1
             AND mc.participant_id != $2
             AND mc.status IN ('Pendente', 'Aprovada')
           LIMIT 1`,
      [params.sha256, params.participantId]
    )).rows[0];
    if (otherFile) {
      const isAllowedCollectivePhoto = params.allowSharedEvidence && otherFile.mission_id === params.missionId;
      if (!isAllowedCollectivePhoto) {
        return {
          ok: false,
          error: "Este arquivo j\xE1 foi enviado anteriormente em outra submiss\xE3o. Utilize um registro in\xE9dito para esta miss\xE3o."
        };
      }
    }
    return { ok: true };
  }
  async function validateSequentialAndDuplicityInTx(client, params) {
    const missionId = String(params.missionRow.id);
    if (params.isOfficial && toSafeNumber(params.missionRow.sequence_order, 0) > 1) {
      const seqOrder = toSafeNumber(params.missionRow.sequence_order, 0);
      const prevRes = await client.query(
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
            `COMPLETE:${params.participantId}:${prevMission.id}:POST_SIM_REV`
          ]
        );
        const prevPmRes = await client.query(
          "SELECT status FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1",
          [params.participantId, prevMission.id]
        );
        const prevPm = prevPmRes.rows[0];
        if (!prevCompleteTx && (!prevPm || prevPm.status !== "Conclu\xEDda")) {
          throw new TxAbortWithResult2({
            ok: false,
            httpStatus: 403,
            code: "MISSION_LOCKED",
            error: `Bloqueio sequencial: conclua e aguarde a aprova\xE7\xE3o da Miss\xE3o 0${seqOrder - 1} antes de enviar evid\xEAncias desta miss\xE3o.`
          });
        }
      }
    }
    const existingCompleteTx = await findActiveTransactionByEventKeysPg(
      client,
      params.participantId,
      [
        `COMPLETE:${params.participantId}:${missionId}`,
        `COMPLETE:${params.participantId}:${missionId}:POST_SIM_REV`
      ]
    );
    const existingPmRes = await client.query(
      "SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = $1 AND mission_id = $2 LIMIT 1",
      [params.participantId, missionId]
    );
    const existingPmRow = existingPmRes.rows[0];
    const existingPm = existingPmRow ? {
      status: String(existingPmRow.status),
      started_at_ms: existingPmRow.started_at_ms !== null && existingPmRow.started_at_ms !== void 0 ? toSafeNumber(existingPmRow.started_at_ms, 0) : null,
      target_end_at_ms: existingPmRow.target_end_at_ms !== null && existingPmRow.target_end_at_ms !== void 0 ? toSafeNumber(existingPmRow.target_end_at_ms, 0) : null
    } : void 0;
    const existingSubRes = await client.query(
      `SELECT id, status
       FROM mission_completions
       WHERE participant_id = $1
         AND mission_id = $2
         AND status IN ('Pendente', 'Aprovada')
       LIMIT 1`,
      [params.participantId, missionId]
    );
    const existingSub = existingSubRes.rows[0];
    if (existingCompleteTx || existingPm && existingPm.status === "Conclu\xEDda" || existingSub) {
      throw new TxAbortWithResult2({
        ok: false,
        httpStatus: 409,
        code: "EVIDENCE_ALREADY_SUBMITTED",
        error: existingSub?.status === "Pendente" ? "Voc\xEA j\xE1 enviou uma evid\xEAncia para esta miss\xE3o e ela est\xE1 aguardando valida\xE7\xE3o." : "Esta miss\xE3o j\xE1 foi conclu\xEDda e validada anteriormente."
      });
    }
    return { existingPm };
  }
  return {
    driver: "postgres",
    async submitEvidenceUpload(input) {
      const storageDir = input.storageDir || EVIDENCE_STORAGE_DIR;
      const nowMs = input.nowMs ?? Date.now();
      const preCheck = await runRead(async (client) => {
        const partRes = await client.query(
          "SELECT id, name, role, status FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' LIMIT 1",
          [input.participantId]
        );
        const missionRes = await client.query(
          "SELECT * FROM missions WHERE id = $1 AND active = TRUE LIMIT 1",
          [input.missionId]
        );
        return { participantRow: partRes.rows[0], missionRow: missionRes.rows[0] };
      });
      if (!preCheck.participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o de participante inv\xE1lida ou expirada."
        };
      }
      if (String(preCheck.participantRow.status) === "Desclassificado") {
        return {
          ok: false,
          httpStatus: 403,
          code: "PARTICIPANT_DISQUALIFIED",
          error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
        };
      }
      const missionRow = preCheck.missionRow;
      if (!missionRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: "MISSION_NOT_FOUND",
          error: "Miss\xE3o n\xE3o encontrada ou inativa."
        };
      }
      const availCheck = checkMissionBeforeAvailableFrom2(missionRow.available_from, nowMs);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: "MISSION_NOT_AVAILABLE_YET",
          availableFrom: availCheck.availableFromIso,
          error: `Esta miss\xE3o ainda n\xE3o foi liberada. Aguarde a data e hor\xE1rio autorizados (${availCheck.availableFromIso}).`
        };
      }
      if (!toBool(missionRow.requires_evidence, false)) {
        return {
          ok: false,
          httpStatus: 400,
          code: "EVIDENCE_NOT_REQUIRED",
          error: "Esta miss\xE3o n\xE3o exige o envio de evid\xEAncia por arquivo."
        };
      }
      const requiredEvidenceCount = Math.max(1, toSafeNumber(missionRow.required_evidence_count, 1));
      if (requiredEvidenceCount > 1) {
        return {
          ok: false,
          httpStatus: 400,
          code: "MULTIPLE_EVIDENCE_REQUIRED",
          error: `Esta miss\xE3o exige o envio de exatamente ${requiredEvidenceCount} imagens na mesma submiss\xE3o.`
        };
      }
      const rawEvType = String(missionRow.evidence_type || "photo").toLowerCase();
      const requiredType = VALID_EVIDENCE_TYPES2.includes(
        rawEvType
      ) ? rawEvType : "photo";
      if (requiredType === "text") {
        return {
          ok: false,
          httpStatus: 400,
          code: "TEXT_EVIDENCE_ONLY",
          error: "Esta miss\xE3o exige resposta em texto pela rota de submiss\xE3o de texto."
        };
      }
      const maxVideoSeconds = missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== void 0 ? toSafeNumber(missionRow.max_video_seconds, 0) : null;
      const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        const parsedComp = toSafeNumber(rawComp, 0);
        if (rawComp === null || rawComp === void 0 || !Number.isInteger(parsedComp) || parsedComp <= 0) {
          return {
            ok: false,
            httpStatus: 500,
            code: "INVALID_CIRCUIT_SCORING",
            error: `A miss\xE3o oficial "${missionRow.title}" n\xE3o possui completion_points din\xE2mico v\xE1lido no banco.`
          };
        }
        completionPoints = parsedComp;
      } else {
        completionPoints = toSafeNumber(missionRow.points, 0);
      }
      const fileCheck = validateAndDetectEvidenceFile({
        buffer: input.buffer,
        originalName: input.originalName,
        declaredMimeType: input.declaredMimeType,
        requiredType,
        maxVideoSeconds
      });
      if (!fileCheck.ok) {
        return fileCheck;
      }
      saveEvidenceFileToDisk(input.buffer, fileCheck.storedName, storageDir);
      const cleanupFile = () => deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
      const participantName = input.participantName || String(preCheck.participantRow.name);
      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const evidenceCode = `EV-${String(nowMs).slice(-6)}`;
      const nowStr = formatNowBr2(nowMs);
      const description = (input.description || "").trim() || `Arquivo enviado: ${fileCheck.safeDisplayName}`;
      const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
      const allowSharedEvidence = toBool(missionRow.allow_shared_evidence, false);
      try {
        const created = await runTx(async (client) => {
          await client.query("SELECT pg_advisory_xact_lock(hashtext('EVIDENCE_SHA256:' || $1))", [
            fileCheck.sha256
          ]);
          const partLock = await client.query(
            "SELECT id, status FROM participants WHERE id = $1 FOR UPDATE",
            [input.participantId]
          );
          if (!partLock.rows[0] || String(partLock.rows[0].status) === "Desclassificado") {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 403,
              code: "PARTICIPANT_DISQUALIFIED",
              error: "Participante ineleg\xEDvel para envio de evid\xEAncia."
            });
          }
          const { existingPm } = await validateSequentialAndDuplicityInTx(client, {
            participantId: input.participantId,
            missionRow,
            isOfficial,
            missionTrackKey
          });
          const shaCheck = await checkSha256DuplicityPg(client, {
            sha256: fileCheck.sha256,
            participantId: input.participantId,
            missionId: String(missionRow.id),
            allowSharedEvidence
          });
          if (!shaCheck.ok) {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 409,
              code: "DUPLICATE_EVIDENCE_FILE",
              error: shaCheck.error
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
              completionPoints
            ]
          );
          if (isOfficial) {
            const frozenElapsed = existingPm?.started_at_ms ? Math.max(0, Math.round((nowMs - existingPm.started_at_ms) / 1e3)) : 0;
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
              sourceType: "Miss\xE3o",
              sourceCompletionId: newId,
              nowMs,
              existingClient: client
            });
            if (!seqResult.ok) {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: seqResult.httpStatus,
                code: seqResult.status,
                error: seqResult.message
              });
            }
            await client.query("UPDATE mission_completions SET points_awarded = $1 WHERE id = $2", [
              seqResult.missionPointsAwarded,
              newId
            ]);
          } else {
            const extraRes = await missionEngineRepo.completeExtraMission({
              participantId: input.participantId,
              missionId: String(missionRow.id),
              sourceCompletionId: newId,
              nowMs,
              existingClient: client
            });
            if (!extraRes.ok) {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: extraRes.httpStatus,
                code: extraRes.code || "EXTRA_MISSION_ERROR",
                error: extraRes.error
              });
            }
            await client.query("UPDATE mission_completions SET points_awarded = $1 WHERE id = $2", [
              extraRes.pointsAwarded,
              newId
            ]);
          }
          await revalidateActiveHomologationsPg(
            client,
            "Novo envio de evid\xEAncia com pontua\xE7\xE3o contabilizada",
            nowMs
          );
          const createdRes = await client.query(
            "SELECT * FROM mission_completions WHERE id = $1 LIMIT 1",
            [newId]
          );
          return mapPgValidationRow(createdRes.rows[0]);
        });
        return { ok: true, httpStatus: 201, data: created };
      } catch (err) {
        cleanupFile();
        if (err instanceof TxAbortWithResult2) {
          return err.result;
        }
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "EVIDENCE_ALREADY_SUBMITTED",
            error: "Voc\xEA j\xE1 possui uma evid\xEAncia ativa ou aprovada para esta miss\xE3o."
          };
        }
        throw err;
      }
    },
    async submitEvidenceBatch(input) {
      const storageDir = input.storageDir || EVIDENCE_STORAGE_DIR;
      const nowMs = input.nowMs ?? Date.now();
      const preCheck = await runRead(async (client) => {
        const partRes = await client.query(
          "SELECT id, name, role, status FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' LIMIT 1",
          [input.participantId]
        );
        const missionRes = await client.query(
          "SELECT * FROM missions WHERE id = $1 AND active = TRUE LIMIT 1",
          [input.missionId]
        );
        return { participantRow: partRes.rows[0], missionRow: missionRes.rows[0] };
      });
      if (!preCheck.participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o de participante inv\xE1lida ou expirada."
        };
      }
      if (String(preCheck.participantRow.status) === "Desclassificado") {
        return {
          ok: false,
          httpStatus: 403,
          code: "PARTICIPANT_DISQUALIFIED",
          error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
        };
      }
      const missionRow = preCheck.missionRow;
      if (!missionRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: "MISSION_NOT_FOUND",
          error: "Miss\xE3o n\xE3o encontrada ou inativa."
        };
      }
      const availCheck = checkMissionBeforeAvailableFrom2(missionRow.available_from, nowMs);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: "MISSION_NOT_AVAILABLE_YET",
          availableFrom: availCheck.availableFromIso,
          error: `Esta miss\xE3o ainda n\xE3o foi liberada. Aguarde a data e hor\xE1rio autorizados (${availCheck.availableFromIso}).`
        };
      }
      if (!toBool(missionRow.requires_evidence, false)) {
        return {
          ok: false,
          httpStatus: 400,
          code: "EVIDENCE_NOT_REQUIRED",
          error: "Esta miss\xE3o n\xE3o exige o envio de evid\xEAncia por arquivo."
        };
      }
      const requiredEvidenceCount = Math.max(1, toSafeNumber(missionRow.required_evidence_count, 1));
      if (requiredEvidenceCount <= 1) {
        return {
          ok: false,
          httpStatus: 400,
          code: "SINGLE_EVIDENCE_ONLY",
          error: "Esta miss\xE3o aceita apenas 1 arquivo de evid\xEAncia pela rota padr\xE3o de envio."
        };
      }
      if (!Array.isArray(input.files) || input.files.length !== requiredEvidenceCount) {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_EVIDENCE_COUNT",
          error: `Esta miss\xE3o exige exatamente ${requiredEvidenceCount} imagens na mesma submiss\xE3o (recebido: ${Array.isArray(input.files) ? input.files.length : 0}).`
        };
      }
      const rawEvType = String(missionRow.evidence_type || "print").toLowerCase();
      const requiredType = VALID_EVIDENCE_TYPES2.includes(
        rawEvType
      ) ? rawEvType : "print";
      if (requiredType === "text") {
        return {
          ok: false,
          httpStatus: 400,
          code: "TEXT_EVIDENCE_ONLY",
          error: "Esta miss\xE3o exige resposta em texto pela rota de submiss\xE3o de texto."
        };
      }
      const maxVideoSeconds = missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== void 0 ? toSafeNumber(missionRow.max_video_seconds, 0) : null;
      const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        const parsedComp = toSafeNumber(rawComp, 0);
        if (rawComp === null || rawComp === void 0 || !Number.isInteger(parsedComp) || parsedComp <= 0) {
          return {
            ok: false,
            httpStatus: 500,
            code: "INVALID_CIRCUIT_SCORING",
            error: `A miss\xE3o oficial "${missionRow.title}" n\xE3o possui completion_points din\xE2mico v\xE1lido no banco.`
          };
        }
        completionPoints = parsedComp;
      } else {
        completionPoints = toSafeNumber(missionRow.points, 0);
      }
      const validatedFiles = [];
      const seenBatchHashes = /* @__PURE__ */ new Set();
      for (let i = 0; i < input.files.length; i += 1) {
        const item = input.files[i];
        const check = validateAndDetectEvidenceFile({
          buffer: item.buffer,
          originalName: item.originalName,
          declaredMimeType: item.declaredMimeType,
          requiredType,
          maxVideoSeconds
        });
        if (!check.ok) {
          return {
            ok: false,
            httpStatus: check.httpStatus,
            code: check.code,
            error: `Imagem ${i + 1}: ${check.error}`
          };
        }
        if (seenBatchHashes.has(check.sha256)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "DUPLICATE_EVIDENCE_FILE_IN_BATCH",
            error: "As imagens enviadas devem ser diferentes entre si. Envie registros distintos no mesmo lote."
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
          durationSeconds: check.durationSeconds
        });
      }
      const writtenStoredNames = [];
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
      } catch (writeErr) {
        cleanupWrittenFiles();
        return {
          ok: false,
          httpStatus: 500,
          code: "STORAGE_WRITE_ERROR",
          error: `Falha ao armazenar os arquivos de evid\xEAncia: ${writeErr?.message || "erro de escrita"}.`
        };
      }
      const participantName = input.participantName || String(preCheck.participantRow.name);
      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const evidenceCode = `EV-${String(nowMs).slice(-6)}`;
      const nowIso = new Date(nowMs).toISOString();
      const nowStr = formatNowBr2(nowMs);
      const firstFile = validatedFiles[0];
      const description = (input.description || "").trim() || `Conjunto com ${validatedFiles.length} imagens enviadas: ${validatedFiles.map((f) => f.safeDisplayName).join(", ")}`;
      const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
      const allowSharedEvidence = toBool(missionRow.allow_shared_evidence, false);
      try {
        const created = await runTx(async (client) => {
          const sortedHashes = [...validatedFiles.map((f) => f.sha256)].sort();
          for (const hash of sortedHashes) {
            await client.query("SELECT pg_advisory_xact_lock(hashtext('EVIDENCE_SHA256:' || $1))", [
              hash
            ]);
          }
          const partLock = await client.query(
            "SELECT id, status FROM participants WHERE id = $1 FOR UPDATE",
            [input.participantId]
          );
          if (!partLock.rows[0] || String(partLock.rows[0].status) === "Desclassificado") {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 403,
              code: "PARTICIPANT_DISQUALIFIED",
              error: "Participante ineleg\xEDvel para envio de evid\xEAncia."
            });
          }
          const { existingPm } = await validateSequentialAndDuplicityInTx(client, {
            participantId: input.participantId,
            missionRow,
            isOfficial,
            missionTrackKey
          });
          for (let i = 0; i < validatedFiles.length; i += 1) {
            const vf = validatedFiles[i];
            const shaCheck = await checkSha256DuplicityPg(client, {
              sha256: vf.sha256,
              participantId: input.participantId,
              missionId: String(missionRow.id),
              allowSharedEvidence
            });
            if (!shaCheck.ok) {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: 409,
                code: "DUPLICATE_EVIDENCE_FILE",
                error: `Imagem ${i + 1}: ${shaCheck.error}`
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
              completionPoints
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
                nowIso
              ]
            );
          }
          if (isOfficial) {
            const frozenElapsed = existingPm?.started_at_ms ? Math.max(0, Math.round((nowMs - existingPm.started_at_ms) / 1e3)) : 0;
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
              sourceType: "Miss\xE3o",
              sourceCompletionId: newId,
              nowMs,
              existingClient: client
            });
            if (!seqResult.ok) {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: seqResult.httpStatus,
                code: seqResult.status,
                error: seqResult.message
              });
            }
            await client.query("UPDATE mission_completions SET points_awarded = $1 WHERE id = $2", [
              seqResult.missionPointsAwarded,
              newId
            ]);
          } else {
            const extraRes = await missionEngineRepo.completeExtraMission({
              participantId: input.participantId,
              missionId: String(missionRow.id),
              sourceCompletionId: newId,
              nowMs,
              existingClient: client
            });
            if (!extraRes.ok) {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: extraRes.httpStatus,
                code: extraRes.code || "EXTRA_MISSION_ERROR",
                error: extraRes.error
              });
            }
            await client.query("UPDATE mission_completions SET points_awarded = $1 WHERE id = $2", [
              extraRes.pointsAwarded,
              newId
            ]);
          }
          await revalidateActiveHomologationsPg(
            client,
            "Novo envio em lote de evid\xEAncias com pontua\xE7\xE3o contabilizada",
            nowMs
          );
          const createdRes = await client.query(
            "SELECT * FROM mission_completions WHERE id = $1 LIMIT 1",
            [newId]
          );
          const filesMap = await getEvidenceFilesMapPg(client, [newId]);
          return mapPgValidationRow(createdRes.rows[0], filesMap.get(newId));
        });
        return { ok: true, httpStatus: 201, data: created };
      } catch (err) {
        cleanupWrittenFiles();
        if (err instanceof TxAbortWithResult2) {
          return err.result;
        }
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "EVIDENCE_ALREADY_SUBMITTED",
            error: "Voc\xEA j\xE1 possui uma evid\xEAncia ativa ou aprovada para esta miss\xE3o."
          };
        }
        throw err;
      }
    },
    async listParticipantEvidences(participantId) {
      return runRead(async (client) => {
        const res = await client.query(
          "SELECT * FROM mission_completions WHERE participant_id = $1 ORDER BY id DESC",
          [participantId]
        );
        const filesMap = await getEvidenceFilesMapPg(
          client,
          res.rows.map((r) => String(r.id))
        );
        return res.rows.map((r) => mapPgValidationRow(r, filesMap.get(String(r.id))));
      });
    },
    async getEvidenceFileForDownload(completionId) {
      return runRead(async (client) => {
        const res = await client.query(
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
          displayFileName: String(row.evidence_file_name || "evidencia"),
          mimeType: String(row.evidence_mime_type || "application/octet-stream")
        };
      });
    },
    async getEvidenceBatchFileForDownload(completionId, fileId) {
      return runRead(async (client) => {
        const res = await client.query(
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
          displayFileName: String(row.file_name || "evidencia"),
          mimeType: String(row.mime_type || "application/octet-stream")
        };
      });
    },
    async listAdminValidations() {
      return runRead((client) => listEnrichedAdminValidationsPg(client));
    },
    async submitTextValidation(input) {
      const nowMs = input.nowMs ?? Date.now();
      const nowStr = formatNowBr2(nowMs);
      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const rawTextEvidence = String(input.evidenceDescription || "").trim();
      const evidenceDescription = rawTextEvidence || "Registro enviado para valida\xE7\xE3o";
      const evidenceCode = String(input.evidenceCode || `EV-${String(nowMs).slice(-6)}`).trim();
      try {
        const created = await runTx(async (client) => {
          const partRes = await client.query(
            "SELECT id, name, role, status FROM participants WHERE id = $1 AND UPPER(role) = 'PARTICIPANT' FOR UPDATE",
            [input.participantId]
          );
          const partRow = partRes.rows[0];
          if (!partRow) {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 401,
              code: "AUTH_REQUIRED",
              error: "Sess\xE3o de participante inv\xE1lida."
            });
          }
          if (String(partRow.status) === "Desclassificado") {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 403,
              code: "PARTICIPANT_DISQUALIFIED",
              error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
            });
          }
          const missionRes = await client.query(
            "SELECT * FROM missions WHERE id = $1 AND active = TRUE LIMIT 1",
            [input.missionId]
          );
          const missionRow = missionRes.rows[0];
          if (!missionRow) {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 404,
              error: "Miss\xE3o n\xE3o encontrada ou inativa."
            });
          }
          const availCheck = checkMissionBeforeAvailableFrom2(missionRow.available_from, nowMs);
          if (availCheck.blocked) {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 403,
              code: "MISSION_NOT_AVAILABLE_YET",
              availableFrom: availCheck.availableFromIso,
              error: `Esta miss\xE3o ainda n\xE3o foi liberada. Aguarde a data e hor\xE1rio autorizados (${availCheck.availableFromIso}).`
            });
          }
          const evType = String(missionRow.evidence_type || "").toLowerCase();
          if (toBool(missionRow.requires_evidence, false) && evType !== "text") {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 400,
              status: "EVIDENCE_REQUIRED",
              code: "EVIDENCE_REQUIRED",
              error: `A miss\xE3o "${missionRow.title}" exige o envio de arquivo de evid\xEAncia pela rota oficial de upload.`
            });
          }
          if (evType === "text" && rawTextEvidence.length < 5) {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 400,
              code: "TEXT_EVIDENCE_REQUIRED",
              error: "Escreva uma resposta em texto v\xE1lida (m\xEDnimo de 5 caracteres) para concluir esta miss\xE3o."
            });
          }
          const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
          const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
          let completionPoints = 0;
          if (isOfficial) {
            const parsedComp = toSafeNumber(missionRow.completion_points, 0);
            if (missionRow.completion_points === null || missionRow.completion_points === void 0 || !Number.isInteger(parsedComp) || parsedComp <= 0) {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: 500,
                code: "INVALID_CIRCUIT_SCORING",
                error: `A miss\xE3o oficial "${missionRow.title}" n\xE3o possui completion_points din\xE2mico v\xE1lido no banco.`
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
            missionTrackKey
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
              completionPoints
            ]
          );
          if (isOfficial) {
            const frozenElapsed = existingPm?.started_at_ms ? Math.max(0, Math.round((nowMs - existingPm.started_at_ms) / 1e3)) : 0;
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
              sourceType: "Miss\xE3o",
              sourceCompletionId: newId,
              nowMs,
              existingClient: client
            });
            if (!seqResult.ok) {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: seqResult.httpStatus,
                code: seqResult.status,
                error: seqResult.message
              });
            }
            await client.query("UPDATE mission_completions SET points_awarded = $1 WHERE id = $2", [
              seqResult.missionPointsAwarded,
              newId
            ]);
          } else {
            const extraRes = await missionEngineRepo.completeExtraMission({
              participantId: input.participantId,
              missionId: String(missionRow.id),
              sourceCompletionId: newId,
              nowMs,
              existingClient: client
            });
            if (!extraRes.ok) {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: extraRes.httpStatus,
                code: extraRes.code || "EXTRA_MISSION_ERROR",
                error: extraRes.error
              });
            }
            await client.query("UPDATE mission_completions SET points_awarded = $1 WHERE id = $2", [
              extraRes.pointsAwarded,
              newId
            ]);
          }
          await revalidateActiveHomologationsPg(
            client,
            "Novo envio de evid\xEAncia com pontua\xE7\xE3o contabilizada",
            nowMs
          );
          const createdRes = await client.query(
            "SELECT * FROM mission_completions WHERE id = $1 LIMIT 1",
            [newId]
          );
          return mapPgValidationRow(createdRes.rows[0]);
        });
        return { ok: true, httpStatus: 201, data: created };
      } catch (err) {
        if (err instanceof TxAbortWithResult2) {
          return err.result;
        }
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "EVIDENCE_ALREADY_SUBMITTED",
            error: "Voc\xEA j\xE1 possui uma valida\xE7\xE3o ativa ou aprovada para esta miss\xE3o."
          };
        }
        throw err;
      }
    },
    async reviewValidation(input) {
      const normalizedRejectionReason = typeof input.rejectionReason === "string" && input.rejectionReason.trim().length > 0 ? input.rejectionReason.trim().slice(0, 500) : null;
      if (input.decision !== "Aprovada" && input.decision !== "Rejeitada") {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_DECISION",
          error: 'Decis\xE3o inv\xE1lida. Utilize "Aprovada" ou "Rejeitada".'
        };
      }
      if (input.decision === "Rejeitada" && !normalizedRejectionReason) {
        return {
          ok: false,
          httpStatus: 400,
          code: "REJECTION_REASON_REQUIRED",
          error: "Justificativa administrativa obrigat\xF3ria para rejeitar e estornar uma evid\xEAncia."
        };
      }
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nowBrStr = formatNowBr2(nowMs);
      try {
        const list = await runTx(async (client) => {
          const lockedRes = await client.query(
            "SELECT * FROM mission_completions WHERE id = $1 FOR UPDATE",
            [input.validationId]
          );
          const lockedRow = lockedRes.rows[0];
          if (!lockedRow) {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 404,
              error: "Item de valida\xE7\xE3o n\xE3o encontrado."
            });
          }
          const currentStatus = String(lockedRow.status);
          const participantId = String(lockedRow.participant_id);
          const missionId = String(lockedRow.mission_id);
          const missionTitle = String(lockedRow.mission_title);
          if (input.decision === "Aprovada") {
            if (currentStatus === "Aprovada") {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: 409,
                code: "VALIDATION_ALREADY_APPROVED",
                error: "Esta evid\xEAncia j\xE1 foi conferida e aprovada anteriormente."
              });
            }
            if (currentStatus === "Rejeitada") {
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: 409,
                code: "VALIDATION_ALREADY_REJECTED",
                error: "Esta evid\xEAncia j\xE1 foi rejeitada e estornada e n\xE3o pode ser aprovada."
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
              throw new TxAbortWithResult2({
                ok: false,
                httpStatus: 409,
                code: "VALIDATION_ALREADY_REVIEWED",
                error: "Este item de confer\xEAncia j\xE1 foi revisado anteriormente."
              });
            }
            await revalidateActiveHomologationsPg(
              client,
              `Confer\xEAncia administrativa aprovada (${missionTitle})`,
              nowMs
            );
            return listEnrichedAdminValidationsPg(client);
          }
          if (currentStatus === "Rejeitada" || lockedRow.reversed_at) {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 409,
              code: "VALIDATION_ALREADY_REJECTED",
              error: "Esta evid\xEAncia j\xE1 foi rejeitada e estornada anteriormente."
            });
          }
          const partRes = await client.query(
            "SELECT * FROM participants WHERE id = $1 FOR UPDATE",
            [participantId]
          );
          const participantRow = partRes.rows[0];
          if (!participantRow) {
            throw new TxAbortWithResult2({
              ok: false,
              httpStatus: 404,
              error: "Participante associado n\xE3o encontrado."
            });
          }
          const mRes = await client.query(
            "SELECT id, title, sequence_order FROM missions WHERE id = $1 LIMIT 1",
            [missionId]
          );
          const missionRow = mRes.rows[0];
          const txRes = await client.query(
            `SELECT id, source_type, source_title, points_delta, event_key, mission_id
             FROM points_transactions
             WHERE participant_id = $1
               AND source_completion_id = $2
               AND points_delta > 0
               AND source_type IN ('Miss\xE3o', 'QR Code')
             ORDER BY created_at_ms ASC NULLS LAST, id ASC`,
            [participantId, input.validationId]
          );
          let targetTxs = txRes.rows;
          if (targetTxs.length === 0) {
            const isSeqOne = toSafeNumber(missionRow?.sequence_order, 0) === 1;
            const legacyRes = await client.query(
              `SELECT id, source_type, source_title, points_delta, event_key, mission_id
               FROM points_transactions
               WHERE participant_id = $1
                 AND mission_id = $2
                 AND points_delta > 0
                 AND source_type IN ('Miss\xE3o', 'QR Code')
               ORDER BY created_at_ms ASC NULLS LAST, id ASC`,
              [participantId, missionId]
            );
            targetTxs = legacyRes.rows.filter((tx) => {
              const key = String(tx.event_key || "");
              if (key.startsWith("COMPLETE:") || key.startsWith("SPEED_BONUS:")) return true;
              if (isSeqOne && (key.startsWith("UNLOCK:") || key.startsWith("UNLOCK_VALIDATED:"))) {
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
            const alreadyRevRes = await client.query(
              "SELECT id FROM points_transactions WHERE event_key = $1 LIMIT 1",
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
            if (String(origTx.event_key || "").startsWith("COMPLETE:")) {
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
                `Estorno de evid\xEAncia irregular (${missionTitle}): ${normalizedRejectionReason}`,
                effectiveDelta,
                previousBalance,
                newBalance,
                nowBrStr,
                nowMs,
                reversalEventKey,
                origTx.mission_id || missionId,
                input.validationId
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
              input.validationId
            ]
          );
          await revalidateActiveHomologationsPg(
            client,
            `Estorno administrativo de evid\xEAncia irregular (${missionTitle})`,
            nowMs
          );
          return listEnrichedAdminValidationsPg(client);
        });
        return { ok: true, httpStatus: 200, data: list };
      } catch (err) {
        if (err instanceof TxAbortWithResult2) {
          return err.result;
        }
        throw err;
      }
    }
  };
}

// server/repositories/evidenceValidation/evidenceValidationRepository.sqlite.ts
var VALID_EVIDENCE_TYPES3 = [
  "photo",
  "print",
  "video",
  "photo_or_video",
  "text",
  "file",
  "both"
];
function formatNowBr3(nowMs) {
  return new Date(nowMs).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}
function getEnrichedAdminValidationsFromSqlite(targetDb) {
  const rows = targetDb.prepare(`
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
    `).all();
  const filesMap = getEvidenceFilesForCompletions(
    rows.map((r) => String(r.id)),
    targetDb
  );
  return rows.map((r) => ({
    ...mapValidationRow(r, filesMap.get(String(r.id))),
    sharedEvidenceCount: Number(r.shared_evidence_count || 0),
    participantImageConsent: Boolean(r.participant_image_consent),
    participantImageConsentVersion: r.participant_image_consent_version ? String(r.participant_image_consent_version) : null
  }));
}
function createSqliteEvidenceValidationRepository(options = {}) {
  const targetDb = options.targetDb || db;
  const missionRepo = createSqliteMissionEngineRepository(targetDb);
  const notifyPostMutation = (reason) => {
    if (targetDb === db) {
      recalculateRankingsInDb();
    }
    if (options.onPostMutation) {
      options.onPostMutation(reason);
    }
  };
  return {
    driver: "sqlite",
    async submitEvidenceUpload(input) {
      const storageDir = input.storageDir || EVIDENCE_STORAGE_DIR;
      const nowMs = input.nowMs ?? Date.now();
      const participantRow = targetDb.prepare("SELECT id, name, status FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1").get(input.participantId);
      if (!participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o de participante inv\xE1lida ou expirada."
        };
      }
      if (String(participantRow.status) === "Desclassificado") {
        return {
          ok: false,
          httpStatus: 403,
          code: "PARTICIPANT_DISQUALIFIED",
          error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
        };
      }
      const missionRow = targetDb.prepare("SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1").get(input.missionId);
      if (!missionRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: "MISSION_NOT_FOUND",
          error: "Miss\xE3o n\xE3o encontrada ou inativa."
        };
      }
      const availCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: "MISSION_NOT_AVAILABLE_YET",
          availableFrom: availCheck.availableFromIso,
          error: `Esta miss\xE3o ainda n\xE3o foi liberada. Aguarde a data e hor\xE1rio autorizados (${availCheck.availableFromIso}).`
        };
      }
      if (!Boolean(missionRow.requires_evidence)) {
        return {
          ok: false,
          httpStatus: 400,
          code: "EVIDENCE_NOT_REQUIRED",
          error: "Esta miss\xE3o n\xE3o exige o envio de evid\xEAncia por arquivo."
        };
      }
      const requiredEvidenceCount = Math.max(1, Number(missionRow.required_evidence_count || 1));
      if (requiredEvidenceCount > 1) {
        return {
          ok: false,
          httpStatus: 400,
          code: "MULTIPLE_EVIDENCE_REQUIRED",
          error: `Esta miss\xE3o exige o envio de exatamente ${requiredEvidenceCount} imagens na mesma submiss\xE3o.`
        };
      }
      const rawEvType = String(missionRow.evidence_type || "photo").toLowerCase();
      const requiredType = VALID_EVIDENCE_TYPES3.includes(
        rawEvType
      ) ? rawEvType : "photo";
      if (requiredType === "text") {
        return {
          ok: false,
          httpStatus: 400,
          code: "TEXT_EVIDENCE_ONLY",
          error: "Esta miss\xE3o exige resposta em texto pela rota de submiss\xE3o de texto."
        };
      }
      const maxVideoSeconds = missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== void 0 ? Number(missionRow.max_video_seconds) : null;
      const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        if (rawComp === null || rawComp === void 0 || !Number.isInteger(Number(rawComp)) || Number(rawComp) <= 0) {
          return {
            ok: false,
            httpStatus: 500,
            code: "INVALID_CIRCUIT_SCORING",
            error: `A miss\xE3o oficial "${missionRow.title}" n\xE3o possui completion_points din\xE2mico v\xE1lido no banco.`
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
        maxVideoSeconds
      });
      if (!fileCheck.ok) {
        return fileCheck;
      }
      saveEvidenceFileToDisk(input.buffer, fileCheck.storedName, storageDir);
      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const evidenceCode = `EV-${String(nowMs).slice(-6)}`;
      const nowStr = formatNowBr3(nowMs);
      const description = (input.description || "").trim() || `Arquivo enviado: ${fileCheck.safeDisplayName}`;
      const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
      const allowSharedEvidence = Boolean(missionRow.allow_shared_evidence);
      const participantName = input.participantName || String(participantRow.name);
      try {
        if (isOfficial && Number(missionRow.sequence_order) > 1) {
          const seqOrder = Number(missionRow.sequence_order);
          const prevMission = targetDb.prepare(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
          ).get(missionTrackKey, seqOrder - 1);
          if (prevMission) {
            const prevCompleteTx = findActiveTransactionByEventKeys(
              input.participantId,
              [
                `COMPLETE:${input.participantId}:${prevMission.id}`,
                `COMPLETE:${input.participantId}:${prevMission.id}:POST_SIM_REV`
              ],
              targetDb
            );
            const prevPm = targetDb.prepare(
              "SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
            ).get(input.participantId, prevMission.id);
            if (!prevCompleteTx && (!prevPm || prevPm.status !== "Conclu\xEDda")) {
              deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
              return {
                ok: false,
                httpStatus: 403,
                code: "MISSION_LOCKED",
                error: `Bloqueio sequencial: conclua e aguarde a aprova\xE7\xE3o da Miss\xE3o 0${seqOrder - 1} antes de enviar evid\xEAncias desta miss\xE3o.`
              };
            }
          }
        }
        const existingCompleteTx = findActiveTransactionByEventKeys(
          input.participantId,
          [
            `COMPLETE:${input.participantId}:${input.missionId}`,
            `COMPLETE:${input.participantId}:${input.missionId}:POST_SIM_REV`
          ],
          targetDb
        );
        const existingPm = targetDb.prepare(
          "SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
        ).get(input.participantId, input.missionId);
        const existingSubmission = targetDb.prepare(
          "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
        ).get(input.participantId, input.missionId);
        if (existingCompleteTx || existingPm && existingPm.status === "Conclu\xEDda" || existingSubmission) {
          deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
          return {
            ok: false,
            httpStatus: 409,
            code: "EVIDENCE_ALREADY_SUBMITTED",
            error: existingSubmission?.status === "Pendente" ? "Voc\xEA j\xE1 enviou uma evid\xEAncia para esta miss\xE3o e ela est\xE1 aguardando valida\xE7\xE3o." : "Esta miss\xE3o j\xE1 foi conclu\xEDda e validada anteriormente."
          };
        }
        const sameParticipantReuse = targetDb.prepare(
          `SELECT id, mission_id, mission_title
             FROM mission_completions
             WHERE evidence_sha256 = ? AND participant_id = ? AND status IN ('Pendente', 'Aprovada')
             LIMIT 1`
        ).get(fileCheck.sha256, input.participantId) || targetDb.prepare(
          `SELECT mc.id, mc.mission_id, mc.mission_title
               FROM mission_completion_files mcf
               INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
               WHERE mcf.sha256 = ? AND mc.participant_id = ? AND mc.status IN ('Pendente', 'Aprovada')
               LIMIT 1`
        ).get(fileCheck.sha256, input.participantId);
        if (sameParticipantReuse) {
          deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
          return {
            ok: false,
            httpStatus: 409,
            code: "DUPLICATE_EVIDENCE_FILE",
            error: `Este arquivo j\xE1 foi utilizado por voc\xEA na miss\xE3o "${sameParticipantReuse.mission_title}". Envie uma evid\xEAncia in\xE9dita.`
          };
        }
        const otherParticipantReuse = targetDb.prepare(
          `SELECT id, mission_id, mission_title, participant_id
             FROM mission_completions
             WHERE evidence_sha256 = ? AND participant_id != ? AND status IN ('Pendente', 'Aprovada')
             LIMIT 1`
        ).get(fileCheck.sha256, input.participantId) || targetDb.prepare(
          `SELECT mc.id, mc.mission_id, mc.mission_title, mc.participant_id
               FROM mission_completion_files mcf
               INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
               WHERE mcf.sha256 = ? AND mc.participant_id != ? AND mc.status IN ('Pendente', 'Aprovada')
               LIMIT 1`
        ).get(fileCheck.sha256, input.participantId);
        if (otherParticipantReuse) {
          const isAllowedCollectivePhoto = allowSharedEvidence && otherParticipantReuse.mission_id === String(missionRow.id);
          if (!isAllowedCollectivePhoto) {
            deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
            return {
              ok: false,
              httpStatus: 409,
              code: "DUPLICATE_EVIDENCE_FILE",
              error: "Este arquivo j\xE1 foi enviado anteriormente em outra submiss\xE3o. Utilize um registro in\xE9dito para esta miss\xE3o."
            };
          }
        }
        targetDb.prepare(`
            INSERT INTO mission_completions (
              id, participant_id, participant_name, mission_id, mission_title,
              startup_id, startup_name, submitted_at, evidence_description,
              evidence_code, evidence_file_name, evidence_stored_name,
              evidence_mime_type, evidence_size_bytes, evidence_sha256,
              evidence_duration_seconds, points_awarded, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
          `).run(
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
          const frozenElapsed = existingPm?.started_at_ms ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1e3)) : 0;
          targetDb.prepare(
            `UPDATE participant_missions
               SET status = 'Em andamento', submitted_at_ms = ?, elapsed_seconds = ?
               WHERE participant_id = ? AND mission_id = ?`
          ).run(nowMs, frozenElapsed, input.participantId, String(missionRow.id));
          const seqResult = await missionRepo.completeSequentialMission({
            participantId: input.participantId,
            missionId: String(missionRow.id),
            sourceType: "Miss\xE3o",
            sourceCompletionId: newId,
            nowMs
          });
          if (!seqResult.ok) {
            targetDb.prepare("DELETE FROM mission_completions WHERE id = ?").run(newId);
            deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
            return {
              ok: false,
              httpStatus: seqResult.httpStatus,
              code: seqResult.status,
              error: seqResult.message
            };
          }
          targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(seqResult.missionPointsAwarded, newId);
        } else {
          const extraRes = await missionRepo.completeExtraMission({
            participantId: input.participantId,
            missionId: String(missionRow.id),
            sourceCompletionId: newId,
            nowMs
          });
          if (!extraRes.ok) {
            targetDb.prepare("DELETE FROM mission_completions WHERE id = ?").run(newId);
            deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
            return {
              ok: false,
              httpStatus: extraRes.httpStatus,
              code: extraRes.code || "EXTRA_MISSION_ERROR",
              error: extraRes.error
            };
          }
          targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(extraRes.pointsAwarded, newId);
        }
      } catch (err) {
        deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
        if (String(err?.message || "").includes("UNIQUE constraint failed")) {
          return {
            ok: false,
            httpStatus: 409,
            code: "EVIDENCE_ALREADY_SUBMITTED",
            error: "Voc\xEA j\xE1 possui uma evid\xEAncia ativa ou aprovada para esta miss\xE3o."
          };
        }
        throw err;
      }
      notifyPostMutation("Novo envio de evid\xEAncia com pontua\xE7\xE3o contabilizada");
      const created = targetDb.prepare("SELECT * FROM mission_completions WHERE id = ?").get(newId);
      return { ok: true, httpStatus: 201, data: mapValidationRow(created) };
    },
    async submitEvidenceBatch(input) {
      const storageDir = input.storageDir || EVIDENCE_STORAGE_DIR;
      const nowMs = input.nowMs ?? Date.now();
      const participantRow = targetDb.prepare("SELECT id, name, status FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1").get(input.participantId);
      if (!participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o de participante inv\xE1lida ou expirada."
        };
      }
      if (String(participantRow.status) === "Desclassificado") {
        return {
          ok: false,
          httpStatus: 403,
          code: "PARTICIPANT_DISQUALIFIED",
          error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
        };
      }
      const missionRow = targetDb.prepare("SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1").get(input.missionId);
      if (!missionRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: "MISSION_NOT_FOUND",
          error: "Miss\xE3o n\xE3o encontrada ou inativa."
        };
      }
      const availCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: "MISSION_NOT_AVAILABLE_YET",
          availableFrom: availCheck.availableFromIso,
          error: `Esta miss\xE3o ainda n\xE3o foi liberada. Aguarde a data e hor\xE1rio autorizados (${availCheck.availableFromIso}).`
        };
      }
      if (!Boolean(missionRow.requires_evidence)) {
        return {
          ok: false,
          httpStatus: 400,
          code: "EVIDENCE_NOT_REQUIRED",
          error: "Esta miss\xE3o n\xE3o exige o envio de evid\xEAncia por arquivo."
        };
      }
      const requiredEvidenceCount = Math.max(1, Number(missionRow.required_evidence_count || 1));
      if (requiredEvidenceCount <= 1) {
        return {
          ok: false,
          httpStatus: 400,
          code: "SINGLE_EVIDENCE_ONLY",
          error: "Esta miss\xE3o aceita apenas 1 arquivo de evid\xEAncia pela rota padr\xE3o de envio."
        };
      }
      if (!Array.isArray(input.files) || input.files.length !== requiredEvidenceCount) {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_EVIDENCE_COUNT",
          error: `Esta miss\xE3o exige exatamente ${requiredEvidenceCount} imagens na mesma submiss\xE3o (recebido: ${Array.isArray(input.files) ? input.files.length : 0}).`
        };
      }
      const rawEvType = String(missionRow.evidence_type || "print").toLowerCase();
      const requiredType = VALID_EVIDENCE_TYPES3.includes(
        rawEvType
      ) ? rawEvType : "print";
      if (requiredType === "text") {
        return {
          ok: false,
          httpStatus: 400,
          code: "TEXT_EVIDENCE_ONLY",
          error: "Esta miss\xE3o exige resposta em texto pela rota de submiss\xE3o de texto."
        };
      }
      const maxVideoSeconds = missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== void 0 ? Number(missionRow.max_video_seconds) : null;
      const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        if (rawComp === null || rawComp === void 0 || !Number.isInteger(Number(rawComp)) || Number(rawComp) <= 0) {
          return {
            ok: false,
            httpStatus: 500,
            code: "INVALID_CIRCUIT_SCORING",
            error: `A miss\xE3o oficial "${missionRow.title}" n\xE3o possui completion_points din\xE2mico v\xE1lido no banco.`
          };
        }
        completionPoints = Number(rawComp);
      } else {
        completionPoints = Number(missionRow.points || 0);
      }
      const validatedFiles = [];
      const seenBatchHashes = /* @__PURE__ */ new Set();
      for (let i = 0; i < input.files.length; i += 1) {
        const item = input.files[i];
        const check = validateAndDetectEvidenceFile({
          buffer: item.buffer,
          originalName: item.originalName,
          declaredMimeType: item.declaredMimeType,
          requiredType,
          maxVideoSeconds
        });
        if (!check.ok) {
          return {
            ok: false,
            httpStatus: check.httpStatus,
            code: check.code,
            error: `Imagem ${i + 1}: ${check.error}`
          };
        }
        if (seenBatchHashes.has(check.sha256)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "DUPLICATE_EVIDENCE_FILE_IN_BATCH",
            error: "As imagens enviadas devem ser diferentes entre si. Envie registros distintos no mesmo lote."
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
          durationSeconds: check.durationSeconds
        });
      }
      const writtenStoredNames = [];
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
      } catch (writeErr) {
        cleanupWrittenFiles();
        return {
          ok: false,
          httpStatus: 500,
          code: "STORAGE_WRITE_ERROR",
          error: `Falha ao armazenar os arquivos de evid\xEAncia: ${writeErr?.message || "erro de escrita"}.`
        };
      }
      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const evidenceCode = `EV-${String(nowMs).slice(-6)}`;
      const nowIso = new Date(nowMs).toISOString();
      const nowStr = formatNowBr3(nowMs);
      const firstFile = validatedFiles[0];
      const description = (input.description || "").trim() || `Conjunto com ${validatedFiles.length} imagens enviadas: ${validatedFiles.map((f) => f.safeDisplayName).join(", ")}`;
      const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
      const allowSharedEvidence = Boolean(missionRow.allow_shared_evidence);
      const participantName = input.participantName || String(participantRow.name);
      try {
        if (isOfficial && Number(missionRow.sequence_order) > 1) {
          const seqOrder = Number(missionRow.sequence_order);
          const prevMission = targetDb.prepare(
            "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
          ).get(missionTrackKey, seqOrder - 1);
          if (prevMission) {
            const prevCompleteTx = findActiveTransactionByEventKeys(
              input.participantId,
              [
                `COMPLETE:${input.participantId}:${prevMission.id}`,
                `COMPLETE:${input.participantId}:${prevMission.id}:POST_SIM_REV`
              ],
              targetDb
            );
            const prevPm = targetDb.prepare(
              "SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
            ).get(input.participantId, prevMission.id);
            if (!prevCompleteTx && (!prevPm || prevPm.status !== "Conclu\xEDda")) {
              cleanupWrittenFiles();
              return {
                ok: false,
                httpStatus: 403,
                code: "MISSION_LOCKED",
                error: `Bloqueio sequencial: conclua a etapa 0${seqOrder - 1} antes de enviar evid\xEAncias desta miss\xE3o.`
              };
            }
          }
        }
        const existingCompleteTx = findActiveTransactionByEventKeys(
          input.participantId,
          [
            `COMPLETE:${input.participantId}:${input.missionId}`,
            `COMPLETE:${input.participantId}:${input.missionId}:POST_SIM_REV`
          ],
          targetDb
        );
        const existingPm = targetDb.prepare(
          "SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
        ).get(input.participantId, input.missionId);
        const existingSubmission = targetDb.prepare(
          "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
        ).get(input.participantId, input.missionId);
        if (existingCompleteTx || existingPm && existingPm.status === "Conclu\xEDda" || existingSubmission) {
          cleanupWrittenFiles();
          return {
            ok: false,
            httpStatus: 409,
            code: "EVIDENCE_ALREADY_SUBMITTED",
            error: existingSubmission?.status === "Pendente" ? "Voc\xEA j\xE1 enviou uma evid\xEAncia para esta miss\xE3o e ela est\xE1 aguardando valida\xE7\xE3o." : "Esta miss\xE3o j\xE1 foi conclu\xEDda e validada anteriormente."
          };
        }
        for (let i = 0; i < validatedFiles.length; i += 1) {
          const vf = validatedFiles[i];
          const sameReuse = targetDb.prepare(
            `SELECT id, mission_title FROM mission_completions
               WHERE evidence_sha256 = ? AND participant_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1`
          ).get(vf.sha256, input.participantId) || targetDb.prepare(
            `SELECT mc.id, mc.mission_title FROM mission_completion_files mcf
                 INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
                 WHERE mcf.sha256 = ? AND mc.participant_id = ? AND mc.status IN ('Pendente', 'Aprovada') LIMIT 1`
          ).get(vf.sha256, input.participantId);
          if (sameReuse) {
            cleanupWrittenFiles();
            return {
              ok: false,
              httpStatus: 409,
              code: "DUPLICATE_EVIDENCE_FILE",
              error: `Imagem ${i + 1}: Este arquivo j\xE1 foi utilizado por voc\xEA na miss\xE3o "${sameReuse.mission_title}". Envie uma evid\xEAncia in\xE9dita.`
            };
          }
          const otherReuse = targetDb.prepare(
            `SELECT id, mission_id FROM mission_completions
               WHERE evidence_sha256 = ? AND participant_id != ? AND status IN ('Pendente', 'Aprovada') LIMIT 1`
          ).get(vf.sha256, input.participantId) || targetDb.prepare(
            `SELECT mc.id, mc.mission_id FROM mission_completion_files mcf
                 INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
                 WHERE mcf.sha256 = ? AND mc.participant_id != ? AND mc.status IN ('Pendente', 'Aprovada') LIMIT 1`
          ).get(vf.sha256, input.participantId);
          if (otherReuse && !(allowSharedEvidence && otherReuse.mission_id === String(missionRow.id))) {
            cleanupWrittenFiles();
            return {
              ok: false,
              httpStatus: 409,
              code: "DUPLICATE_EVIDENCE_FILE",
              error: `Imagem ${i + 1}: Este arquivo j\xE1 foi enviado anteriormente em outra submiss\xE3o.`
            };
          }
        }
        targetDb.prepare(`
            INSERT INTO mission_completions (
              id, participant_id, participant_name, mission_id, mission_title,
              startup_id, startup_name, submitted_at, evidence_description,
              evidence_code, evidence_file_name, evidence_stored_name,
              evidence_mime_type, evidence_size_bytes, evidence_sha256,
              evidence_duration_seconds, points_awarded, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
          `).run(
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
          targetDb.prepare(
            `INSERT INTO mission_completion_files (
                 id, completion_id, file_order, file_name, stored_name,
                 mime_type, size_bytes, sha256, duration_seconds, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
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
          const frozenElapsed = existingPm?.started_at_ms ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1e3)) : 0;
          targetDb.prepare(
            `UPDATE participant_missions
               SET status = 'Em andamento', submitted_at_ms = ?, elapsed_seconds = ?
               WHERE participant_id = ? AND mission_id = ?`
          ).run(nowMs, frozenElapsed, input.participantId, String(missionRow.id));
          const seqResult = await missionRepo.completeSequentialMission({
            participantId: input.participantId,
            missionId: String(missionRow.id),
            sourceType: "Miss\xE3o",
            sourceCompletionId: newId,
            nowMs
          });
          if (!seqResult.ok) {
            targetDb.prepare("DELETE FROM mission_completion_files WHERE completion_id = ?").run(newId);
            targetDb.prepare("DELETE FROM mission_completions WHERE id = ?").run(newId);
            cleanupWrittenFiles();
            return {
              ok: false,
              httpStatus: seqResult.httpStatus,
              code: seqResult.status,
              error: seqResult.message
            };
          }
          targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(seqResult.missionPointsAwarded, newId);
        } else {
          const extraRes = await missionRepo.completeExtraMission({
            participantId: input.participantId,
            missionId: String(missionRow.id),
            sourceCompletionId: newId,
            nowMs
          });
          if (!extraRes.ok) {
            targetDb.prepare("DELETE FROM mission_completion_files WHERE completion_id = ?").run(newId);
            targetDb.prepare("DELETE FROM mission_completions WHERE id = ?").run(newId);
            cleanupWrittenFiles();
            return {
              ok: false,
              httpStatus: extraRes.httpStatus,
              code: extraRes.code || "EXTRA_MISSION_ERROR",
              error: extraRes.error
            };
          }
          targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(extraRes.pointsAwarded, newId);
        }
      } catch (err) {
        cleanupWrittenFiles();
        if (String(err?.message || "").includes("UNIQUE constraint failed")) {
          return {
            ok: false,
            httpStatus: 409,
            code: "EVIDENCE_ALREADY_SUBMITTED",
            error: "Voc\xEA j\xE1 possui uma evid\xEAncia ativa ou aprovada para esta miss\xE3o."
          };
        }
        throw err;
      }
      notifyPostMutation("Novo envio em lote de evid\xEAncias com pontua\xE7\xE3o contabilizada");
      const created = targetDb.prepare("SELECT * FROM mission_completions WHERE id = ?").get(newId);
      const filesMap = getEvidenceFilesForCompletions([newId], targetDb);
      return { ok: true, httpStatus: 201, data: mapValidationRow(created, filesMap.get(newId)) };
    },
    async listParticipantEvidences(participantId) {
      const rows = targetDb.prepare("SELECT * FROM mission_completions WHERE participant_id = ? ORDER BY rowid DESC").all(participantId);
      const filesMap = getEvidenceFilesForCompletions(
        rows.map((r) => String(r.id)),
        targetDb
      );
      return rows.map((r) => mapValidationRow(r, filesMap.get(String(r.id))));
    },
    async getEvidenceFileForDownload(completionId) {
      const row = targetDb.prepare("SELECT * FROM mission_completions WHERE id = ? LIMIT 1").get(completionId);
      if (!row || !row.evidence_stored_name) return null;
      return {
        completionId: String(row.id),
        participantId: String(row.participant_id),
        storedName: String(row.evidence_stored_name),
        displayFileName: String(row.evidence_file_name || "evidencia"),
        mimeType: String(row.evidence_mime_type || "application/octet-stream")
      };
    },
    async getEvidenceBatchFileForDownload(completionId, fileId) {
      const row = targetDb.prepare(
        `SELECT mcf.id, mcf.completion_id, mcf.file_name, mcf.stored_name, mcf.mime_type,
                  mc.participant_id
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.completion_id = ? AND mcf.id = ?
           LIMIT 1`
      ).get(completionId, fileId);
      if (!row || !row.stored_name) return null;
      return {
        completionId: String(row.completion_id),
        participantId: String(row.participant_id),
        storedName: String(row.stored_name),
        displayFileName: String(row.file_name || "evidencia"),
        mimeType: String(row.mime_type || "application/octet-stream")
      };
    },
    async listAdminValidations() {
      return getEnrichedAdminValidationsFromSqlite(targetDb);
    },
    async submitTextValidation(input) {
      const nowMs = input.nowMs ?? Date.now();
      const participantRow = targetDb.prepare("SELECT id, name, status FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1").get(input.participantId);
      if (!participantRow) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o de participante inv\xE1lida."
        };
      }
      if (String(participantRow.status) === "Desclassificado") {
        return {
          ok: false,
          httpStatus: 403,
          code: "PARTICIPANT_DISQUALIFIED",
          error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
        };
      }
      await missionRepo.ensureParticipantFirstMissionUnlocked(input.participantId, nowMs);
      const missionRow = targetDb.prepare("SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1").get(input.missionId);
      if (!missionRow) {
        return { ok: false, httpStatus: 404, error: "Miss\xE3o n\xE3o encontrada ou inativa." };
      }
      const availCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
      if (availCheck.blocked) {
        return {
          ok: false,
          httpStatus: 403,
          code: "MISSION_NOT_AVAILABLE_YET",
          availableFrom: availCheck.availableFromIso,
          error: `Esta miss\xE3o ainda n\xE3o foi liberada. Aguarde a data e hor\xE1rio autorizados (${availCheck.availableFromIso}).`
        };
      }
      const evType = String(missionRow.evidence_type || "").toLowerCase();
      if (Boolean(missionRow.requires_evidence) && evType !== "text") {
        return {
          ok: false,
          httpStatus: 400,
          status: "EVIDENCE_REQUIRED",
          code: "EVIDENCE_REQUIRED",
          error: `A miss\xE3o "${missionRow.title}" exige o envio de arquivo de evid\xEAncia pela rota oficial de upload.`
        };
      }
      const rawTextEvidence = String(input.evidenceDescription || "").trim();
      if (evType === "text" && rawTextEvidence.length < 5) {
        return {
          ok: false,
          httpStatus: 400,
          code: "TEXT_EVIDENCE_REQUIRED",
          error: "Escreva uma resposta em texto v\xE1lida (m\xEDnimo de 5 caracteres) para concluir esta miss\xE3o."
        };
      }
      const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
      const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
      let completionPoints = 0;
      if (isOfficial) {
        const rawComp = missionRow.completion_points;
        if (rawComp === null || rawComp === void 0 || !Number.isInteger(Number(rawComp)) || Number(rawComp) <= 0) {
          return {
            ok: false,
            httpStatus: 500,
            code: "INVALID_CIRCUIT_SCORING",
            error: `A miss\xE3o oficial "${missionRow.title}" n\xE3o possui completion_points din\xE2mico v\xE1lido no banco.`
          };
        }
        completionPoints = Number(rawComp);
      } else {
        completionPoints = Number(missionRow.points || 0);
      }
      const newId = `val-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      const nowStr = formatNowBr3(nowMs);
      const evidenceDescription = rawTextEvidence || "Registro enviado para valida\xE7\xE3o";
      const evidenceCode = String(input.evidenceCode || `EV-${String(nowMs).slice(-6)}`).trim();
      const participantName = input.participantName || String(participantRow.name);
      if (isOfficial && Number(missionRow.sequence_order) > 1) {
        const seqOrder = Number(missionRow.sequence_order);
        const prevMission = targetDb.prepare(
          "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
        ).get(missionTrackKey, seqOrder - 1);
        if (prevMission) {
          const prevCompleteTx = findActiveTransactionByEventKeys(
            input.participantId,
            [
              `COMPLETE:${input.participantId}:${prevMission.id}`,
              `COMPLETE:${input.participantId}:${prevMission.id}:POST_SIM_REV`
            ],
            targetDb
          );
          const prevPm = targetDb.prepare(
            "SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
          ).get(input.participantId, prevMission.id);
          if (!prevCompleteTx && (!prevPm || prevPm.status !== "Conclu\xEDda")) {
            return {
              ok: false,
              httpStatus: 403,
              code: "MISSION_LOCKED",
              error: `Bloqueio sequencial: conclua e aguarde a aprova\xE7\xE3o da Miss\xE3o 0${seqOrder - 1} antes de enviar evid\xEAncias desta miss\xE3o.`
            };
          }
        }
      }
      const existingCompleteTx = findActiveTransactionByEventKeys(
        input.participantId,
        [
          `COMPLETE:${input.participantId}:${input.missionId}`,
          `COMPLETE:${input.participantId}:${input.missionId}:POST_SIM_REV`
        ],
        targetDb
      );
      const existingPm = targetDb.prepare(
        "SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
      ).get(input.participantId, input.missionId);
      const existingSubmission = targetDb.prepare(
        "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
      ).get(input.participantId, input.missionId);
      if (existingCompleteTx || existingPm && existingPm.status === "Conclu\xEDda" || existingSubmission) {
        return {
          ok: false,
          httpStatus: 409,
          code: "EVIDENCE_ALREADY_SUBMITTED",
          error: existingSubmission?.status === "Pendente" ? "Voc\xEA j\xE1 possui uma valida\xE7\xE3o pendente para esta miss\xE3o." : "Esta miss\xE3o j\xE1 foi conclu\xEDda e validada anteriormente."
        };
      }
      targetDb.prepare(`
          INSERT INTO mission_completions (
            id, participant_id, participant_name, mission_id, mission_title,
            startup_id, startup_name, submitted_at, evidence_description,
            evidence_code, points_awarded, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
        `).run(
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
        const frozenElapsed = existingPm?.started_at_ms ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1e3)) : 0;
        targetDb.prepare(
          `UPDATE participant_missions
             SET status = 'Em andamento', submitted_at_ms = ?, elapsed_seconds = ?
             WHERE participant_id = ? AND mission_id = ?`
        ).run(nowMs, frozenElapsed, input.participantId, String(missionRow.id));
        const seqResult = await missionRepo.completeSequentialMission({
          participantId: input.participantId,
          missionId: String(missionRow.id),
          sourceType: "Miss\xE3o",
          sourceCompletionId: newId,
          nowMs
        });
        if (!seqResult.ok) {
          targetDb.prepare("DELETE FROM mission_completions WHERE id = ?").run(newId);
          return {
            ok: false,
            httpStatus: seqResult.httpStatus,
            code: seqResult.status,
            error: seqResult.message
          };
        }
        targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(seqResult.missionPointsAwarded, newId);
      } else {
        const extraRes = await missionRepo.completeExtraMission({
          participantId: input.participantId,
          missionId: String(missionRow.id),
          sourceCompletionId: newId,
          nowMs
        });
        if (!extraRes.ok) {
          targetDb.prepare("DELETE FROM mission_completions WHERE id = ?").run(newId);
          return {
            ok: false,
            httpStatus: extraRes.httpStatus,
            code: extraRes.code || "EXTRA_MISSION_ERROR",
            error: extraRes.error
          };
        }
        targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(extraRes.pointsAwarded, newId);
      }
      notifyPostMutation("Novo envio de evid\xEAncia em texto com pontua\xE7\xE3o contabilizada");
      const created = targetDb.prepare("SELECT * FROM mission_completions WHERE id = ?").get(newId);
      return { ok: true, httpStatus: 201, data: mapValidationRow(created) };
    },
    async reviewValidation(input) {
      const normalizedRejectionReason = typeof input.rejectionReason === "string" && input.rejectionReason.trim().length > 0 ? input.rejectionReason.trim().slice(0, 500) : null;
      if (input.decision !== "Aprovada" && input.decision !== "Rejeitada") {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_DECISION",
          error: 'Decis\xE3o inv\xE1lida. Utilize "Aprovada" ou "Rejeitada".'
        };
      }
      if (input.decision === "Rejeitada" && !normalizedRejectionReason) {
        return {
          ok: false,
          httpStatus: 400,
          code: "REJECTION_REASON_REQUIRED",
          error: "Justificativa administrativa obrigat\xF3ria para rejeitar e estornar uma evid\xEAncia."
        };
      }
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nowBrStr = formatNowBr3(nowMs);
      const row = targetDb.prepare("SELECT * FROM mission_completions WHERE id = ?").get(input.validationId);
      if (!row) {
        return { ok: false, httpStatus: 404, error: "Item de valida\xE7\xE3o n\xE3o encontrado" };
      }
      const item = mapValidationRow(row);
      if (input.decision === "Aprovada") {
        if (item.status === "Aprovada") {
          return {
            ok: false,
            httpStatus: 409,
            code: "VALIDATION_ALREADY_APPROVED",
            error: "Esta evid\xEAncia j\xE1 foi conferida e aprovada anteriormente."
          };
        }
        if (item.status === "Rejeitada") {
          return {
            ok: false,
            httpStatus: 409,
            code: "VALIDATION_ALREADY_REJECTED",
            error: "Esta evid\xEAncia j\xE1 foi rejeitada e estornada e n\xE3o pode ser aprovada."
          };
        }
        const claimResult = targetDb.prepare(
          `UPDATE mission_completions
             SET status = 'Aprovada', reviewed_by = ?, reviewed_at = ?
             WHERE id = ? AND status = 'Pendente'`
        ).run(input.adminReviewer, nowIso, input.validationId);
        if (Number(claimResult.changes) === 0) {
          return {
            ok: false,
            httpStatus: 409,
            code: "VALIDATION_ALREADY_REVIEWED",
            error: "Este item de confer\xEAncia j\xE1 foi revisado anteriormente."
          };
        }
        if (options.onPostMutation) {
          options.onPostMutation(`Confer\xEAncia administrativa aprovada (${item.missionTitle})`);
        }
        return { ok: true, httpStatus: 200, data: getEnrichedAdminValidationsFromSqlite(targetDb) };
      }
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        const lockedRow = targetDb.prepare("SELECT * FROM mission_completions WHERE id = ? LIMIT 1").get(input.validationId);
        if (!lockedRow) {
          targetDb.exec("ROLLBACK;");
          return { ok: false, httpStatus: 404, error: "Item de valida\xE7\xE3o n\xE3o encontrado." };
        }
        if (String(lockedRow.status) === "Rejeitada" || lockedRow.reversed_at) {
          targetDb.exec("ROLLBACK;");
          return {
            ok: false,
            httpStatus: 409,
            code: "VALIDATION_ALREADY_REJECTED",
            error: "Esta evid\xEAncia j\xE1 foi rejeitada e estornada anteriormente."
          };
        }
        const participantRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(item.participantId);
        if (!participantRow) {
          targetDb.exec("ROLLBACK;");
          return { ok: false, httpStatus: 404, error: "Participante associado n\xE3o encontrado." };
        }
        const missionRow = targetDb.prepare("SELECT id, title, sequence_order FROM missions WHERE id = ? LIMIT 1").get(item.missionId);
        let targetTxs = targetDb.prepare(
          `SELECT id, source_type, source_title, points_delta, event_key, mission_id
             FROM points_transactions
             WHERE participant_id = ?
               AND source_completion_id = ?
               AND points_delta > 0
               AND source_type IN ('Miss\xE3o', 'QR Code')
             ORDER BY rowid ASC`
        ).all(item.participantId, input.validationId);
        if (targetTxs.length === 0) {
          const isSeqOne = missionRow?.sequence_order === 1;
          const legacyCandidates = targetDb.prepare(
            `SELECT id, source_type, source_title, points_delta, event_key, mission_id
               FROM points_transactions
               WHERE participant_id = ?
                 AND mission_id = ?
                 AND points_delta > 0
                 AND source_type IN ('Miss\xE3o', 'QR Code')
               ORDER BY rowid ASC`
          ).all(item.participantId, item.missionId);
          targetTxs = legacyCandidates.filter((tx) => {
            const key = String(tx.event_key || "");
            if (key.startsWith("COMPLETE:") || key.startsWith("SPEED_BONUS:")) return true;
            if (isSeqOne && (key.startsWith("UNLOCK:") || key.startsWith("UNLOCK_VALIDATED:"))) {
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
          const alreadyReversed = targetDb.prepare("SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1").get(reversalEventKey);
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
          if (String(origTx.event_key || "").startsWith("COMPLETE:")) {
            reversedCompletionCount = 1;
          }
          const revTxId = `tx-rev-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
          targetDb.prepare(
            `INSERT INTO points_transactions (
                 id, participant_id, participant_name, source_type, source_title,
                 points_delta, previous_balance, new_balance, created_at, created_at_ms,
                 event_key, mission_id, source_completion_id
               ) VALUES (?, ?, ?, 'Ajuste Administrativo', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            revTxId,
            item.participantId,
            String(participantRow.name),
            `Estorno de evid\xEAncia irregular (${item.missionTitle}): ${normalizedRejectionReason}`,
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
        targetDb.prepare("UPDATE participants SET points = ?, completed_missions_count = ? WHERE id = ?").run(runningBalance, updatedCompletedCount, item.participantId);
        targetDb.prepare(
          `UPDATE mission_completions
             SET status = 'Rejeitada',
                 rejection_reason = ?,
                 reviewed_by = ?,
                 reviewed_at = ?,
                 reversed_points = ?,
                 reversed_at = ?
             WHERE id = ?`
        ).run(
          normalizedRejectionReason,
          input.adminReviewer,
          nowIso,
          totalEffectiveReversed,
          nowIso,
          input.validationId
        );
        targetDb.exec("COMMIT;");
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        throw err;
      }
      notifyPostMutation(`Estorno administrativo de evid\xEAncia irregular (${item.missionTitle})`);
      return { ok: true, httpStatus: 200, data: getEnrichedAdminValidationsFromSqlite(targetDb) };
    }
  };
}

// server/repositories/evidenceValidation/evidenceValidationRepository.ts
var cachedSqliteRepo4 = null;
var cachedPgRepo4 = null;
function getEvidenceValidationRepository(env = process.env, sqliteOptions) {
  const driver = resolveDbDriver(env);
  if (driver === "postgres") {
    if (!cachedPgRepo4) {
      cachedPgRepo4 = createPgEvidenceValidationRepository(getPgPool(env));
    }
    return cachedPgRepo4;
  }
  if (sqliteOptions) {
    return createSqliteEvidenceValidationRepository(sqliteOptions);
  }
  if (!cachedSqliteRepo4) {
    cachedSqliteRepo4 = createSqliteEvidenceValidationRepository();
  }
  return cachedSqliteRepo4;
}

// server/repositories/rankingHomologation/rankingHomologationRepository.sqlite.ts
import crypto4 from "node:crypto";
function computeSqliteHomologationSnapshot(targetDb, scope, eventDate) {
  if (scope === "GERAL") {
    const ranking = targetDb.prepare(
      `SELECT id, name, nickname, points, ranking_position, completed_missions_count
           FROM participants
           WHERE UPPER(role) = 'PARTICIPANT' AND status = 'Ativo'
           ORDER BY points DESC, completed_missions_count DESC, id ASC`
    ).all().map((row, idx) => ({
      participantId: row.id,
      participantName: row.name,
      points: Number(row.points || 0),
      position: idx + 1
    }));
    const leader2 = ranking[0] || null;
    const leaderEvidences = leader2 ? targetDb.prepare(
      `SELECT id, mission_id, status, points_awarded, reversed_points
               FROM mission_completions
               WHERE participant_id = ?
               ORDER BY id ASC`
    ).all(leader2.participantId) : [];
    const evidenceSummary2 = {
      total: leaderEvidences.length,
      approved: leaderEvidences.filter((e) => e.status === "Aprovada").length,
      pending: leaderEvidences.filter((e) => e.status === "Pendente").length,
      rejected: leaderEvidences.filter((e) => e.status === "Rejeitada").length
    };
    const canonicalPayload2 = {
      scope: "GERAL",
      eventDate: null,
      leader: leader2,
      topThree: ranking.slice(0, 3),
      leaderEvidences: leaderEvidences.map((e) => ({
        id: e.id,
        missionId: e.mission_id,
        status: e.status,
        pointsAwarded: Number(e.points_awarded || 0),
        reversedPoints: Number(e.reversed_points || 0)
      }))
    };
    const dataFingerprint2 = crypto4.createHash("sha256").update(JSON.stringify(canonicalPayload2)).digest("hex");
    return {
      scope: "GERAL",
      eventDate: null,
      leader: leader2,
      evidenceSummary: evidenceSummary2,
      dataFingerprint: dataFingerprint2
    };
  }
  const dayConfig = DAILY_AWARD_DAYS.find((d) => d.eventDate === eventDate);
  if (!dayConfig) {
    return {
      scope: "DIARIO",
      eventDate,
      leader: null,
      evidenceSummary: { total: 0, approved: 0, pending: 0, rejected: 0 },
      dataFingerprint: crypto4.createHash("sha256").update(JSON.stringify({ scope: "DIARIO", eventDate, leader: null })).digest("hex")
    };
  }
  const liveDayRanking = computeLiveDailyRanking(targetDb, dayConfig);
  const topEntry = liveDayRanking[0] || null;
  let leader = null;
  if (topEntry) {
    const pRow = targetDb.prepare("SELECT name FROM participants WHERE id = ? LIMIT 1").get(topEntry.participantId);
    leader = {
      participantId: topEntry.participantId,
      participantName: pRow?.name || topEntry.displayName,
      points: topEntry.dailyPoints,
      position: topEntry.position,
      lastMissionCompletedAtMs: topEntry.lastMissionCompletedAtMs
    };
  }
  const dayMissionIds = leader ? targetDb.prepare(
    `SELECT DISTINCT mission_id
             FROM points_transactions
             WHERE participant_id = ?
               AND mission_id IS NOT NULL
               AND created_at_ms IS NOT NULL
               AND created_at_ms >= ?
               AND created_at_ms < ?`
  ).all(leader.participantId, dayConfig.dayStartMs, dayConfig.scheduledCloseAtMs).map((r) => r.mission_id) : [];
  const leaderDayEvidences = leader && dayMissionIds.length > 0 ? targetDb.prepare(
    `SELECT id, mission_id, status, points_awarded, reversed_points
               FROM mission_completions
               WHERE participant_id = ?
                 AND mission_id IN (${dayMissionIds.map(() => "?").join(",")})
               ORDER BY id ASC`
  ).all(leader.participantId, ...dayMissionIds) : [];
  const evidenceSummary = {
    total: leaderDayEvidences.length,
    approved: leaderDayEvidences.filter((e) => e.status === "Aprovada").length,
    pending: leaderDayEvidences.filter((e) => e.status === "Pendente").length,
    rejected: leaderDayEvidences.filter((e) => e.status === "Rejeitada").length
  };
  const canonicalPayload = {
    scope: "DIARIO",
    eventDate: dayConfig.eventDate,
    leader,
    topThree: liveDayRanking.slice(0, 3).map((e) => ({
      participantId: e.participantId,
      dailyPoints: e.dailyPoints,
      position: e.position,
      lastMissionCompletedAtMs: e.lastMissionCompletedAtMs
    })),
    leaderEvidences: leaderDayEvidences.map((e) => ({
      id: e.id,
      missionId: e.mission_id,
      status: e.status,
      pointsAwarded: Number(e.points_awarded || 0),
      reversedPoints: Number(e.reversed_points || 0)
    }))
  };
  const dataFingerprint = crypto4.createHash("sha256").update(JSON.stringify(canonicalPayload)).digest("hex");
  return {
    scope: "DIARIO",
    eventDate: dayConfig.eventDate,
    leader,
    evidenceSummary,
    dataFingerprint
  };
}
function revalidateSqliteHomologations(targetDb, triggerReason) {
  const activeRows = targetDb.prepare("SELECT * FROM winner_homologations WHERE status = 'Homologado'").all();
  if (activeRows.length === 0) return 0;
  let invalidatedCount = 0;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  for (const row of activeRows) {
    const scope = String(row.scope);
    const eventDate = row.event_date ? String(row.event_date) : null;
    const savedFingerprint = String(row.data_fingerprint || "");
    const currentSnapshot = computeSqliteHomologationSnapshot(targetDb, scope, eventDate);
    if (currentSnapshot.dataFingerprint !== savedFingerprint) {
      targetDb.prepare(
        `UPDATE winner_homologations
           SET status = 'Invalidado',
               invalidated_reason = ?,
               invalidated_at = ?
           WHERE id = ? AND status = 'Homologado'`
      ).run(triggerReason, nowIso, String(row.id));
      invalidatedCount += 1;
    }
  }
  return invalidatedCount;
}
function createSqliteRankingHomologationRepository(targetDb = db) {
  const missionRepo = createSqliteMissionEngineRepository(targetDb);
  return {
    driver: "sqlite",
    async getPublicRanking(currentUserId) {
      return getPublicRankingFromDb(currentUserId);
    },
    async listTransactions() {
      const rows = targetDb.prepare("SELECT * FROM points_transactions ORDER BY rowid DESC").all();
      return rows.map(mapTransactionRow);
    },
    async getParticipantReservation(participantId) {
      const targetRow = targetDb.prepare("SELECT id FROM participants WHERE id = ? LIMIT 1").get(participantId);
      if (!targetRow) {
        return { ok: false, httpStatus: 404, error: "Participante n\xE3o encontrado." };
      }
      ensureParticipantFirstMissionUnlockedInDb(participantId);
      return {
        ok: true,
        httpStatus: 200,
        data: calculateParticipantReservedPoints(participantId)
      };
    },
    async adjustParticipantPoints(input) {
      const targetRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(input.participantId);
      if (!targetRow) {
        return { ok: false, httpStatus: 404, error: "Participante n\xE3o encontrado." };
      }
      const currentPoints = Number(targetRow.points || 0);
      const numericDelta = Math.trunc(Number(input.pointsDelta) || 0);
      if (numericDelta === 0) {
        return {
          ok: false,
          httpStatus: 400,
          error: "Informe um delta de pontua\xE7\xE3o diferente de zero."
        };
      }
      if (numericDelta > 0) {
        ensureParticipantFirstMissionUnlockedInDb(input.participantId);
        const reservation = calculateParticipantReservedPoints(input.participantId);
        if (currentPoints >= MAX_PARTICIPANT_POINTS) {
          return {
            ok: false,
            httpStatus: 400,
            code: "MAX_POINTS_LIMIT_REACHED",
            error: `Limite global atingido: o participante j\xE1 possui ${MAX_PARTICIPANT_POINTS} pontos (pontua\xE7\xE3o m\xE1xima permitida).`,
            extra: {
              currentPoints,
              maxPoints: MAX_PARTICIPANT_POINTS,
              reservation
            }
          };
        }
        if (numericDelta > reservation.freeMargin) {
          return {
            ok: false,
            httpStatus: 400,
            code: "POINTS_RESERVED_FOR_MISSIONS",
            error: `Ajuste administrativo positivo bloqueado: existem ${reservation.totalReservedPoints} pontos reservados para as miss\xF5es e b\xF4nus de velocidade planejados. Saldo livre dispon\xEDvel para ajustes: ${reservation.freeMargin} ponto(s) (m\xE1ximo permitido: +${reservation.freeMargin}).`,
            extra: {
              currentPoints,
              totalReservedPoints: reservation.totalReservedPoints,
              freeMargin: reservation.freeMargin,
              requestedDelta: numericDelta,
              maxPoints: MAX_PARTICIPANT_POINTS,
              reservation
            }
          };
        }
      }
      if (numericDelta < 0 && currentPoints <= 0) {
        return {
          ok: false,
          httpStatus: 400,
          code: "MIN_POINTS_LIMIT_REACHED",
          error: "O participante j\xE1 possui 0 pontos. Ajustes negativos n\xE3o podem reduzir o saldo abaixo de zero."
        };
      }
      await missionRepo.creditPoints({
        participantId: input.participantId,
        pointsDelta: numericDelta,
        sourceType: "Ajuste Administrativo",
        sourceTitle: input.reason || "Ajuste manual de auditoria",
        nowMs: input.nowMs
      });
      revalidateSqliteHomologations(targetDb, "Ajuste administrativo manual de pontua\xE7\xE3o");
      const transactions = targetDb.prepare("SELECT * FROM points_transactions ORDER BY rowid DESC").all().map(mapTransactionRow);
      return {
        ok: true,
        httpStatus: 200,
        data: {
          publicRanking: getPublicRankingFromDb(),
          transactions,
          reservation: calculateParticipantReservedPoints(input.participantId)
        }
      };
    },
    async ensureDailyRankingsClosedUpTo(nowMs) {
      return ensureDailyRankingsClosedUpTo(targetDb, nowMs);
    },
    async getDailyRankings(options) {
      return getDailyRankingsFromDb(targetDb, options);
    },
    async disqualifyParticipant(input) {
      const normalizedReason = typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";
      if (normalizedReason.length < 5) {
        return {
          ok: false,
          httpStatus: 400,
          code: "DISQUALIFICATION_REASON_REQUIRED",
          error: "Informe uma justificativa administrativa obrigat\xF3ria (m\xEDnimo de 5 caracteres) para desclassifica\xE7\xE3o."
        };
      }
      if (input.confirmed !== true) {
        return {
          ok: false,
          httpStatus: 400,
          code: "DISQUALIFICATION_CONFIRMATION_REQUIRED",
          error: "A desclassifica\xE7\xE3o exige confirma\xE7\xE3o administrativa expl\xEDcita."
        };
      }
      const targetRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? AND UPPER(role) = 'PARTICIPANT' LIMIT 1").get(input.participantId);
      if (!targetRow) {
        return { ok: false, httpStatus: 404, error: "Participante n\xE3o encontrado." };
      }
      if (String(targetRow.status) === "Desclassificado") {
        return {
          ok: false,
          httpStatus: 409,
          code: "ALREADY_DISQUALIFIED",
          error: "Este participante j\xE1 est\xE1 desclassificado."
        };
      }
      const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        targetDb.prepare(
          `UPDATE participants
             SET status = 'Desclassificado',
                 disqualified_at = ?,
                 disqualified_by = ?,
                 disqualification_reason = ?
             WHERE id = ? AND UPPER(role) = 'PARTICIPANT'`
        ).run(nowIso, input.adminActor, normalizedReason, input.participantId);
        targetDb.exec("COMMIT;");
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        throw err;
      }
      if (targetDb === db) {
        recalculateRankingsInDb();
      }
      revalidateSqliteHomologations(
        targetDb,
        `Desclassifica\xE7\xE3o administrativa de ${String(targetRow.name)}`
      );
      const updatedRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(input.participantId);
      return {
        ok: true,
        httpStatus: 200,
        data: {
          ok: true,
          participant: mapParticipantRow(updatedRow),
          publicRanking: getPublicRankingFromDb(),
          dailyRankings: getDailyRankingsFromDb(targetDb)
        }
      };
    },
    async listHomologationsWithSnapshots() {
      const rows = targetDb.prepare("SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC").all().map(mapHomologationRow);
      const generalSnapshot = computeSqliteHomologationSnapshot(targetDb, "GERAL", null);
      const dailySnapshots = DAILY_AWARD_DAYS.map((day) => ({
        ...computeSqliteHomologationSnapshot(targetDb, "DIARIO", day.eventDate),
        eventDate: day.eventDate,
        dayLabel: day.dayLabel
      }));
      return {
        homologations: rows,
        snapshots: {
          general: generalSnapshot,
          daily: dailySnapshots
        }
      };
    },
    async createHomologation(input) {
      if (input.scope !== "GERAL" && input.scope !== "DIARIO") {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_HOMOLOGATION_SCOPE",
          error: 'Escopo inv\xE1lido. Utilize "GERAL" ou "DIARIO".'
        };
      }
      const normalizedEventDate = input.scope === "DIARIO" && typeof input.eventDate === "string" ? input.eventDate.trim() : null;
      if (input.scope === "DIARIO" && !DAILY_AWARD_DAYS.some((d) => d.eventDate === normalizedEventDate)) {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_EVENT_DATE",
          error: "Data do ranking di\xE1rio inv\xE1lida ou n\xE3o cadastrada no evento."
        };
      }
      if (input.conferenceCompleted !== true) {
        return {
          ok: false,
          httpStatus: 400,
          code: "CONFERENCE_CONFIRMATION_REQUIRED",
          error: "\xC9 obrigat\xF3rio confirmar que a confer\xEAncia das evid\xEAncias foi conclu\xEDda antes de homologar."
        };
      }
      if (targetDb === db) {
        recalculateRankingsInDb();
      }
      const snapshot = computeSqliteHomologationSnapshot(
        targetDb,
        input.scope,
        normalizedEventDate
      );
      if (!snapshot.leader) {
        return {
          ok: false,
          httpStatus: 400,
          code: "NO_ELIGIBLE_LEADER",
          error: "N\xE3o h\xE1 participante eleg\xEDvel em 1\xBA lugar para homologa\xE7\xE3o neste ranking."
        };
      }
      if (input.participantId && input.participantId !== snapshot.leader.participantId) {
        return {
          ok: false,
          httpStatus: 409,
          code: "LEADER_CHANGED",
          error: "A classifica\xE7\xE3o mudou durante a confer\xEAncia: o participante informado n\xE3o \xE9 mais o atual 1\xBA colocado eleg\xEDvel. Atualize e confira o novo l\xEDder.",
          extra: { currentLeader: snapshot.leader }
        };
      }
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const newId = `hom-${input.scope.toLowerCase()}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        if (input.scope === "GERAL") {
          targetDb.prepare(
            `UPDATE winner_homologations
               SET status = 'Invalidado',
                   invalidated_reason = COALESCE(invalidated_reason, 'Substitu\xEDda por nova homologa\xE7\xE3o administrativa'),
                   invalidated_at = COALESCE(invalidated_at, ?)
               WHERE scope = 'GERAL' AND status = 'Homologado'`
          ).run(nowIso);
        } else {
          targetDb.prepare(
            `UPDATE winner_homologations
               SET status = 'Invalidado',
                   invalidated_reason = COALESCE(invalidated_reason, 'Substitu\xEDda por nova homologa\xE7\xE3o administrativa'),
                   invalidated_at = COALESCE(invalidated_at, ?)
               WHERE scope = 'DIARIO' AND event_date = ? AND status = 'Homologado'`
          ).run(nowIso, normalizedEventDate);
        }
        targetDb.prepare(
          `INSERT INTO winner_homologations (
               id, scope, event_date, participant_id, participant_name, points, ranking_position,
               evidence_summary_json, data_fingerprint, homologated_by, homologated_at, homologated_at_ms, status
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Homologado')`
        ).run(
          newId,
          input.scope,
          normalizedEventDate,
          snapshot.leader.participantId,
          snapshot.leader.participantName,
          snapshot.leader.points,
          snapshot.leader.position,
          JSON.stringify(snapshot.evidenceSummary),
          snapshot.dataFingerprint,
          input.adminActor,
          nowIso,
          nowMs
        );
        targetDb.exec("COMMIT;");
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        throw err;
      }
      const createdRow = targetDb.prepare("SELECT * FROM winner_homologations WHERE id = ? LIMIT 1").get(newId);
      const allRows = targetDb.prepare("SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC").all().map(mapHomologationRow);
      return {
        ok: true,
        httpStatus: 201,
        data: {
          ok: true,
          homologation: mapHomologationRow(createdRow),
          homologations: allRows
        }
      };
    },
    async revalidateActiveHomologations(triggerReason) {
      return revalidateSqliteHomologations(targetDb, triggerReason);
    },
    async getAdminMetrics(nowMs) {
      return getAdminMetricsFromDb(targetDb, nowMs);
    }
  };
}

// server/repositories/rankingHomologation/rankingHomologationRepository.ts
var cachedSqliteRepo5 = null;
var cachedPgRepo5 = null;
function getRankingHomologationRepository(env = process.env) {
  const driver = resolveDbDriver(env);
  if (driver === "postgres") {
    if (!cachedPgRepo5) {
      cachedPgRepo5 = createPgRankingHomologationRepository(getPgPool(env));
    }
    return cachedPgRepo5;
  }
  if (!cachedSqliteRepo5) {
    cachedSqliteRepo5 = createSqliteRankingHomologationRepository();
  }
  return cachedSqliteRepo5;
}

// server/repositories/participantsBootstrap/participantsBootstrapRepository.pg.ts
import crypto5 from "node:crypto";

// server/domain/participantValidation.ts
var EMAIL_VALIDATION_REGEX2 = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var MIN_PASSWORD_LENGTH2 = 6;
var CURRENT_PRIVACY_NOTICE_VERSION2 = "v1-2026-11";
var CURRENT_IMAGE_CONSENT_VERSION = "v2-2026-11";
var CURRENT_IMAGE_CONSENT_TEXT = "Autorizo, de forma livre, opcional e revog\xE1vel a qualquer momento (LGPD, Art. 7\xBA, I), a divulga\xE7\xE3o institucional de fotos e v\xEDdeos registrados durante o Desafio Global Summit 2026 nos canais oficiais do evento e das startups participantes (Ex Devedor, Sign e Editora Escreva). As evid\xEAncias enviadas para valida\xE7\xE3o de miss\xF5es permanecem privadas e minha participa\xE7\xE3o ou pontua\xE7\xE3o n\xE3o dependem desta autoriza\xE7\xE3o.";
function computeInitialsFromName(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
function validatePrivacyNoticeAcceptance2(params) {
  if (params.privacyNoticeAccepted !== true) {
    return {
      ok: false,
      httpStatus: 400,
      code: "PRIVACY_NOTICE_REQUIRED",
      error: "Para concluir o cadastro, \xE9 obrigat\xF3rio confirmar a ci\xEAncia do Aviso de Privacidade do evento."
    };
  }
  const rawVer = typeof params.privacyNoticeVersion === "string" ? params.privacyNoticeVersion.trim() : "";
  return {
    ok: true,
    version: rawVer || CURRENT_PRIVACY_NOTICE_VERSION2,
    acceptedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function normalizeAndValidateBrazilianPhone(raw) {
  const rawStr = typeof raw === "string" || typeof raw === "number" ? String(raw) : "";
  let digits = rawStr.replace(/\D/g, "");
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    digits = digits.slice(2);
  }
  if (!digits) {
    return {
      ok: false,
      code: "PHONE_REQUIRED",
      error: "Informe um n\xFAmero de telefone/WhatsApp v\xE1lido com DDD."
    };
  }
  if (digits.length !== 10 && digits.length !== 11) {
    return {
      ok: false,
      code: "INVALID_PHONE",
      error: "Telefone inv\xE1lido: informe DDD + n\xFAmero (10 ou 11 d\xEDgitos)."
    };
  }
  const ddd = digits.slice(0, 2);
  if (!VALID_BRAZILIAN_DDDS.has(ddd)) {
    return {
      ok: false,
      code: "INVALID_PHONE",
      error: `DDD "${ddd}" inv\xE1lido. Informe um DDD brasileiro v\xE1lido.`
    };
  }
  if (/^(\d)\1+$/.test(digits.slice(2))) {
    return {
      ok: false,
      code: "INVALID_PHONE",
      error: "N\xFAmero de telefone inv\xE1lido (sequ\xEAncia repetida)."
    };
  }
  if (digits.length === 11 && digits[2] !== "9") {
    return {
      ok: false,
      code: "INVALID_PHONE",
      error: "Celular com 11 d\xEDgitos deve come\xE7ar com o d\xEDgito 9 ap\xF3s o DDD."
    };
  }
  return { ok: true, normalized: digits };
}

// server/repositories/participantsBootstrap/participantsBootstrapRepository.pg.ts
function mapPgParticipantRow5(row, dynamicRank) {
  return {
    id: String(row.id),
    name: String(row.name),
    nickname: String(row.nickname),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    role: normalizeUserRole(row.role),
    startupId: row.startup_id ? String(row.startup_id) : null,
    avatar: String(row.avatar),
    points: toSafeNumber(row.points, 0),
    rankingPosition: dynamicRank ?? toSafeNumber(row.ranking_position, 0),
    completedMissionsCount: toSafeNumber(row.completed_missions_count, 0),
    visitedStartupsIds: parseJsonField(row.visited_startups_json, []),
    registeredAt: String(row.registered_at),
    status: row.status,
    disqualifiedAt: row.disqualified_at ? String(row.disqualified_at) : null,
    disqualifiedBy: row.disqualified_by ? String(row.disqualified_by) : null,
    disqualificationReason: row.disqualification_reason ? String(row.disqualification_reason) : null,
    privacyPreferences: {
      showNicknameInPublicRanking: toBool(row.show_nickname_in_public_ranking, true),
      allowActivityNotifications: toBool(row.allow_activity_notifications, true),
      shareStartupInterests: toBool(row.share_startup_interests, false)
    },
    imagePublicityConsent: toBool(row.image_publicity_consent, false),
    imagePublicityConsentUpdatedAt: row.image_publicity_consent_updated_at ? String(row.image_publicity_consent_updated_at) : null,
    imagePublicityConsentVersion: row.image_publicity_consent_version ? String(row.image_publicity_consent_version) : null,
    privacyNoticeAccepted: toBool(row.privacy_notice_accepted, false),
    privacyNoticeAcceptedAt: row.privacy_notice_accepted_at ? String(row.privacy_notice_accepted_at) : null,
    privacyNoticeVersion: row.privacy_notice_version ? String(row.privacy_notice_version) : null
  };
}
function mapPgQRCodeRow(row) {
  return {
    id: String(row.id),
    code: String(row.code),
    label: String(row.label),
    startupId: String(row.startup_id),
    startupName: String(row.startup_name),
    missionId: String(row.mission_id),
    missionTitle: String(row.mission_title),
    points: toSafeNumber(row.points, 0),
    scansCount: toSafeNumber(row.scans_count, 0),
    active: toBool(row.active, true),
    createdAt: String(row.created_at)
  };
}
function createPgParticipantsBootstrapRepository(pool, options = {}) {
  const schemaName = options.schemaName;
  if (schemaName && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error(`Nome de schema PostgreSQL inv\xE1lido: "${schemaName}"`);
  }
  const authRepo = createPgAuthRepository(pool, { schemaName });
  const catalogRepo = createPgCatalogAdminRepository(pool, { schemaName });
  const missionRepo = createPgMissionEngineRepository(pool, { schemaName });
  const evidenceRepo = createPgEvidenceValidationRepository(pool, { schemaName });
  const rankingRepo = createPgRankingHomologationRepository(pool, { schemaName });
  async function runTx(fn) {
    return withPgTransaction(pool, async (client) => {
      if (schemaName) {
        await client.query(`SET LOCAL search_path TO "${schemaName}"`);
      }
      return fn(client);
    });
  }
  async function runRead(fn) {
    if (!schemaName) {
      return fn(pool);
    }
    return runTx(fn);
  }
  async function listParticipantsPg(client) {
    const res = await client.query(
      `SELECT p.*,
              ROW_NUMBER() OVER (
                ORDER BY p.points DESC, p.completed_missions_count DESC, p.registered_at ASC
              ) AS dyn_rank
       FROM participants p
       WHERE UPPER(p.role) = 'PARTICIPANT'
       ORDER BY dyn_rank ASC`
    );
    return res.rows.map((r) => mapPgParticipantRow5(r, toSafeNumber(r.dyn_rank, 1)));
  }
  async function getParticipantByIdPg(client, userId) {
    const res = await client.query(
      `WITH ranked AS (
         SELECT p.*,
                ROW_NUMBER() OVER (
                  ORDER BY p.points DESC, p.completed_missions_count DESC, p.registered_at ASC
                ) AS dyn_rank
         FROM participants p
         WHERE UPPER(p.role) = 'PARTICIPANT'
       )
       SELECT r.* FROM ranked r WHERE r.id = $1
       UNION ALL
       SELECT p.*, 0 AS dyn_rank FROM participants p WHERE p.id = $1 AND UPPER(p.role) != 'PARTICIPANT'
       LIMIT 1`,
      [userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return mapPgParticipantRow5(row, toSafeNumber(row.dyn_rank, 0));
  }
  return {
    driver: "postgres",
    async getHealth() {
      const hasConfiguredAdmin = await authRepo.hasAdminAccount();
      return {
        status: "ok",
        engine: "PostgreSQL (pg)",
        driver: "postgres",
        rbac: "enabled (PARTICIPANT | ADMIN)",
        hasConfiguredAdmin,
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
    },
    async getBootstrap(session) {
      const isAdmin = session?.role === "ADMIN";
      const isParticipantSession = session?.role === "PARTICIPANT";
      let authenticatedParticipant = null;
      if (session) {
        authenticatedParticipant = await runRead(
          (client) => getParticipantByIdPg(client, session.userId)
        );
      }
      const missions = isAdmin ? await catalogRepo.listAllMissions() : authenticatedParticipant && isParticipantSession ? await missionRepo.getParticipantMissions(authenticatedParticipant.id) : await catalogRepo.listActiveMissions();
      if (authenticatedParticipant && isParticipantSession) {
        const refreshed = await runRead(
          (client) => getParticipantByIdPg(client, authenticatedParticipant.id)
        );
        if (refreshed) authenticatedParticipant = refreshed;
      }
      const guestParticipant = {
        id: "",
        name: "",
        nickname: "",
        email: "",
        phone: "",
        role: "PARTICIPANT",
        avatar: "",
        points: 0,
        rankingPosition: 0,
        completedMissionsCount: 0,
        visitedStartupsIds: [],
        registeredAt: "",
        status: "Ativo",
        privacy: {
          showNicknameInPublicRanking: true,
          allowActivityNotifications: false,
          shareStartupInterests: false
        }
      };
      const participant = authenticatedParticipant || guestParticipant;
      const startups = await catalogRepo.listStartups(isAdmin);
      const qrCodes = await runRead(async (client) => {
        const res = await client.query("SELECT * FROM qr_codes");
        return res.rows.map(mapPgQRCodeRow);
      });
      const publicRanking = await rankingRepo.getPublicRanking(authenticatedParticipant?.id);
      const dailyRankings = await rankingRepo.getDailyRankings({
        currentUserId: authenticatedParticipant?.id
      });
      const eventSettings = await catalogRepo.getEventSettings();
      const allParticipants = isAdmin ? await runRead((client) => listParticipantsPg(client)) : [];
      const validationQueue = isAdmin ? await evidenceRepo.listAdminValidations() : authenticatedParticipant && isParticipantSession ? await evidenceRepo.listParticipantEvidences(authenticatedParticipant.id) : [];
      const pointsTransactions = isAdmin ? await rankingRepo.listTransactions() : [];
      const governancePlans = isAdmin ? await catalogRepo.listGovernancePlans() : [];
      const adminMetrics = isAdmin ? await rankingRepo.getAdminMetrics() : {
        registeredParticipants: publicRanking.length,
        activeParticipants: 0,
        inactiveParticipants: publicRanking.length,
        startedMissions: 0,
        completedMissions: 0,
        expiredMissions: 0,
        missionCompletionRate: 0,
        averageCompletionSeconds: null,
        totalSpeedBonusAwarded: 0,
        qrCodesScanned: 0,
        registeredStartups: startups.length,
        totalPointsDistributed: 0,
        participationRate: 0,
        engagementByDay: [],
        participationByStartup: [],
        missionPerformance: []
      };
      const homPayload = await rankingRepo.listHomologationsWithSnapshots();
      const hasConfiguredAdmin = await authRepo.hasAdminAccount();
      return {
        participant,
        allParticipants,
        startups,
        missions,
        qrCodes,
        validationQueue,
        publicRanking,
        dailyRankings,
        homologations: homPayload.homologations,
        pointsTransactions,
        eventSettings,
        governancePlans,
        adminMetrics,
        auth: {
          authenticated: Boolean(session && authenticatedParticipant),
          role: session && authenticatedParticipant ? session.role : null,
          userId: session && authenticatedParticipant ? session.userId : null,
          email: session && authenticatedParticipant ? session.email : null,
          hasConfiguredAdmin
        }
      };
    },
    async registerParticipant(input) {
      if (input.role && String(input.role).toUpperCase() === "ADMIN") {
        return {
          ok: false,
          httpStatus: 403,
          code: "PRIVILEGE_ESCALATION_BLOCKED",
          error: "Opera\xE7\xE3o bloqueada (HTTP 403): n\xE3o \xE9 permitido atribuir papel ADMIN pelo cadastro de participantes."
        };
      }
      const privacyCheck = validatePrivacyNoticeAcceptance2({
        privacyNoticeAccepted: input.privacyNoticeAccepted,
        privacyNoticeVersion: input.privacyNoticeVersion
      });
      if (!privacyCheck.ok) {
        return privacyCheck;
      }
      const phoneCheck = normalizeAndValidateBrazilianPhone(input.phone);
      if (!phoneCheck.ok) {
        return {
          ok: false,
          httpStatus: 400,
          code: phoneCheck.code,
          error: phoneCheck.error
        };
      }
      const eventId = (input.eventId || "default").trim() || "default";
      const cleanName = (input.name || "Participante Summit").trim();
      const cleanEmail = (input.email || `visitante.${Date.now()}@summit2026.br`).trim().toLowerCase();
      const nickname = cleanName.split(/\s+/)[0];
      const initials = computeInitialsFromName(cleanName);
      const passwordHash = input.password ? hashPassword(input.password) : hashPassword(crypto5.randomUUID());
      const newId = `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const nowStr = (/* @__PURE__ */ new Date()).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
      try {
        const user = await runTx(async (client) => {
          const existing = await client.query(
            "SELECT id FROM participants WHERE event_id = $1 AND LOWER(email) = $2 LIMIT 1",
            [eventId, cleanEmail]
          );
          if (existing.rows[0]) {
            throw Object.assign(new Error("EMAIL_ALREADY_REGISTERED"), {
              customResult: {
                ok: false,
                httpStatus: 409,
                code: "EMAIL_ALREADY_REGISTERED",
                error: "Este e-mail j\xE1 possui cadastro. Fa\xE7a login para acessar sua conta."
              }
            });
          }
          const inserted = await client.query(
            `INSERT INTO participants (
               id, event_id, name, nickname, email, phone, password_hash, role, avatar,
               points, ranking_position, completed_missions_count, visited_startups_json,
               registered_at, status, show_nickname_in_public_ranking,
               allow_activity_notifications, share_startup_interests, is_current_session,
               privacy_notice_accepted, privacy_notice_accepted_at, privacy_notice_version
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7, 'PARTICIPANT', $8,
               0, 1, 0, '[]'::jsonb,
               $9, 'Ativo', TRUE,
               TRUE, FALSE, FALSE,
               TRUE, $10, $11
             ) RETURNING *`,
            [
              newId,
              eventId,
              cleanName,
              nickname,
              cleanEmail,
              phoneCheck.normalized,
              passwordHash,
              initials || "PS",
              nowStr,
              privacyCheck.acceptedAt,
              privacyCheck.version
            ]
          );
          return mapPgParticipantRow5(inserted.rows[0]);
        });
        await missionRepo.ensureParticipantFirstMissionUnlocked(user.id);
        const sessionToken = await authRepo.createSession({
          userId: user.id,
          email: user.email,
          role: "PARTICIPANT"
        });
        return {
          ok: true,
          httpStatus: 201,
          data: {
            token: sessionToken.token,
            expiresAt: sessionToken.expiresAt,
            user,
            message: "Cadastro gravado com sucesso no banco de dados PostgreSQL!"
          }
        };
      } catch (err) {
        if (err?.customResult) {
          return err.customResult;
        }
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "EMAIL_ALREADY_REGISTERED",
            error: "Este e-mail j\xE1 possui cadastro. Fa\xE7a login para acessar sua conta."
          };
        }
        throw err;
      }
    },
    async recoverPassword(email) {
      return {
        message: `Instru\xE7\xF5es de redefini\xE7\xE3o registradas para ${email} no servidor Express/PostgreSQL.`
      };
    },
    async listParticipants() {
      return runRead((client) => listParticipantsPg(client));
    },
    async getParticipantById(userId) {
      return runRead((client) => getParticipantByIdPg(client, userId));
    },
    async updateParticipantProfile(participantId, rawBody, options2) {
      if (rawBody.id !== void 0 && String(rawBody.id) !== participantId || rawBody.participantId !== void 0 && String(rawBody.participantId) !== participantId) {
        return {
          ok: false,
          httpStatus: 403,
          code: "FORBIDDEN_OTHER_PARTICIPANT",
          error: "Opera\xE7\xE3o bloqueada (HTTP 403): voc\xEA s\xF3 pode atualizar os seus pr\xF3prios dados cadastrais."
        };
      }
      if (!options2?.allowAdminFields && (rawBody.role !== void 0 || rawBody.isAdmin !== void 0 || rawBody.permissions !== void 0 || rawBody.points !== void 0 || rawBody.completedMissionsCount !== void 0 || rawBody.completed_missions_count !== void 0 || rawBody.rankingPosition !== void 0 || rawBody.ranking_position !== void 0 || rawBody.status !== void 0 || rawBody.visitedStartupsIds !== void 0)) {
        return {
          ok: false,
          httpStatus: 403,
          code: "PROTECTED_FIELD_MUTATION_BLOCKED",
          error: "Opera\xE7\xE3o bloqueada (HTTP 403): n\xE3o \xE9 permitido alterar papel, permiss\xF5es, pontua\xE7\xE3o ou progresso por esta rota."
        };
      }
      try {
        const data = await runTx(async (client) => {
          const curRes = await client.query(
            "SELECT * FROM participants WHERE id = $1 FOR UPDATE",
            [participantId]
          );
          const currentRow = curRes.rows[0];
          if (!currentRow) {
            throw Object.assign(new Error("PARTICIPANT_NOT_FOUND"), {
              customResult: {
                ok: false,
                httpStatus: 404,
                code: "PARTICIPANT_NOT_FOUND",
                error: "Participante n\xE3o encontrado."
              }
            });
          }
          const current = mapPgParticipantRow5(currentRow);
          const rawName = rawBody.name !== void 0 ? String(rawBody.name).trim() : current.name;
          if (!rawName || rawName.length < 2) {
            throw Object.assign(new Error("INVALID_NAME"), {
              customResult: {
                ok: false,
                httpStatus: 400,
                code: "INVALID_NAME",
                error: "Informe um nome completo v\xE1lido (m\xEDnimo 2 caracteres)."
              }
            });
          }
          const rawEmail = rawBody.email !== void 0 ? String(rawBody.email).trim().toLowerCase() : current.email.toLowerCase();
          if (!rawEmail || !EMAIL_VALIDATION_REGEX2.test(rawEmail)) {
            throw Object.assign(new Error("INVALID_EMAIL"), {
              customResult: {
                ok: false,
                httpStatus: 400,
                code: "INVALID_EMAIL",
                error: "Informe um endere\xE7o de e-mail v\xE1lido."
              }
            });
          }
          const eventId = String(currentRow.event_id || "default");
          const ownerRes = await client.query(
            "SELECT id FROM participants WHERE event_id = $1 AND LOWER(email) = $2 AND id != $3 LIMIT 1",
            [eventId, rawEmail, participantId]
          );
          if (ownerRes.rows[0]) {
            throw Object.assign(new Error("EMAIL_ALREADY_IN_USE"), {
              customResult: {
                ok: false,
                httpStatus: 409,
                code: "EMAIL_ALREADY_IN_USE",
                error: "Este e-mail j\xE1 est\xE1 cadastrado para outro participante."
              }
            });
          }
          let nextPhone = current.phone ?? null;
          if (rawBody.phone !== void 0) {
            const phoneCheck = normalizeAndValidateBrazilianPhone(rawBody.phone);
            if (!phoneCheck.ok) {
              throw Object.assign(new Error(phoneCheck.code), {
                customResult: {
                  ok: false,
                  httpStatus: 400,
                  code: phoneCheck.code,
                  error: phoneCheck.error
                }
              });
            }
            nextPhone = phoneCheck.normalized;
          }
          const currentPassword = typeof rawBody.currentPassword === "string" ? rawBody.currentPassword : "";
          const newPassword = typeof rawBody.newPassword === "string" ? rawBody.newPassword : "";
          const confirmNewPassword = typeof rawBody.confirmNewPassword === "string" ? rawBody.confirmNewPassword : "";
          const wantsPasswordChange = Boolean(currentPassword || newPassword || confirmNewPassword);
          let nextPasswordHash = null;
          if (wantsPasswordChange) {
            if (!currentPassword) {
              throw Object.assign(new Error("CURRENT_PASSWORD_REQUIRED"), {
                customResult: {
                  ok: false,
                  httpStatus: 400,
                  code: "CURRENT_PASSWORD_REQUIRED",
                  error: "Informe sua senha atual para definir uma nova senha."
                }
              });
            }
            if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH2) {
              throw Object.assign(new Error("WEAK_PASSWORD"), {
                customResult: {
                  ok: false,
                  httpStatus: 400,
                  code: "WEAK_PASSWORD",
                  error: `A nova senha deve conter pelo menos ${MIN_PASSWORD_LENGTH2} caracteres.`
                }
              });
            }
            if (newPassword !== confirmNewPassword) {
              throw Object.assign(new Error("PASSWORD_MISMATCH"), {
                customResult: {
                  ok: false,
                  httpStatus: 400,
                  code: "PASSWORD_MISMATCH",
                  error: "A nova senha e a confirma\xE7\xE3o n\xE3o coincidem."
                }
              });
            }
            const storedHash = currentRow.password_hash ? String(currentRow.password_hash) : null;
            if (!verifyPassword(currentPassword, storedHash)) {
              throw Object.assign(new Error("INVALID_CURRENT_PASSWORD"), {
                customResult: {
                  ok: false,
                  httpStatus: 401,
                  code: "INVALID_CURRENT_PASSWORD",
                  error: "A senha atual informada est\xE1 incorreta."
                }
              });
            }
            nextPasswordHash = hashPassword(newPassword);
          }
          const nextNickname = rawBody.nickname !== void 0 && String(rawBody.nickname).trim().length > 0 ? String(rawBody.nickname).trim() : rawName.split(/\s+/)[0];
          const nextAvatar = computeInitialsFromName(rawName);
          if (nextPasswordHash) {
            await client.query(
              "UPDATE participants SET name = $1, nickname = $2, email = $3, phone = $4, avatar = $5, password_hash = $6 WHERE id = $7",
              [rawName, nextNickname, rawEmail, nextPhone, nextAvatar, nextPasswordHash, participantId]
            );
          } else {
            await client.query(
              "UPDATE participants SET name = $1, nickname = $2, email = $3, phone = $4, avatar = $5 WHERE id = $6",
              [rawName, nextNickname, rawEmail, nextPhone, nextAvatar, participantId]
            );
          }
          if (rawEmail !== current.email.toLowerCase()) {
            await client.query(
              "UPDATE auth_sessions SET user_email = $1 WHERE user_id = $2 AND revoked = FALSE",
              [rawEmail, participantId]
            );
          }
          const updated = await getParticipantByIdPg(client, participantId);
          return {
            ok: true,
            participant: updated,
            passwordChanged: Boolean(nextPasswordHash),
            message: nextPasswordHash ? "Dados cadastrais e senha atualizados com sucesso." : "Dados cadastrais atualizados com sucesso."
          };
        });
        return { ok: true, httpStatus: 200, data };
      } catch (err) {
        if (err?.customResult) return err.customResult;
        if (isPgUniqueViolation(err)) {
          return {
            ok: false,
            httpStatus: 409,
            code: "EMAIL_ALREADY_IN_USE",
            error: "Este e-mail j\xE1 est\xE1 cadastrado para outro participante."
          };
        }
        throw err;
      }
    },
    async getImageConsent(userId) {
      const current = await runRead((client) => getParticipantByIdPg(client, userId));
      if (!current) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o inv\xE1lida ou usu\xE1rio n\xE3o encontrado."
        };
      }
      return {
        ok: true,
        httpStatus: 200,
        data: {
          authorized: Boolean(current.imagePublicityConsent),
          updatedAt: current.imagePublicityConsentUpdatedAt ?? null,
          version: current.imagePublicityConsentVersion ?? null,
          currentVersion: CURRENT_IMAGE_CONSENT_VERSION,
          consentText: CURRENT_IMAGE_CONSENT_TEXT,
          optional: true,
          legalBasis: "Consentimento livre, informado e revog\xE1vel (LGPD, Art. 7\xBA, I)",
          validationNote: "O envio de evid\xEAncias para valida\xE7\xE3o de miss\xF5es independe desta autoriza\xE7\xE3o e permanece privado."
        }
      };
    },
    async updateImageConsent(userId, authorized) {
      if (typeof authorized !== "boolean") {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_CONSENT_VALUE",
          error: 'Informe o campo booleano "authorized" (true ou false).'
        };
      }
      const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      const updated = await runTx(async (client) => {
        const res = await client.query(
          `UPDATE participants
           SET image_publicity_consent = $1,
               image_publicity_consent_updated_at = $2,
               image_publicity_consent_version = $3
           WHERE id = $4`,
          [authorized, updatedAt, CURRENT_IMAGE_CONSENT_VERSION, userId]
        );
        return (res.rowCount || 0) > 0;
      });
      if (!updated) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o inv\xE1lida ou usu\xE1rio n\xE3o encontrado."
        };
      }
      return {
        ok: true,
        httpStatus: 200,
        data: {
          ok: true,
          authorized,
          updatedAt,
          version: CURRENT_IMAGE_CONSENT_VERSION,
          message: authorized ? "Autoriza\xE7\xE3o opcional para divulga\xE7\xE3o p\xFAblica de imagem registrada com sucesso." : "Autoriza\xE7\xE3o para divulga\xE7\xE3o p\xFAblica de imagem revogada. A revoga\xE7\xE3o n\xE3o impede sua participa\xE7\xE3o nem o envio de evid\xEAncias."
        }
      };
    },
    async updateParticipantStatus(participantId, status, role) {
      if (role !== void 0) {
        return {
          ok: false,
          httpStatus: 403,
          error: "N\xE3o \xE9 permitido alterar o papel (role) de usu\xE1rios por este endpoint."
        };
      }
      const list = await runTx(async (client) => {
        await client.query("UPDATE participants SET status = $1 WHERE id = $2", [
          status,
          participantId
        ]);
        return listParticipantsPg(client);
      });
      return { ok: true, httpStatus: 200, data: list };
    }
  };
}

// server/repositories/participantsBootstrap/participantsBootstrapRepository.sqlite.ts
import crypto6 from "node:crypto";
function createSqliteParticipantsBootstrapRepository(targetDb = db) {
  const authRepo = createSqliteAuthRepository();
  const missionRepo = createSqliteMissionEngineRepository(targetDb);
  const evidenceRepo = createSqliteEvidenceValidationRepository({ targetDb });
  return {
    driver: "sqlite",
    async getHealth() {
      return {
        status: "ok",
        engine: "node:sqlite (SQLite3)",
        driver: "sqlite",
        rbac: "enabled (PARTICIPANT | ADMIN)",
        hasConfiguredAdmin: await authRepo.hasAdminAccount(),
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
    },
    async getBootstrap(session) {
      const isAdmin = session?.role === "ADMIN";
      const isParticipantSession = session?.role === "PARTICIPANT";
      let authenticatedParticipant = null;
      if (session) {
        const bySession = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(session.userId);
        if (bySession) {
          authenticatedParticipant = mapParticipantRow(bySession);
        }
      }
      const missions = isAdmin ? targetDb.prepare(
        "SELECT * FROM missions ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC"
      ).all().map(mapMissionRow) : authenticatedParticipant && isParticipantSession ? await missionRepo.getParticipantMissions(authenticatedParticipant.id) : targetDb.prepare(
        "SELECT * FROM missions WHERE active = 1 ORDER BY CASE WHEN sequence_order IS NOT NULL THEN 0 ELSE 1 END, sequence_order ASC, rowid ASC"
      ).all().map(mapMissionRow);
      if (authenticatedParticipant && isParticipantSession) {
        const refreshed = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(authenticatedParticipant.id);
        if (refreshed) authenticatedParticipant = mapParticipantRow(refreshed);
      }
      const guestParticipant = {
        id: "",
        name: "",
        nickname: "",
        email: "",
        phone: "",
        role: "PARTICIPANT",
        avatar: "",
        points: 0,
        rankingPosition: 0,
        completedMissionsCount: 0,
        visitedStartupsIds: [],
        registeredAt: "",
        status: "Ativo",
        privacy: {
          showNicknameInPublicRanking: true,
          allowActivityNotifications: false,
          shareStartupInterests: false
        }
      };
      const participant = authenticatedParticipant || guestParticipant;
      const startups = (isAdmin ? targetDb.prepare("SELECT * FROM startups").all() : targetDb.prepare("SELECT * FROM startups WHERE active = 1").all()).map(mapStartupRow);
      const qrCodes = targetDb.prepare("SELECT * FROM qr_codes").all().map(mapQRCodeRow);
      const publicRanking = getPublicRankingFromDb(authenticatedParticipant?.id);
      const dailyRankings = getDailyRankingsFromDb(targetDb, {
        currentUserId: authenticatedParticipant?.id
      });
      const settingsRow = targetDb.prepare("SELECT * FROM event_settings WHERE id = 1").get();
      const activeTimerRows = targetDb.prepare("SELECT timer_enabled FROM missions WHERE active = 1").all();
      const eventSettings = mapEventSettingsRow(
        settingsRow,
        activeTimerRows.map((r) => r.timer_enabled)
      );
      const allParticipants = isAdmin ? targetDb.prepare(
        "SELECT * FROM participants WHERE UPPER(role) = 'PARTICIPANT' ORDER BY ranking_position ASC"
      ).all().map(mapParticipantRow) : [];
      const validationQueue = isAdmin ? await evidenceRepo.listAdminValidations() : authenticatedParticipant && isParticipantSession ? (() => {
        const participantRows = targetDb.prepare("SELECT * FROM mission_completions WHERE participant_id = ? ORDER BY rowid DESC").all(authenticatedParticipant.id);
        const filesMap = getEvidenceFilesForCompletions(
          participantRows.map((r) => String(r.id)),
          targetDb
        );
        return participantRows.map((r) => mapValidationRow(r, filesMap.get(String(r.id))));
      })() : [];
      const pointsTransactions = isAdmin ? targetDb.prepare("SELECT * FROM points_transactions ORDER BY rowid DESC").all().map(mapTransactionRow) : [];
      const governancePlans = isAdmin ? targetDb.prepare("SELECT * FROM governance_plans ORDER BY code ASC").all().map(mapGovernancePlanRow) : [];
      const adminMetrics = isAdmin ? getAdminMetricsFromDb(targetDb) : {
        registeredParticipants: publicRanking.length,
        activeParticipants: 0,
        inactiveParticipants: publicRanking.length,
        startedMissions: 0,
        completedMissions: 0,
        expiredMissions: 0,
        missionCompletionRate: 0,
        averageCompletionSeconds: null,
        totalSpeedBonusAwarded: 0,
        qrCodesScanned: 0,
        registeredStartups: startups.length,
        totalPointsDistributed: 0,
        participationRate: 0,
        engagementByDay: [],
        participationByStartup: [],
        missionPerformance: []
      };
      const homologations = targetDb.prepare("SELECT * FROM winner_homologations ORDER BY homologated_at_ms DESC").all().map(mapHomologationRow);
      return {
        participant,
        allParticipants,
        startups,
        missions,
        qrCodes,
        validationQueue,
        publicRanking,
        dailyRankings,
        homologations,
        pointsTransactions,
        eventSettings,
        governancePlans,
        adminMetrics,
        auth: {
          authenticated: Boolean(session && authenticatedParticipant),
          role: session && authenticatedParticipant ? session.role : null,
          userId: session && authenticatedParticipant ? session.userId : null,
          email: session && authenticatedParticipant ? session.email : null,
          hasConfiguredAdmin: await authRepo.hasAdminAccount()
        }
      };
    },
    async registerParticipant(input) {
      if (input.role && String(input.role).toUpperCase() === "ADMIN") {
        return {
          ok: false,
          httpStatus: 403,
          code: "PRIVILEGE_ESCALATION_BLOCKED",
          error: "Opera\xE7\xE3o bloqueada (HTTP 403): n\xE3o \xE9 permitido atribuir papel ADMIN pelo cadastro de participantes."
        };
      }
      const privacyCheck = validatePrivacyNoticeAcceptance2({
        privacyNoticeAccepted: input.privacyNoticeAccepted,
        privacyNoticeVersion: input.privacyNoticeVersion
      });
      if (!privacyCheck.ok) return privacyCheck;
      const phoneCheck = normalizeAndValidateBrazilianPhone(input.phone);
      if (!phoneCheck.ok) {
        return { ok: false, httpStatus: 400, code: phoneCheck.code, error: phoneCheck.error };
      }
      const cleanName = (input.name || "Participante Summit").trim();
      const cleanEmail = (input.email || `visitante.${Date.now()}@summit2026.br`).trim().toLowerCase();
      const nickname = cleanName.split(/\s+/)[0];
      const initials = computeInitialsFromName(cleanName);
      const passwordHash = input.password ? hashPassword(input.password) : hashPassword(crypto6.randomUUID());
      const newId = `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const nowStr = (/* @__PURE__ */ new Date()).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        const existing = targetDb.prepare("SELECT id FROM participants WHERE LOWER(email) = ? LIMIT 1").get(cleanEmail);
        if (existing) {
          targetDb.exec("ROLLBACK;");
          return {
            ok: false,
            httpStatus: 409,
            code: "EMAIL_ALREADY_REGISTERED",
            error: "Este e-mail j\xE1 possui cadastro. Fa\xE7a login para acessar sua conta."
          };
        }
        targetDb.prepare("UPDATE participants SET is_current_session = 0 WHERE UPPER(role) = 'PARTICIPANT'").run();
        targetDb.prepare(`
            INSERT INTO participants (
              id, name, nickname, email, phone, password_hash, role, avatar, points, ranking_position,
              completed_missions_count, visited_startups_json,
              registered_at, status, show_nickname_in_public_ranking,
              allow_activity_notifications, share_startup_interests, is_current_session,
              privacy_notice_accepted, privacy_notice_accepted_at, privacy_notice_version
            ) VALUES (?, ?, ?, ?, ?, ?, 'PARTICIPANT', ?, 0, 1, 0, '[]', ?, 'Ativo', 1, 1, 0, 1, 1, ?, ?)
          `).run(
          newId,
          cleanName,
          nickname,
          cleanEmail,
          phoneCheck.normalized,
          passwordHash,
          initials || "PS",
          nowStr,
          privacyCheck.acceptedAt,
          privacyCheck.version
        );
        ensureParticipantFirstMissionUnlockedInDb(newId);
        recalculateRankingsInDb();
        targetDb.exec("COMMIT;");
      } catch (err) {
        try {
          targetDb.exec("ROLLBACK;");
        } catch {
        }
        if (String(err?.message || "").includes("UNIQUE constraint failed")) {
          return {
            ok: false,
            httpStatus: 409,
            code: "EMAIL_ALREADY_REGISTERED",
            error: "Este e-mail j\xE1 possui cadastro. Fa\xE7a login para acessar sua conta."
          };
        }
        throw err;
      }
      const createdRow = targetDb.prepare("SELECT * FROM participants WHERE id = ?").get(newId);
      const user = mapParticipantRow(createdRow);
      const sessionToken = await authRepo.createSession({
        userId: user.id,
        email: user.email,
        role: "PARTICIPANT"
      });
      return {
        ok: true,
        httpStatus: 201,
        data: {
          token: sessionToken.token,
          expiresAt: sessionToken.expiresAt,
          user,
          message: "Cadastro gravado com sucesso no banco de dados SQLite!"
        }
      };
    },
    async recoverPassword(email) {
      return {
        message: `Instru\xE7\xF5es de redefini\xE7\xE3o registradas para ${email} no servidor Express/SQLite.`
      };
    },
    async listParticipants() {
      recalculateRankingsInDb();
      const rows = targetDb.prepare(
        "SELECT * FROM participants WHERE UPPER(role) = 'PARTICIPANT' ORDER BY ranking_position ASC"
      ).all();
      return rows.map(mapParticipantRow);
    },
    async getParticipantById(userId) {
      recalculateRankingsInDb();
      const row = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(userId);
      return row ? mapParticipantRow(row) : null;
    },
    async updateParticipantProfile(participantId, rawBody, options) {
      if (rawBody.id !== void 0 && String(rawBody.id) !== participantId || rawBody.participantId !== void 0 && String(rawBody.participantId) !== participantId) {
        return {
          ok: false,
          httpStatus: 403,
          code: "FORBIDDEN_OTHER_PARTICIPANT",
          error: "Opera\xE7\xE3o bloqueada (HTTP 403): voc\xEA s\xF3 pode atualizar os seus pr\xF3prios dados cadastrais."
        };
      }
      if (!options?.allowAdminFields && (rawBody.role !== void 0 || rawBody.isAdmin !== void 0 || rawBody.permissions !== void 0 || rawBody.points !== void 0 || rawBody.completedMissionsCount !== void 0 || rawBody.completed_missions_count !== void 0 || rawBody.rankingPosition !== void 0 || rawBody.ranking_position !== void 0 || rawBody.status !== void 0 || rawBody.visitedStartupsIds !== void 0)) {
        return {
          ok: false,
          httpStatus: 403,
          code: "PROTECTED_FIELD_MUTATION_BLOCKED",
          error: "Opera\xE7\xE3o bloqueada (HTTP 403): n\xE3o \xE9 permitido alterar papel, permiss\xF5es, pontua\xE7\xE3o ou progresso por esta rota."
        };
      }
      const currentRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(participantId);
      if (!currentRow) {
        return {
          ok: false,
          httpStatus: 404,
          code: "PARTICIPANT_NOT_FOUND",
          error: "Participante n\xE3o encontrado."
        };
      }
      const current = mapParticipantRow(currentRow);
      const rawName = rawBody.name !== void 0 ? String(rawBody.name).trim() : current.name;
      if (!rawName || rawName.length < 2) {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_NAME",
          error: "Informe um nome completo v\xE1lido (m\xEDnimo 2 caracteres)."
        };
      }
      const rawEmail = rawBody.email !== void 0 ? String(rawBody.email).trim().toLowerCase() : current.email.toLowerCase();
      if (!rawEmail || !EMAIL_VALIDATION_REGEX2.test(rawEmail)) {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_EMAIL",
          error: "Informe um endere\xE7o de e-mail v\xE1lido."
        };
      }
      const emailOwner = targetDb.prepare("SELECT id FROM participants WHERE LOWER(email) = ? AND id != ? LIMIT 1").get(rawEmail, participantId);
      if (emailOwner) {
        return {
          ok: false,
          httpStatus: 409,
          code: "EMAIL_ALREADY_IN_USE",
          error: "Este e-mail j\xE1 est\xE1 cadastrado para outro participante."
        };
      }
      let nextPhone = current.phone ?? null;
      if (rawBody.phone !== void 0) {
        const phoneCheck = normalizeAndValidateBrazilianPhone(rawBody.phone);
        if (!phoneCheck.ok) {
          return { ok: false, httpStatus: 400, code: phoneCheck.code, error: phoneCheck.error };
        }
        nextPhone = phoneCheck.normalized;
      }
      const currentPassword = typeof rawBody.currentPassword === "string" ? rawBody.currentPassword : "";
      const newPassword = typeof rawBody.newPassword === "string" ? rawBody.newPassword : "";
      const confirmNewPassword = typeof rawBody.confirmNewPassword === "string" ? rawBody.confirmNewPassword : "";
      const wantsPasswordChange = Boolean(currentPassword || newPassword || confirmNewPassword);
      let nextPasswordHash = null;
      if (wantsPasswordChange) {
        if (!currentPassword) {
          return {
            ok: false,
            httpStatus: 400,
            code: "CURRENT_PASSWORD_REQUIRED",
            error: "Informe sua senha atual para definir uma nova senha."
          };
        }
        if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH2) {
          return {
            ok: false,
            httpStatus: 400,
            code: "WEAK_PASSWORD",
            error: `A nova senha deve conter pelo menos ${MIN_PASSWORD_LENGTH2} caracteres.`
          };
        }
        if (newPassword !== confirmNewPassword) {
          return {
            ok: false,
            httpStatus: 400,
            code: "PASSWORD_MISMATCH",
            error: "A nova senha e a confirma\xE7\xE3o n\xE3o coincidem."
          };
        }
        const storedHash = currentRow.password_hash ? String(currentRow.password_hash) : null;
        if (!verifyPassword(currentPassword, storedHash)) {
          return {
            ok: false,
            httpStatus: 401,
            code: "INVALID_CURRENT_PASSWORD",
            error: "A senha atual informada est\xE1 incorreta."
          };
        }
        nextPasswordHash = hashPassword(newPassword);
      }
      const nextNickname = rawBody.nickname !== void 0 && String(rawBody.nickname).trim().length > 0 ? String(rawBody.nickname).trim() : rawName.split(/\s+/)[0];
      const nextAvatar = computeInitialsFromName(rawName);
      targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
      try {
        if (nextPasswordHash) {
          targetDb.prepare(
            "UPDATE participants SET name = ?, nickname = ?, email = ?, phone = ?, avatar = ?, password_hash = ? WHERE id = ?"
          ).run(rawName, nextNickname, rawEmail, nextPhone, nextAvatar, nextPasswordHash, participantId);
        } else {
          targetDb.prepare(
            "UPDATE participants SET name = ?, nickname = ?, email = ?, phone = ?, avatar = ? WHERE id = ?"
          ).run(rawName, nextNickname, rawEmail, nextPhone, nextAvatar, participantId);
        }
        if (rawEmail !== current.email.toLowerCase()) {
          targetDb.prepare("UPDATE auth_sessions SET user_email = ? WHERE user_id = ? AND revoked = 0").run(rawEmail, participantId);
        }
        targetDb.exec("COMMIT;");
      } catch (err) {
        targetDb.exec("ROLLBACK;");
        throw err;
      }
      recalculateRankingsInDb();
      const updatedRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(participantId);
      return {
        ok: true,
        httpStatus: 200,
        data: {
          ok: true,
          participant: mapParticipantRow(updatedRow),
          passwordChanged: Boolean(nextPasswordHash),
          message: nextPasswordHash ? "Dados cadastrais e senha atualizados com sucesso." : "Dados cadastrais atualizados com sucesso."
        }
      };
    },
    async getImageConsent(userId) {
      const row = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(userId);
      if (!row) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o inv\xE1lida ou usu\xE1rio n\xE3o encontrado."
        };
      }
      const current = mapParticipantRow(row);
      return {
        ok: true,
        httpStatus: 200,
        data: {
          authorized: Boolean(current.imagePublicityConsent),
          updatedAt: current.imagePublicityConsentUpdatedAt ?? null,
          version: current.imagePublicityConsentVersion ?? null,
          currentVersion: CURRENT_IMAGE_CONSENT_VERSION,
          consentText: CURRENT_IMAGE_CONSENT_TEXT,
          optional: true,
          legalBasis: "Consentimento livre, informado e revog\xE1vel (LGPD, Art. 7\xBA, I)",
          validationNote: "O envio de evid\xEAncias para valida\xE7\xE3o de miss\xF5es independe desta autoriza\xE7\xE3o e permanece privado."
        }
      };
    },
    async updateImageConsent(userId, authorized) {
      if (typeof authorized !== "boolean") {
        return {
          ok: false,
          httpStatus: 400,
          code: "INVALID_CONSENT_VALUE",
          error: 'Informe o campo booleano "authorized" (true ou false).'
        };
      }
      const row = targetDb.prepare("SELECT id FROM participants WHERE id = ? LIMIT 1").get(userId);
      if (!row) {
        return {
          ok: false,
          httpStatus: 401,
          code: "AUTH_REQUIRED",
          error: "Sess\xE3o inv\xE1lida ou usu\xE1rio n\xE3o encontrado."
        };
      }
      const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      targetDb.prepare(
        `UPDATE participants
           SET image_publicity_consent = ?,
               image_publicity_consent_updated_at = ?,
               image_publicity_consent_version = ?
           WHERE id = ?`
      ).run(authorized ? 1 : 0, updatedAt, CURRENT_IMAGE_CONSENT_VERSION, userId);
      return {
        ok: true,
        httpStatus: 200,
        data: {
          ok: true,
          authorized,
          updatedAt,
          version: CURRENT_IMAGE_CONSENT_VERSION,
          message: authorized ? "Autoriza\xE7\xE3o opcional para divulga\xE7\xE3o p\xFAblica de imagem registrada com sucesso." : "Autoriza\xE7\xE3o para divulga\xE7\xE3o p\xFAblica de imagem revogada. A revoga\xE7\xE3o n\xE3o impede sua participa\xE7\xE3o nem o envio de evid\xEAncias."
        }
      };
    },
    async updateParticipantStatus(participantId, status, role) {
      if (role !== void 0) {
        return {
          ok: false,
          httpStatus: 403,
          error: "N\xE3o \xE9 permitido alterar o papel (role) de usu\xE1rios por este endpoint."
        };
      }
      targetDb.prepare("UPDATE participants SET status = ? WHERE id = ?").run(status, participantId);
      const rows = targetDb.prepare(
        "SELECT * FROM participants WHERE UPPER(role) = 'PARTICIPANT' ORDER BY ranking_position ASC"
      ).all();
      return { ok: true, httpStatus: 200, data: rows.map(mapParticipantRow) };
    }
  };
}

// server/repositories/participantsBootstrap/participantsBootstrapRepository.ts
var cachedSqliteRepo6 = null;
var cachedPgRepo6 = null;
function getParticipantsBootstrapRepository(env = process.env) {
  const driver = resolveDbDriver(env);
  if (driver === "postgres") {
    if (!cachedPgRepo6) {
      cachedPgRepo6 = createPgParticipantsBootstrapRepository(getPgPool(env));
    }
    return cachedPgRepo6;
  }
  if (!cachedSqliteRepo6) {
    cachedSqliteRepo6 = createSqliteParticipantsBootstrapRepository();
  }
  return cachedSqliteRepo6;
}

// server/index.ts
if (isSqliteDriver()) {
  initializeDatabase();
}
var app = express2();
var PORT = Number(process.env.PORT) || 3001;
var isShuttingDown = false;
if (process.env.TRUST_PROXY === "true" || process.env.TRUST_PROXY === "1") {
  app.set("trust proxy", 1);
}
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (!acceptEncoding.includes("gzip")) {
    next();
    return;
  }
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    try {
      const jsonStr = JSON.stringify(body);
      if (jsonStr && jsonStr.length >= 1024 && !res.headersSent) {
        const compressed = zlib.gzipSync(Buffer.from(jsonStr, "utf8"));
        res.setHeader("Content-Encoding", "gzip");
        res.setHeader("Vary", "Accept-Encoding");
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Length", String(compressed.length));
        return res.end(compressed);
      }
    } catch {
    }
    return originalJson(body);
  };
  next();
});
app.use((_req, res, next) => {
  if (isShuttingDown) {
    res.setHeader("Connection", "close");
    res.status(503).json({
      error: "Servidor em processo de encerramento controlado. Tente novamente em instantes.",
      code: "SERVER_SHUTTING_DOWN"
    });
    return;
  }
  next();
});
var configuredCorsOrigins = (process.env.CORS_ALLOWED_ORIGINS || "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);
var defaultDevOrigins = process.env.NODE_ENV === "production" ? [] : [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173"
];
var allowedCorsOrigins = new Set(
  configuredCorsOrigins.length > 0 ? configuredCorsOrigins : defaultDevOrigins
);
var SERVER_ENTRY_DIR = path5.dirname(fileURLToPath5(import.meta.url));
function isSameOriginAsRequest(origin, req) {
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim().toLowerCase();
    const directHost = String(req.headers.host || "").trim().toLowerCase();
    const requestHost = forwardedHost || directHost;
    if (!requestHost) return false;
    return parsedOrigin.host.toLowerCase() === requestHost;
  } catch {
    return false;
  }
}
app.use((req, res, next) => {
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const normalizedOrigin = origin.trim().replace(/\/+$/, "");
      if (allowedCorsOrigins.has(normalizedOrigin) || isSameOriginAsRequest(normalizedOrigin, req)) {
        callback(null, true);
        return;
      }
      const corsError = new Error("Origem n\xE3o autorizada pela pol\xEDtica de CORS.");
      corsError.status = 403;
      corsError.code = "CORS_ORIGIN_FORBIDDEN";
      callback(corsError);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Mission-Id",
      "X-File-Name",
      "X-File-Mime",
      "X-Evidence-Description",
      "X-Participant-Id"
    ]
  })(req, res, next);
});
app.use(express2.json());
var DEFAULT_RATE_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1e3;
var loginRateLimiter = createInMemoryRateLimiter({
  routeKey: "auth_login",
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_LOGIN_MAX) || 10,
  message: "Muitas tentativas de login. Aguarde alguns minutos e tente novamente."
});
var adminLoginRateLimiter = createInMemoryRateLimiter({
  routeKey: "auth_admin_login",
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_ADMIN_LOGIN_MAX) || 5,
  message: "Muitas tentativas de login administrativo. Aguarde alguns minutos e tente novamente."
});
var registerRateLimiter = createInMemoryRateLimiter({
  routeKey: "auth_register",
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_REGISTER_MAX) || 10,
  message: "Muitas tentativas de cadastro em sequ\xEAncia. Aguarde alguns minutos e tente novamente."
});
var recoverPasswordRateLimiter = createInMemoryRateLimiter({
  routeKey: "auth_recover_password",
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_RECOVER_MAX) || 5,
  message: "Muitas solicita\xE7\xF5es de recupera\xE7\xE3o de senha. Aguarde alguns minutos e tente novamente."
});
var evidenceUploadRateLimiter = createInMemoryRateLimiter({
  routeKey: "evidences_upload",
  windowMs: DEFAULT_RATE_WINDOW_MS,
  maxRequests: Number(process.env.RATE_LIMIT_UPLOAD_MAX) || 20,
  message: "Limite tempor\xE1rio de envios de evid\xEAncia atingido. Aguarde alguns minutos."
});
function assertParticipantEligibleForCompetition(targetDb, participantId) {
  const row = targetDb.prepare("SELECT status, disqualification_reason FROM participants WHERE id = ? LIMIT 1").get(participantId);
  if (row && String(row.status) === "Desclassificado") {
    return {
      ok: false,
      httpStatus: 403,
      code: "PARTICIPANT_DISQUALIFIED",
      error: "Sua conta foi desclassificada administrativamente e n\xE3o pode mais registrar progresso ou acumular pontos competitivos."
    };
  }
  return { ok: true };
}
function creditPointsInSql(params) {
  const activeDb = params.targetDb || db;
  const row = activeDb.prepare("SELECT * FROM participants WHERE id = ?").get(params.participantId);
  if (!row) return null;
  const participant = mapParticipantRow(row);
  if (participant.status === "Desclassificado" && params.sourceType !== "Ajuste Administrativo") {
    return {
      participant,
      effectiveDelta: 0,
      alreadyProcessed: false,
      disqualified: true
    };
  }
  if (params.eventKey) {
    const existingTx = activeDb.prepare("SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1").get(params.eventKey);
    if (existingTx) {
      return {
        participant,
        effectiveDelta: 0,
        alreadyProcessed: true
      };
    }
  }
  const previousBalance = Math.max(0, Math.min(MAX_PARTICIPANT_POINTS, participant.points));
  let effectiveDelta = 0;
  if (params.pointsDelta >= 0) {
    const remainingCap = Math.max(0, MAX_PARTICIPANT_POINTS - previousBalance);
    effectiveDelta = Math.min(params.pointsDelta, remainingCap);
  } else {
    effectiveDelta = Math.max(params.pointsDelta, -previousBalance);
  }
  const newBalance = previousBalance + effectiveDelta;
  const newMissionCount = params.incrementMissionCount ? participant.completedMissionsCount + 1 : participant.completedMissionsCount;
  const visitedStartups = params.visitedStartupId && !participant.visitedStartupsIds.includes(params.visitedStartupId) ? [...participant.visitedStartupsIds, params.visitedStartupId] : participant.visitedStartupsIds;
  const nowStr = (/* @__PURE__ */ new Date()).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  activeDb.prepare(`
    UPDATE participants
    SET points = ?,
        completed_missions_count = ?,
        visited_startups_json = ?
    WHERE id = ?
  `).run(newBalance, newMissionCount, JSON.stringify(visitedStartups), participant.id);
  const nowMs = Date.now();
  const txId = `tx-${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
  activeDb.prepare(`
    INSERT INTO points_transactions (
      id, participant_id, participant_name, source_type, source_title,
      points_delta, previous_balance, new_balance, created_at, created_at_ms, event_key, mission_id, source_completion_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    txId,
    participant.id,
    participant.name,
    params.sourceType,
    params.sourceTitle,
    effectiveDelta,
    previousBalance,
    newBalance,
    nowStr,
    nowMs,
    params.eventKey || null,
    params.missionId || null,
    params.sourceCompletionId || null
  );
  if (activeDb === db) {
    recalculateRankingsInDb();
  }
  const updatedRow = activeDb.prepare("SELECT * FROM participants WHERE id = ?").get(participant.id);
  return {
    participant: mapParticipantRow(updatedRow),
    effectiveDelta,
    alreadyProcessed: false
  };
}
function completeSequentialMissionInSql(params) {
  const activeDb = params.targetDb || db;
  const manageTx = !params.useExistingTransaction;
  const rollbackIfManaged = () => {
    if (!manageTx) return;
    try {
      activeDb.exec("ROLLBACK;");
    } catch {
    }
  };
  if (manageTx) {
    activeDb.exec("BEGIN IMMEDIATE TRANSACTION;");
  }
  try {
    const eligibility = assertParticipantEligibleForCompetition(activeDb, params.participantId);
    if (!eligibility.ok) {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: eligibility.httpStatus,
        status: "PARTICIPANT_DISQUALIFIED",
        message: eligibility.error
      };
    }
    if (activeDb === db) {
      ensureParticipantFirstMissionUnlockedInDb(params.participantId);
    }
    const missionRow = activeDb.prepare("SELECT * FROM missions WHERE id = ? LIMIT 1").get(params.missionId);
    if (!missionRow) {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: 404,
        status: "INVALID_MISSION",
        message: "Miss\xE3o n\xE3o encontrada no banco SQLite."
      };
    }
    const mission = mapMissionRow(missionRow);
    const seqOrder = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0 ? Number(missionRow.sequence_order) : null;
    if (!mission.active || seqOrder === null) {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: 400,
        status: "INVALID_MISSION",
        message: `A miss\xE3o "${mission.title}" n\xE3o faz parte da trilha ativa no momento.`
      };
    }
    const baseCompleteEventKey = `COMPLETE:${params.participantId}:${mission.id}`;
    const completeEventKey = resolveNextIdempotentEventKey(
      params.participantId,
      baseCompleteEventKey
    );
    const existingCompleteTx = findActiveTransactionByEventKeys(params.participantId, [
      baseCompleteEventKey,
      `${baseCompleteEventKey}:POST_SIM_REV`
    ]);
    const pmRow = activeDb.prepare(
      "SELECT * FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
    ).get(params.participantId, mission.id);
    if (existingCompleteTx || pmRow && String(pmRow.status) === "Conclu\xEDda") {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: 409,
        status: "ALREADY_USED",
        alreadyUsed: true,
        alreadyCompleted: true,
        message: `A miss\xE3o "${mission.title}" j\xE1 foi conclu\xEDda anteriormente e seus pontos j\xE1 foram creditados.`
      };
    }
    const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
    if (seqOrder > 1) {
      const prevMissionRow = activeDb.prepare(
        "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
      ).get(missionTrackKey, seqOrder - 1);
      if (prevMissionRow) {
        const prevCompleteTx = findActiveTransactionByEventKeys(params.participantId, [
          `COMPLETE:${params.participantId}:${prevMissionRow.id}`,
          `COMPLETE:${params.participantId}:${prevMissionRow.id}:POST_SIM_REV`
        ]);
        const prevPm = activeDb.prepare(
          "SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
        ).get(params.participantId, prevMissionRow.id);
        const isPrevCompleted = Boolean(prevCompleteTx) || prevPm && String(prevPm.status) === "Conclu\xEDda";
        if (!isPrevCompleted) {
          rollbackIfManaged();
          return {
            ok: false,
            httpStatus: 403,
            status: "MISSION_LOCKED",
            message: `Bloqueio sequencial: conclua primeiro a Miss\xE3o 0${seqOrder - 1} ("${prevMissionRow.title}") antes de realizar a Miss\xE3o 0${seqOrder}.`
          };
        }
      }
    }
    if (params.qrCodeRow) {
      const existingScan = activeDb.prepare(
        "SELECT id FROM qr_scans WHERE qr_code_id = ? AND participant_id = ? LIMIT 1"
      ).get(params.qrCodeRow.id, params.participantId);
      if (existingScan) {
        rollbackIfManaged();
        return {
          ok: false,
          httpStatus: 409,
          status: "ALREADY_USED",
          alreadyUsed: true,
          alreadyCompleted: true,
          message: `C\xF3digo ${params.qrCodeRow.code} j\xE1 utilizado! Voc\xEA j\xE1 concluiu a miss\xE3o "${mission.title}".`
        };
      }
      activeDb.prepare("UPDATE qr_codes SET scans_count = scans_count + 1 WHERE id = ?").run(
        params.qrCodeRow.id
      );
      activeDb.prepare(
        "INSERT INTO qr_scans (id, qr_code_id, participant_id, scanned_at) VALUES (?, ?, ?, ?)"
      ).run(
        `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        params.qrCodeRow.id,
        params.participantId,
        (/* @__PURE__ */ new Date()).toISOString()
      );
    }
    const nowMs = Date.now();
    const completionSourceTitle = params.qrCodeRow ? `Conclus\xE3o (${params.qrCodeRow.code}): ${mission.title}` : `Conclus\xE3o: ${mission.title}`;
    const rawUnlock = missionRow.unlock_points;
    const rawCompletion = missionRow.completion_points;
    const rawBonus = missionRow.max_speed_bonus;
    if (rawUnlock === null || rawUnlock === void 0 || rawCompletion === null || rawCompletion === void 0 || rawBonus === null || rawBonus === void 0 || !Number.isInteger(Number(rawUnlock)) || Number(rawUnlock) < 0 || !Number.isInteger(Number(rawCompletion)) || Number(rawCompletion) <= 0 || !Number.isInteger(Number(rawBonus)) || Number(rawBonus) < 0) {
      rollbackIfManaged();
      return {
        ok: false,
        httpStatus: 500,
        status: "INVALID_CIRCUIT_SCORING",
        message: `Erro cont\xE1bil: a miss\xE3o oficial "${mission.title}" (ID: ${mission.id}) n\xE3o possui valores din\xE2micos v\xE1lidos de pontua\xE7\xE3o no banco (unlock: ${missionRow.unlock_points}, completion: ${missionRow.completion_points}, bonus: ${missionRow.max_speed_bonus}). Opera\xE7\xE3o abortada e revertida integralmente.`
      };
    }
    const missionUnlockPoints = Number(rawUnlock);
    const missionCompletionPoints = Number(rawCompletion);
    const missionMaxSpeedBonus = Number(rawBonus);
    const missionTimerEnabled = missionRow.timer_enabled === void 0 || missionRow.timer_enabled === null ? true : Boolean(missionRow.timer_enabled);
    const startedAtMs = missionTimerEnabled && pmRow?.started_at_ms ? Number(pmRow.started_at_ms) : null;
    const submittedAtMs = pmRow?.submitted_at_ms ? Number(pmRow.submitted_at_ms) : null;
    const durationSeconds = !missionTimerEnabled ? 0 : pmRow?.duration_seconds ? Number(pmRow.duration_seconds) : getMissionConfiguredDurationSeconds(mission.id);
    let elapsedSeconds = 0;
    let speedBonus = 0;
    if (missionTimerEnabled && startedAtMs && missionMaxSpeedBonus > 0) {
      const effectiveEndMs = submittedAtMs ?? nowMs;
      elapsedSeconds = Math.max(0, Math.round((effectiveEndMs - startedAtMs) / 1e3));
      const remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
      if (remainingSeconds > 0 && durationSeconds > 0) {
        speedBonus = Math.round(missionMaxSpeedBonus * (remainingSeconds / durationSeconds));
        speedBonus = Math.max(0, Math.min(missionMaxSpeedBonus, speedBonus));
      }
    }
    let awardedUnlockPoints = 0;
    let newlyCreditedUnlockPoints = 0;
    {
      const legacyUnlockTx = findActiveTransactionByEventKeys(
        params.participantId,
        [
          `UNLOCK:${params.participantId}:${mission.id}`,
          `UNLOCK:${params.participantId}:${mission.id}:POST_SIM_REV`
        ],
        activeDb
      );
      const reversalTx = activeDb.prepare("SELECT id FROM points_transactions WHERE event_key = ? LIMIT 1").get(`REVERSAL:${params.participantId}:${mission.id}`);
      const validatedUnlockTx = findActiveTransactionByEventKeys(
        params.participantId,
        [
          `UNLOCK_VALIDATED:${params.participantId}:${mission.id}`,
          `UNLOCK_VALIDATED:${params.participantId}:${mission.id}:POST_SIM_REV`
        ],
        activeDb
      );
      const hasEffectiveUnlock = Boolean(legacyUnlockTx) && !Boolean(reversalTx) || Boolean(validatedUnlockTx);
      if (!hasEffectiveUnlock) {
        const baseUnlockKey = Boolean(reversalTx) ? `UNLOCK_VALIDATED:${params.participantId}:${mission.id}` : `UNLOCK:${params.participantId}:${mission.id}`;
        const unlockEventKey = resolveNextIdempotentEventKey(
          params.participantId,
          baseUnlockKey,
          `${baseUnlockKey}:POST_SIM_REV`,
          activeDb
        );
        const unlockCredit = creditPointsInSql({
          participantId: params.participantId,
          pointsDelta: missionUnlockPoints,
          sourceType: "Miss\xE3o",
          sourceTitle: `Desbloqueio: ${mission.title}`,
          incrementMissionCount: false,
          eventKey: unlockEventKey,
          missionId: mission.id,
          sourceCompletionId: params.sourceCompletionId,
          targetDb: activeDb
        });
        newlyCreditedUnlockPoints = unlockCredit?.effectiveDelta ?? 0;
        awardedUnlockPoints = newlyCreditedUnlockPoints;
      } else {
        awardedUnlockPoints = validatedUnlockTx ? Number(validatedUnlockTx.points_delta) : Number(legacyUnlockTx?.points_delta || missionUnlockPoints);
      }
    }
    const completionCredit = creditPointsInSql({
      participantId: params.participantId,
      pointsDelta: missionCompletionPoints,
      sourceType: params.sourceType,
      sourceTitle: completionSourceTitle,
      visitedStartupId: mission.startupId,
      incrementMissionCount: true,
      eventKey: completeEventKey,
      missionId: mission.id,
      sourceCompletionId: params.sourceCompletionId,
      targetDb: activeDb
    });
    const awardedCompletionPoints = completionCredit?.effectiveDelta ?? 0;
    let awardedSpeedBonus = 0;
    if (speedBonus > 0) {
      const speedBonusEventKey = resolveNextIdempotentEventKey(
        params.participantId,
        `SPEED_BONUS:${params.participantId}:${mission.id}`
      );
      const bonusCredit = creditPointsInSql({
        participantId: params.participantId,
        pointsDelta: speedBonus,
        sourceType: "Miss\xE3o",
        sourceTitle: `B\xF4nus de Velocidade (+${speedBonus} pts): ${mission.title}`,
        incrementMissionCount: false,
        eventKey: speedBonusEventKey,
        missionId: mission.id,
        sourceCompletionId: params.sourceCompletionId,
        targetDb: activeDb
      });
      awardedSpeedBonus = bonusCredit?.effectiveDelta ?? 0;
    }
    activeDb.prepare(`
      UPDATE participant_missions
      SET status = 'Conclu\xEDda',
          completed_at_ms = ?,
          elapsed_seconds = ?,
          unlock_points_awarded = ?,
          completion_points_awarded = ?,
          speed_bonus_awarded = ?,
          total_points_awarded = ? + ? + ?
      WHERE participant_id = ? AND mission_id = ?
    `).run(
      nowMs,
      elapsedSeconds,
      awardedUnlockPoints,
      awardedCompletionPoints,
      awardedSpeedBonus,
      awardedUnlockPoints,
      awardedCompletionPoints,
      awardedSpeedBonus,
      params.participantId,
      mission.id
    );
    let nextMissionUnlockedTitle = null;
    const awardedNextUnlockPoints = 0;
    const nextMissionRow = activeDb.prepare(
      "SELECT * FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
    ).get(missionTrackKey, seqOrder + 1);
    if (nextMissionRow) {
      const nextMissionId = String(nextMissionRow.id);
      const nextMissionTitle = String(nextMissionRow.title);
      const rawNextUnlock = nextMissionRow.unlock_points;
      if (rawNextUnlock === null || rawNextUnlock === void 0 || !Number.isInteger(Number(rawNextUnlock)) || Number(rawNextUnlock) < 0) {
        rollbackIfManaged();
        return {
          ok: false,
          httpStatus: 500,
          status: "INVALID_CIRCUIT_SCORING",
          message: `Erro cont\xE1bil: a pr\xF3xima miss\xE3o oficial "${nextMissionTitle}" (ID: ${nextMissionId}) n\xE3o possui pontua\xE7\xE3o din\xE2mica de desbloqueio v\xE1lida no banco (unlock: ${nextMissionRow.unlock_points}). Opera\xE7\xE3o abortada e revertida integralmente.`
        };
      }
      nextMissionUnlockedTitle = nextMissionTitle;
      activeDb.prepare(`
        INSERT INTO participant_missions (
          id, participant_id, mission_id, sequence_order, status,
          unlocked_at_ms, unlock_points_awarded, completion_points_awarded,
          speed_bonus_awarded, total_points_awarded
        ) VALUES (?, ?, ?, ?, 'Dispon\xEDvel', ?, 0, 0, 0, 0)
        ON CONFLICT(participant_id, mission_id) DO UPDATE SET
          status = CASE WHEN participant_missions.status = 'Conclu\xEDda' THEN 'Conclu\xEDda' ELSE 'Dispon\xEDvel' END,
          unlocked_at_ms = COALESCE(participant_missions.unlocked_at_ms, excluded.unlocked_at_ms)
      `).run(
        `pm-${params.participantId}-${nextMissionId}`,
        params.participantId,
        nextMissionId,
        seqOrder + 1,
        nowMs
      );
    }
    if (manageTx) {
      activeDb.exec("COMMIT;");
    }
    const updatedParticipant = activeDb.prepare("SELECT * FROM participants WHERE id = ?").get(params.participantId);
    const totalMissionPoints = newlyCreditedUnlockPoints + awardedCompletionPoints + awardedSpeedBonus;
    const bonusMsg = awardedSpeedBonus > 0 ? ` com B\xF4nus de Velocidade (+${awardedSpeedBonus} pts)! Total na miss\xE3o: ${totalMissionPoints} pts.` : " (sem b\xF4nus de velocidade adicional).";
    const unlockMsg = nextMissionUnlockedTitle ? ` Pr\xF3xima miss\xE3o "${nextMissionUnlockedTitle}" desbloqueada automaticamente!` : " Voc\xEA concluiu todas as miss\xF5es desta etapa!";
    return {
      ok: true,
      httpStatus: 200,
      status: "VALIDATED",
      missionId: mission.id,
      missionTitle: mission.title,
      completionPointsAwarded: awardedCompletionPoints,
      speedBonusAwarded: awardedSpeedBonus,
      unlockPointsAwarded: awardedNextUnlockPoints,
      initialUnlockPointsAwarded: newlyCreditedUnlockPoints,
      missionPointsAwarded: totalMissionPoints,
      pointsAwarded: totalMissionPoints,
      nextMissionUnlocked: nextMissionUnlockedTitle,
      participant: mapParticipantRow(updatedParticipant),
      message: `Miss\xE3o "${mission.title}" conclu\xEDda (+${awardedCompletionPoints} pts)${newlyCreditedUnlockPoints > 0 ? ` +${newlyCreditedUnlockPoints} pts de desbloqueio` : ""}${bonusMsg}${unlockMsg}`
    };
  } catch (err) {
    rollbackIfManaged();
    const errMsg = String(err?.message || "");
    if (errMsg.includes("UNIQUE constraint failed")) {
      return {
        ok: false,
        httpStatus: 409,
        status: "ALREADY_USED",
        alreadyUsed: true,
        alreadyCompleted: true,
        message: "Esta opera\xE7\xE3o j\xE1 foi registrada anteriormente (prote\xE7\xE3o contra duplicidade)."
      };
    }
    throw err;
  }
}
function completeExtraMissionInExistingTx(params) {
  const { targetDb, participantId, missionRow, sourceCompletionId, nowMs } = params;
  const missionId = String(missionRow.id);
  const missionTitle = String(missionRow.title || "Miss\xE3o Extra");
  const nowIso = new Date(nowMs).toISOString();
  const participantRow = targetDb.prepare(
    "SELECT id, name, status, points, completed_missions_count, visited_startups_json FROM participants WHERE id = ? LIMIT 1"
  ).get(participantId);
  if (!participantRow) {
    return { ok: false, httpStatus: 404, error: "Participante n\xE3o encontrado para conclus\xE3o." };
  }
  if (String(participantRow.status) === "Desclassificado") {
    return {
      ok: false,
      httpStatus: 403,
      error: "Participante desclassificado n\xE3o pode acumular pontos competitivos."
    };
  }
  const baseEventKey = `COMPLETE:${participantId}:${missionId}`;
  const existingTx = findActiveTransactionByEventKeys(participantId, [
    baseEventKey,
    `${baseEventKey}:POST_SIM_REV`
  ]);
  const prevPoints = Number(participantRow.points || 0);
  const requestedPts = Math.max(0, Math.trunc(Number(missionRow.points || 0)));
  const reservation = calculateParticipantReservedPoints(participantId);
  const maxAllowedByReserve = Math.max(0, reservation.freeMargin);
  const pointsDelta = existingTx ? 0 : Math.max(0, Math.min(requestedPts, maxAllowedByReserve, MAX_PARTICIPANT_POINTS - prevPoints));
  const newPoints = prevPoints + pointsDelta;
  const existingPm = targetDb.prepare(
    "SELECT id FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
  ).get(participantId, missionId);
  if (existingPm) {
    targetDb.prepare(
      `UPDATE participant_missions
         SET status = 'Conclu\xEDda', completed_at_ms = ?, completion_points_awarded = ?, total_points_awarded = ?
         WHERE id = ?`
    ).run(nowMs, pointsDelta, pointsDelta, existingPm.id);
  } else {
    targetDb.prepare(
      `INSERT INTO participant_missions (
           id, participant_id, mission_id, sequence_order, status, unlocked_at_ms, completed_at_ms,
           completion_points_awarded, total_points_awarded
         ) VALUES (?, ?, ?, 0, 'Conclu\xEDda', ?, ?, ?, ?)`
    ).run(
      `pm-${participantId}-${missionId}`,
      participantId,
      missionId,
      nowMs,
      nowMs,
      pointsDelta,
      pointsDelta
    );
  }
  if (pointsDelta > 0) {
    const eventKey = resolveNextIdempotentEventKey(participantId, baseEventKey);
    const visitedList = (() => {
      try {
        const parsed = JSON.parse(participantRow.visited_startups_json || "[]");
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    })();
    const startupId = String(missionRow.startup_id || "");
    if (startupId && !visitedList.includes(startupId)) {
      visitedList.push(startupId);
    }
    targetDb.prepare(
      `UPDATE participants
         SET points = ?, completed_missions_count = completed_missions_count + 1, visited_startups_json = ?
         WHERE id = ?`
    ).run(newPoints, JSON.stringify(visitedList), participantId);
    targetDb.prepare(
      `INSERT INTO points_transactions (
           id, participant_id, participant_name, source_type, source_title,
           points_delta, previous_balance, new_balance, created_at, created_at_ms, event_key, mission_id, source_completion_id
         ) VALUES (?, ?, ?, 'Miss\xE3o', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `tx-${nowMs}-${Math.floor(Math.random() * 1e4)}`,
      participantId,
      participantRow.name,
      `Miss\xE3o Extra: ${missionTitle}`,
      pointsDelta,
      prevPoints,
      newPoints,
      nowIso,
      nowMs,
      eventKey,
      missionId,
      sourceCompletionId
    );
  }
  return { ok: true, pointsAwarded: pointsDelta };
}
function computeHomologationSnapshot(targetDb, scope, eventDate) {
  if (scope === "GERAL") {
    const ranking = targetDb.prepare(
      `SELECT id, name, nickname, points, ranking_position, completed_missions_count
           FROM participants
           WHERE UPPER(role) = 'PARTICIPANT' AND status = 'Ativo'
           ORDER BY points DESC, completed_missions_count DESC, id ASC`
    ).all().map((row, idx) => ({
      participantId: row.id,
      participantName: row.name,
      points: Number(row.points || 0),
      position: idx + 1
    }));
    const leader2 = ranking[0] || null;
    const leaderEvidences = leader2 ? targetDb.prepare(
      `SELECT id, mission_id, status, points_awarded, reversed_points
               FROM mission_completions
               WHERE participant_id = ?
               ORDER BY id ASC`
    ).all(leader2.participantId) : [];
    const evidenceSummary2 = {
      total: leaderEvidences.length,
      approved: leaderEvidences.filter((e) => e.status === "Aprovada").length,
      pending: leaderEvidences.filter((e) => e.status === "Pendente").length,
      rejected: leaderEvidences.filter((e) => e.status === "Rejeitada").length
    };
    const canonicalPayload2 = {
      scope: "GERAL",
      eventDate: null,
      leader: leader2,
      topThree: ranking.slice(0, 3),
      leaderEvidences: leaderEvidences.map((e) => ({
        id: e.id,
        missionId: e.mission_id,
        status: e.status,
        pointsAwarded: Number(e.points_awarded || 0),
        reversedPoints: Number(e.reversed_points || 0)
      }))
    };
    const dataFingerprint2 = crypto7.createHash("sha256").update(JSON.stringify(canonicalPayload2)).digest("hex");
    return {
      scope,
      eventDate: null,
      leader: leader2,
      evidenceSummary: evidenceSummary2,
      dataFingerprint: dataFingerprint2
    };
  }
  const dayConfig = DAILY_AWARD_DAYS.find((d) => d.eventDate === eventDate);
  if (!dayConfig) {
    return {
      scope,
      eventDate,
      leader: null,
      evidenceSummary: { total: 0, approved: 0, pending: 0, rejected: 0 },
      dataFingerprint: crypto7.createHash("sha256").update(JSON.stringify({ scope: "DIARIO", eventDate, leader: null })).digest("hex")
    };
  }
  const liveDayRanking = computeLiveDailyRanking(targetDb, dayConfig);
  const topEntry = liveDayRanking[0] || null;
  let leader = null;
  if (topEntry) {
    const pRow = targetDb.prepare("SELECT name FROM participants WHERE id = ? LIMIT 1").get(topEntry.participantId);
    leader = {
      participantId: topEntry.participantId,
      participantName: pRow?.name || topEntry.displayName,
      points: topEntry.dailyPoints,
      position: topEntry.position,
      lastMissionCompletedAtMs: topEntry.lastMissionCompletedAtMs
    };
  }
  const dayMissionIds = leader ? targetDb.prepare(
    `SELECT DISTINCT mission_id
             FROM points_transactions
             WHERE participant_id = ?
               AND mission_id IS NOT NULL
               AND created_at_ms IS NOT NULL
               AND created_at_ms >= ?
               AND created_at_ms < ?`
  ).all(leader.participantId, dayConfig.dayStartMs, dayConfig.scheduledCloseAtMs).map((r) => r.mission_id) : [];
  const leaderDayEvidences = leader && dayMissionIds.length > 0 ? targetDb.prepare(
    `SELECT id, mission_id, status, points_awarded, reversed_points
               FROM mission_completions
               WHERE participant_id = ?
                 AND mission_id IN (${dayMissionIds.map(() => "?").join(",")})
               ORDER BY id ASC`
  ).all(leader.participantId, ...dayMissionIds) : [];
  const evidenceSummary = {
    total: leaderDayEvidences.length,
    approved: leaderDayEvidences.filter((e) => e.status === "Aprovada").length,
    pending: leaderDayEvidences.filter((e) => e.status === "Pendente").length,
    rejected: leaderDayEvidences.filter((e) => e.status === "Rejeitada").length
  };
  const canonicalPayload = {
    scope: "DIARIO",
    eventDate: dayConfig.eventDate,
    leader,
    topThree: liveDayRanking.slice(0, 3).map((e) => ({
      participantId: e.participantId,
      dailyPoints: e.dailyPoints,
      position: e.position,
      lastMissionCompletedAtMs: e.lastMissionCompletedAtMs
    })),
    leaderEvidences: leaderDayEvidences.map((e) => ({
      id: e.id,
      missionId: e.mission_id,
      status: e.status,
      pointsAwarded: Number(e.points_awarded || 0),
      reversedPoints: Number(e.reversed_points || 0)
    }))
  };
  const dataFingerprint = crypto7.createHash("sha256").update(JSON.stringify(canonicalPayload)).digest("hex");
  return {
    scope,
    eventDate: dayConfig.eventDate,
    leader,
    evidenceSummary,
    dataFingerprint
  };
}
function revalidateActiveHomologationsInDb(targetDb, triggerReason) {
  const activeRows = targetDb.prepare("SELECT * FROM winner_homologations WHERE status = 'Homologado'").all();
  if (activeRows.length === 0) return 0;
  let invalidatedCount = 0;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  for (const row of activeRows) {
    const scope = String(row.scope);
    const eventDate = row.event_date ? String(row.event_date) : null;
    const savedFingerprint = String(row.data_fingerprint || "");
    const currentSnapshot = computeHomologationSnapshot(targetDb, scope, eventDate);
    if (currentSnapshot.dataFingerprint !== savedFingerprint) {
      targetDb.prepare(
        `UPDATE winner_homologations
           SET status = 'Invalidado',
               invalidated_reason = ?,
               invalidated_at = ?
           WHERE id = ? AND status = 'Homologado'`
      ).run(triggerReason, nowIso, String(row.id));
      invalidatedCount++;
    }
  }
  return invalidatedCount;
}
registerMigratedRoutes(app, {
  getAuthRepo: () => getAuthRepository(),
  getCatalogAdminRepo: () => getCatalogAdminRepository(),
  getMissionEngineRepo: () => getMissionEngineRepository(),
  getEvidenceValidationRepo: () => getEvidenceValidationRepository(process.env, {
    onPostMutation: (reason) => revalidateActiveHomologationsInDb(db, reason)
  }),
  getRankingHomologationRepo: () => getRankingHomologationRepository(),
  getParticipantsBootstrapRepo: () => getParticipantsBootstrapRepository(),
  authMiddlewares: { requireAuth, requireParticipant, requireAdmin },
  loginRateLimiter,
  adminLoginRateLimiter,
  registerRateLimiter,
  recoverPasswordRateLimiter,
  evidenceUploadRateLimiter,
  onSqliteLoginRefresh: () => {
    if (isSqliteDriver()) {
      recalculateRankingsInDb();
    }
  }
});
function normalizeAndValidateBrazilianPhone2(raw) {
  const rawStr = typeof raw === "string" || typeof raw === "number" ? String(raw) : "";
  let digits = rawStr.replace(/\D/g, "");
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    digits = digits.slice(2);
  }
  if (!digits) {
    return {
      ok: false,
      code: "PHONE_REQUIRED",
      error: "Informe seu telefone ou WhatsApp com DDD."
    };
  }
  if (digits.length !== 10 && digits.length !== 11) {
    return {
      ok: false,
      code: "INVALID_PHONE",
      error: "Informe um telefone brasileiro v\xE1lido com DDD (10 d\xEDgitos para fixo ou 11 para celular)."
    };
  }
  if (/^(\d)\1+$/.test(digits)) {
    return {
      ok: false,
      code: "INVALID_PHONE",
      error: "N\xFAmero de telefone inv\xE1lido."
    };
  }
  if (!VALID_BRAZILIAN_DDDS.has(digits.slice(0, 2))) {
    return {
      ok: false,
      code: "INVALID_PHONE",
      error: "DDD inv\xE1lido. Informe um DDD brasileiro v\xE1lido."
    };
  }
  if (digits.length === 11 && digits[2] !== "9") {
    return {
      ok: false,
      code: "INVALID_PHONE",
      error: "N\xFAmeros de celular com 11 d\xEDgitos devem come\xE7ar com 9 ap\xF3s o DDD."
    };
  }
  if (digits.length === 10 && !/[2-5]/.test(digits[2])) {
    return {
      ok: false,
      code: "INVALID_PHONE",
      error: "N\xFAmero de telefone fixo inv\xE1lido ap\xF3s o DDD."
    };
  }
  return { ok: true, normalized: digits };
}
function registerParticipantInDb(targetDb, payload, hooks) {
  const { name, email, phone, password, role, privacyNoticeAccepted, privacyNoticeVersion } = payload;
  if (role && String(role).toUpperCase() === "ADMIN") {
    return {
      ok: false,
      httpStatus: 403,
      code: "PRIVILEGE_ESCALATION_BLOCKED",
      error: "Opera\xE7\xE3o bloqueada (HTTP 403): n\xE3o \xE9 permitido atribuir papel ADMIN pelo cadastro de participantes."
    };
  }
  const privacyCheck = validatePrivacyNoticeAcceptance({
    privacyNoticeAccepted,
    privacyNoticeVersion
  });
  if (!privacyCheck.ok) {
    return privacyCheck;
  }
  const effectivePrivacyVersion = privacyCheck.version;
  const privacyNoticeAcceptedAt = privacyCheck.acceptedAt;
  const phoneCheck = normalizeAndValidateBrazilianPhone2(phone);
  if (!phoneCheck.ok) {
    return {
      ok: false,
      httpStatus: 400,
      code: phoneCheck.code,
      error: phoneCheck.error
    };
  }
  const normalizedPhone = phoneCheck.normalized;
  const cleanName = (name || "Participante Summit").trim();
  const cleanEmail = (email || `visitante.${Date.now()}@summit2026.br`).trim().toLowerCase();
  const nickname = cleanName.split(/\s+/)[0];
  const initials = cleanName.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const passwordHash = password ? hashPassword(password) : hashPassword(crypto7.randomUUID());
  const newId = `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowStr = (/* @__PURE__ */ new Date()).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
  try {
    const existing = targetDb.prepare("SELECT id FROM participants WHERE LOWER(email) = ? LIMIT 1").get(cleanEmail);
    if (existing) {
      targetDb.exec("ROLLBACK;");
      return {
        ok: false,
        httpStatus: 409,
        code: "EMAIL_ALREADY_REGISTERED",
        error: "Este e-mail j\xE1 possui cadastro. Fa\xE7a login para acessar sua conta."
      };
    }
    targetDb.prepare("UPDATE participants SET is_current_session = 0 WHERE UPPER(role) = 'PARTICIPANT'").run();
    targetDb.prepare(`
        INSERT INTO participants (
          id, name, nickname, email, phone, password_hash, role, avatar, points, ranking_position,
          completed_missions_count, visited_startups_json,
          registered_at, status, show_nickname_in_public_ranking,
          allow_activity_notifications, share_startup_interests, is_current_session,
          privacy_notice_accepted, privacy_notice_accepted_at, privacy_notice_version
        ) VALUES (?, ?, ?, ?, ?, ?, 'PARTICIPANT', ?, 0, 1, 0, '[]', ?, 'Ativo', 1, 1, 0, 1, 1, ?, ?)
      `).run(
      newId,
      cleanName,
      nickname,
      cleanEmail,
      normalizedPhone,
      passwordHash,
      initials || "PS",
      nowStr,
      privacyNoticeAcceptedAt,
      effectivePrivacyVersion
    );
    if (hooks?.onAfterInsert) {
      hooks.onAfterInsert(newId);
    }
    targetDb.exec("COMMIT;");
  } catch (err) {
    try {
      targetDb.exec("ROLLBACK;");
    } catch (_) {
    }
    const errMsg = err instanceof Error ? err.message : String(err);
    if (errMsg.includes("UNIQUE constraint failed") && errMsg.includes("email")) {
      return {
        ok: false,
        httpStatus: 409,
        code: "EMAIL_ALREADY_REGISTERED",
        error: "Este e-mail j\xE1 possui cadastro. Fa\xE7a login para acessar sua conta."
      };
    }
    throw err;
  }
  const createdRow = targetDb.prepare("SELECT * FROM participants WHERE id = ?").get(newId);
  const user = mapParticipantRow(createdRow);
  const sessionToken = hooks?.createSession ? hooks.createSession({
    userId: user.id,
    email: user.email,
    role: "PARTICIPANT"
  }) : void 0;
  return {
    ok: true,
    httpStatus: 201,
    token: sessionToken?.token,
    expiresAt: sessionToken?.expiresAt,
    user,
    message: "Cadastro gravado com sucesso no banco de dados SQLite!"
  };
}
var EMAIL_VALIDATION_REGEX3 = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var MIN_PASSWORD_LENGTH3 = 6;
function computeInitialsFromName2(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
function updateParticipantProfileInDb(targetDb, participantId, rawBody, options) {
  if (rawBody.id !== void 0 && String(rawBody.id) !== participantId || rawBody.participantId !== void 0 && String(rawBody.participantId) !== participantId) {
    return {
      ok: false,
      httpStatus: 403,
      code: "FORBIDDEN_OTHER_PARTICIPANT",
      error: "Opera\xE7\xE3o bloqueada (HTTP 403): voc\xEA s\xF3 pode atualizar os seus pr\xF3prios dados cadastrais."
    };
  }
  if (!options?.allowAdminFields && (rawBody.role !== void 0 || rawBody.isAdmin !== void 0 || rawBody.permissions !== void 0 || rawBody.points !== void 0 || rawBody.completedMissionsCount !== void 0 || rawBody.completed_missions_count !== void 0 || rawBody.rankingPosition !== void 0 || rawBody.ranking_position !== void 0 || rawBody.status !== void 0 || rawBody.visitedStartupsIds !== void 0)) {
    return {
      ok: false,
      httpStatus: 403,
      code: "PROTECTED_FIELD_MUTATION_BLOCKED",
      error: "Opera\xE7\xE3o bloqueada (HTTP 403): n\xE3o \xE9 permitido alterar papel, permiss\xF5es, pontua\xE7\xE3o ou progresso por esta rota."
    };
  }
  const currentRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(participantId);
  if (!currentRow) {
    return {
      ok: false,
      httpStatus: 404,
      code: "PARTICIPANT_NOT_FOUND",
      error: "Participante n\xE3o encontrado."
    };
  }
  const current = mapParticipantRow(currentRow);
  const rawName = rawBody.name !== void 0 ? String(rawBody.name).trim() : current.name;
  if (!rawName || rawName.length < 2) {
    return {
      ok: false,
      httpStatus: 400,
      code: "INVALID_NAME",
      error: "Informe um nome completo v\xE1lido (m\xEDnimo 2 caracteres)."
    };
  }
  const rawEmail = rawBody.email !== void 0 ? String(rawBody.email).trim().toLowerCase() : current.email.toLowerCase();
  if (!rawEmail || !EMAIL_VALIDATION_REGEX3.test(rawEmail)) {
    return {
      ok: false,
      httpStatus: 400,
      code: "INVALID_EMAIL",
      error: "Informe um endere\xE7o de e-mail v\xE1lido."
    };
  }
  const emailOwner = targetDb.prepare("SELECT id FROM participants WHERE LOWER(email) = ? AND id != ? LIMIT 1").get(rawEmail, participantId);
  if (emailOwner) {
    return {
      ok: false,
      httpStatus: 409,
      code: "EMAIL_ALREADY_IN_USE",
      error: "Este e-mail j\xE1 est\xE1 cadastrado para outro participante."
    };
  }
  let nextPhone = current.phone ?? null;
  if (rawBody.phone !== void 0) {
    const phoneCheck = normalizeAndValidateBrazilianPhone2(rawBody.phone);
    if (!phoneCheck.ok) {
      return {
        ok: false,
        httpStatus: 400,
        code: phoneCheck.code,
        error: phoneCheck.error
      };
    }
    nextPhone = phoneCheck.normalized;
  }
  const currentPassword = typeof rawBody.currentPassword === "string" ? rawBody.currentPassword : "";
  const newPassword = typeof rawBody.newPassword === "string" ? rawBody.newPassword : "";
  const confirmNewPassword = typeof rawBody.confirmNewPassword === "string" ? rawBody.confirmNewPassword : "";
  const wantsPasswordChange = Boolean(currentPassword || newPassword || confirmNewPassword);
  let nextPasswordHash = null;
  if (wantsPasswordChange) {
    if (!currentPassword) {
      return {
        ok: false,
        httpStatus: 400,
        code: "CURRENT_PASSWORD_REQUIRED",
        error: "Informe sua senha atual para definir uma nova senha."
      };
    }
    if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH3) {
      return {
        ok: false,
        httpStatus: 400,
        code: "WEAK_PASSWORD",
        error: `A nova senha deve conter pelo menos ${MIN_PASSWORD_LENGTH3} caracteres.`
      };
    }
    if (newPassword !== confirmNewPassword) {
      return {
        ok: false,
        httpStatus: 400,
        code: "PASSWORD_MISMATCH",
        error: "A nova senha e a confirma\xE7\xE3o n\xE3o coincidem."
      };
    }
    const storedHash = currentRow.password_hash ? String(currentRow.password_hash) : null;
    if (!verifyPassword(currentPassword, storedHash)) {
      return {
        ok: false,
        httpStatus: 401,
        code: "INVALID_CURRENT_PASSWORD",
        error: "A senha atual informada est\xE1 incorreta."
      };
    }
    nextPasswordHash = hashPassword(newPassword);
  }
  const nextNickname = rawBody.nickname !== void 0 && String(rawBody.nickname).trim().length > 0 ? String(rawBody.nickname).trim() : rawName.split(/\s+/)[0];
  const nextAvatar = computeInitialsFromName2(rawName);
  targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
  try {
    if (nextPasswordHash) {
      targetDb.prepare(
        "UPDATE participants SET name = ?, nickname = ?, email = ?, phone = ?, avatar = ?, password_hash = ? WHERE id = ?"
      ).run(rawName, nextNickname, rawEmail, nextPhone, nextAvatar, nextPasswordHash, participantId);
    } else {
      targetDb.prepare("UPDATE participants SET name = ?, nickname = ?, email = ?, phone = ?, avatar = ? WHERE id = ?").run(rawName, nextNickname, rawEmail, nextPhone, nextAvatar, participantId);
    }
    if (rawEmail !== current.email.toLowerCase()) {
      targetDb.prepare("UPDATE auth_sessions SET user_email = ? WHERE user_id = ? AND revoked = 0").run(rawEmail, participantId);
    }
    targetDb.exec("COMMIT;");
  } catch (err) {
    targetDb.exec("ROLLBACK;");
    throw err;
  }
  const updatedRow = targetDb.prepare("SELECT * FROM participants WHERE id = ? LIMIT 1").get(participantId);
  return {
    ok: true,
    participant: mapParticipantRow(updatedRow),
    passwordChanged: Boolean(nextPasswordHash),
    message: nextPasswordHash ? "Dados cadastrais e senha atualizados com sucesso." : "Dados cadastrais atualizados com sucesso."
  };
}
function resetParticipantPasswordInDb(targetDb, params) {
  const newPassword = typeof params.newPassword === "string" ? params.newPassword : "";
  const confirmPassword = typeof params.confirmPassword === "string" ? params.confirmPassword : "";
  if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH3) {
    return {
      ok: false,
      httpStatus: 400,
      code: "WEAK_PASSWORD",
      error: `A nova senha deve conter pelo menos ${MIN_PASSWORD_LENGTH3} caracteres.`
    };
  }
  if (newPassword !== confirmPassword) {
    return {
      ok: false,
      httpStatus: 400,
      code: "PASSWORD_MISMATCH",
      error: "A nova senha e a confirma\xE7\xE3o n\xE3o coincidem."
    };
  }
  const targetRow = targetDb.prepare("SELECT id, role FROM participants WHERE id = ? LIMIT 1").get(params.participantId);
  if (!targetRow) {
    return {
      ok: false,
      httpStatus: 404,
      code: "PARTICIPANT_NOT_FOUND",
      error: "Participante n\xE3o encontrado."
    };
  }
  if (String(targetRow.role || "").toUpperCase() !== "PARTICIPANT") {
    return {
      ok: false,
      httpStatus: 403,
      code: "ADMIN_PASSWORD_RESET_FORBIDDEN",
      error: "Opera\xE7\xE3o negada: n\xE3o \xE9 permitido redefinir senha de contas administrativas por este endpoint."
    };
  }
  const nextPasswordHash = hashPassword(newPassword);
  const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  let sessionsRevoked = 0;
  targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
  try {
    const updateRes = targetDb.prepare("UPDATE participants SET password_hash = ? WHERE id = ? AND UPPER(role) = 'PARTICIPANT'").run(nextPasswordHash, targetRow.id);
    if (Number(updateRes.changes) !== 1) {
      throw new Error("PARTICIPANT_PASSWORD_UPDATE_FAILED");
    }
    const revokeRes = targetDb.prepare("UPDATE auth_sessions SET revoked = 1 WHERE user_id = ?").run(targetRow.id);
    sessionsRevoked = Number(revokeRes.changes || 0);
    targetDb.exec("COMMIT;");
  } catch (err) {
    try {
      targetDb.exec("ROLLBACK;");
    } catch {
    }
    throw err;
  }
  console.log(
    `[AdminAudit] Redefini\xE7\xE3o administrativa de senha executada: adminId=${params.adminId} targetParticipantId=${targetRow.id} sessionsRevoked=${sessionsRevoked} timestamp=${updatedAt}`
  );
  return {
    ok: true,
    httpStatus: 200,
    participantId: targetRow.id,
    sessionsRevoked,
    updatedAt,
    message: "Senha do participante redefinida com sucesso e sess\xF5es anteriores revogadas."
  };
}
function submitEvidenceUploadInDb(targetDb, params) {
  const storageDir = params.storageDir || EVIDENCE_STORAGE_DIR;
  const missionRow = targetDb.prepare("SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1").get(params.missionId);
  if (!missionRow) {
    return {
      ok: false,
      httpStatus: 404,
      code: "MISSION_NOT_FOUND",
      error: "Miss\xE3o n\xE3o encontrada ou inativa."
    };
  }
  const uploadAvailCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
  if (uploadAvailCheck.blocked) {
    return {
      ok: false,
      httpStatus: 403,
      code: "MISSION_NOT_AVAILABLE_YET",
      error: `Esta miss\xE3o ainda n\xE3o foi liberada. Aguarde a data e hor\xE1rio autorizados (${uploadAvailCheck.availableFromIso}).`
    };
  }
  if (!Boolean(missionRow.requires_evidence)) {
    return {
      ok: false,
      httpStatus: 400,
      code: "EVIDENCE_NOT_REQUIRED",
      error: "Esta miss\xE3o n\xE3o exige o envio de evid\xEAncia por arquivo."
    };
  }
  const requiredEvidenceCount = Math.max(1, Number(missionRow.required_evidence_count || 1));
  if (requiredEvidenceCount > 1) {
    return {
      ok: false,
      httpStatus: 400,
      code: "MULTIPLE_EVIDENCE_REQUIRED",
      error: `Esta miss\xE3o exige o envio de exatamente ${requiredEvidenceCount} imagens na mesma submiss\xE3o.`
    };
  }
  const rawEvType = String(missionRow.evidence_type || "photo").toLowerCase();
  const validEvTypes = [
    "photo",
    "print",
    "video",
    "photo_or_video",
    "text",
    "file",
    "both"
  ];
  const requiredType = validEvTypes.includes(
    rawEvType
  ) ? rawEvType : "photo";
  if (requiredType === "text") {
    return {
      ok: false,
      httpStatus: 400,
      code: "TEXT_EVIDENCE_ONLY",
      error: "Esta miss\xE3o exige resposta em texto pela rota de submiss\xE3o de texto."
    };
  }
  const maxVideoSeconds = missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== void 0 ? Number(missionRow.max_video_seconds) : null;
  const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
  let completionPoints = 0;
  if (isOfficial) {
    const rawComp = missionRow.completion_points;
    if (rawComp === null || rawComp === void 0 || !Number.isInteger(Number(rawComp)) || Number(rawComp) <= 0) {
      return {
        ok: false,
        httpStatus: 500,
        code: "INVALID_CIRCUIT_SCORING",
        error: `A miss\xE3o oficial "${missionRow.title}" n\xE3o possui completion_points din\xE2mico v\xE1lido no banco.`
      };
    }
    completionPoints = Number(rawComp);
  } else {
    completionPoints = Number(missionRow.points || 0);
  }
  const fileCheck = validateAndDetectEvidenceFile({
    buffer: params.buffer,
    originalName: params.originalName,
    declaredMimeType: params.declaredMimeType,
    requiredType,
    maxVideoSeconds
  });
  if (!fileCheck.ok) {
    return fileCheck;
  }
  saveEvidenceFileToDisk(params.buffer, fileCheck.storedName, storageDir);
  const newId = `val-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const evidenceCode = `EV-${Date.now().toString().slice(-6)}`;
  const nowMs = Date.now();
  const nowStr = new Date(nowMs).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  const description = (params.description || "").trim() || `Arquivo enviado: ${fileCheck.safeDisplayName}`;
  const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
  const allowSharedEvidence = Boolean(missionRow.allow_shared_evidence);
  targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
  try {
    if (isOfficial && Number(missionRow.sequence_order) > 1) {
      const seqOrder = Number(missionRow.sequence_order);
      const prevMission = targetDb.prepare(
        "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
      ).get(missionTrackKey, seqOrder - 1);
      if (prevMission) {
        const prevCompleteTx = findActiveTransactionByEventKeys(
          params.participantId,
          [
            `COMPLETE:${params.participantId}:${prevMission.id}`,
            `COMPLETE:${params.participantId}:${prevMission.id}:POST_SIM_REV`
          ],
          targetDb
        );
        const prevPm = targetDb.prepare(
          "SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
        ).get(params.participantId, prevMission.id);
        if (!prevCompleteTx && (!prevPm || prevPm.status !== "Conclu\xEDda")) {
          targetDb.exec("ROLLBACK;");
          deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
          return {
            ok: false,
            httpStatus: 403,
            code: "MISSION_LOCKED",
            error: `Bloqueio sequencial: conclua e aguarde a aprova\xE7\xE3o da Miss\xE3o 0${seqOrder - 1} antes de enviar evid\xEAncias desta miss\xE3o.`
          };
        }
      }
    }
    const existingCompleteTx = findActiveTransactionByEventKeys(
      params.participantId,
      [
        `COMPLETE:${params.participantId}:${params.missionId}`,
        `COMPLETE:${params.participantId}:${params.missionId}:POST_SIM_REV`
      ],
      targetDb
    );
    const existingPm = targetDb.prepare(
      "SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
    ).get(params.participantId, params.missionId);
    const existingSubmission = targetDb.prepare(
      "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
    ).get(params.participantId, params.missionId);
    if (existingCompleteTx || existingPm && existingPm.status === "Conclu\xEDda" || existingSubmission) {
      targetDb.exec("ROLLBACK;");
      deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
      return {
        ok: false,
        httpStatus: 409,
        code: "EVIDENCE_ALREADY_SUBMITTED",
        error: existingSubmission?.status === "Pendente" ? "Voc\xEA j\xE1 enviou uma evid\xEAncia para esta miss\xE3o e ela est\xE1 aguardando valida\xE7\xE3o." : "Esta miss\xE3o j\xE1 foi conclu\xEDda e validada anteriormente."
      };
    }
    const sameParticipantReuse = targetDb.prepare(
      `SELECT id, mission_id, mission_title
         FROM mission_completions
         WHERE evidence_sha256 = ?
           AND participant_id = ?
           AND status IN ('Pendente', 'Aprovada')
         LIMIT 1`
    ).get(fileCheck.sha256, params.participantId) || targetDb.prepare(
      `SELECT mc.id, mc.mission_id, mc.mission_title
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.sha256 = ?
             AND mc.participant_id = ?
             AND mc.status IN ('Pendente', 'Aprovada')
           LIMIT 1`
    ).get(fileCheck.sha256, params.participantId);
    if (sameParticipantReuse) {
      targetDb.exec("ROLLBACK;");
      deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
      return {
        ok: false,
        httpStatus: 409,
        code: "DUPLICATE_EVIDENCE_FILE",
        error: `Este arquivo j\xE1 foi utilizado por voc\xEA na miss\xE3o "${sameParticipantReuse.mission_title}". Envie uma evid\xEAncia in\xE9dita.`
      };
    }
    const otherParticipantReuse = targetDb.prepare(
      `SELECT id, mission_id, mission_title, participant_id
         FROM mission_completions
         WHERE evidence_sha256 = ?
           AND participant_id != ?
           AND status IN ('Pendente', 'Aprovada')
         LIMIT 1`
    ).get(fileCheck.sha256, params.participantId) || targetDb.prepare(
      `SELECT mc.id, mc.mission_id, mc.mission_title, mc.participant_id
           FROM mission_completion_files mcf
           INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
           WHERE mcf.sha256 = ?
             AND mc.participant_id != ?
             AND mc.status IN ('Pendente', 'Aprovada')
           LIMIT 1`
    ).get(fileCheck.sha256, params.participantId);
    if (otherParticipantReuse) {
      const isAllowedCollectivePhoto = allowSharedEvidence && otherParticipantReuse.mission_id === String(missionRow.id);
      if (!isAllowedCollectivePhoto) {
        targetDb.exec("ROLLBACK;");
        deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
        return {
          ok: false,
          httpStatus: 409,
          code: "DUPLICATE_EVIDENCE_FILE",
          error: "Este arquivo j\xE1 foi enviado anteriormente em outra submiss\xE3o. Utilize um registro in\xE9dito para esta miss\xE3o."
        };
      }
    }
    targetDb.prepare(`
        INSERT INTO mission_completions (
          id, participant_id, participant_name, mission_id, mission_title,
          startup_id, startup_name, submitted_at, evidence_description,
          evidence_code, evidence_file_name, evidence_stored_name,
          evidence_mime_type, evidence_size_bytes, evidence_sha256,
          evidence_duration_seconds, points_awarded, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
      `).run(
      newId,
      params.participantId,
      params.participantName,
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
      const frozenElapsed = existingPm?.started_at_ms ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1e3)) : 0;
      targetDb.prepare(
        `UPDATE participant_missions
           SET status = 'Em andamento',
               submitted_at_ms = ?,
               elapsed_seconds = ?
           WHERE participant_id = ? AND mission_id = ?`
      ).run(nowMs, frozenElapsed, params.participantId, String(missionRow.id));
      const seqResult = completeSequentialMissionInSql({
        participantId: params.participantId,
        missionId: String(missionRow.id),
        sourceType: "Miss\xE3o",
        useExistingTransaction: true,
        targetDb,
        sourceCompletionId: newId
      });
      if (!seqResult.ok) {
        targetDb.exec("ROLLBACK;");
        deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
        return {
          ok: false,
          httpStatus: seqResult.httpStatus,
          code: seqResult.status,
          error: seqResult.message
        };
      }
      targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(seqResult.missionPointsAwarded, newId);
    } else {
      const extraRes = completeExtraMissionInExistingTx({
        targetDb,
        participantId: params.participantId,
        missionRow,
        sourceCompletionId: newId,
        nowMs
      });
      if (!extraRes.ok) {
        targetDb.exec("ROLLBACK;");
        deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
        return {
          ok: false,
          httpStatus: extraRes.httpStatus,
          code: "EXTRA_MISSION_ERROR",
          error: extraRes.error
        };
      }
      targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(extraRes.pointsAwarded, newId);
    }
    targetDb.exec("COMMIT;");
  } catch (err) {
    try {
      targetDb.exec("ROLLBACK;");
    } catch {
    }
    deleteEvidenceFileIfExists(fileCheck.storedName, storageDir);
    if (String(err?.message || "").includes("UNIQUE constraint failed")) {
      return {
        ok: false,
        httpStatus: 409,
        code: "EVIDENCE_ALREADY_SUBMITTED",
        error: "Voc\xEA j\xE1 possui uma evid\xEAncia ativa ou aprovada para esta miss\xE3o."
      };
    }
    throw err;
  }
  if (targetDb === db) {
    recalculateRankingsInDb();
  }
  revalidateActiveHomologationsInDb(targetDb, "Novo envio de evid\xEAncia com pontua\xE7\xE3o contabilizada");
  const created = targetDb.prepare("SELECT * FROM mission_completions WHERE id = ?").get(newId);
  return {
    ok: true,
    httpStatus: 201,
    validation: mapValidationRow(created)
  };
}
function submitEvidenceBatchInDb(targetDb, params) {
  const storageDir = params.storageDir || EVIDENCE_STORAGE_DIR;
  const missionRow = targetDb.prepare("SELECT * FROM missions WHERE id = ? AND active = 1 LIMIT 1").get(params.missionId);
  if (!missionRow) {
    return {
      ok: false,
      httpStatus: 404,
      code: "MISSION_NOT_FOUND",
      error: "Miss\xE3o n\xE3o encontrada ou inativa."
    };
  }
  const uploadAvailCheck = isMissionBeforeAvailableFrom(missionRow.available_from);
  if (uploadAvailCheck.blocked) {
    return {
      ok: false,
      httpStatus: 403,
      code: "MISSION_NOT_AVAILABLE_YET",
      error: `Esta miss\xE3o ainda n\xE3o foi liberada. Aguarde a data e hor\xE1rio autorizados (${uploadAvailCheck.availableFromIso}).`
    };
  }
  if (!Boolean(missionRow.requires_evidence)) {
    return {
      ok: false,
      httpStatus: 400,
      code: "EVIDENCE_NOT_REQUIRED",
      error: "Esta miss\xE3o n\xE3o exige o envio de evid\xEAncia por arquivo."
    };
  }
  const requiredEvidenceCount = Math.max(1, Number(missionRow.required_evidence_count || 1));
  if (requiredEvidenceCount <= 1) {
    return {
      ok: false,
      httpStatus: 400,
      code: "SINGLE_EVIDENCE_ONLY",
      error: "Esta miss\xE3o aceita apenas 1 arquivo de evid\xEAncia pela rota padr\xE3o de envio."
    };
  }
  if (!Array.isArray(params.files) || params.files.length !== requiredEvidenceCount) {
    return {
      ok: false,
      httpStatus: 400,
      code: "INVALID_EVIDENCE_COUNT",
      error: `Esta miss\xE3o exige exatamente ${requiredEvidenceCount} imagens na mesma submiss\xE3o (recebido: ${Array.isArray(params.files) ? params.files.length : 0}).`
    };
  }
  const rawEvType = String(missionRow.evidence_type || "print").toLowerCase();
  const validEvTypes = [
    "photo",
    "print",
    "video",
    "photo_or_video",
    "text",
    "file",
    "both"
  ];
  const requiredType = validEvTypes.includes(
    rawEvType
  ) ? rawEvType : "print";
  if (requiredType === "text") {
    return {
      ok: false,
      httpStatus: 400,
      code: "TEXT_EVIDENCE_ONLY",
      error: "Esta miss\xE3o exige resposta em texto pela rota de submiss\xE3o de texto."
    };
  }
  const maxVideoSeconds = missionRow.max_video_seconds !== null && missionRow.max_video_seconds !== void 0 ? Number(missionRow.max_video_seconds) : null;
  const isOfficial = missionRow.sequence_order !== null && missionRow.sequence_order !== void 0;
  let completionPoints = 0;
  if (isOfficial) {
    const rawComp = missionRow.completion_points;
    if (rawComp === null || rawComp === void 0 || !Number.isInteger(Number(rawComp)) || Number(rawComp) <= 0) {
      return {
        ok: false,
        httpStatus: 500,
        code: "INVALID_CIRCUIT_SCORING",
        error: `A miss\xE3o oficial "${missionRow.title}" n\xE3o possui completion_points din\xE2mico v\xE1lido no banco.`
      };
    }
    completionPoints = Number(rawComp);
  } else {
    completionPoints = Number(missionRow.points || 0);
  }
  const validatedFiles = [];
  const seenBatchHashes = /* @__PURE__ */ new Set();
  for (let i = 0; i < params.files.length; i += 1) {
    const item = params.files[i];
    const check = validateAndDetectEvidenceFile({
      buffer: item.buffer,
      originalName: item.originalName,
      declaredMimeType: item.declaredMimeType,
      requiredType,
      maxVideoSeconds
    });
    if (!check.ok) {
      return {
        ok: false,
        httpStatus: check.httpStatus,
        code: check.code,
        error: `Imagem ${i + 1}: ${check.error}`
      };
    }
    if (seenBatchHashes.has(check.sha256)) {
      return {
        ok: false,
        httpStatus: 409,
        code: "DUPLICATE_EVIDENCE_FILE_IN_BATCH",
        error: "As 3 imagens enviadas devem ser diferentes entre si (envie um print distinto para cada perfil: @exdevedor, @signedu e @editoraescreva)."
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
      durationSeconds: check.durationSeconds
    });
  }
  const writtenStoredNames = [];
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
  } catch (writeErr) {
    cleanupWrittenFiles();
    return {
      ok: false,
      httpStatus: 500,
      code: "STORAGE_WRITE_ERROR",
      error: `Falha ao armazenar os arquivos de evid\xEAncia: ${writeErr?.message || "erro de escrita"}.`
    };
  }
  const newId = `val-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const evidenceCode = `EV-${Date.now().toString().slice(-6)}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nowStr = new Date(nowMs).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  const firstFile = validatedFiles[0];
  const description = (params.description || "").trim() || `Conjunto com ${validatedFiles.length} imagens enviadas: ${validatedFiles.map((f) => f.safeDisplayName).join(", ")}`;
  const missionTrackKey = missionRow.track_id ? String(missionRow.track_id) : "default";
  const allowSharedEvidence = Boolean(missionRow.allow_shared_evidence);
  targetDb.exec("BEGIN IMMEDIATE TRANSACTION;");
  try {
    if (isOfficial && Number(missionRow.sequence_order) > 1) {
      const seqOrder = Number(missionRow.sequence_order);
      const prevMission = targetDb.prepare(
        "SELECT id, title FROM missions WHERE COALESCE(track_id, 'default') = ? AND sequence_order = ? AND active = 1 LIMIT 1"
      ).get(missionTrackKey, seqOrder - 1);
      if (prevMission) {
        const prevCompleteTx = findActiveTransactionByEventKeys(
          params.participantId,
          [
            `COMPLETE:${params.participantId}:${prevMission.id}`,
            `COMPLETE:${params.participantId}:${prevMission.id}:POST_SIM_REV`
          ],
          targetDb
        );
        const prevPm = targetDb.prepare(
          "SELECT status FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
        ).get(params.participantId, prevMission.id);
        if (!prevCompleteTx && (!prevPm || prevPm.status !== "Conclu\xEDda")) {
          targetDb.exec("ROLLBACK;");
          cleanupWrittenFiles();
          return {
            ok: false,
            httpStatus: 403,
            code: "MISSION_LOCKED",
            error: `Bloqueio sequencial: conclua a etapa 0${seqOrder - 1} antes de enviar evid\xEAncias desta miss\xE3o.`
          };
        }
      }
    }
    const existingCompleteTx = findActiveTransactionByEventKeys(
      params.participantId,
      [
        `COMPLETE:${params.participantId}:${params.missionId}`,
        `COMPLETE:${params.participantId}:${params.missionId}:POST_SIM_REV`
      ],
      targetDb
    );
    const existingPm = targetDb.prepare(
      "SELECT status, started_at_ms, target_end_at_ms FROM participant_missions WHERE participant_id = ? AND mission_id = ? LIMIT 1"
    ).get(params.participantId, params.missionId);
    const existingSubmission = targetDb.prepare(
      "SELECT id, status FROM mission_completions WHERE participant_id = ? AND mission_id = ? AND status IN ('Pendente', 'Aprovada') LIMIT 1"
    ).get(params.participantId, params.missionId);
    if (existingCompleteTx || existingPm && existingPm.status === "Conclu\xEDda" || existingSubmission) {
      targetDb.exec("ROLLBACK;");
      cleanupWrittenFiles();
      return {
        ok: false,
        httpStatus: 409,
        code: "EVIDENCE_ALREADY_SUBMITTED",
        error: existingSubmission?.status === "Pendente" ? "Voc\xEA j\xE1 enviou evid\xEAncias para esta miss\xE3o e elas est\xE3o aguardando confer\xEAncia." : "Esta miss\xE3o j\xE1 foi conclu\xEDda anteriormente."
      };
    }
    for (let i = 0; i < validatedFiles.length; i += 1) {
      const vf = validatedFiles[i];
      const sameParticipantReuse = targetDb.prepare(
        `SELECT id, mission_id, mission_title
           FROM mission_completions
           WHERE evidence_sha256 = ?
             AND participant_id = ?
             AND status IN ('Pendente', 'Aprovada')
           LIMIT 1`
      ).get(vf.sha256, params.participantId) || targetDb.prepare(
        `SELECT mc.id, mc.mission_id, mc.mission_title
             FROM mission_completion_files mcf
             INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
             WHERE mcf.sha256 = ?
               AND mc.participant_id = ?
               AND mc.status IN ('Pendente', 'Aprovada')
             LIMIT 1`
      ).get(vf.sha256, params.participantId);
      if (sameParticipantReuse) {
        targetDb.exec("ROLLBACK;");
        cleanupWrittenFiles();
        return {
          ok: false,
          httpStatus: 409,
          code: "DUPLICATE_EVIDENCE_FILE",
          error: `A imagem ${i + 1} j\xE1 foi utilizada por voc\xEA na miss\xE3o "${sameParticipantReuse.mission_title}". Envie evid\xEAncias in\xE9ditas.`
        };
      }
      const otherParticipantReuse = targetDb.prepare(
        `SELECT id, mission_id, mission_title, participant_id
           FROM mission_completions
           WHERE evidence_sha256 = ?
             AND participant_id != ?
             AND status IN ('Pendente', 'Aprovada')
           LIMIT 1`
      ).get(vf.sha256, params.participantId) || targetDb.prepare(
        `SELECT mc.id, mc.mission_id, mc.mission_title, mc.participant_id
             FROM mission_completion_files mcf
             INNER JOIN mission_completions mc ON mc.id = mcf.completion_id
             WHERE mcf.sha256 = ?
               AND mc.participant_id != ?
               AND mc.status IN ('Pendente', 'Aprovada')
             LIMIT 1`
      ).get(vf.sha256, params.participantId);
      if (otherParticipantReuse) {
        const isAllowedCollectivePhoto = allowSharedEvidence && otherParticipantReuse.mission_id === String(missionRow.id);
        if (!isAllowedCollectivePhoto) {
          targetDb.exec("ROLLBACK;");
          cleanupWrittenFiles();
          return {
            ok: false,
            httpStatus: 409,
            code: "DUPLICATE_EVIDENCE_FILE",
            error: `A imagem ${i + 1} j\xE1 foi enviada anteriormente em outra submiss\xE3o. Utilize registros in\xE9ditos.`
          };
        }
      }
    }
    targetDb.prepare(`
        INSERT INTO mission_completions (
          id, participant_id, participant_name, mission_id, mission_title,
          startup_id, startup_name, submitted_at, evidence_description,
          evidence_code, evidence_file_name, evidence_stored_name,
          evidence_mime_type, evidence_size_bytes, evidence_sha256,
          evidence_duration_seconds, points_awarded, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pendente')
      `).run(
      newId,
      params.participantId,
      params.participantName,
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
    const insertChildStmt = targetDb.prepare(`
      INSERT INTO mission_completion_files (
        id, completion_id, file_order, file_name, stored_name,
        mime_type, size_bytes, sha256, duration_seconds, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (let i = 0; i < validatedFiles.length; i += 1) {
      const vf = validatedFiles[i];
      const childId = `evf-${nowMs}-${i + 1}-${Math.random().toString(36).slice(2, 6)}`;
      insertChildStmt.run(
        childId,
        newId,
        i + 1,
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
      const frozenElapsed = existingPm?.started_at_ms ? Math.max(0, Math.round((nowMs - Number(existingPm.started_at_ms)) / 1e3)) : 0;
      targetDb.prepare(
        `UPDATE participant_missions
           SET status = 'Em andamento',
               submitted_at_ms = ?,
               elapsed_seconds = ?
           WHERE participant_id = ? AND mission_id = ?`
      ).run(nowMs, frozenElapsed, params.participantId, String(missionRow.id));
      const seqResult = completeSequentialMissionInSql({
        participantId: params.participantId,
        missionId: String(missionRow.id),
        sourceType: "Miss\xE3o",
        useExistingTransaction: true,
        targetDb,
        sourceCompletionId: newId
      });
      if (!seqResult.ok) {
        targetDb.exec("ROLLBACK;");
        cleanupWrittenFiles();
        return {
          ok: false,
          httpStatus: seqResult.httpStatus,
          code: seqResult.status,
          error: seqResult.message
        };
      }
      targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(seqResult.missionPointsAwarded, newId);
    } else {
      const extraRes = completeExtraMissionInExistingTx({
        targetDb,
        participantId: params.participantId,
        missionRow,
        sourceCompletionId: newId,
        nowMs
      });
      if (!extraRes.ok) {
        targetDb.exec("ROLLBACK;");
        cleanupWrittenFiles();
        return {
          ok: false,
          httpStatus: extraRes.httpStatus,
          code: "EXTRA_MISSION_ERROR",
          error: extraRes.error
        };
      }
      targetDb.prepare("UPDATE mission_completions SET points_awarded = ? WHERE id = ?").run(extraRes.pointsAwarded, newId);
    }
    targetDb.exec("COMMIT;");
  } catch (err) {
    try {
      targetDb.exec("ROLLBACK;");
    } catch {
    }
    cleanupWrittenFiles();
    if (String(err?.message || "").includes("UNIQUE constraint failed")) {
      return {
        ok: false,
        httpStatus: 409,
        code: "EVIDENCE_ALREADY_SUBMITTED",
        error: "Voc\xEA j\xE1 possui uma evid\xEAncia ativa ou aprovada para esta miss\xE3o."
      };
    }
    throw err;
  }
  if (targetDb === db) {
    recalculateRankingsInDb();
  }
  revalidateActiveHomologationsInDb(
    targetDb,
    "Novo envio em lote de evid\xEAncias com pontua\xE7\xE3o contabilizada"
  );
  const created = targetDb.prepare("SELECT * FROM mission_completions WHERE id = ?").get(newId);
  const filesMap = getEvidenceFilesForCompletions([newId], targetDb);
  return {
    ok: true,
    httpStatus: 201,
    validation: mapValidationRow(created, filesMap.get(newId))
  };
}
app.use("/api", apiNotFoundHandler);
var DIST_DIR = [
  path5.resolve(SERVER_ENTRY_DIR, "dist"),
  path5.resolve(SERVER_ENTRY_DIR, "..", "dist"),
  path5.resolve(process.cwd(), "dist")
].find((dir) => fs6.existsSync(path5.join(dir, "index.html"))) || path5.resolve(process.cwd(), "dist");
var DIST_INDEX_FILE = path5.join(DIST_DIR, "index.html");
if (fs6.existsSync(DIST_INDEX_FILE)) {
  const staticGzipCache = /* @__PURE__ */ new Map();
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    if (req.path.startsWith("/api")) {
      next();
      return;
    }
    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    if (!acceptEncoding.includes("gzip")) {
      next();
      return;
    }
    if (!/\.(js|css|svg|html|json)$/i.test(req.path)) {
      next();
      return;
    }
    const normalizedRel = req.path.replace(/^\/+/, "");
    const fullPath = path5.resolve(DIST_DIR, normalizedRel);
    if (!fullPath.startsWith(DIST_DIR) || !fs6.existsSync(fullPath)) {
      next();
      return;
    }
    try {
      const stat = fs6.statSync(fullPath);
      if (!stat.isFile() || stat.size < 1024) {
        next();
        return;
      }
      let entry = staticGzipCache.get(fullPath);
      if (!entry || entry.mtimeMs !== stat.mtimeMs) {
        const ext = path5.extname(fullPath).toLowerCase();
        const contentType = ext === ".js" ? "application/javascript; charset=utf-8" : ext === ".css" ? "text/css; charset=utf-8" : ext === ".svg" ? "image/svg+xml" : ext === ".json" ? "application/json; charset=utf-8" : "text/html; charset=utf-8";
        const compressed = zlib.gzipSync(fs6.readFileSync(fullPath));
        entry = { mtimeMs: stat.mtimeMs, contentType, compressed };
        if (staticGzipCache.size < 100) {
          staticGzipCache.set(fullPath, entry);
        }
      }
      res.setHeader("Content-Type", entry.contentType);
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Content-Length", String(entry.compressed.length));
      if (req.path.startsWith("/assets/")) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else {
        res.setHeader("Cache-Control", "no-cache");
      }
      if (req.method === "HEAD") {
        res.end();
      } else {
        res.end(entry.compressed);
      }
      return;
    } catch {
      next();
    }
  });
  app.use(
    express2.static(DIST_DIR, {
      index: "index.html",
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path5.sep}assets${path5.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else if (filePath.endsWith("index.html")) {
          res.setHeader("Cache-Control", "no-cache");
        } else {
          res.setHeader("Cache-Control", "public, max-age=86400");
        }
      }
    })
  );
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(DIST_INDEX_FILE);
  });
}
app.use(globalApiErrorHandler);
var server = null;
var dailyCloseTimer = null;
var isDailyCloseRunning = false;
var inFlightDailyClosePromise = null;
function triggerDailyCloseTick() {
  if (isShuttingDown || isDailyCloseRunning) {
    return inFlightDailyClosePromise || Promise.resolve();
  }
  isDailyCloseRunning = true;
  const runPromise = (async () => {
    try {
      const repo = getRankingHomologationRepository();
      const { closedDates } = await repo.ensureDailyRankingsClosedUpTo();
      if (closedDates.length > 0) {
        console.log(
          `[DailyRanking:${repo.driver}] Encerramento autom\xE1tico conclu\xEDdo para: ${closedDates.join(", ")}`
        );
      }
    } catch (err) {
      console.error("[DailyRanking] Erro na rotina autom\xE1tica de encerramento di\xE1rio:", err);
    } finally {
      isDailyCloseRunning = false;
      inFlightDailyClosePromise = null;
    }
  })();
  inFlightDailyClosePromise = runPromise;
  return runPromise;
}
async function startHttpServer() {
  if (!isSqliteDriver()) {
    try {
      const health = await checkPgHealth(getPgPool());
      if (!health.ok) {
        throw new Error("PostgreSQL healthcheck retornou ok=false");
      }
      console.log(
        `[API + PostgreSQL + RBAC] Conex\xE3o PostgreSQL validada (db=${health.database}, latency=${health.latencyMs}ms)`
      );
    } catch (err) {
      console.error(
        "[API + PostgreSQL + RBAC] Falha cr\xEDtica ao conectar no PostgreSQL. Inicializa\xE7\xE3o abortada.",
        err
      );
      process.exit(1);
    }
  }
  const httpServer = app.listen(PORT);
  server = httpServer;
  httpServer.on("listening", () => {
    console.log(`[API + RBAC] Servidor Express rodando em http://localhost:${PORT}`);
    if (isSqliteDriver()) {
      console.log(`[API + SQLite + RBAC] Arquivo SQLite ativo: ${DB_FILE_PATH}`);
    }
    dailyCloseTimer = setInterval(() => {
      void triggerDailyCloseTick();
    }, 15e3);
    dailyCloseTimer.unref();
  });
  httpServer.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(
        `[API + RBAC] Erro EADDRINUSE: A porta ${PORT} j\xE1 est\xE1 em uso por outra inst\xE2ncia do servidor.`
      );
    } else {
      console.error(`[API + RBAC] Falha ao iniciar o servidor HTTP na porta ${PORT}:`, err);
    }
    process.exitCode = 1;
  });
}
void startHttpServer();
var GRACEFUL_SHUTDOWN_TIMEOUT_MS = 1e4;
function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[Shutdown] Sinal ${signal} recebido. Iniciando encerramento controlado...`);
  if (dailyCloseTimer) {
    clearInterval(dailyCloseTimer);
    dailyCloseTimer = null;
  }
  const forceTimer = setTimeout(() => {
    console.error("[Shutdown] Timeout de encerramento atingido. Finalizando recursos de banco.");
    try {
      if (isSqliteDriver()) {
        closeDatabaseGracefully();
      }
    } finally {
      process.exit(1);
    }
  }, GRACEFUL_SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref();
  const finalize = async (closeErr) => {
    let exitCode = 0;
    if (closeErr) {
      console.error("[Shutdown] Erro ao encerrar servidor HTTP:", closeErr);
      exitCode = 1;
    }
    try {
      if (inFlightDailyClosePromise) {
        await inFlightDailyClosePromise;
      }
      const repo = getRankingHomologationRepository();
      await repo.ensureDailyRankingsClosedUpTo();
    } catch (err) {
      console.error("[Shutdown] Erro ao verificar snapshots di\xE1rios no encerramento:", err);
    }
    if (isSqliteDriver()) {
      const dbCloseResult = closeDatabaseGracefully();
      if (!dbCloseResult.closed) {
        exitCode = 1;
      }
      clearTimeout(forceTimer);
      console.log(
        `[Shutdown] Encerramento conclu\xEDdo (driver=sqlite, wal_checkpoint=${dbCloseResult.checkpointed}, db_closed=${dbCloseResult.closed}).`
      );
    } else {
      const pgCloseResult = await closePgPoolGracefully();
      if (!pgCloseResult.closed) {
        exitCode = 1;
      }
      clearTimeout(forceTimer);
      console.log(
        `[Shutdown] Encerramento conclu\xEDdo (driver=postgres, pool_closed=${pgCloseResult.closed}).`
      );
    }
    process.exit(exitCode);
  };
  if (server) {
    server.close((closeErr) => {
      void finalize(closeErr);
    });
  } else {
    void finalize();
  }
}
process.once("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.once("SIGINT", () => gracefulShutdown("SIGINT"));
export {
  normalizeAndValidateBrazilianPhone2 as normalizeAndValidateBrazilianPhone,
  registerParticipantInDb,
  resetParticipantPasswordInDb,
  submitEvidenceBatchInDb,
  submitEvidenceUploadInDb,
  updateParticipantProfileInDb
};
