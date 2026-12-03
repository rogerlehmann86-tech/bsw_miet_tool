create table public.inventory_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (name = btrim(name) and length(name) between 1 and 160)
);
create unique index inventory_categories_lower_name on public.inventory_categories (lower(name));
alter table public.inventory_categories enable row level security;
revoke all on public.inventory_categories from public, anon, authenticated;
grant select, insert, update(name), delete on public.inventory_categories to authenticated;
create policy inventory_categories_read on public.inventory_categories for select to authenticated using (public.is_internal_user());
create policy inventory_categories_admin on public.inventory_categories for all to authenticated using (public.is_admin()) with check (public.is_admin());
lock table public.inventory_items in share row exclusive mode;
insert into public.inventory_categories(name)
select distinct category from public.inventory_items where category is not null;
alter table public.inventory_items add constraint inventory_items_category_fk foreign key (category)
  references public.inventory_categories(name) on update cascade on delete restrict;
create index inventory_items_category_idx on public.inventory_items(category);

-- Excel imports can introduce category names before they exist in the catalogue.
create function public.inventory_register_category() returns trigger language plpgsql set search_path = '' as $$
declare
  label text := nullif(btrim(new.category), '');
begin
  new.category := label;
  if label is not null then
    select name into new.category from public.inventory_categories where lower(name) = lower(label);
    if not found then
      insert into public.inventory_categories(name) values (label) on conflict do nothing;
      select name into strict new.category from public.inventory_categories where lower(name) = lower(label);
    end if;
  end if;
  return new;
end;
$$;
create trigger inventory_register_category before insert or update of category on public.inventory_items
  for each row execute function public.inventory_register_category();
