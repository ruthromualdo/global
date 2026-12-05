-- ============================================================================
-- MIGRATION 001 — SCHEMA INICIAL POSTGRESQL (SUPABASE)
-- Plataforma Reutilizável de Eventos Gamificados (Desafio Global / Dia do Ex)
--
-- Decisões de compatibilidade e evolução multi-evento:
-- 1. Todos os timestamps em milissegundos (*_ms e auth_sessions.created_at/expires_at)
--    utilizam BIGINT (64 bits), evitando overflow de INTEGER (32 bits).
-- 2. Campos booleanos utilizam BOOLEAN nativo (DEFAULT false/true).
-- 3. Campos estruturados *_json utilizam JSONB nativo.
-- 4. Inclui as 4 colunas dinâmicas e os 3 índices parciais identificados na auditoria
--    de server/db/database.ts (ausentes no schema.sql original do SQLite).
-- 5. Introduz a tabela `events` e a coluna `event_id TEXT NOT NULL DEFAULT 'default'`
--    nas tabelas de domínio para isolar múltiplos eventos no futuro sem quebrar
--    consultas ou inserções legadas de evento único.
-- ============================================================================

-- 0. Tabela de Eventos (fundação multi-evento)
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Ativo' CHECK (status IN ('Ativo', 'Rascunho', 'Encerrado', 'Arquivado')),
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO events (id, slug, name, status)
VALUES ('default', 'default', 'Evento Padrão', 'Ativo')
ON CONFLICT (id) DO NOTHING;

-- 1. Participantes, Startups e Administradores (RBAC)
CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  name TEXT NOT NULL,
  nickname TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'PARTICIPANT' CHECK (role IN ('PARTICIPANT', 'STARTUP', 'ADMIN')),
  startup_id TEXT,
  avatar TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  ranking_position INTEGER NOT NULL DEFAULT 1,
  completed_missions_count INTEGER NOT NULL DEFAULT 0,
  visited_startups_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  registered_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Ativo',
  show_nickname_in_public_ranking BOOLEAN NOT NULL DEFAULT true,
  allow_activity_notifications BOOLEAN NOT NULL DEFAULT true,
  share_startup_interests BOOLEAN NOT NULL DEFAULT false,
  is_current_session BOOLEAN NOT NULL DEFAULT false,
  image_publicity_consent BOOLEAN NOT NULL DEFAULT false,
  image_publicity_consent_updated_at TEXT,
  image_publicity_consent_version TEXT,
  privacy_notice_accepted BOOLEAN NOT NULL DEFAULT false,
  privacy_notice_accepted_at TEXT,
  privacy_notice_version TEXT,
  disqualified_at TEXT,
  disqualified_by TEXT,
  disqualification_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_participants_points ON participants(points DESC);
CREATE INDEX IF NOT EXISTS idx_participants_event_id ON participants(event_id);

-- 2. Sessões Autenticadas (tokens SHA-256 com TTL em ms)
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'PARTICIPANT',
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at);

-- 3. Organizações / Startups Participantes
CREATE TABLE IF NOT EXISTS startups (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  solution_presentation TEXT NOT NULL,
  booth_number TEXT NOT NULL,
  logo_text TEXT NOT NULL,
  available_points INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  is_configurable_guest BOOLEAN NOT NULL DEFAULT false,
  website TEXT,
  instagram_url TEXT,
  logo_path TEXT
);

CREATE INDEX IF NOT EXISTS idx_startups_event_id ON startups(event_id);

-- 4. Catálogo de Missões (inclui timer_minutes, timer_enabled e available_from)
CREATE TABLE IF NOT EXISTS missions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  startup_id TEXT NOT NULL,
  startup_name TEXT NOT NULL,
  category TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 180,
  unlock_points INTEGER NOT NULL DEFAULT 20,
  completion_points INTEGER NOT NULL DEFAULT 180,
  max_speed_bonus INTEGER NOT NULL DEFAULT 50,
  sequence_order INTEGER,
  track_id TEXT,
  relative_weight INTEGER NOT NULL DEFAULT 10,
  timer_minutes INTEGER,
  timer_enabled BOOLEAN NOT NULL DEFAULT true,
  estimated_time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Disponível',
  period TEXT NOT NULL,
  completion_criteria TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  qr_code_required TEXT,
  quiz_questions_json JSONB,
  requires_evidence BOOLEAN NOT NULL DEFAULT false,
  evidence_type TEXT,
  required_evidence_count INTEGER NOT NULL DEFAULT 1,
  max_video_seconds INTEGER,
  allow_shared_evidence BOOLEAN NOT NULL DEFAULT false,
  is_surprise BOOLEAN NOT NULL DEFAULT false,
  external_link TEXT,
  available_from TEXT
);

