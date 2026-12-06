-- Admin Paneli Kullanıcı Yönetimi için Supabase Dashboard > SQL Editor'da bir kez çalıştırın.
-- Bu betik, yalnızca admin rolündeki kullanıcıların public.allowed_users tablosunu
-- listeleyebilmesini, ekleyebilmesini, güncelleyebilmesini ve silebilmesini sağlar;
-- ayrıca adminin kendi yetkisini/hesabını kilitlemesini veritabanı seviyesinde engeller.

alter table public.allowed_users enable row level security;

revoke all on table public.allowed_users from public, anon;
grant select, insert, update, delete on table public.allowed_users to authenticated;

drop policy if exists "admins can read allowed_users" on public.allowed_users;
drop policy if exists "admins can insert allowed_users" on public.allowed_users;
drop policy if exists "admins can update allowed_users" on public.allowed_users;
drop policy if exists "admins can delete allowed_users" on public.allowed_users;

create policy "admins can read allowed_users"
  on public.allowed_users
  for select
  to authenticated
  using (public.get_my_role() = 'admin');

create policy "admins can insert allowed_users"
  on public.allowed_users
  for insert
  to authenticated
  with check (public.get_my_role() = 'admin');

create policy "admins can update allowed_users"
  on public.allowed_users
  for update
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

create policy "admins can delete allowed_users"
  on public.allowed_users
  for delete
  to authenticated
  using (public.get_my_role() = 'admin');

-- Adminin kendi hesabını silmesini, kendi yetkisini kaldırmasını veya sistemdeki son aktif admini
-- devre dışı bırakmasını veritabanı seviyesinde engelle.
create or replace function public.prevent_admin_lockout()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  remaining_admins integer;
begin
  if tg_op = 'DELETE' then
    if caller_email <> '' and old.email = caller_email then
      raise exception 'Kendi hesabınızı silemezsiniz.';
    end if;

    if old.role = 'admin' and old.enabled = true then
      select count(*) into remaining_admins
      from public.allowed_users
      where email <> old.email
        and role = 'admin'
        and enabled = true;

      if remaining_admins = 0 then
        raise exception 'Sistemde en az bir aktif admin kalmalıdır.';
      end if;
    end if;

    return old;
  end if;

  if tg_op = 'UPDATE' then
    new.email := lower(trim(new.email));

    if caller_email <> '' and old.email = caller_email then
      if new.email <> old.email then
        raise exception 'Kendi e-posta adresinizi bu ekrandan değiştiremezsiniz.';
      end if;
      if new.role <> 'admin' or new.enabled = false then
        raise exception 'Kendi admin yetkinizi kaldıramaz veya hesabınızı pasif yapamazsınız.';
      end if;
    end if;

    if old.role = 'admin' and old.enabled = true and (new.role <> 'admin' or new.enabled = false) then
      select count(*) into remaining_admins
      from public.allowed_users
      where email <> old.email
        and role = 'admin'
        and enabled = true;

      if remaining_admins = 0 then
        raise exception 'Sistemde en az bir aktif admin kalmalıdır.';
      end if;
    end if;

    return new;
  end if;

  if tg_op = 'INSERT' then
    new.email := lower(trim(new.email));
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_admin_lockout on public.allowed_users;
create trigger prevent_admin_lockout
before insert or update or delete on public.allowed_users
for each row execute function public.prevent_admin_lockout();
