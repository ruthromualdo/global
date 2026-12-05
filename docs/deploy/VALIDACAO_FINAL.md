# Validação Final Pós-Publicação

Execute estes testes imediatamente após a aplicação subir em produção na Hostinger para confirmar o funcionamento ponta a ponta com PostgreSQL.

Substitua `https://SEU-DOMINIO` pela URL real da aplicação em produção.

---

## 1. Saúde do Servidor e Driver Ativo

```bash
curl -sS https://SEU-DOMINIO/api/health
```

Verifique na resposta JSON:
- HTTP `200 OK`
- `"status": "ok"` (ou equivalente de saúde positiva)
- Confirmação de driver PostgreSQL ativo (sem erros de banco)

---

## 2. Carga Inicial (`/api/bootstrap`) e Frontend

1. Acesse `https://SEU-DOMINIO` no navegador (desktop e celular).
2. Confirme que a tela carrega sem erros de console nem erros de CORS.
3. Confirme via DevTools (aba Network) ou `curl`:
   ```bash
   curl -sS -I https://SEU-DOMINIO/api/bootstrap
   ```
   Deve retornar HTTP `200 OK`.

---

## 3. Autenticação e RBAC

1. **Login de participante:** faça login com uma conta de participante existente e confirme que perfil, pontos e missões concluídas correspondem exatamente aos dados migrados do SQLite.
2. **Login administrativo:** acesse o painel administrativo com uma conta `ADMIN` e verifique:
   - Listagem de participantes (`/api/participants`) com contagem igual à conferida na importação.
   - Ranking público e ranking diário carregando normalmente.
   - Métricas administrativas sem erro `500`.

---

## 4. Persistência de Evidências

1. Abra uma evidência já existente de uma missão concluída (se houver registros migrados) e confirme que o download/visualização autenticada funciona normalmente a partir de `DESAFIO_EVIDENCE_DIR`.
2. *(Opcional, com conta de teste)* Envie uma nova evidência ou realize uma atualização de perfil e recarregue a página para confirmar persistência no PostgreSQL.

---

## 5. Política de CORS e Segurança

Teste uma requisição com origem não autorizada para confirmar que o CORS restrito está ativo:

```bash
curl -i -H "Origin: https://origem-nao-autorizada.example" https://SEU-DOMINIO/api/health
```

Deve retornar HTTP **`403`** com `CORS_ORIGIN_FORBIDDEN` (nunca `Access-Control-Allow-Origin: *`).

---

## 6. Estabilidade de Logs (Primeiros 5 Minutos)

Observe os logs da aplicação na Hostinger nos primeiros minutos após a publicação:
- Nenhum erro de conexão ou certificado TLS (`SELF_SIGNED_CERT_IN_CHAIN`, `ECONNREFUSED`, etc.).
- Nenhum erro na rotina periódica `[DailyRanking:postgres]`.
- Nenhuma tentativa de acesso ao SQLite (`[SQLite Guard]`).

Se qualquer verificação crítica falhar, siga o procedimento correspondente em [ROLLBACK.md](./ROLLBACK.md):
- **Antes da liberação ao público e sem escritas de produção no PostgreSQL:** avalie o retorno controlado da seção 1.
- **Após qualquer escrita de produção no PostgreSQL:** **não** volte `DB_DRIVER` para `sqlite`; congele novas operações, preserve o PostgreSQL e siga a seção 3 de [ROLLBACK.md](./ROLLBACK.md).
