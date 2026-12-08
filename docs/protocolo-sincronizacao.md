# Protocolo de sincronização do FORJA

Contrato de transporte das **escritas** com o servidor, independente da versão
publicada do aplicativo (`F.APP_VERSION`) e do formato do conteúdo das linhas
(`data.format`). O objetivo é simples: o servidor passa a poder recusar uma
versão do aplicativo cujo jeito de gravar não é mais aceito, sem perder nada do
que a pessoa tem no navegador.

> **Não é prova de autenticidade do cliente.** Qualquer cliente pode enviar o
> cabeçalho. Autorização e isolamento entre contas continuam a cargo do JWT
> verificado e das políticas RLS.

## Contrato

- Cabeçalho: `x-forja-sync-protocol: 1`, enviado em `POST`, `PATCH`, `PUT` e
  `DELETE` às oito tabelas que o aplicativo escreve: `profiles`,
  `user_settings`, `user_preferences`, `goals`, `routines`, `activity_history`,
  `progress_entries` e `user_data_imports`.
- Leituras e endpoints de Auth não enviam o cabeçalho.
- O valor é comparado como texto. `1` é a única versão aceita hoje.
- Recusa do servidor: SQLSTATE `FJ001`, mensagem
  `FORJA_SYNC_PROTOCOL_INCOMPATIBLE`, `DETAIL` em JSON (`table`, `operation`,
  `received`, `accepted`) e `HINT` com a orientação de atualizar. O cliente
  reconhece a recusa pelo código ou pelo marcador em `message`, `details` ou
  `hint` — assim uma mudança de código no servidor não o deixa cego.

## Cliente

| Arquivo | Papel |
| --- | --- |
| `assets/js/forja-core.js` | `F.SYNC_PROTOCOL`, `F.SYNC_PROTOCOL_HEADER`, `F.SYNC_PROTOCOL_CODE`, `F.SYNC_PROTOCOL_MARKER`, `F.SYNC_PROTOCOL_MESSAGE`, `F.syncProtocolIncompatible()`, `F.syncProtocolError()` |
| `assets/js/forja-auth.js` | `dataClient()` acrescenta o cabeçalho somente às escritas |
| `assets/js/forja-cloud.js` | Estado `protocol`: rótulo, aviso persistente com **Recarregar agora** e link para exportar backup, e um toast; estado travado até recarregar |
| `assets/js/forja-auth-data.js` | Cópia inicial recusada por protocolo: mensagem específica; o journal continua `pending` |
| 15 páginas HTML + `assets/css/app.css` | Aviso persistente no rodapé, ao lado do estado da sincronização |

Quando o servidor recusa o protocolo:

- a sincronização para e o estado fica **travado** até recarregar: o debounce
  local, novas edições, o botão de repetir, o evento de rede e as chamadas
  diretas a `flush()` não enviam mais nada (repetir não resolve; só outra
  versão do aplicativo resolve). O aviso continua visível;
- dados locais, fila (intenções por aba e diferença para a base), journal da
  cópia inicial, cache base, marcador de envio em andamento e arquivo de
  versões em conflito ficam como estão;
- a exportação de backup continua funcionando (Configurações → Privacidade e
  dados), e o aviso do rodapé leva até ela.

**Cliente antigo** (sem o cabeçalho): lê normalmente, grava no navegador, recebe
a recusa sem reconhecê-la e mostra o erro genérico, tentando de novo com recuo.
Nada local é perdido. **Aba antiga** aberta junto de uma aba compatível: a
escrita direta da aba antiga é recusada, mas a edição local pode ser escoada
pela aba compatível (mesma conta, mesmo navegador). Isso é intencional — o gate
impede a escrita de uma versão incompatível, não a chegada de dados que a
pessoa já produziu.

## Enforcement no servidor (preparado, não aplicado)

Em `supabase/protocolo-sincronizacao/`: `01-observacao.sql` (triggers em modo
observação, não bloqueia), `02-enforcement.sql` (ativa o enforcement) e
`00-remover.sql` (rollback). O runbook e as conferências prévias estão no
`README.md` daquele diretório. **Nenhum SQL foi executado em projeto real.**

Com enforcement ativo:

- escritas pela Data API sem o cabeçalho são recusadas nas oito tabelas;
- leituras não mudam;
- sessões sem `request.headers` (SQL Editor, `psql`) não passam pelo gate;
- Table Editor do Studio e scripts pela Data API precisam enviar o cabeçalho;
- o `WARNING` do modo observação registra tabela, operação, versão recebida e
  versões aceitas — **não** registra identificador de conta;
- o `EXECUTE` nas duas funções de configuração é concedido a `authenticated` e
  `service_role` (detalhes e limites em `supabase/protocolo-sincronizacao/README.md`);
- uma escrita que a RLS negaria chega ao trigger antes da política e recebe
  `FJ001` em vez do erro de política. Isso não amplia acesso: a linha não é
  gravada de nenhum jeito.

## Rollout em etapas