CREATE INDEX IF NOT EXISTS idx_missions_event_active_seq ON missions(event_id, active, sequence_order);

-- 5. Progresso por Participante e Missão (inclui duration_seconds e target_end_at_ms)
CREATE TABLE IF NOT EXISTS participant_missions (
  id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  mission_id TEXT NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  sequence_order INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'Bloqueada',
  unlocked_at_ms BIGINT,
  started_at_ms BIGINT,
  submitted_at_ms BIGINT,
  completed_at_ms BIGINT,
  duration_seconds INTEGER,
  target_end_at_ms BIGINT,
  elapsed_seconds INTEGER,
  unlock_points_awarded INTEGER NOT NULL DEFAULT 0,
  completion_points_awarded INTEGER NOT NULL DEFAULT 0,
  speed_bonus_awarded INTEGER NOT NULL DEFAULT 0,
  total_points_awarded INTEGER NOT NULL DEFAULT 0,
  UNIQUE(participant_id, mission_id)
);

CREATE INDEX IF NOT EXISTS idx_participant_missions_user
  ON participant_missions(participant_id, sequence_order);

-- 6. Submissões e Conferência Administrativa de Evidências (ON DELETE RESTRICT protege histórico auditável)
CREATE TABLE IF NOT EXISTS mission_completions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  participant_name TEXT NOT NULL,
  mission_id TEXT NOT NULL REFERENCES missions(id) ON DELETE RESTRICT,
  mission_title TEXT NOT NULL,
  startup_id TEXT NOT NULL,
  startup_name TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  evidence_description TEXT NOT NULL,
  evidence_code TEXT NOT NULL,
  evidence_file_name TEXT,
  evidence_stored_name TEXT,
  evidence_mime_type TEXT,
  evidence_size_bytes INTEGER,
  evidence_sha256 TEXT,
  evidence_duration_seconds INTEGER,
  rejection_reason TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  reversed_points INTEGER NOT NULL DEFAULT 0,
  reversed_at TEXT,
  points_awarded INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Pendente'
);

CREATE INDEX IF NOT EXISTS idx_mission_completions_event_id
  ON mission_completions(event_id);
CREATE INDEX IF NOT EXISTS idx_mission_completions_sha256
  ON mission_completions(evidence_sha256)
  WHERE evidence_sha256 IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_mission_completions_active_unique
  ON mission_completions(participant_id, mission_id)
  WHERE status IN ('Pendente', 'Aprovada');

