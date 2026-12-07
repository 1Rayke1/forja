# Protocolo de sincronização — SQL preparado (NÃO aplicado)

Este diretório contém o enforcement por triggers do protocolo de sincronização
do FORJA. **Nada aqui foi executado em nenhum projeto.** Não há migration
aplicada, nem no Supabase real nem em homologação. Os arquivos existem para
revisão e para aplicação futura, com autorização explícita.

| Arquivo | Efeito |
| --- | --- |
| `01-observacao.sql` | Cria as funções e os triggers nas oito tabelas. Modo `observe`: **não bloqueia**; registra um `WARNING` no log do PostgreSQL a cada escrita sem protocolo aceito. |
| `02-enforcement.sql` | Troca o modo para `enforce`: escritas pela Data API sem `x-forja-sync-protocol` aceito são recusadas com `FJ001` / `FORJA_SYNC_PROTOCOL_INCOMPATIBLE`. |
| `00-remover.sql` | Rollback: remove os triggers e as três funções. Não mexe em dados, RLS ou outras funções. |

Cada arquivo é uma transação (`BEGIN` … `COMMIT`): se uma tabela não existir,
nada é aplicado.

## O que o gate faz e o que não faz

- Decide **apenas** pelo cabeçalho `x-forja-sync-protocol` da requisição, nas
  escritas (`INSERT`, `UPDATE`, `DELETE`) das oito tabelas: `profiles`,
  `user_settings`, `user_preferences`, `goals`, `routines`, `activity_history`,
  `progress_entries` e `user_data_imports`.
- **Não é autenticação.** Qualquer cliente pode enviar o cabeçalho. Autorização
  e isolamento entre contas continuam a cargo do JWT verificado e das políticas
  RLS, que este SQL não altera.
- Não olha o conteúdo da linha (`data.format`, `rev`, `payload`): o protocolo é
  independente do formato dos dados e da versão publicada do aplicativo.
- Não se aplica a leituras.
- Não se aplica a sessões sem `request.headers` (SQL Editor, `psql`, jobs,
  restauração): a operação administrativa continua possível.
- Com `enforce`, qualquer escrita pela Data API sem o cabeçalho é recusada:
  isso inclui o Table Editor do Studio e scripts que usem a Data API.

## Antes de aplicar (somente leitura, com autorização)

```sql
-- 1. As oito tabelas existem?
SELECT c.relname
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('profiles','user_settings','user_preferences','goals','routines',
                    'activity_history','progress_entries','user_data_imports')
ORDER BY 1;

-- 2. O gate já está instalado? (esperado: zero linhas antes de 01)
SELECT tgrelid::regclass AS tabela, tgname
FROM pg_trigger
WHERE tgname = 'forja_sync_protocol_guard' AND NOT tgisinternal
ORDER BY 1;

-- 3. A Data API expõe os cabeçalhos da requisição? (esperado: um objeto JSON)
BEGIN;
SELECT set_config('request.headers', '{"x-forja-sync-protocol":"1"}', true);
SELECT current_setting('request.headers', true)::json ->> 'x-forja-sync-protocol';
ROLLBACK;
```

O item 3 precisa de uma requisição real do PostgREST para ser conclusivo; a
simulação acima só confirma o comportamento do PostgreSQL.

## Ordem recomendada

1. Confirmar que o gateway aceita `x-forja-sync-protocol` no preflight CORS
   (pendência descrita em `docs/protocolo-sincronizacao.md`).
2. Publicar o cliente que envia o cabeçalho. Sem triggers, o servidor ignora o
   cabeçalho e nada muda.
3. Aplicar `01-observacao.sql` e observar os logs do PostgreSQL procurando
   `forja_sync_protocol_incompatible`. Rollback: `00-remover.sql`.
4. Quando a observação mostrar apenas clientes antigos toleráveis, aplicar
   `02-enforcement.sql`. Rollback: `00-remover.sql`, ou recriar
   `forja_sync_protocol_mode()` retornando `'observe'`.
5. Para uma nova versão do protocolo: publicar o cliente novo, ampliar
   `forja_sync_protocol_accepted()` (ex.: `ARRAY['1','2']`) e só depois retirar
   a versão antiga do conjunto.

## Validação feita

`npm run test:cloud:protocol:sql` aplica os três arquivos em um PostgreSQL
isolado (cluster descartável criado pelo próprio teste) e confere observação,
enforcement, marcador `FJ001`, independência de `data.format`, bypass sem
PostgREST, papel não dono e rollback. Sem `FORJA_TEST_PG_BIN` nem
`FORJA_TEST_PG_URI`, o teste marca a validação como **PENDENTE** e sai com 0.

O ambiente isolado **não** valida: o schema real das oito tabelas, o status
HTTP que o PostgREST devolve para `FJ001`, nem o CORS do gateway.
