# Leia Primeiro — Guia de Publicação em Produção (Hostinger + Supabase PostgreSQL)

Este diretório reúne tudo o que é necessário para publicar a plataforma **Desafio Global Summit 2026** em produção na **Hostinger** operando com **Supabase PostgreSQL (Session Pooler + TLS estrito)**, sem necessidade de novos ajustes de código.

---

## O que já está pronto no código

- **Backend Express + Frontend React/Vite** empacotados em um único processo (`npm run build` gera `dist/` e `server.js`; `npm start` sobe a aplicação completa).
- **Arquitetura dual-driver (`DB_DRIVER`)**:
  - Por padrão (`sqlite`), mantém compatibilidade local sem alterar nenhum banco existente.
  - Em produção (`DB_DRIVER=postgres`), o servidor **nunca abre SQLite** e valida a conexão PostgreSQL **antes** de aceitar requisições HTTP.
- **Migrations versionadas** (`001_initial_schema.sql` e `002_multi_event_isolation.sql`) com lock transacional (`pg_advisory_xact_lock`) e validação de checksum SHA-256.
- **Scripts operacionais prontos** com travas de segurança para evitar escrita acidental no schema `public` sem confirmação explícita:
  - Backup consistente do SQLite + evidências + manifesto SHA-256 (`npm run db:backup:sqlite`).
  - Consulta de status das migrations (`npm run db:migrate:pg:status`).
  - Aplicação das migrations (`npm run db:migrate:pg -- --confirm-public-migration`).
  - Auditoria / dry-run da importação (`npm run db:import:pg:dry-run`).
  - Importação transacional idempotente (`npm run db:import:pg`).

---

## Ordem de leitura e execução para Yuri

Siga os documentos exatamente nesta ordem:

1. **[CONFIGURACAO_HOSTINGER.md](./CONFIGURACAO_HOSTINGER.md)** — Requisitos de Node.js, variáveis de ambiente, TLS/CA e diretório persistente de evidências.
2. **[SUPABASE.md](./SUPABASE.md)** — Conexão Session Pooler (IPv4, porta `5432`), certificado CA e aplicação das migrations `001` e `002`.
3. **[IMPORTACAO_DADOS.md](./IMPORTACAO_DADOS.md)** — Backup íntegro do SQLite + evidências, verificação SHA-256, dry-run, importação e conferência pós-migração.
4. **[PUBLICACAO.md](./PUBLICACAO.md)** — Instalação de dependências, build completo (`dist/` + `server.js`) e inicialização (`npm start`).
5. **[VALIDACAO_FINAL.md](./VALIDACAO_FINAL.md)** — Smoke tests obrigatórios após a publicação.
6. **[ROLLBACK.md](./ROLLBACK.md)** — Regras de recuperação segura (distinguindo pré-liberação sem escritas no PostgreSQL vs. pós-liberação, quando não há retorno simples ao SQLite).
7. **[CHECKLIST_YURI.md](./CHECKLIST_YURI.md)** — Lista de conferência passo a passo para acompanhar durante a janela de publicação.

---

## Travas de segurança ativas

- Nenhuma migration ou importação no schema `public` executa sem a flag explícita de confirmação (`--confirm-public-migration` ou `--confirm-public-cutover`).
- O banco SQLite original **nunca é modificado nem apagado** durante backup, dry-run ou importação (leitura estritamente `readOnly`).
- Os arquivos físicos de evidências permanecem intactos no diretório configurado em `DESAFIO_EVIDENCE_DIR`.