| Etapa | Ação | Efeito | Rollback |
| --- | --- | --- | --- |
| 0 | Confirmar que o gateway do Supabase aceita `x-forja-sync-protocol` no preflight CORS da origem do app | Sem isso, as escritas do navegador falham **antes** do banco | — |
| 1 | Publicar o cliente com o cabeçalho | Servidor sem triggers ignora o cabeçalho; nada muda | Publicar a versão anterior |
| 2 | Aplicar `01-observacao.sql` | Registra `WARNING` no log do PostgreSQL; não bloqueia | `00-remover.sql` |
| 3 | Aplicar `02-enforcement.sql` depois da observação | Clientes antigos e scripts sem cabeçalho recebem `FJ001` | `00-remover.sql` ou voltar o modo para `observe` |
| 4 | Nova versão do protocolo | Publicar o cliente novo, ampliar `forja_sync_protocol_accepted()`, só depois retirar a versão antiga | Ampliar o conjunto de novo |

A etapa 0 vem antes da 1: se o gateway recusar o cabeçalho no preflight, o
cliente novo deixa de gravar mesmo sem nenhum trigger instalado.

## Testes

| Comando | Ambiente | Cobre |
| --- | --- | --- |
| `npm run test:cloud:protocol` | jsdom, SDK real, HTTP simulado | Cliente compatível nas sete tabelas + `user_data_imports`; recusa com instrução, estado travado até recarregar e link **Recarregar agora**; preservação de dados, fila, journal, cache e exportação; cliente antigo (código da base) e aba antiga com armazenamento e Web Locks compartilhados; cópia inicial; modo observação; gate decide só pelo cabeçalho; erro `null`/`undefined` |
| `npm run test:cloud:protocol:e2e` | Chromium real, HTTP simulado | Cabeçalho nas escritas com preflight CORS; aviso visível na recusa e estado travado; dados preservados; retomada pelo link **Recarregar agora** |
| `npm run test:cloud:protocol:sql` | PostgreSQL isolado | Os três arquivos SQL em banco descartável: privilégios mínimos, observação sem identificador de conta, enforcement, marcador `FJ001`, independência de `data.format`, bypass sem PostgREST, papéis não donos, rollback, regressão de objetos preexistentes e regressão da limpeza no caminho de falha |

`test:cloud:protocol` também roda em `npm run test:cloud` e, portanto, em
`npm test`.

O teste de SQL tem três modos (saídas: `0` aprovado, `1` falhou, `2` não
executado):

- com `FORJA_TEST_PG_BIN`, cria um cluster descartável e valida tudo;
- com `FORJA_TEST_PG_URI` **e** `FORJA_TEST_PG_URI_ALLOW=1`, usa o banco
  informado, remove só o que criou e aborta sem apagar nada se o protocolo já
  existir ali; sem o opt-in, recusa o banco (saída 2);
- sem PostgreSQL, imprime `PENDENTE (não é aprovação)` e sai com 0 — mas com
  `FORJA_TEST_PG_STRICT=1` ou `CI` definido isso é falha (saída 2).
  `npm run test:cloud:protocol:sql:strict` liga o modo estrito.
  `npm run test:cloud:protocol:sql:modes` confere esses modos sem PostgreSQL
  (estrito e `CI` saem com 2; local marca `PENDENTE`) e roda em `npm test`.

A fixture `tests/fixtures/legacy-client/` guarda cópias byte a byte dos quatro
arquivos do cliente anterior (base `0ac4521`), para que "cliente antigo" e "aba
antiga" sejam testados com o código antigo de verdade.

## Pendências — exigem o servidor real e autorização

1. **CORS do gateway** para `x-forja-sync-protocol` (etapa 0). Não é possível
   validar em ambiente isolado; um preflight recusado aparece para o cliente
   como falha de rede, não como recusa de protocolo.
2. **Schema real das oito tabelas.** O SQL usa só os nomes das tabelas; se
   alguma não existir, a transação desfaz. Conferir com a consulta do runbook.
3. **Status HTTP devolvido pelo PostgREST para `FJ001`.** O cliente não depende
   dele; a fixture usa 400.
4. **`request.headers` no ambiente hospedado.** O bypass administrativo e o
   gate dependem de o PostgREST publicar esse GUC. O SQL não lê
   `request.jwt.claims`.
5. **Privilégios de `EXECUTE` no projeto hospedado.** O teste isolado comprova
   que `EXECUTE` nas duas funções de configuração é necessário e que o script
   concede só isso a `authenticated` e `service_role`. Falta confirmar, no
   projeto, se `PUBLIC` mantém `EXECUTE` por padrão e se algum outro papel
   grava nas oito tabelas — só então faz sentido revogar de `PUBLIC`.
6. **Table Editor do Studio** com enforcement ativo.
7. **Homologação** com duas contas descartáveis em origem já autorizada, sem
   alterar dados de terceiros.

## Limites

- O gate é compatibilidade de transporte, não segurança.
- Clientes antigos não conseguem mostrar a instrução específica; mostram o erro
  genérico e continuam tentando.
- Uma aba antiga não é atualizada pelo servidor: depende de a pessoa recarregar.
- O `data.format` continua sendo o contrato do conteúdo das linhas; o protocolo
  não o substitui.
