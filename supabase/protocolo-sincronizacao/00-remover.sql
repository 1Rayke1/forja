-- FORJA — protocolo de sincronização: ROLLBACK.
--
-- Remove os triggers e as funções criados por 01-observacao.sql /
-- 02-enforcement.sql. Não altera dados, RLS nem qualquer outra função.
-- Pode ser aplicado com o gate em qualquer modo.

BEGIN;

DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.profiles;
DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.user_settings;
DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.user_preferences;
DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.goals;
DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.routines;
DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.activity_history;
DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.progress_entries;
DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public.user_data_imports;

DROP FUNCTION IF EXISTS public.forja_sync_protocol_guard();
DROP FUNCTION IF EXISTS public.forja_sync_protocol_mode();
DROP FUNCTION IF EXISTS public.forja_sync_protocol_accepted();

COMMIT;
