# Rollback — Recuperação Segura do Cutover

Este documento define as regras obrigatórias de recuperação em caso de falha durante ou após a migração para PostgreSQL.

> **Regra fundamental contra perda de dados:**
> A estratégia de rollback depende estritamente de **já terem ocorrido ou não escritas de produção no PostgreSQL**.
> **Nunca** troque `DB_DRIVER=postgres` de volta para `DB_DRIVER=sqlite` depois que a aplicação tiver sido liberada e o PostgreSQL tiver recebido escritas de produção.

---

## 1. Antes da Liberação da Aplicação (Sem Escritas de Produção no PostgreSQL)

O retorno ao SQLite **somente pode ser considerado** enquanto a aplicação **ainda não foi liberada para usuários** e estiver confirmado que **nenhuma escrita de produção ocorreu no PostgreSQL** (ex.: falha durante migrations, falha na importação, erro de conexão/TLS na subida ou falha nos smoke tests exclusivamente de leitura).

### Verificação obrigatória antes de voltar ao SQLite
1. Confirmar que o acesso externo de usuários/administradores permaneceu fechado durante toda a janela.
2. Confirmar que nenhuma operação de escrita de produção foi gravada no PostgreSQL (sem novos participantes, sessões de usuários reais, missões concluídas, evidências enviadas, transações de pontos ou fechamentos diários além do snapshot importado).
3. Confirmar que o arquivo SQLite original mantém o mesmo hash SHA-256 registrado antes do cutover (`sha256sum server/db/desafio_global.sqlite`).

### Procedimento (válido apenas neste cenário)
1. No painel de **Environment Variables** da Hostinger, altere `DB_DRIVER` de `postgres` para `sqlite`.
2. Confirme que `DESAFIO_DB_PATH` aponta para o arquivo SQLite íntegro e `DESAFIO_EVIDENCE_DIR` aponta para o diretório persistente de evidências.
3. Reinicie a aplicação (`npm start`).
4. Confirme nos logs:
   ```text
   [API + RBAC] Servidor Express rodando em http://localhost:<PORT>
   [API + SQLite + RBAC] Arquivo SQLite ativo: <caminho-do-sqlite>
   ```
5. Valide `GET /api/health` e `GET /api/bootstrap`.

### Falhas durante `db:migrate:pg` ou `db:import:pg`
- **Durante `npm run db:migrate:pg`:** cada execução roda em transação (`BEGIN` / `COMMIT` / `ROLLBACK`) com `pg_advisory_xact_lock`. Em caso de erro, o PostgreSQL executa `ROLLBACK` automático sem deixar estado parcial.
- **Durante `npm run db:import:pg`:** a carga roda em transação única e é idempotente (`ON CONFLICT DO NOTHING`). Em caso de erro, o `ROLLBACK` desfaz toda a importação e o SQLite de origem permanece intacto.

---

## 2. Depois da Liberação da Aplicação (PostgreSQL como Fonte Oficial)

A partir do momento em que a aplicação é liberada com `DB_DRIVER=postgres` e passa a receber tráfego/escritas reais:

- O **Supabase PostgreSQL** passa a ser a **única fonte oficial de dados**.
- **É proibido** executar retorno simples alterando `DB_DRIVER=postgres` para `DB_DRIVER=sqlite`.
- Motivo: qualquer cadastro, login, conclusão de missão, pontuação, envio/validação de evidência, homologação ou fechamento diário gravado no PostgreSQL **não existe no SQLite**; voltar diretamente para o SQLite descartaria esses dados e causaria inconsistência irreversível com os arquivos já gravados em `DESAFIO_EVIDENCE_DIR`.

---

## 3. Falha Após o Início das Escritas em Produção

Caso ocorra erro crítico, indisponibilidade ou comportamento anômalo **depois** que o PostgreSQL já recebeu escritas de produção, siga rigorosamente esta sequência:

1. **Congelar novas operações:**
   - Pare o servidor Node.js na Hostinger (ou coloque a aplicação em manutenção) para interromper novas escritas imediatamente.
2. **Preservar integralmente o PostgreSQL e as evidências:**
   - **Não** execute `DROP`, `TRUNCATE`, reset de schema nem sobrescreva dados no Supabase.
   - **Não** apague nem mova arquivos em `DESAFIO_EVIDENCE_DIR`.
   - **Não** altere `DB_DRIVER` para `sqlite`.
3. **Gerar backup imediato do estado atual:**
   - Realize um snapshot/backup completo do banco PostgreSQL no painel do Supabase (ou via `pg_dump` autenticado em ambiente seguro).
   - Faça cópia de segurança do diretório `DESAFIO_EVIDENCE_DIR` contendo os arquivos enviados após a virada.
4. **Diagnóstico e recuperação controlada:**
   - Identifique a causa raiz (variável de ambiente, certificado CA/TLS, CORS, conectividade, permissão de disco ou bug operacional) e corrija mantendo o PostgreSQL como fonte oficial.
   - Se, por decisão formal de contingência, for indispensável retornar ao SQLite após escritas no PostgreSQL, isso **só pode ser feito mediante reconciliação explícita e auditada** de todos os registros criados/alterados no PostgreSQL desde o cutover (participantes, missões, evidências, transações de pontos, homologações e fechamentos diários) antes de reabrir o sistema.

---

## 4. Quando `restore.ts` Pode Ser Usado e Verificações Obrigatórias

O script `server/scripts/restore.ts` restaura um backup consistente do **SQLite** + **evidências** gerado por `npm run db:backup:sqlite`.

### Quando pode ser usado
- **Permitido:** no cenário pré-cutover (antes da liberação da aplicação e com **zero escritas de produção no PostgreSQL**), caso o arquivo SQLite local ou o diretório de evidências tenham sofrido corrupção ou alteração acidental.
- **Permitido:** em diretório/ambiente isolado para auditoria ou perícia sem tocar nos arquivos de produção.
- **Proibido:** como substituto do PostgreSQL depois que a aplicação já recebeu escritas em produção (sem reconciliação prévia formal).

### Verificações obrigatórias antes de executar `restore.ts`
1. Confirmar formalmente que **não houve escritas de produção no PostgreSQL** (ou que a restauração está sendo feita em um diretório isolado de perícia).
2. Confirmar que o servidor da aplicação está **parado** (nenhum processo com o SQLite ou diretório de evidências em uso).
3. Conferir que o diretório de backup contém `manifest.json`, `database.sqlite` e a pasta `evidences/`, e validar que o SHA-256 de `database.sqlite` corresponde ao registrado em `manifest.json`.
4. Antes de usar `--overwrite`, preservar uma cópia de segurança do estado atual dos arquivos de destino em outro diretório.

### Comando oficial (somente após cumprir todas as verificações acima)

```bash
npx tsx server/scripts/restore.ts <CAMINHO_DO_BACKUP> <CAMINHO_DB_DESTINO> <CAMINHO_EVIDENCIAS_DESTINO> --overwrite
```

Exemplo:

```bash
npx tsx server/scripts/restore.ts ./server/backups/backup-YYYYMMDD-HHMMSS-xxxxxx ./server/db/desafio_global.sqlite "$DESAFIO_EVIDENCE_DIR" --overwrite
```

Confirme a saída de verificação automática de integridade e SHA-256:

```text
[Restore] Restauração concluída e verificada em: ...
[Restore] Evidências restauradas: <N> | Banco SHA-256: <hash-identico-ao-manifest>
```
