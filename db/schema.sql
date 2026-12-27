-- Brow Family Events database. Tables live in a schema the web API does not expose.
-- The site can only call public.family_api(), and every call must carry the family or organizer code.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists fam;
revoke all on schema fam from public, anon, authenticated;

create table if not exists fam.codes(role text primary key check (role in ('family','organizer')), hash text not null);
create table if not exists fam.settings(k text primary key, v jsonb not null);
create table if not exists fam.households(id uuid primary key default gen_random_uuid(), name text not null check (length(name) between 2 and 60), mailing text, email text, phone text, created_at timestamptz default now());
create unique index if not exists households_name on fam.households(lower(name));
create table if not exists fam.rsvps(hh uuid references fam.households on delete cascade, event text check (event in ('thanksgiving','christmas')), status text check (status in ('yes','maybe','no')), adults int default 0 check (adults between 0 and 40), kids int default 0 check (kids between 0 and 40), need_bed bool default false, beds int default 0 check (beds between 0 and 40), diet text, note text, primary key(hh,event));
create table if not exists fam.rooms(id uuid primary key default gen_random_uuid(), event text not null, hh uuid not null references fam.households on delete cascade, sleeps int not null check (sleeps between 1 and 20), area text not null check (length(area) between 2 and 80), nights text, note text, guest uuid references fam.households on delete set null, created_at timestamptz default now());
-- wrong code attempts, so nobody can guess their way in
create table if not exists fam.tries(ip text, at timestamptz default now());
create table if not exists fam.votes(hh uuid references fam.households on delete cascade, event text, option text check (length(option) < 20), primary key(hh,event,option));
create table if not exists fam.dishes(id uuid primary key default gen_random_uuid(), event text not null, course text not null, name text not null check (length(name) between 2 and 60), hh uuid references fam.households on delete set null, extra bool default false, pos serial);
create table if not exists fam.fund_items(id uuid primary key default gen_random_uuid(), event text not null, name text not null, cost numeric(8,2) not null check (cost > 0), pos serial);
create table if not exists fam.pledges(id uuid primary key default gen_random_uuid(), event text not null, hh uuid references fam.households on delete cascade, amount numeric(8,2) not null check (amount between 1 and 5000), received bool default false, created_at timestamptz default now());
create table if not exists fam.gifts(id uuid primary key default gen_random_uuid(), hh uuid references fam.households on delete cascade, name text not null check (length(name) between 2 and 40), wish text, pin text not null, fails int default 0, gives_to uuid);
create unique index if not exists gifts_name on fam.gifts(lower(name));
create table if not exists fam.kids(id uuid primary key default gen_random_uuid(), hh uuid references fam.households on delete cascade, name text not null check (length(name) between 2 and 40), month int check (month between 1 and 12), day int check (day between 1 and 31));
create table if not exists fam.cards(kid uuid references fam.kids on delete cascade, hh uuid references fam.households on delete cascade, year int, primary key(kid,hh,year));

