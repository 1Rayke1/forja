-- FORJA — protocolo de sincronização, etapa 1: OBSERVAÇÃO.
--
-- ESTE ARQUIVO NÃO FOI APLICADO A NENHUM PROJETO. Revise e aplique somente
-- com autorização explícita, em um projeto de homologação antes do real.
--
-- O que faz (em uma única transação):
--   1. Cria duas funções de configuração: versões aceitas e modo do gate.
--   2. Cria a função de trigger e um trigger BEFORE INSERT OR UPDATE OR DELETE
--      FOR EACH ROW em cada uma das oito tabelas que o aplicativo escreve.
--   3. Concede EXECUTE nas duas funções de configuração aos papéis que gravam
--      pela Data API (authenticated e service_role, se existirem).
--   4. No modo 'observe', NÃO bloqueia nada: apenas registra um WARNING no log
--      do PostgreSQL quando uma escrita chega sem um protocolo aceito.
--
-- O que NÃO faz: não altera RLS, políticas, colunas, dados, funções existentes,
-- CORS ou qualquer configuração do projeto.
--
-- O gate NÃO é autenticação. O cabeçalho x-forja-sync-protocol pode ser enviado
-- por qualquer cliente; autorização e isolamento entre contas continuam a cargo
-- do JWT verificado e das políticas RLS. O objetivo é só impedir que uma versão
-- antiga do aplicativo grave com um contrato de transporte que o servidor não
-- aceita mais.
--
-- Próximos passos: 02-enforcement.sql (somente após a observação) e
-- 00-remover.sql (rollback). Detalhes em README.md.

BEGIN;

-- Versões do protocolo que o servidor aceita. Para aceitar uma nova versão,
-- substitua esta função (ex.: ARRAY['1','2']) e mantenha a anterior durante a
-- transição. O valor é comparado como texto, exatamente como o cliente envia.
CREATE OR REPLACE FUNCTION public.forja_sync_protocol_accepted()
RETURNS text[]
LANGUAGE sql
STABLE
AS $$
  SELECT ARRAY['1']::text[];
$$;

COMMENT ON FUNCTION public.forja_sync_protocol_accepted() IS
  'Versões do protocolo de sincronização aceitas em escritas (x-forja-sync-protocol).';

-- Modo do gate. 'observe' registra e aceita; qualquer outro valor (inclusive
-- 'enforce') recusa a escrita incompatível. Etapa 1 começa em observação.
CREATE OR REPLACE FUNCTION public.forja_sync_protocol_mode()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT 'observe'::text;
$$;

COMMENT ON FUNCTION public.forja_sync_protocol_mode() IS
  'Modo do gate de protocolo: observe (não bloqueia) ou enforce (bloqueia).';

CREATE OR REPLACE FUNCTION public.forja_sync_protocol_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $guard$
DECLARE
  raw_headers text;
  received text;
BEGIN
  -- A Data API (PostgREST) publica os cabeçalhos da requisição em
  -- request.headers, com nomes em minúsculas. Uma sessão sem esse GUC não veio
  -- da Data API (SQL Editor, psql, jobs, restauração): o gate não se aplica a
  -- ela, para não bloquear a operação administrativa.
  raw_headers := current_setting('request.headers', true);
  IF raw_headers IS NULL OR btrim(raw_headers) = '' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  BEGIN
    received := (raw_headers::json) ->> 'x-forja-sync-protocol';
  EXCEPTION WHEN others THEN
    -- request.headers ilegível: trata como cabeçalho ausente (fecha o gate).
    received := NULL;
  END;

  IF received IS NOT NULL AND received = ANY (public.forja_sync_protocol_accepted()) THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  -- Sem identificador de conta: o log registra só tabela, operação e versão.
  IF public.forja_sync_protocol_mode() = 'observe' THEN
    RAISE WARNING 'forja_sync_protocol_incompatible: tabela=% operacao=% recebido=% aceitos=%',
      TG_TABLE_NAME, TG_OP, coalesce(received, '<ausente>'),
      public.forja_sync_protocol_accepted();
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION USING
    ERRCODE = 'FJ001',
    MESSAGE = 'FORJA_SYNC_PROTOCOL_INCOMPATIBLE',
    DETAIL = json_build_object(
      'table', TG_TABLE_NAME,
      'operation', TG_OP,
      'received', received,
      'accepted', public.forja_sync_protocol_accepted()
    )::text,
    HINT = 'Atualize o aplicativo (recarregue a página) para uma versão que envie x-forja-sync-protocol aceito pelo servidor.';
END;
$guard$;

COMMENT ON FUNCTION public.forja_sync_protocol_guard() IS
  'Trigger BEFORE ROW do protocolo de sincronização. Não é autenticação: decide apenas pelo cabeçalho x-forja-sync-protocol.';

-- Privilégios mínimos. O trigger roda com o papel de quem executa a escrita e
-- chama as duas funções de configuração: sem EXECUTE, uma escrita legítima
-- falha com 42501 ("permission denied for function") em vez de passar pelo
-- gate. Concede-se apenas EXECUTE, e só aos papéis que gravam pela Data API.
-- O EXECUTE padrão de PUBLIC é mantido: as funções não são SECURITY DEFINER,
-- não leem tabelas e não alteram permissões. Revogar de PUBLIC só é seguro
-- depois de confirmar que nenhum outro papel grava nas oito tabelas.
DO $grants$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.forja_sync_protocol_accepted() TO authenticated;
    GRANT EXECUTE ON FUNCTION public.forja_sync_protocol_mode() TO authenticated;
  ELSE
    RAISE WARNING 'forja_sync_protocol: papel authenticated ausente; EXECUTE não concedido.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.forja_sync_protocol_accepted() TO service_role;
    GRANT EXECUTE ON FUNCTION public.forja_sync_protocol_mode() TO service_role;
  END IF;
END;
$grants$;

-- Oito tabelas escritas pelo aplicativo. Se alguma não existir, a transação
-- inteira é desfeita e nada é aplicado.
DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.profiles;
CREATE TRIGGER forja_sync_protocol_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.forja_sync_protocol_guard();

DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.user_settings;
CREATE TRIGGER forja_sync_protocol_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION public.forja_sync_protocol_guard();

DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.user_preferences;
CREATE TRIGGER forja_sync_protocol_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.forja_sync_protocol_guard();

DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.goals;
CREATE TRIGGER forja_sync_protocol_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.goals
  FOR EACH ROW EXECUTE FUNCTION public.forja_sync_protocol_guard();

DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.routines;
CREATE TRIGGER forja_sync_protocol_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.routines
  FOR EACH ROW EXECUTE FUNCTION public.forja_sync_protocol_guard();

DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.activity_history;
CREATE TRIGGER forja_sync_protocol_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.activity_history
  FOR EACH ROW EXECUTE FUNCTION public.forja_sync_protocol_guard();

DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.progress_entries;
CREATE TRIGGER forja_sync_protocol_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.progress_entries
  FOR EACH ROW EXECUTE FUNCTION public.forja_sync_protocol_guard();

DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.user_data_imports;
CREATE TRIGGER forja_sync_protocol_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_data_imports
  FOR EACH ROW EXECUTE FUNCTION public.forja_sync_protocol_guard();

COMMIT;
