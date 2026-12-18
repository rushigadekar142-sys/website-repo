create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from anon, authenticated;
grant all on public.platform_admins to service_role;

create table if not exists public.platform_admin_bootstrap (
  id boolean primary key default true check (id),
  token_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.platform_admin_bootstrap enable row level security;
revoke all on public.platform_admin_bootstrap from anon, authenticated;
grant all on public.platform_admin_bootstrap to service_role;

alter table public.workspaces
  add column if not exists status text not null default 'active'
  check (status in ('active','suspended','archived'));

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer
set search_path = public, auth
as $$ select exists (select 1 from public.platform_admins where user_id = auth.uid()); $$;
revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

create or replace function public.claim_platform_admin(p_token text)
returns boolean language plpgsql security definer
set search_path = public, auth, extensions
as $$
declare v_hash text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from public.platform_admins) then raise exception 'Platform administrator has already been claimed'; end if;
  select token_hash into v_hash from public.platform_admin_bootstrap
  where id = true and expires_at > now() for update;
  if v_hash is null or v_hash <> encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex') then
    raise exception 'Invalid or expired administrator setup code';
  end if;
  insert into public.platform_admins(user_id) values (auth.uid());
  delete from public.platform_admin_bootstrap where id = true;
  return true;
end;
$$;
revoke all on function public.claim_platform_admin(text) from public, anon;
grant execute on function public.claim_platform_admin(text) to authenticated;

create or replace function public.admin_list_workspaces()
returns table (id uuid,name text,slug text,created_by uuid,created_at timestamptz,updated_at timestamptz,status text,member_count bigint,project_count bigint,lead_count bigint)
language plpgsql stable security definer set search_path = public, auth
as $$
begin
  if not public.is_platform_admin() then raise exception 'Platform administrator access required'; end if;
  return query select w.id,w.name,w.slug,w.created_by,w.created_at,w.updated_at,w.status,
    (select count(*) from public.workspace_members m where m.workspace_id=w.id and m.status='active'),
    (select count(*) from public.projects p where p.workspace_id=w.id),
    (select count(*) from public.crm_leads l where l.workspace_id=w.id)
  from public.workspaces w order by w.created_at desc;
end;
$$;
revoke all on function public.admin_list_workspaces() from public, anon;
grant execute on function public.admin_list_workspaces() to authenticated;

create or replace function public.admin_set_workspace_status(p_workspace_id uuid,p_status text)
returns void language plpgsql security definer set search_path = public, auth
as $$
begin
  if not public.is_platform_admin() then raise exception 'Platform administrator access required'; end if;
  if p_status not in ('active','suspended','archived') then raise exception 'Invalid workspace status'; end if;
  update public.workspaces set status=p_status,updated_at=now() where id=p_workspace_id;
  if not found then raise exception 'Workspace not found'; end if;
end;
$$;
revoke all on function public.admin_set_workspace_status(uuid,text) from public, anon;
grant execute on function public.admin_set_workspace_status(uuid,text) to authenticated;

create or replace function public.admin_get_workspace_snapshot(p_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, auth
as $$
declare v_result jsonb;
begin
  if not public.is_platform_admin() then raise exception 'Platform administrator access required'; end if;
  if not exists (select 1 from public.workspaces where id=p_workspace_id) then raise exception 'Workspace not found'; end if;
  select jsonb_build_object(
    'workspace',(select to_jsonb(w) from public.workspaces w where id=p_workspace_id),
    'projects',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc) from public.projects p where p.workspace_id=p_workspace_id),'[]'::jsonb),
    'contacts',coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from (select * from public.contacts where workspace_id=p_workspace_id order by created_at desc limit 100) c),'[]'::jsonb),
    'activities',coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from (select * from public.activities where workspace_id=p_workspace_id order by created_at desc limit 100) a),'[]'::jsonb),
    'leads',coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from (select * from public.crm_leads where workspace_id=p_workspace_id order by created_at desc limit 100) l),'[]'::jsonb),
    'deals',coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc) from (select * from public.crm_deals where workspace_id=p_workspace_id order by created_at desc limit 100) d),'[]'::jsonb),
    'tasks',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from (select * from public.crm_tasks where workspace_id=p_workspace_id order by created_at desc limit 100) t),'[]'::jsonb),
    'campaigns',coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from (select * from public.crm_campaigns where workspace_id=p_workspace_id order by created_at desc limit 100) c),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_get_workspace_snapshot(uuid) from public, anon;
grant execute on function public.admin_get_workspace_snapshot(uuid) to authenticated;
