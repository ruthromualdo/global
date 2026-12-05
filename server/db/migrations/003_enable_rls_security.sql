-- ============================================================================
-- Migration 003: Ativação de Row Level Security (RLS) e Hardening de Permissões
-- Plataforma Reutilizável de Eventos Gamificados — Supabase PostgreSQL
--
-- Estratégia de segurança (Defesa em Profundidade):
-- 1. Todo o tráfego da aplicação passa exclusivamente pelo backend Express
--    autenticado com RBAC próprio, conectando-se via Supabase Session Pooler
--    com o papel `postgres` (`rolbypassrls = true`).
-- 2. Ativa `ENABLE ROW LEVEL SECURITY` em todas as 15 tabelas de domínio e em
--    `schema_migrations` sem criar policies permissivas (default-deny total
--    para qualquer acesso direto via Data API / PostgREST).
-- 3. Revoga explicitamente privilégios de `PUBLIC`, `anon` e `authenticated`
--    (quando presentes no cluster) nas tabelas do schema atual (`current_schema()`).
-- 4. NÃO concede permissões amplas nem contorna RLS com policies abertas.
--    Caso um evento futuro necessite de acesso legítimo pela Data API, políticas
--    granulares escopadas por `event_id` e `auth.uid()` deverão ser criadas em
--    uma nova migration dedicada.
-- ============================================================================

ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE startups ENABLE ROW LEVEL SECURITY;
ALTER TABLE missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE participant_missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE mission_completions ENABLE ROW LEVEL SECURITY;
ALTER TABLE mission_completion_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_scans ENABLE ROW LEVEL SECURITY;
ALTER TABLE points_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE winner_homologations ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_ranking_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE governance_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
  target_tables TEXT[] := ARRAY[
    'events',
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
    'schema_migrations'
  ];
BEGIN
  FOREACH tbl IN ARRAY target_tables LOOP
    EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM PUBLIC', current_schema(), tbl);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM anon', current_schema(), tbl);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM authenticated', current_schema(), tbl);
    END IF;
  END LOOP;
END;
$$;
