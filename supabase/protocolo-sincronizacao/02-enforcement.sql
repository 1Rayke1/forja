-- FORJA — protocolo de sincronização, etapa 2: ENFORCEMENT.
--
-- ESTE ARQUIVO NÃO FOI APLICADO A NENHUM PROJETO. Aplique somente depois de:
--   1. 01-observacao.sql em produção, com a observação concluída;
--   2. confirmação de que as escritas recusadas em observação são apenas de
--      clientes antigos que já podem ser atualizados (ou tolerados);
--   3. decisão explícita de quem responde pelo projeto.
--
-- Efeito: a partir deste momento, toda escrita (INSERT, UPDATE ou DELETE) nas
-- oito tabelas que chega pela Data API sem um x-forja-sync-protocol aceito é
-- recusada com SQLSTATE FJ001 e a mensagem FORJA_SYNC_PROTOCOL_INCOMPATIBLE.
-- Leituras não mudam. Escritas pelo SQL Editor/psql (sem request.headers)
-- continuam permitidas.
--
-- Reversão: 00-remover.sql, ou voltar a função de modo para 'observe'.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.forja_sync_protocol_guard()') IS NULL THEN
    RAISE EXCEPTION 'Aplique 01-observacao.sql antes de ativar o enforcement.';
  END IF;
END;
$$;

-- CREATE OR REPLACE preserva dono e privilégios da função: os GRANT EXECUTE de
-- 01-observacao.sql continuam valendo, não é preciso repeti-los aqui.
CREATE OR REPLACE FUNCTION public.forja_sync_protocol_mode()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT 'enforce'::text;
$$;

COMMIT;

-- Para aceitar uma nova versão do protocolo junto com a anterior, depois de
-- publicar o cliente novo:
--
-- CREATE OR REPLACE FUNCTION public.forja_sync_protocol_accepted()
-- RETURNS text[] LANGUAGE sql STABLE AS $$
--   SELECT ARRAY['1','2']::text[];
-- $$;
