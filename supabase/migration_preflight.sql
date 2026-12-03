-- LIKE TURTLE migration preflight, migrations 001-009 on the current branch.
-- READ ONLY: returns schema/catalog metadata only. Never reads table rows,
-- auth.users data, credentials, Storage object names, or file paths.
-- String literals and UUID literals inside SQL expressions are redacted.
-- The already supplied storage.protect_delete() function definition is not re-read.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

WITH wanted_tables(schema_name, table_name) AS (
  VALUES
    ('public','reviews'),
    ('public','lt_reports'),
    ('public','lt_blocks'),
    ('public','lt_withdrawals'),
    ('public','tortoise_posts'),
    ('public','tortoise_comments'),
    ('public','tortoise_notifications'),
    ('public','tortoise_pinned_posts'),
    ('public','tortoise_post_likes'),
    ('public','tortoises'),
    ('public','tortoise_growth_records'),
    ('auth','users'),
    ('storage','buckets'),
    ('storage','objects')
), wanted_functions(function_name) AS (
  VALUES
    ('lt_validate_report_target'),
    ('lt_limit_report_frequency'),
    ('lt_check_photo_write'),
    ('lt_withdrawal_photos'),
    ('lt_finish_withdrawal'),
    ('lt_prepare_withdrawal'),
    ('request_verified_withdrawal'),
    ('lt_block_withdrawal_writes'),
    ('lt_deny_pending_withdrawal_write'),
    ('lt_deny_pending_photo_write'),
    ('lt_deny_pending_auth_update'),
    ('lt_current_member_has_withdrawal_request'),
    ('lt_block_pending_profile_metadata'),
    ('browse_tortoise_posts'),
    ('lt_is_blocked_author'),
    ('get_tortoise_post_authors')
), target_relations AS (
  SELECT w.schema_name, w.table_name, c.oid AS relation_oid,
         c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.relowner,
         n.oid AS namespace_oid
  FROM wanted_tables w
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = w.schema_name
  LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = w.table_name
), policy_data AS (
  SELECT p.schemaname, p.tablename, p.policyname, p.permissive,
         p.roles, p.cmd,
         regexp_replace(
           regexp_replace(coalesce(p.qual,''), $literal$'([^']|'')*'$literal$, $$'[redacted]'$$, 'g'),
           $uuid$[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$uuid$,
           '[uuid]', 'gi') AS using_expression,
         regexp_replace(
           regexp_replace(coalesce(p.with_check,''), $literal$'([^']|'')*'$literal$, $$'[redacted]'$$, 'g'),
           $uuid$[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$uuid$,
           '[uuid]', 'gi') AS check_expression
  FROM pg_catalog.pg_policies p
  JOIN wanted_tables w ON w.schema_name=p.schemaname AND w.table_name=p.tablename
), role_data AS (
  SELECT r.rolname, r.rolsuper, r.rolinherit, r.rolcanlogin,
         r.rolreplication, r.rolbypassrls
  FROM pg_catalog.pg_roles r
  WHERE r.rolname IN ('anon','authenticated','service_role','supabase_storage_admin','postgres')
)
SELECT jsonb_pretty(jsonb_build_object(
  'format', 'like-turtle-migration-preflight-v1',
  'generated_at', statement_timestamp(),
  'database_version', current_setting('server_version'),
  'database_version_num', current_setting('server_version_num'),
  'migration_history_catalog_present', to_regclass('supabase_migrations.schema_migrations') IS NOT NULL,
  'applied_migration_versions', CASE
    WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN '[]'::jsonb
    ELSE coalesce((
      SELECT jsonb_agg(m.version ORDER BY m.version)
      FROM XMLTABLE(
        '/table/row'
        PASSING query_to_xml(
          'SELECT version::text FROM supabase_migrations.schema_migrations ORDER BY version',
          true, false, ''
        )
        COLUMNS version text PATH 'version'
      ) AS m
    ),'[]'::jsonb)
  END,
  'roles', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'name',rolname,'superuser',rolsuper,'inherit',rolinherit,
      'can_login',rolcanlogin,'replication',rolreplication,'bypass_rls',rolbypassrls
    ) ORDER BY rolname) FROM role_data
  ),'[]'::jsonb),
  'tables', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'schema',t.schema_name,'name',t.table_name,'present',t.relation_oid IS NOT NULL,
      'kind',t.relkind,'rls_enabled',t.relrowsecurity,'rls_forced',t.relforcerowsecurity,
      'owner',pg_catalog.pg_get_userbyid(t.relowner),
      'columns',coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'name',a.attname,
          'type',pg_catalog.format_type(a.atttypid,a.atttypmod),
          'nullable',NOT a.attnotnull,
          'identity',a.attidentity,
          'generated',a.attgenerated,
          'default',CASE WHEN d.adbin IS NULL THEN NULL ELSE
            regexp_replace(
              regexp_replace(pg_catalog.pg_get_expr(d.adbin,d.adrelid), $literal$'([^']|'')*'$literal$, $$'[redacted]'$$, 'g'),
              $uuid$[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$uuid$,
              '[uuid]', 'gi') END
        ) ORDER BY a.attnum)
        FROM pg_catalog.pg_attribute a
        LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=t.relation_oid AND a.attnum>0 AND NOT a.attisdropped
      ),'[]'::jsonb),
      'constraints',coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'name',con.conname,'type',con.contype,'validated',con.convalidated,
          'deferrable',con.condeferrable,'initially_deferred',con.condeferred,
          'definition',regexp_replace(
            regexp_replace(pg_catalog.pg_get_constraintdef(con.oid,true), $literal$'([^']|'')*'$literal$, $$'[redacted]'$$, 'g'),
            $uuid$[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$uuid$,
            '[uuid]', 'gi')
        ) ORDER BY con.conname)
        FROM pg_catalog.pg_constraint con WHERE con.conrelid=t.relation_oid
      ),'[]'::jsonb),
      'indexes',coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'name',ic.relname,'unique',ix.indisunique,'primary',ix.indisprimary,
          'valid',ix.indisvalid,
          'definition',regexp_replace(
            regexp_replace(pg_catalog.pg_get_indexdef(ix.indexrelid), $literal$'([^']|'')*'$literal$, $$'[redacted]'$$, 'g'),
            $uuid$[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$uuid$,
            '[uuid]', 'gi')
        ) ORDER BY ic.relname)
        FROM pg_catalog.pg_index ix
        JOIN pg_catalog.pg_class ic ON ic.oid=ix.indexrelid
        WHERE ix.indrelid=t.relation_oid
      ),'[]'::jsonb),
      'triggers',coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'name',tr.tgname,'enabled',tr.tgenabled,
          'definition',regexp_replace(
            regexp_replace(pg_catalog.pg_get_triggerdef(tr.oid,true), $literal$'([^']|'')*'$literal$, $$'[redacted]'$$, 'g'),
            $uuid$[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$uuid$,
            '[uuid]', 'gi'),
          'function_schema',pn.nspname,'function_name',pr.proname,
          'function_owner',pg_catalog.pg_get_userbyid(pr.proowner),
          'security_definer',pr.prosecdef
        ) ORDER BY tr.tgname)
        FROM pg_catalog.pg_trigger tr
        JOIN pg_catalog.pg_proc pr ON pr.oid=tr.tgfoid
        JOIN pg_catalog.pg_namespace pn ON pn.oid=pr.pronamespace
        WHERE tr.tgrelid=t.relation_oid AND NOT tr.tgisinternal
      ),'[]'::jsonb),
      'effective_table_privileges',coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'role',roles.role_name,
          'select',has_table_privilege(roles.role_name,format('%I.%I',t.schema_name,t.table_name),'SELECT'),
          'insert',has_table_privilege(roles.role_name,format('%I.%I',t.schema_name,t.table_name),'INSERT'),
          'update',has_table_privilege(roles.role_name,format('%I.%I',t.schema_name,t.table_name),'UPDATE'),
          'delete',has_table_privilege(roles.role_name,format('%I.%I',t.schema_name,t.table_name),'DELETE'),
          'truncate',has_table_privilege(roles.role_name,format('%I.%I',t.schema_name,t.table_name),'TRUNCATE'),
          'references',has_table_privilege(roles.role_name,format('%I.%I',t.schema_name,t.table_name),'REFERENCES'),
          'trigger',has_table_privilege(roles.role_name,format('%I.%I',t.schema_name,t.table_name),'TRIGGER')
        ) ORDER BY roles.role_name)
        FROM (VALUES('anon'),('authenticated'),('service_role')) AS roles(role_name)
        WHERE t.relation_oid IS NOT NULL
      ),'[]'::jsonb)
    ) ORDER BY t.schema_name,t.table_name)
    FROM target_relations t
  ),'[]'::jsonb),
  'rls_policies',coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'schema',schemaname,'table',tablename,'name',policyname,
      'permissive',permissive,'roles',roles,'command',cmd,
      'using',using_expression,'with_check',check_expression
    ) ORDER BY schemaname,tablename,policyname) FROM policy_data
  ),'[]'::jsonb),
  'column_privileges',coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'grantee',grantee,'schema',table_schema,'table',table_name,
      'column',column_name,'privilege',privilege_type,'grantable',is_grantable
    ) ORDER BY table_schema,table_name,column_name,grantee,privilege_type)
    FROM information_schema.column_privileges
    WHERE table_schema='public'
      AND table_name IN ('tortoise_notifications','reviews')
      AND grantee IN ('anon','authenticated','service_role')
  ),'[]'::jsonb),
  'storage_buckets',coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id',b.id,'public',b.public,'file_size_limit',b.file_size_limit,
      'allowed_mime_types',b.allowed_mime_types
    ) ORDER BY b.id)
    FROM storage.buckets b
    WHERE b.id IN ('tortoise-growth-photos','tortoise-post-images')
  ),'[]'::jsonb),
  'migration_rpc_metadata',coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'schema',n.nspname,'name',p.proname,
      'arguments',pg_catalog.pg_get_function_identity_arguments(p.oid),
      'result',pg_catalog.pg_get_function_result(p.oid),
      'language',l.lanname,'owner',pg_catalog.pg_get_userbyid(p.proowner),
      'security_definer',p.prosecdef,'volatility',p.provolatile,
      'search_path_settings',coalesce((
        SELECT jsonb_agg(cfg.setting ORDER BY cfg.setting)
        FROM unnest(coalesce(p.proconfig,ARRAY[]::text[])) AS cfg(setting)
        WHERE cfg.setting LIKE 'search_path=%'
      ),'[]'::jsonb),
      'execute_privileges',jsonb_build_object(
        'anon',has_function_privilege('anon',p.oid,'EXECUTE'),
        'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),
        'service_role',has_function_privilege('service_role',p.oid,'EXECUTE'),
        'public',coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))::text LIKE '%=X/%'
      )
    ) ORDER BY p.proname,pg_catalog.pg_get_function_identity_arguments(p.oid))
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    JOIN pg_catalog.pg_language l ON l.oid=p.prolang
    JOIN wanted_functions w ON w.function_name=p.proname
    WHERE n.nspname='public'
  ),'[]'::jsonb),
  'storage_protect_delete_definition_re_read',false,
  'scope_notice','Schema and privilege metadata only; no application/auth rows, secrets, Storage object names, or file paths were read.'
)) AS migration_preflight;

ROLLBACK;