-- 7. Múltiplos Arquivos por Submissão de Evidência (ON DELETE RESTRICT impede remoção acidental de anexos de evidência)
CREATE TABLE IF NOT EXISTS mission_completion_files (
  id TEXT PRIMARY KEY,
  completion_id TEXT NOT NULL REFERENCES mission_completions(id) ON DELETE RESTRICT,
  file_order INTEGER NOT NULL DEFAULT 1,
  file_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  duration_seconds INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mission_completion_files_completion
  ON mission_completion_files(completion_id, file_order);
CREATE INDEX IF NOT EXISTS idx_mission_completion_files_sha256
  ON mission_completion_files(sha256);

-- 8. QR Codes (preservado para eventos futuros)
CREATE TABLE IF NOT EXISTS qr_codes (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  startup_id TEXT NOT NULL,
  startup_name TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  mission_title TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  scans_count INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_qr_codes_event_id ON qr_codes(event_id);

-- 9. Leituras de QR Code por Participante (ON DELETE RESTRICT preserva histórico de check-ins)
CREATE TABLE IF NOT EXISTS qr_scans (
  id TEXT PRIMARY KEY,
  qr_code_id TEXT NOT NULL REFERENCES qr_codes(id) ON DELETE RESTRICT,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  scanned_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_scans_unique_participant
  ON qr_scans(qr_code_id, participant_id);

-- 10. Extrato Imutável / Auditável de Pontuação (ON DELETE RESTRICT protege trilha financeira)
CREATE TABLE IF NOT EXISTS points_transactions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  participant_name TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_title TEXT NOT NULL,
  points_delta INTEGER NOT NULL,
  previous_balance INTEGER NOT NULL,
  new_balance INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  created_at_ms BIGINT,
  event_key TEXT,
  mission_id TEXT,
  source_completion_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_points_tx_participant_ms
  ON points_transactions(participant_id, created_at_ms);
CREATE INDEX IF NOT EXISTS idx_points_tx_event_id
  ON points_transactions(event_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_points_tx_unique_event
  ON points_transactions(event_key)
  WHERE event_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_points_tx_unique_reversal_evidence
  ON points_transactions(event_key)
  WHERE event_key LIKE 'REVERSAL_EVIDENCE:%';

-- 11. Homologações Oficiais de Vencedores (Geral e Diário)
CREATE TABLE IF NOT EXISTS winner_homologations (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  scope TEXT NOT NULL CHECK (scope IN ('GERAL', 'DIARIO')),
  event_date TEXT,
  participant_id TEXT NOT NULL,
  participant_name TEXT NOT NULL,
  points INTEGER NOT NULL,
  ranking_position INTEGER NOT NULL,
  evidence_summary_json JSONB NOT NULL,
  data_fingerprint TEXT NOT NULL,
  homologated_by TEXT NOT NULL,
  homologated_at TEXT NOT NULL,
  homologated_at_ms BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Homologado' CHECK (status IN ('Homologado', 'Invalidado')),
  invalidated_reason TEXT,
  invalidated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_winner_homologations_scope
  ON winner_homologations(event_id, scope, event_date, status);

-- 12. Fechamento Imutável de Rankings Diários + Triggers PL/pgSQL
CREATE TABLE IF NOT EXISTS daily_ranking_closures (
  event_date TEXT PRIMARY KEY,
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  day_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Aberto',
  scheduled_close_at_ms BIGINT NOT NULL,
  closed_at_ms BIGINT,
  winner_participant_id TEXT,
  winner_display_name TEXT,
  winner_avatar TEXT,
  winner_daily_points INTEGER NOT NULL DEFAULT 0,
  winner_last_mission_completed_at_ms BIGINT,
  snapshot_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_daily_ranking_closures_event_id
  ON daily_ranking_closures(event_id);

CREATE OR REPLACE FUNCTION fn_daily_ranking_closures_immutable_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'Encerrado' THEN
    RAISE EXCEPTION 'DAILY_RANKING_ALREADY_CLOSED';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_daily_ranking_closures_immutable_update ON daily_ranking_closures;
CREATE TRIGGER trg_daily_ranking_closures_immutable_update
BEFORE UPDATE ON daily_ranking_closures
FOR EACH ROW
EXECUTE FUNCTION fn_daily_ranking_closures_immutable_update();

CREATE OR REPLACE FUNCTION fn_daily_ranking_closures_immutable_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'Encerrado' THEN
    RAISE EXCEPTION 'DAILY_RANKING_IMMUTABLE';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_daily_ranking_closures_immutable_delete ON daily_ranking_closures;
CREATE TRIGGER trg_daily_ranking_closures_immutable_delete
BEFORE DELETE ON daily_ranking_closures
FOR EACH ROW
EXECUTE FUNCTION fn_daily_ranking_closures_immutable_delete();

-- 13. Configurações do Evento (id = 1 preservado por retrocompatibilidade; event_id pronto para evolução)
CREATE TABLE IF NOT EXISTS event_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  event_name TEXT NOT NULL,
  edition_year INTEGER NOT NULL,
  dates TEXT NOT NULL,
  location TEXT NOT NULL,
  city TEXT NOT NULL,
  description TEXT NOT NULL,
  active_period TEXT NOT NULL,
  scoring_rules_json JSONB NOT NULL,
  tie_breaker_criteria_json JSONB NOT NULL,
  rewards_enabled BOOLEAN NOT NULL DEFAULT false,
  rewards_legal_note TEXT NOT NULL,
  rewards_description TEXT NOT NULL,
  default_mission_timer_minutes INTEGER NOT NULL DEFAULT 5
);

-- 14. Planos de Governança
CREATE TABLE IF NOT EXISTS governance_plans (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL DEFAULT 'default' REFERENCES events(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  objective TEXT NOT NULL,
  description TEXT NOT NULL,
  responsible TEXT NOT NULL,
  indicators TEXT NOT NULL,
  status TEXT NOT NULL,
  related_documents_json JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_governance_plans_event_id
  ON governance_plans(event_id);