CREATE OR REPLACE FUNCTION public.family_api(code text, action text, p jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r text; org bool; ev text := p->>'event'; h uuid := nullif(p->>'hh','')::uuid; res jsonb := '{}'; g record; ids uuid[]; perm uuid[]; ok bool; i int; n int; addr text := coalesce(split_part(nullif(current_setting('request.headers',true),'')::jsonb->>'x-forwarded-for',',',1),'?');
begin
  delete from fam.tries t where t.at < now() - interval '1 hour';
  if (select count(*) from fam.tries t where t.ip = addr and t.at > now() - interval '15 minutes') >= 12 or (select count(*) from fam.tries) >= 400 then return jsonb_build_object('error','Too many wrong codes. Wait 15 minutes and try again.'); end if;
  select c.role into r from fam.codes c where c.hash = extensions.crypt(regexp_replace(lower(coalesce(code,'')),'[^a-z0-9]','','g'), c.hash) limit 1;
  if r is null then insert into fam.tries(ip) values (addr); return jsonb_build_object('error','That code is not right. Check the family text and try again.'); end if;
  org := r = 'organizer';
  if ev is not null and ev not in ('thanksgiving','christmas') then raise exception 'Unknown event.'; end if;
  if action in ('rsvp','vote','claim','add_dish','pledge','join_gift','add_kid','card','add_room','room') and (h is null or not exists(select 1 from fam.households where id = h)) then
    raise exception 'Tell us which household you are first.'; end if;

  if action = 'state' then null;
  elsif action = 'household' then
    if (select count(*) from fam.households) > 150 then raise exception 'The household list is full.'; end if;
    if p ? 'email' and trim(p->>'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email does not look right.'; end if;
    if h is not null then
      update fam.households set name = trim(p->>'name'), mailing = case when p ? 'mailing' then nullif(left(trim(p->>'mailing'),200),'') else mailing end, email = case when p ? 'email' then left(lower(trim(p->>'email')),120) else email end, phone = case when p ? 'phone' then nullif(left(trim(p->>'phone'),30),'') else phone end where id = h;
    else
      select id into h from fam.households where lower(name) = lower(trim(p->>'name'));
      if h is not null then raise exception 'That household is already on the list. Tap its name above.'; end if;
      if not p ? 'email' then raise exception 'Add an email so we can reach you.'; end if;
      insert into fam.households(name,email,phone) values (trim(p->>'name'),left(lower(trim(p->>'email')),120),nullif(left(trim(p->>'phone'),30),'')) returning id into h;
    end if;
    res := jsonb_build_object('hh', h);
  elsif action = 'rsvp' then
    insert into fam.rsvps(hh,event,status,adults,kids,need_bed,beds,diet,note)
    values (h,ev,p->>'status',coalesce((p->>'adults')::int,0),coalesce((p->>'kids')::int,0),coalesce((p->>'need_bed')::bool,false),coalesce((p->>'beds')::int,0),left(p->>'diet',200),left(p->>'note',300))
    on conflict (hh,event) do update set status=excluded.status, adults=excluded.adults, kids=excluded.kids, need_bed=excluded.need_bed, beds=excluded.beds, diet=excluded.diet, note=excluded.note;
  elsif action = 'vote' then
    delete from fam.votes where hh = h and event = ev;
    insert into fam.votes select distinct h, ev, x from jsonb_array_elements_text(p->'options') x limit 10;
  elsif action = 'claim' then
    if (p->>'on')::bool then
      update fam.dishes set hh = h where id = (p->>'id')::uuid and hh is null;
      if not found then raise exception 'Someone else just took that one. Pick another dish.'; end if;
    else
      delete from fam.dishes where id = (p->>'id')::uuid and hh = h and extra;
      update fam.dishes set hh = null where id = (p->>'id')::uuid and hh = h;
    end if;
  elsif action = 'add_dish' then
    if (select count(*) from fam.dishes) > 400 then raise exception 'The menu is full.'; end if;
    insert into fam.dishes(event,course,name,hh,extra) values (ev,left(p->>'course',30),trim(p->>'name'),h,true);
  elsif action = 'pledge' then
    if (select count(*) from fam.pledges where hh = h) > 20 then raise exception 'That is a lot of pledges. Ask the organizer to tidy them up.'; end if;
    insert into fam.pledges(event,hh,amount) values (ev,h,(p->>'amount')::numeric);
  elsif action = 'unpledge' then
    delete from fam.pledges where id = (p->>'id')::uuid and hh = h and not received;
  elsif action = 'join_gift' then
    if exists(select 1 from fam.gifts where gives_to is not null) then raise exception 'Names are already drawn. Ask the organizer to redraw.'; end if;
    if coalesce(p->>'pin','') !~ '^\d{4}$' then raise exception 'Your PIN needs to be 4 numbers.'; end if;
    if exists(select 1 from fam.gifts where lower(name) = lower(trim(p->>'name'))) then raise exception 'That name is already in the hat.'; end if;
    insert into fam.gifts(hh,name,wish,pin) values (h,trim(p->>'name'),left(p->>'wish',300),extensions.crypt(p->>'pin',extensions.gen_salt('bf',6)));
  elsif action = 'reveal' then
    select * into g from fam.gifts where id = (p->>'id')::uuid;
    if g.fails >= 8 then raise exception 'Too many wrong PINs. Ask the organizer to unlock this name.'; end if;
    if g.pin is distinct from extensions.crypt(coalesce(p->>'pin',''),g.pin) then
      update fam.gifts set fails = fails + 1 where id = g.id;
      res := jsonb_build_object('wrong_pin', true);
    else
      update fam.gifts set fails = 0 where id = g.id;
      select jsonb_build_object('match', jsonb_build_object('name',name,'wish',wish)) into res from fam.gifts where id = g.gives_to;
    end if;
  elsif action = 'add_kid' then
    if (select count(*) from fam.kids) > 200 then raise exception 'The birthday list is full.'; end if;
    perform make_date(2028,(p->>'month')::int,(p->>'day')::int);
    insert into fam.kids(hh,name,month,day) values (h,trim(p->>'name'),(p->>'month')::int,(p->>'day')::int);
  elsif action = 'card' then
    if (p->>'on')::bool then insert into fam.cards values ((p->>'id')::uuid,h,(p->>'year')::int) on conflict do nothing;
    else delete from fam.cards where kid = (p->>'id')::uuid and hh = h and year = (p->>'year')::int; end if;

  elsif action = 'add_room' then
    if (select count(*) from fam.rooms where hh = h) >= 12 then raise exception 'That is plenty of rooms. Remove one first.'; end if;
    insert into fam.rooms(event,hh,sleeps,area,nights,note) values (ev,h,(p->>'sleeps')::int,trim(p->>'area'),left(p->>'nights',60),left(p->>'note',200));
  elsif action = 'room' then
    if p->>'do' = 'take' then
      update fam.rooms set guest = h where id = (p->>'id')::uuid and guest is null and hh <> h;
      if not found then raise exception 'Someone else just took that room. Try another one.'; end if;
    elsif p->>'do' = 'free' then update fam.rooms set guest = null where id = (p->>'id')::uuid and (guest = h or hh = h);
    elsif p->>'do' = 'drop' then delete from fam.rooms where id = (p->>'id')::uuid and hh = h; end if;

  elsif not org then raise exception 'Only the organizer can do that.';
  elsif action = 'set' then
    insert into fam.settings values (p->>'k', p->'v') on conflict (k) do update set v = excluded.v;
  elsif action = 'fund_item' then
    insert into fam.fund_items(event,name,cost) values (ev,trim(p->>'name'),(p->>'cost')::numeric);
  elsif action = 'menu_item' then
    insert into fam.dishes(event,course,name) values (ev,left(p->>'course',30),trim(p->>'name'));
  elsif action = 'received' then
    update fam.pledges set received = (p->>'on')::bool where id = (p->>'id')::uuid;
  elsif action = 'unlock_gift' then
    update fam.gifts set fails = 0 where id = (p->>'id')::uuid;
  elsif action = 'remove' then
    if p->>'what' in ('fund_items','dishes','pledges','gifts','kids','households','rooms') then
      if p->>'what' in ('gifts','households') and exists(select 1 from fam.gifts where gives_to is not null) then raise exception 'Undo the name draw first, then remove them.'; end if;
      execute format('delete from fam.%I where id = $1', p->>'what') using (p->>'id')::uuid;
    end if;
  elsif action = 'undraw' then update fam.gifts set gives_to = null where true;
  elsif action = 'draw' then
    if exists(select 1 from fam.gifts where gives_to is not null) then raise exception 'Names are already drawn. Undo the draw first.'; end if;
    select array_agg(id order by id) into ids from fam.gifts; n := coalesce(array_length(ids,1),0);
    if n < 3 then raise exception 'You need at least 3 names in the hat.'; end if;
    ok := false;
    for i in 1..3000 loop
      select array_agg(x order by random()) into perm from unnest(ids) x;
      -- first look for a draw where nobody buys for their own household; relax that only if it cannot be done
      select not exists(select 1 from unnest(ids,perm) as t(a,b) join fam.gifts ga on ga.id=t.a join fam.gifts gb on gb.id=t.b where t.a=t.b or (i <= 2500 and ga.hh = gb.hh)) into ok;
      exit when ok;
    end loop;
    if not ok then raise exception 'The draw did not work out. Try again.'; end if;
    update fam.gifts f set gives_to = t.b from unnest(ids,perm) as t(a,b) where f.id = t.a;
  else raise exception 'Unknown action.';
  end if;

  return coalesce(res,'{}') || jsonb_build_object(
    'organizer', org,
    'settings', (select coalesce(jsonb_object_agg(k,v),'{}') from fam.settings),
    'households', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'mailing',mailing,'reachable',email is not null) order by created_at),'[]') from fam.households),
    'rooms', (select coalesce(jsonb_agg(to_jsonb(x) order by created_at),'[]') from fam.rooms x),
    -- emails and phones go to the organizer, the household itself, and the two sides of a claimed room
    'contacts', (select coalesce(jsonb_object_agg(c.id,jsonb_build_object('email',c.email,'phone',c.phone)),'{}') from fam.households c where org or c.id = h or exists(select 1 from fam.rooms m where (m.hh = h and m.guest = c.id) or (m.guest = h and m.hh = c.id))),
    'rsvps', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from fam.rsvps x),
    'votes', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from fam.votes x),
    'dishes', (select coalesce(jsonb_agg(to_jsonb(x) order by pos),'[]') from fam.dishes x),
    'fund_items', (select coalesce(jsonb_agg(to_jsonb(x) order by pos),'[]') from fam.fund_items x),
    'pledges', (select coalesce(jsonb_agg(to_jsonb(x) order by created_at),'[]') from fam.pledges x),
    'gifts', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'hh',hh,'name',name,'locked',fails>=8) order by name),'[]') from fam.gifts),
    'drawn', exists(select 1 from fam.gifts where gives_to is not null),
    'kids', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from fam.kids x),
    'cards', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from fam.cards x));
exception
  when check_violation or invalid_text_representation or numeric_value_out_of_range then raise exception 'Something in that form is missing or out of range. Check it and try again.';
  when unique_violation then raise exception 'That name is already taken.';
  when datetime_field_overflow then raise exception 'That date does not exist. Check the month and day.';
end $function$;
revoke all on function public.family_api(text,text,jsonb) from public;
grant execute on function public.family_api(text,text,jsonb) to anon, authenticated;
