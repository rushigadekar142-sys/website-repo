create or replace function public.get_my_workspace_memberships()
returns table (workspace_id uuid,workspace_name text,workspace_slug text,member_role text,member_status text,workspace_status text)
language plpgsql stable security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return query
  select m.workspace_id,w.name,w.slug,m.role,m.status,w.status
  from public.workspace_members m
  join public.workspaces w on w.id=m.workspace_id
  where m.user_id=auth.uid()
  order by m.joined_at asc;
end;
$$;
revoke all on function public.get_my_workspace_memberships() from public, anon;
grant execute on function public.get_my_workspace_memberships() to authenticated;
