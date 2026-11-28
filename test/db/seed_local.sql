-- local test seed (fictional e-mails)
insert into public.projects (name, key_prefix) values ('Pilot', 'FD');
insert into public.components (project_id, name, sort)
select id, c.name, c.sort from public.projects, (values ('Integrácie', 1), ('Portál', 2)) c(name, sort) where key_prefix = 'FD';
insert into public.project_invites (email, project_id, display_name, color, role)
select v.email, p.id, v.name, v.color, v.role from public.projects p,
  (values ('admin@example.com',  'Michal', '#2F6F9F', 'admin'),
          ('tester@example.com', 'Tester', '#B5536B', 'member')) v(email, name, color, role)
where p.key_prefix = 'FD';
insert into auth.users (email) values ('admin@example.com'), ('tester@example.com');
