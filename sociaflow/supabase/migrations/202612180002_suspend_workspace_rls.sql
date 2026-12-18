create or replace function public.is_workspace_member(p_workspace_id uuid)
returns boolean language sql stable security definer
set search_path = public, auth
as $$
  select exists (
    select 1 from public.workspace_members m
    join public.workspaces w on w.id=m.workspace_id
    where m.workspace_id=p_workspace_id and m.user_id=auth.uid()
      and m.status='active' and w.status='active'
  );
$$;

create or replace function public.workspace_role(p_workspace_id uuid)
returns text language sql stable security definer
set search_path = public, auth
as $$
  select m.role from public.workspace_members m
  join public.workspaces w on w.id=m.workspace_id
  where m.workspace_id=p_workspace_id and m.user_id=auth.uid()
    and m.status='active' and w.status='active'
  limit 1;
$$;
