# Importação de Dados — Backup, Dry-Run, Migração e Conferência

Este guia cobre o procedimento completo para migrar os dados existentes do **SQLite** para o **Supabase PostgreSQL** sem perda de registros, sem alterar o banco SQLite original e com validação integral de pontuação e evidências.

> **Pré-requisito:** conclua primeiro [SUPABASE.md](./SUPABASE.md) (migrations `001`, `002` e `003` aplicadas no schema `public`).
> **Origem oficial do Dia do Ex:** utilize exclusivamente `server/db/dia_do_ex.sqlite` (catálogo de 4 missões ativas sem cronômetro). **Nunca** misture dados ou catálogos de `desafio_global.sqlite` com `dia_do_ex.sqlite`.
> **Janela controlada:** pare temporariamente gravações na instância SQLite antiga antes do backup final para evitar divergência durante a cópia.

---

## 1. Backup Consistente do SQLite + Evidências + SHA-256

Execute o script oficial de backup consistente (utiliza `VACUUM INTO` para consolidar WAL sem alterar a origem, valida `PRAGMA integrity_check` e `PRAGMA foreign_key_check`, copia todas as evidências referenciadas em `mission_completions` e `mission_completion_files` e gera `manifest.json` com hashes SHA-256):

```bash
npm run db:backup:sqlite
```

Anote o caminho do diretório gerado (ex.: `server/backups/backup-YYYYMMDD-HHMMSS-xxxxxx`) e o **SHA-256 do banco** exibido no console.

Para conferência manual adicional do arquivo SQLite original em Linux (Hostinger):

```bash
sha256sum server/db/dia_do_ex.sqlite
```

Guarde uma cópia externa do diretório de backup antes de prosseguir.

---

## 2. Dry-Run (Auditoria Somente Leitura — Sem Gravação no PostgreSQL)

Execute o dry-run apontando para `server/db/dia_do_ex.sqlite` (ou para o `database.sqlite` do backup congelado) com a flag `--skip-qr-tables` (que ignora os registros históricos de `qr_codes` e `qr_scans` não utilizados no Dia do Ex):

```bash
npm run db:import:pg:dry-run -- --source=server/db/dia_do_ex.sqlite --schema=public --skip-qr-tables --evidence-dir="$DESAFIO_EVIDENCE_DIR"
```

*(Caso `DESAFIO_EVIDENCE_DIR` já esteja configurado no ambiente, o parâmetro `--evidence-dir` pode ser omitido.)*

Verifique no JSON retornado:
- `"ok": true`
- `"skipQrTables": true` (com `qr_codes` e `qr_scans` marcados como `"skipped": true`)
- `"issues"`: nenhum item com `"severity": "ERROR"` (órfãos, chaves duplicadas ou violação de integridade).
- `"accounting.divergentParticipants"`: lista vazia (ou revisada conscientemente antes de prosseguir).
- `"evidencesCheck"`:
  - `referencedFiles === presentFiles`
  - `missingFiles: []`
  - `sha256Mismatches: []`

**Não avance para o passo 3 se houver qualquer issue com `severity: "ERROR"`.**

---

## 3. Importação Oficial no Schema `public` (Somente Quando Autorizado)

A ferramenta bloqueia escrita no schema `public` por padrão. Quando autorizado, execute com `--skip-qr-tables` e `--confirm-public-cutover`:

```bash
npm run db:import:pg -- --source=server/db/dia_do_ex.sqlite --schema=public --skip-qr-tables --confirm-public-cutover
```

Características de segurança da execução:
- Abre o SQLite exclusivamente em modo **somente leitura (`readOnly: true`)**.
- Importa as 12 tabelas aplicáveis em ordem topológica de chaves estrangeiras dentro de **uma única transação PostgreSQL** (qualquer erro executa `ROLLBACK` completo) e mantém `qr_codes` e `qr_scans` vazias (`0` registros).
- É **idempotente** (`ON CONFLICT DO NOTHING`): em caso de interrupção de rede, pode ser reexecutada com segurança.

---

## 4. Conferência Pós-Importação

Ao finalizar, o próprio script executa a conferência dentro da transação e imprime o relatório JSON. Confirme todos os critérios:

1. `"ok": true`
2. Para as 12 tabelas importadas em `tableCounts`: `targetCount === sourceCount`.
3. Para `qr_codes` e `qr_scans`: `"skipped": true` e `targetCount === 0`.
4. `accounting.targetParticipantsPointsSum === accounting.sourceParticipantsPointsSum`.
5. `accounting.targetTransactionsDeltaSum === accounting.sourceTransactionsDeltaSum`.
6. `evidencesCheck.missingFiles` vazio e `evidencesCheck.sha256Mismatches` vazio.
7. Confirme que o hash SHA-256 do arquivo SQLite original permaneceu idêntico ao obtido no passo 1:
   ```bash
   sha256sum server/db/dia_do_ex.sqlite
   ```

Somente após todos os critérios passarem, siga para [PUBLICACAO.md](./PUBLICACAO.md).
