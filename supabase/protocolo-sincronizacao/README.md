# Protocolo de sincronização — SQL preparado (NÃO aplicado)

Este diretório contém o enforcement por triggers do protocolo de sincronização
do FORJA. **Nada aqui foi executado em nenhum projeto.** Não há migration
aplicada, nem no Supabase real nem em homologação. Os arquivos existem para
revisão e para aplicação futura, com autorização explícita.

| Arquivo | Efeito |
| --- | --- |
| `01-observacao.sql` | Cria as funções e os triggers nas oito tabelas e concede `EXECUTE` nas duas funções de configuração a `authenticated` e `service_role` (se existirem). Modo `observe`: **não bloqueia**; registra um `WARNING` no log do PostgreSQL a cada escrita sem protocolo aceito, sem identificador de conta. |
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

## Privilégios

O trigger roda com o papel de quem executa a escrita e chama
`forja_sync_protocol_accepted()` e `forja_sync_protocol_mode()`. Sem `EXECUTE`
nessas duas funções, uma escrita legítima falha com `42501` ("permission
denied for function") em vez de passar pelo gate. Por isso `01-observacao.sql`
concede **apenas `EXECUTE`**, e só aos papéis que gravam pela Data API:

- `authenticated` e `service_role`, quando existirem (se `authenticated` não
  existir, o script registra um `WARNING` e segue);
- o `EXECUTE` padrão de `PUBLIC` é mantido: as funções não são `SECURITY
  DEFINER`, não leem tabelas e não alteram permissões. Revogar de `PUBLIC` só é
  seguro depois de confirmar, no projeto, que nenhum outro papel grava nas oito
  tabelas — **pendente** de validação no ambiente hospedado;
- a função de trigger não recebe grant: o PostgreSQL não confere `EXECUTE` no
  momento em que dispara o trigger (o teste SQL comprova);
- `CREATE OR REPLACE FUNCTION` (usado em `02-enforcement.sql` e ao ampliar as
  versões aceitas) preserva dono e privilégios.

O teste SQL compara todos os privilégios do schema `public` antes e depois de
aplicar `01-observacao.sql`: a única diferença aceita são esses `EXECUTE`, e
nada é revogado.

## Validação feita

`npm run test:cloud:protocol:sql` aplica os três arquivos em um PostgreSQL
isolado (cluster descartável criado pelo próprio teste) e confere privilégios
mínimos, observação sem identificador de conta, enforcement, marcador `FJ001`,
independência de `data.format`, bypass sem PostgREST, papéis não donos,
rollback, a regressão que prova que objetos preexistentes não são apagados e a
que prova que o caminho de falha limpa só o que a execução criou.

| Situação | Comportamento |
| --- | --- |
| `FORJA_TEST_PG_BIN=/caminho/para/bin` | Cria um cluster descartável e valida tudo. |
| `FORJA_TEST_PG_URI=postgresql://…` **e** `FORJA_TEST_PG_URI_ALLOW=1` | Usa o banco informado. Cria e remove **apenas** os próprios objetos; se alguma tabela, função ou trigger do protocolo já existir, aborta antes de qualquer DDL e não apaga nada. Sem o opt-in, o teste se recusa a usar o banco (saída 2). |
| Sem nenhum dos dois | Modo local informativo: imprime `PENDENTE (não é aprovação)` e sai com 0. |
| Sem PostgreSQL, com `FORJA_TEST_PG_STRICT=1` ou `CI` definido | Falha com saída 2. `PENDENTE` nunca é aprovação. |

Saídas: `0` aprovado, `1` falhou, `2` não executado (indisponível ou mal
configurado). `npm run test:cloud:protocol:sql:strict` liga o modo estrito.
`npm run test:cloud:protocol:sql:modes` confere esses modos sem PostgreSQL.

O ambiente isolado **não** valida: o schema real das oito tabelas, o status
HTTP que o PostgREST devolve para `FJ001`, o CORS do gateway, nem o efeito dos
grants com os papéis e os privilégios padrão do projeto hospedado.
