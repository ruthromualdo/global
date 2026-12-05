# Checklist Operacional — Yuri

Siga esta lista na ordem exata durante a janela de publicação. Não pule etapas.

---

## Fase A — Preparação na Hostinger
- [ ] Confirmar Node.js `>= 22.5.0` no ambiente (`node -v`).
- [ ] Configurar todas as variáveis de ambiente obrigatórias no painel da Hostinger (ver [CONFIGURACAO_HOSTINGER.md](./CONFIGURACAO_HOSTINGER.md)):
  - [ ] `DB_DRIVER=postgres`
  - [ ] `DATABASE_URL` (Session Pooler, IPv4, porta `5432`)
  - [ ] `DATABASE_SSL=require`
  - [ ] `DATABASE_SSL_REJECT_UNAUTHORIZED=true`
  - [ ] `DATABASE_SSL_CA=./certs/prod-ca-2021.crt` *(ou `DATABASE_SSL_CA_BASE64`)*
  - [ ] `NODE_ENV=production`
  - [ ] `PORT`
  - [ ] `TRUST_PROXY=true`
  - [ ] `CORS_ALLOWED_ORIGINS` (domínio oficial, sem `*`)
  - [ ] `EVENT_TIMERS_ENABLED=false` *(obrigatório no Dia do Ex — desativa cronômetros no backend e frontend)*
  - [ ] `DESAFIO_EVIDENCE_DIR` (diretório persistente fora da pasta temporária de deploy)
- [ ] Garantir que os arquivos de evidências existentes estão presentes e legíveis em `DESAFIO_EVIDENCE_DIR`.
- [ ] Instalar dependências: `npm ci` (ou `npm install`).

## Fase B — Backup Congelado do SQLite
- [ ] Pausar gravações na instância SQLite antiga (se estiver ativa).
- [ ] Executar backup consistente: `npm run db:backup:sqlite`.
- [ ] Anotar o caminho do backup gerado e o SHA-256 do banco (`sha256sum server/db/desafio_global.sqlite`).
- [ ] Salvar cópia externa segura do diretório de backup gerado.

## Fase C — Migrations no Supabase PostgreSQL
- [ ] Testar conexão TLS e listar pendências (somente leitura): `npm run db:migrate:pg:status`.
- [ ] Confirmar autorização explícita para atuar no schema `public`.
- [ ] Aplicar migrations `001`, `002` e `003` (inclui RLS em todas as tabelas): `npm run db:migrate:pg -- --confirm-public-migration`.
- [ ] Confirmar `pending: []` com `npm run db:migrate:pg:status`.

## Fase D — Auditoria (Dry-Run) e Importação de Dados (Dia do Ex)
- [ ] Confirmar que o arquivo de origem é `server/db/dia_do_ex.sqlite` (4 missões ativas do Dia do Ex; não misturar com `desafio_global.sqlite`).
- [ ] Executar dry-run (somente leitura, ignorando `qr_codes` e `qr_scans` históricos):
  `npm run db:import:pg:dry-run -- --source=server/db/dia_do_ex.sqlite --schema=public --skip-qr-tables`
- [ ] Conferir `"ok": true`, `"skipQrTables": true`, zero issues `ERROR` e `evidencesCheck.missingFiles: []`.
- [ ] Executar importação oficial autorizada:
  `npm run db:import:pg -- --source=server/db/dia_do_ex.sqlite --schema=public --skip-qr-tables --confirm-public-cutover`
- [ ] Conferir no JSON final: `"ok": true`, `targetCount === sourceCount` nas 12 tabelas importadas, `qr_codes` e `qr_scans` com `"skipped": true` e `targetCount === 0`, e soma de pontos idêntica.
- [ ] Conferir que o SHA-256 de `server/db/dia_do_ex.sqlite` não mudou.

## Fase E — Build e Publicação
- [ ] Executar build completo: `npm run build` (gera `dist/` e `server.js`).
- [ ] Iniciar/reiniciar a aplicação com `npm start`.
- [ ] Confirmar nos logs: `[API + PostgreSQL + RBAC] Conexão PostgreSQL validada`.

## Fase F — Validação Pós-Publicação (Antes de Liberar ao Público)
- [ ] Manter o acesso restrito à equipe técnica durante os testes iniciais de leitura (enquanto não houver escritas de produção no PostgreSQL, o retorno pré-cutover ainda é possível conforme [ROLLBACK.md](./ROLLBACK.md)).
- [ ] Validar `GET /api/health` (`200 OK`).
- [ ] Validar acesso ao frontend no navegador e `GET /api/bootstrap` (`200 OK`).
- [ ] Validar login de participante e conferência de pontos/missões.
- [ ] Validar login `ADMIN`, listagem de participantes, ranking e métricas.
- [ ] Validar visualização/download de evidência existente.
- [ ] Validar rejeição CORS (`403`) para origem não autorizada.
- [ ] Monitorar logs por 5 minutos (sem erros TLS, sem erros `DailyRanking`, sem `[SQLite Guard]`).

## Fase G — Marco de Liberação Oficial (Ponto de Não Retorno Simples)
- [ ] Liberar o acesso oficial aos usuários finais somente após toda a Fase F aprovada.
- [ ] A partir da liberação e do início das escritas de produção, o **PostgreSQL é a fonte oficial única**: em caso de incidente, **não** voltar `DB_DRIVER` para `sqlite` — congelar operações, preservar o PostgreSQL, gerar backup e seguir a seção 3 de [ROLLBACK.md](./ROLLBACK.md).
