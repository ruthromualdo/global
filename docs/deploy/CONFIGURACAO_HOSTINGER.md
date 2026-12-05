# Configuração da Aplicação na Hostinger

Este documento descreve os requisitos de ambiente, variáveis obrigatórias e caminhos persistentes que devem ser configurados no painel da **Hostinger** antes de iniciar a migração e a publicação.

---

## 1. Requisitos de Runtime

- **Node.js:** versão **`>= 22.5.0`** (recomendado **Node 22 LTS** ou **Node 24 LTS**).
  - Definido em `package.json` (`"engines": { "node": ">=22.5.0" }`).
  - Necessário inclusive para executar scripts de backup/importação que leem o SQLite via `node:sqlite`.
- **Gerenciador de pacotes:** `npm` (compatível com `package-lock.json`).
- **Build Command:** `npm run build`
- **Start Command:** `npm start` (executa `NODE_ENV=production node server.js`)

---

## 2. Variáveis de Ambiente na Hostinger

Configure as variáveis abaixo no painel de **Environment Variables** da aplicação Node.js na Hostinger (ou em um arquivo `.env` restrito ao servidor, nunca versionado no Git).

> **Importante:** não versionar senhas, tokens ou strings de conexão reais em repositórios Git.

### 2.1 Banco de Dados (Supabase PostgreSQL)

| Variável | Valor Esperado | Obrigatória | Propósito |
| :--- | :--- | :---: | :--- |
| `DB_DRIVER` | `postgres` | Sim | Ativa exclusivamente PostgreSQL e bloqueia qualquer abertura de SQLite |
| `DATABASE_URL` | `postgresql://postgres.<project-ref>:<SENHA>@<HOST-POOLER>:5432/postgres` | Sim | String de conexão do **Supabase Session Pooler** (IPv4, porta `5432`) |
| `DATABASE_SSL` | `require` | Sim | Exige conexão criptografada TLS com o Supabase |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | `true` | Sim | Validação estrita do certificado TLS (nunca usar `false` em produção) |
| `DATABASE_SSL_CA` | `./certs/prod-ca-2021.crt` *(ou caminho absoluto do `.crt`)* | Recomendada | Certificado raiz do Supabase já incluído no repositório em `certs/prod-ca-2021.crt` |
| `DATABASE_SSL_CA_BASE64` | *(alternativa em Base64 de uma linha)* | Opcional | Use caso prefira fornecer o certificado CA como variável de ambiente sem apontar arquivo |
| `PG_POOL_MAX` | `5` | Opcional | Limite conservador de conexões no Session Pooler (padrão: `5`) |
| `PG_IDLE_TIMEOUT_MS` | `30000` | Opcional | Timeout de conexão ociosa no pool em ms (padrão: `30000`) |
| `PG_CONNECTION_TIMEOUT_MS` | `10000` | Opcional | Timeout de abertura de conexão em ms (padrão: `10000`) |

### 2.2 Aplicação, Rede e Segurança

| Variável | Valor Esperado | Obrigatória | Propósito |
| :--- | :--- | :---: | :--- |
| `NODE_ENV` | `production` | Sim | Ativa modo produção do Express e desabilita origens CORS de desenvolvimento |
| `PORT` | Porta atribuída pela Hostinger *(ex.: `3001` ou variável padrão do painel)* | Sim | Porta HTTP onde o Express escuta |
| `TRUST_PROXY` | `true` | Sim | Permite leitura correta de `X-Forwarded-For` / `X-Forwarded-Host` atrás do proxy reverso da Hostinger |
| `CORS_ALLOWED_ORIGINS` | `https://seu-dominio-oficial.com.br` *(separar múltiplas origens por vírgula, sem barra final)* | Sim | Lista branca explícita de origens permitidas pela API (nunca usar `*`) |
| `EVENT_TIMERS_ENABLED` | `false` *(para o evento Dia do Ex; `true` em eventos futuros com cronômetro)* | Sim | Desativa cronômetros e bônus de velocidade no backend e frontend especificamente para este evento |
| `SESSION_TTL_MS` | `28800000` | Opcional | Duração das sessões autenticadas em ms (padrão: 8 horas) |
| `VITE_API_BASE_URL` | `/api` | Opcional | URL base da API usada no build do frontend (padrão: `/api` same-origin) |

### 2.3 Armazenamento Persistente de Evidências

| Variável | Valor Esperado | Obrigatória | Propósito |
| :--- | :--- | :---: | :--- |
| `EVIDENCE_STORAGE_DRIVER` | `local` | Opcional | Mantém o armazenamento atual em disco local (padrão se omitida) |
| `DESAFIO_EVIDENCE_DIR` | `/caminho/absoluto/persistente/evidences` | Sim | Diretório persistente fora da pasta temporária de deploy para não perder arquivos em novos deploys |
| `MAX_VIDEO_EVIDENCE_BYTES` | `26214400` | Opcional | Limite máximo de upload de vídeo em bytes (padrão: 25 MB) |
| `DESAFIO_BACKUP_DIR` | `/caminho/absoluto/persistente/backups` | Recomendada | Diretório destino dos backups consistentes gerados por `npm run db:backup:sqlite` |

> **Atenção sobre persistência na Hostinger:** garanta que `DESAFIO_EVIDENCE_DIR` aponte para um diretório **persistente** com permissão de leitura e escrita para o usuário do processo Node.js, e copie para esse diretório todos os arquivos de evidência existentes antes da virada.

### 2.4 Limites de Rate Limiting (Opcional — valores padrão já seguros)

| Variável | Padrão | Propósito |
| :--- | :---: | :--- |
| `RATE_LIMIT_WINDOW_MS` | `900000` (15 min) | Janela de controle de tentativas |
| `RATE_LIMIT_LOGIN_MAX` | `10` | Máximo de tentativas de login de participante por janela |
| `RATE_LIMIT_ADMIN_LOGIN_MAX` | `5` | Máximo de tentativas de login administrativo por janela |
| `RATE_LIMIT_REGISTER_MAX` | `10` | Máximo de cadastros em sequência por janela |
| `RATE_LIMIT_RECOVER_MAX` | `5` | Máximo de solicitações de recuperação de senha por janela |
| `RATE_LIMIT_UPLOAD_MAX` | `20` | Máximo de uploads de evidência por janela |
