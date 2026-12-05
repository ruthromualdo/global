# Publicação — Build, Start e Deploy na Hostinger

Este documento descreve os comandos exatos para instalar dependências, compilar frontend + backend e iniciar o servidor em produção na Hostinger.

---

## 1. Verificar Versão do Node.js

Confirme que o ambiente possui Node.js `>= 22.5.0`:

```bash
node -v
```

---

## 2. Instalar Dependências

No diretório raiz da aplicação:

```bash
npm ci
```

*(Caso o ambiente não possua suporte a `npm ci`, utilize `npm install`.)*

---

## 3. Build Completo (Frontend + Backend)

Execute o build oficial:

```bash
npm run build
```

O que `npm run build` executa (conforme `package.json`):
1. `tsc` — verificação de tipos do frontend.
2. `vite build` — geração dos assets otimizados do frontend em `dist/`.
3. `npm run build:server` — empacotamento ESM do servidor Express (`server/index.ts` → `server.js`, target `node22`, `--packages=external`).

Verifique se ambos os artefatos foram gerados na raiz do projeto:
- `dist/index.html` (e pasta `dist/assets/`)
- `server.js`

*(Opcional, para conferência extra de tipos do servidor antes de subir):*

```bash
npm run typecheck:server
```

---

## 4. Inicialização em Produção

Certifique-se de que todas as variáveis de ambiente descritas em [CONFIGURACAO_HOSTINGER.md](./CONFIGURACAO_HOSTINGER.md) estão ativas (especialmente `DB_DRIVER=postgres`, `DATABASE_URL`, `DATABASE_SSL=require`, `DATABASE_SSL_REJECT_UNAUTHORIZED=true`, `DATABASE_SSL_CA`, `NODE_ENV=production`, `PORT`, `TRUST_PROXY=true`, `CORS_ALLOWED_ORIGINS`, `EVENT_TIMERS_ENABLED=false` para o Dia do Ex e `DESAFIO_EVIDENCE_DIR`).

Inicie a aplicação com o comando oficial:

```bash
npm start
```

*(Equivalente a `NODE_ENV=production node server.js`.)*

---

## 5. Logs Esperados na Subida

Ao iniciar com `DB_DRIVER=postgres`, o servidor valida a conexão PostgreSQL **antes** de abrir a porta HTTP. Nos logs da Hostinger, confirme a sequência:

```text
[API + PostgreSQL + RBAC] Conexão PostgreSQL validada (db=postgres, latency=<N>ms)
[API + RBAC] Servidor Express rodando em http://localhost:<PORT>
```

> **Comportamento de proteção:**
> - O log **não** deve exibir `Arquivo SQLite ativo: ...`.
> - Se o PostgreSQL estiver inacessível ou com TLS inválido, o servidor registra `[API + PostgreSQL + RBAC] Falha crítica ao conectar no PostgreSQL. Inicialização abortada.` e encerra com código `1` (fail-fast).
> - Ao receber `SIGTERM` ou `SIGINT` (reinício/redeploy na Hostinger), o servidor responde `503` para novas requisições durante o encerramento, aguarda tarefas em voo e fecha o pool PostgreSQL (`pool_closed=true`).

Prossiga para [VALIDACAO_FINAL.md](./VALIDACAO_FINAL.md).
