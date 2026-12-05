-- ============================================================================
-- MIGRATION 002 — ISOLAMENTO MULTI-EVENTO (NÃO-DESTRUTIVA)
-- Preserva 100% dos dados, histórico e compatibilidade com event_id = 'default'.
-- Permite coexistência segura de múltiplos eventos no mesmo banco PostgreSQL.
-- ============================================================================

-- 1. Participantes: unicidade de e-mail passa a ser escopada por (event_id, LOWER(email))
ALTER TABLE participants DROP CONSTRAINT IF EXISTS participants_email_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_participants_event_email_unique
  ON participants(event_id, LOWER(email));

-- 2. QR Codes: unicidade do código passa a ser escopada por (event_id, code)
ALTER TABLE qr_codes DROP CONSTRAINT IF EXISTS qr_codes_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_codes_event_code_unique
  ON qr_codes(event_id, code);

-- 3. Transações de Pontos: idempotência de event_key escopada por (event_id, event_key)
DROP INDEX IF EXISTS idx_points_tx_unique_event;
CREATE UNIQUE INDEX IF NOT EXISTS idx_points_tx_unique_event
  ON points_transactions(event_id, event_key)
  WHERE event_key IS NOT NULL;

DROP INDEX IF EXISTS idx_points_tx_unique_reversal_evidence;
CREATE UNIQUE INDEX IF NOT EXISTS idx_points_tx_unique_reversal_evidence
  ON points_transactions(event_id, event_key)
  WHERE event_key LIKE 'REVERSAL_EVIDENCE:%';

-- 4. Fechamento Diário: chave primária composta (event_id, event_date)
-- Mantém intactas as triggers trg_daily_ranking_closures_immutable_update e _delete.
ALTER TABLE daily_ranking_closures DROP CONSTRAINT IF EXISTS daily_ranking_closures_pkey;
ALTER TABLE daily_ranking_closures
  ADD CONSTRAINT daily_ranking_closures_pkey PRIMARY KEY (event_id, event_date);

-- 5. Configurações do Evento: permite 1 linha por event_id (preservando id = 1 para 'default')
ALTER TABLE event_settings DROP CONSTRAINT IF EXISTS event_settings_id_check;
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_settings_event_id_unique
  ON event_settings(event_id);

-- 6. Índice auxiliar multi-evento para sessões e homologações
CREATE INDEX IF NOT EXISTS idx_winner_homologations_event_status
  ON winner_homologations(event_id, scope, event_date, status);
