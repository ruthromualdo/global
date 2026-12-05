# Supabase PostgreSQL — Conexão e Migrations

Este documento orienta a validação da conexão TLS estrita com o **Supabase Session Pooler** e a aplicação controlada das migrations versionadas (`001` e `002`).

---

## 1. String de Conexão (Session Pooler)

No painel do Supabase, acesse **Project Settings → Database → Connection string**:

1. Selecione o modo **Session pooler** (IPv4, porta **`5432`**).
2. Copie a URI no formato:
   ```text
   postgresql://postgres.<project-ref>:<SENHA>@<host-pooler>.pooler.supabase.com:5432/postgres
   ```
3. Configure essa URI na variável `DATABASE_URL` na Hostinger.
4. Mantenha **obrigatório**:
   - `DATABASE_SSL=require`
   - `DATABASE_SSL_REJECT_UNAUTHORIZED=true`
   - `DATABASE_SSL_CA=./certs/prod-ca-2021.crt` *(ou `DATABASE_SSL_CA_BASE64` com o conteúdo Base64 do mesmo certificado)*.

> **Por que Session Pooler (porta 5432) e não Transaction Pooler (porta 6543)?**
> O Session Pooler suporta `pg_advisory_xact_lock`, transações completas e compatibilidade IPv4 exigida pela Hostinger.

---

## 2. Migrations Incluídas no Projeto

As migrations ficam em `server/db/migrations/` e são aplicadas em ordem determinística com lock transacional (`pg_advisory_xact_lock`) e verificação de checksum SHA-256:

1. `001_initial_schema.sql` — Schema completo (15 tabelas, tipos `BIGINT`, índices parciais, triggers PL/pgSQL e `ON DELETE RESTRICT`).
2. `002_multi_event_isolation.sql` — Isolamento multi-evento não destrutivo (`participants`, `qr_codes`, `points_transactions`, `daily_ranking_closures` com PK `(event_id, event_date)` e `event_settings` com `UNIQUE (event_id)`).
3. `003_enable_rls_security.sql` — Ativa **Row Level Security (RLS)** em todas as 15 tabelas de domínio e em `schema_migrations` sem policies permissivas (default-deny para `anon` e `authenticated`) e revoga privilégios diretos desses papéis na Data API. O backend Express conecta via Session Pooler com o papel `postgres` (`rolbypassrls = true`) e continua operando normalmente.

---

## 3. Consultar Status das Migrations (Somente Leitura)

Antes de aplicar qualquer alteração, verifique a conectividade TLS e quais migrations estão pendentes no schema `public`:

```bash
npm run db:migrate:pg:status
```

Saída esperada antes da primeira execução:
- `"schema": "public"`
- `"applied": []`
- `"pending": ["001_initial_schema", "002_multi_event_isolation", "003_enable_rls_security"]`

Se ocorrer erro de certificado TLS, verifique se `DATABASE_SSL_CA` aponta para `certs/prod-ca-2021.crt` existente no servidor (ou se `DATABASE_SSL_CA_BASE64` está correto).

---

## 4. Aplicar Migrations em Produção (Somente Quando Autorizado)

Por segurança, o comando `npm run db:migrate:pg` **bloqueia** a escrita no schema `public` se não receber a confirmação explícita.

Quando a janela de cutover estiver autorizada, execute:

```bash
npm run db:migrate:pg -- --confirm-public-migration
```

Resultado esperado:
```text
[PostgreSQL Migrations] Concluído (schema=public): 3 aplicada(s), 0 já existente(s), total=3.
  Aplicadas: 001_initial_schema, 002_multi_event_isolation, 003_enable_rls_security
```

Em seguida, confirme novamente o status (deve listar `pending: []`):

```bash
npm run db:migrate:pg:status
```

> **Idempotência:** reexecutar o comando de migration com as mesmas versões já aplicadas não altera tabelas nem duplica objetos (`0 aplicada(s), 2 já existente(s)`). Nunca edite uma migration já aplicada — o runner detecta divergência de checksum (`MIGRATION_CHECKSUM_MISMATCH`) e aborta com `ROLLBACK`.
