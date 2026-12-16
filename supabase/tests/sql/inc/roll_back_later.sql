-- The rollback rehearsals (85, 90, 95) take the database back to Phase 1 or
-- Phase 2 inside their transaction. Whatever a LATER migration added has to
-- go first, as it would in a real rollback (newest first): subscriptions
-- reference organizations, so the foundation's tables cannot be dropped
-- underneath them. Skipped where that migration is not applied.
-- D-2: saas_platform_super is the newest of all and goes first: it replaces
-- org_access(), and its table belongs to the organizations. Skipped as below.
select to_regclass('public.organization_deletions') is not null as platform_super_applied \gset
\if :has_saas_platform_super
\if :platform_super_applied
\i :rollback_saas_platform_super
\endif
\endif
-- D-1: office deletion is Drill's newest migration and goes before all of
-- them. Skipped where its rollback script does not exist yet, and where the
-- migration is not applied (a database that was already rolled back).
select coalesce((select true from pg_attribute
                 where attrelid = to_regclass('public.pipe_records') and attname = 'delete_reason' and not attisdropped),
                false) as office_delete_applied \gset
\if :has_drill_office_delete
\if :office_delete_applied
\i :rollback_drill_office_delete
\endif
\endif
select to_regclass('public.subscriptions') is not null as has_subscriptions \gset
\if :has_subscriptions
-- P4-5: the audit history function, newer than saas_platform, goes before it.
\if :has_saas_platform_audit
\i :rollback_saas_platform_audit
\endif
-- P4-1: the platform functions read the subscriptions, so they go first.
\if :has_saas_platform
\i :rollback_saas_platform
\endif
-- P3-2: Drill's use of them goes before they do, once its rollback script exists.
\if :has_drill_subscriptions
\i :rollback_drill_subscriptions
\endif
\i :rollback_saas_subscriptions
\endif
