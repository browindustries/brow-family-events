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
alter table fam.households add column if not exists sms_ok bool not null default false, add column if not exists email_ok bool not null default true;
alter table fam.pledges add column if not exists method text not null default 'pledge', add column if not exists stripe_ref text;
create unique index if not exists pledges_stripe on fam.pledges(stripe_ref) where stripe_ref is not null;
create table if not exists fam.outbox(id uuid primary key default gen_random_uuid(), key text unique not null, channel text not null check (channel in ('email','sms')), hh uuid references fam.households on delete cascade, subject text, body text not null, label text, path text, status text not null default 'queued' check (status in ('queued','sending','sent','failed')), tries int not null default 0, error text, send_after timestamptz not null default now(), taken_at timestamptz, created_at timestamptz not null default now());
create table if not exists fam.asks(ip text, email text, at timestamptz default now());
alter table fam.rsvps drop constraint if exists rsvps_event_check;
alter table fam.rsvps add constraint rsvps_event_check check (event in ('christmas2026','thanksgiving','christmas'));
alter table fam.gifts add column if not exists event text not null default 'christmas';
drop index if exists fam.gifts_name;
create unique index if not exists gifts_event_name on fam.gifts(event, lower(name));
create table if not exists fam.secrets(k text primary key, v text not null);
alter table fam.outbox drop constraint if exists outbox_channel_check;
alter table fam.outbox add constraint outbox_channel_check check (channel in ('email','sms','discord'));
create table if not exists fam.feed(topic text primary key, ev text, st0 text, st1 text, line text, first timestamptz not null default now(), at timestamptz not null default now());
alter table fam.feed enable row level security;
alter table fam.secrets enable row level security;
alter table fam.kids add column if not exists candy text check (length(candy) <= 120);
alter table fam.outbox add column if not exists embeds jsonb;
set check_function_bodies = off;

CREATE OR REPLACE FUNCTION fam.assign(h uuid, ev text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if coalesce((select s.v->>'food' from fam.settings s where s.k=ev),'pick') <> 'auto' then return; end if;
  if not exists(select 1 from fam.rsvps r where r.hh=h and r.event=ev and r.status='yes') or exists(select 1 from fam.dishes d where d.hh=h and d.event=ev) then return; end if;
  update fam.dishes set hh=h where id=(select d.id from fam.dishes d where d.event=ev and d.hh is null order by d.pos limit 1 for update skip locked);
end $function$;

CREATE OR REPLACE FUNCTION fam.by_phone()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select coalesce((select (v->>'on')::bool and v->>'via'='phone' from fam.settings where k='sms'),false) $function$;

CREATE OR REPLACE FUNCTION fam.card(ev text, title text, descr text, pth text, flds jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_strip_nulls(jsonb_build_object('title',left(title,250),'url',fam.link(pth),'color',case when ev like 'christmas%' then 11736634 when ev='thanksgiving' then 16037166 else 2060152 end,
 'description',left(coalesce(descr,''),3500)||E'\n\n**['||case pth when 'rsvp' then 'Answer now' when 'menu' then 'See the food list' when 'day' then 'See the plan' when 'cards' then 'See the birthdays' when 'fund' then 'Chip in' else 'Open the table' end||'](<'||fam.link(pth)||'>)**','fields',flds)) $function$;

CREATE OR REPLACE FUNCTION fam.changed(ev text, old jsonb, new jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare msg text; h uuid;
begin
  msg := concat_ws(E'\n', case when old->>'date' is distinct from new->>'date' then 'New date: '||to_char((new->>'date')::date,'FMDay, FMMonth FMDD') end, case when old->>'start' is distinct from new->>'start' and nullif(new->>'start','') is not null then 'Doors open at '||to_char((new->>'start')::time,'FMHH12:MI AM') end, case when old->>'address' is distinct from new->>'address' and nullif(new->>'address','') is not null then 'New address: '||(new->>'address') end);
  if nullif(msg,'') is null or (new->>'date')::date < current_date then return; end if;
  delete from fam.outbox where key like 'change:'||ev||':%' and status='queued';
  delete from fam.outbox where key like 'dc:change:'||ev||':%' and status='queued';
  perform fam.discord('change:'||ev||':'||extract(epoch from clock_timestamp())::bigint,'**Plans changed for '||fam.title(ev)||E'**\n'||msg,'day',true,interval '10 minutes');
  for h in select r.hh from fam.rsvps r where r.event=ev and r.status in ('yes','maybe') loop perform fam.mail(h,'change:'||ev||':'||extract(epoch from clock_timestamp())::bigint||':'||h,'Plans changed for '||fam.title(ev),msg,'See the plan','day',interval '10 minutes'); end loop;
end $function$;

CREATE OR REPLACE FUNCTION fam.confirm(h uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare msg text;
begin
  delete from fam.outbox where hh=h and key like 'rsvp:%' and status='queued';
  if (select count(*) from fam.outbox where hh=h and key like 'rsvp:%' and created_at > now()-interval '1 day') >= 4 then return; end if;
  select string_agg(fam.pretty(r.event)||': '||case r.status when 'yes' then (r.adults+r.kids)||case when r.adults+r.kids=1 then ' seat' else ' seats' end||' saved' when 'maybe' then 'you are a maybe' else 'you can''t make it' end||coalesce('. Bringing '||(select string_agg(d.name,', ' order by d.pos) from fam.dishes d where d.hh=h and d.event=r.event),''), E'\n' order by (select q.v->>'date' from fam.settings q where q.k=r.event)) into msg from fam.rsvps r where r.hh=h;
  if msg is null then return; end if;
  msg := 'Here is what we have for '||(select name from fam.households where id=h)||E'.\n\n'||msg;
  perform fam.mail(h,'rsvp:'||h||':'||extract(epoch from clock_timestamp())::bigint,'Your chairs are at the table',msg,'See the plan','',interval '2 minutes');
end $function$;

CREATE OR REPLACE FUNCTION fam.discord(k text, msg text, pth text DEFAULT NULL::text, ping boolean DEFAULT false, wait interval DEFAULT '00:00:00'::interval, emb jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare e text := substring(k from '(christmas2026|thanksgiving|christmas)'); p text[] := regexp_match(msg,'^\*\*([^\n]+?)\*\*\n?(.*)$');
begin
 if emb is null then emb := jsonb_build_array(fam.card(e,case when p is null then 'Brow Family Table' else p[1] end,case when p is null then msg else p[2] end,coalesce(pth,''))); end if;
 insert into fam.outbox(key,channel,subject,body,label,path,send_after,embeds) select 'dc:'||k,'discord',case when ping then 'everyone' end,left(msg,1850),case when pth is not null then 'link' end,pth,now()+wait,emb where exists(select 1 from fam.secrets s where s.k='discord') on conflict (key) do nothing;
end $function$;

CREATE OR REPLACE FUNCTION fam.fill(ev text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s jsonb; f int; n int;
begin
  select v into s from fam.settings where k=ev; f := coalesce((s->>'fill')::int,3); n := (s->>'date')::date-(now() at time zone 'America/Indiana/Indianapolis')::date;
  if f=0 or n<0 or n>f or fam.hidden(ev,'menu') then return; end if; perform fam.share_rest(ev);
end $function$;

CREATE OR REPLACE FUNCTION fam.flush()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare msg text; e record; s text; f jsonb; tot numeric; goal numeric; top jsonb; cards jsonb := '[]';
begin
  if not exists(select 1 from fam.feed having max(at)<now()-interval '30 seconds' or min(first)<now()-interval '2 minutes') then return; end if;
  with gone as (delete from fam.feed where topic in (select topic from fam.feed order by first limit 40 for update skip locked) returning *)
  select jsonb_agg(to_jsonb(gone) order by gone.first, gone.topic) into top from gone where st0 is distinct from st1;
  if top is null then return; end if;
  for e in
    with q as (select x->>'ev' ev, x->>'topic' t, x->>'line' l, x->>'st1' st, n from jsonb_array_elements(top) with ordinality z(x,n)),
    d as (select ev, substring(st from '/([0-9a-f-]{36})$')::uuid hh, regexp_replace(st,'/[0-9a-f-]{36}$','') dish, n from q where t like 'dish:%' and st ~ '/[0-9a-f-]{36}$'),
    b as (select ev, hh, string_agg(dish,', ' order by n) ds, min(n) n from d group by 1,2),
    r as (select ev, right(t,36)::uuid hh, l, n from q where t like 'rsvp:%'),
    out as (
      select r.ev, 1 o, r.n, r.l||coalesce(' Bringing '||b.ds||'.','') l from r left join b on b.ev=r.ev and b.hh=r.hh
      union all select b.ev, 2, b.n, fam.who(b.hh)||fam.verb(b.hh,' is',' are')||' bringing '||b.ds||'.' from b where not exists(select 1 from r where r.ev=b.ev and r.hh=b.hh)
      union all select ev, 3, min(n), '**Up for grabs:** '||string_agg(regexp_replace(l,'^(Open again|Food needed): (.*)\.$','\2'),', ' order by n) from q where t like 'dish:%' and l ~ '^(Open again|Food needed): ' group by ev
      union all select ev, 4, n, l from q where t not like 'rsvp:%' and not (t like 'dish:%' and (st ~ '/[0-9a-f-]{36}$' or l ~ '^(Open again|Food needed): ')))
    select out.ev, string_agg(l,E'\n' order by o,n) ls, exists(select 1 from r where r.ev is not distinct from out.ev) r, exists(select 1 from q where q.ev=out.ev and q.t ~ '^(pledges|fund_items):') m
    from out group by out.ev order by min((select z.v->>'date' from fam.settings z where z.k=out.ev)) nulls last loop
    f := null; s := e.ls;
    if e.r then f := fam.tally(e.ev); end if;
    if e.m then select sum(amount) into tot from fam.pledges where event=e.ev; select sum(cost) into goal from fam.fund_items where event=e.ev;
      if goal>0 then f := coalesce(f,'[]')||jsonb_build_object('name','Chipped in','value','$'||trim(to_char(coalesce(tot,0),'FM999990.##'),'.')||' of $'||trim(to_char(goal,'FM999990.##'),'.'),'inline',true); end if; end if;
    cards := cards||fam.card(e.ev,case when e.ev is null then 'Around the table' else fam.title(e.ev)||', '||(select to_char((v->>'date')::date,'FMMonth FMDD') from fam.settings where k=e.ev) end,s,case when e.ev is null then 'cards' else '' end,f);
    msg := concat_ws(E'\n\n',msg,concat_ws(E'\n',case when e.ev is not null then '**'||fam.pretty(e.ev)||'**' end,s));
  end loop;
  perform fam.discord('feed:'||(extract(epoch from clock_timestamp())*1000)::bigint,msg,'',false,'0',cards);
end $function$;

CREATE OR REPLACE FUNCTION fam.heads(ev text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select n||case when n=1 then ' person' else ' people' end from (select coalesce(sum(adults+kids),0) n from fam.rsvps where event=ev and status='yes') q $function$;

CREATE OR REPLACE FUNCTION fam.hidden(ev text, what text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select coalesce((select t.v->ev ? what from fam.settings t where t.k='tabs'),false) $function$;

CREATE OR REPLACE FUNCTION fam.link(path text DEFAULT ''::text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select 'https://browindustries.github.io/brow-family-events/#k=' || (select v#>>'{}' from fam.settings where k='family_code') || case when coalesce(path,'')='' then '' else '&go='||path end $function$;

CREATE OR REPLACE FUNCTION fam.mail(h uuid, k text, subj text, msg text, lab text, pth text, wait interval DEFAULT '00:00:00'::interval)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t text;
begin
  insert into fam.outbox(key,channel,hh,subject,body,label,path,send_after) select k||':email','email',x.id,subj,msg,lab,pth,now()+wait from fam.households x where x.id=h and x.email is not null and x.email_ok on conflict (key) do nothing;
  -- the same news as a short text, unless it is a receipt for something they just did
  if k ~ '^(rsvp|cast):' then return; end if;
  t := case when k ~ '^(change|fill|week):' then subj||E'\n'||msg when k ~ '^nag:' then subj||E'\n'||split_part(msg,E'\n\n',1)||coalesce(E'\n'||nullif(split_part(split_part(msg,E'\n\n',2),E'\n',1),''),'') else subj||E'\n'||split_part(msg,E'\n\n',1) end;
  if k ~ '^nag:' then t := replace(t,'email','text'); end if;
  perform fam.text(h,k,t,pth,wait);
end $function$;

CREATE OR REPLACE FUNCTION fam.many(n text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select n ~* '(\mand\M|&|\mfamily\M|^the )' $function$;

CREATE OR REPLACE FUNCTION fam.nag(ev text, n integer)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s jsonb; h record; total int; answered int; waiting text; coming text; open_d text; subj text[]; line text[]; i int; k text; due numeric;
begin
  select v into s from fam.settings where settings.k=ev;
  if coalesce(s->>'nag','gentle') <> 'relentless' or n < 1 or n > 21 then return; end if;
  select count(*) into total from fam.households; select count(*) into answered from fam.rsvps r where r.event=ev;
  select string_agg(x.name,', ' order by x.created_at) into waiting from fam.households x where not exists(select 1 from fam.rsvps r where r.hh=x.id and r.event=ev);
  select string_agg(x.name||case when r.adults+r.kids>0 then ' ('||(r.adults+r.kids)||')' else '' end,', ' order by x.created_at) into coming from fam.households x join fam.rsvps r on r.hh=x.id and r.event=ev and r.status='yes';
  select string_agg(d.name,', ' order by d.pos) into open_d from fam.dishes d where d.event=ev and d.hh is null;
  subj := array['Your chair is getting cold','Still you. Still no answer.','The ham is asking about you','We can see you have not answered','Your chair called. It is lonely.','This email will keep happening','Everyone is talking about your empty chair','One tap and we leave you alone'];
  line := array['We are not mad. We are just going to email you until you answer.','It is one button. A toddler could do it. Hand it to a toddler.','We are counting plates and you are a question mark.','Yes, no or maybe. All three are fine. Silence is not.','We know you got the last one of these.','You could have answered in the time it took to read this.','We will put your name on the kids'' table.','Say no if you have to. We will be sad, but we will stop emailing.'];
  i := n % 8 + 1; k := ev||':'||n||':';
  for h in select x.*, r.status from fam.households x left join fam.rsvps r on r.hh=x.id and r.event=ev where x.email is not null or x.phone is not null loop
    select sum(p.amount) into due from fam.pledges p where p.hh=h.id and p.event=ev and not p.received;
    if h.status is null then
      if n <= 6 or n % 2 = 1 then perform fam.mail(h.id,'nag:'||k||h.id,subj[i],line[i]||E'\n\n'||fam.pretty(ev)||case when n=1 then '. That is tomorrow.' else '. '||n||' days left.' end||E'\n'||answered||' of '||total||' families have answered.'||coalesce(E'\nComing so far: '||coming||'.','')||E'\n\nAnswer and these stop.','Answer now','rsvp'); end if;
    elsif h.status = 'maybe' and n in (12,9,7,4,3,2) then
      perform fam.mail(h.id,'nag:'||k||h.id,'Maybe is not a number of plates','You are down as a maybe for '||fam.pretty(ev)||'. '||case when n=1 then 'It is tomorrow.' else n||' days left.' end||E'\n\nWe need a yes or a no so there is enough food.','Pick one','rsvp');
    elsif h.status = 'yes' and coalesce(s->>'food','pick')='pick' and not fam.hidden(ev,'menu') and open_d is not null and n in (13,11,8,6,4,3,2) and not exists(select 1 from fam.dishes d where d.hh=h.id and d.event=ev) then
      perform fam.mail(h.id,'nag:'||k||h.id,'You are coming. What are you bringing?','You have seats and no dish.'||E'\n\nStill open: '||open_d||'.','Pick a dish','menu');
    elsif h.status = 'yes' and due > 0 and not fam.hidden(ev,'fund') and n in (10,7,4,2) then
      perform fam.mail(h.id,'nag:'||k||h.id,'The pie says you owe it $'||trim(to_char(due,'FM9990.##'),'.'),'You pledged $'||trim(to_char(due,'FM9990.##'),'.')||' for '||fam.title(ev)||' and we have not marked it paid yet. If you already sent it, ignore this one.','Pay it now','fund');
    elsif h.status = 'yes' and n in (12,9,3) then
      perform fam.mail(h.id,'nag:'||k||h.id,'Table update: '||fam.heads(ev)||' coming',concat_ws(E'\n\n',fam.pretty(ev)||'. '||n||' days left.','Coming: '||coming||'.','Still hiding from us: '||waiting||'. Feel free to bug them.',case when not fam.hidden(ev,'menu') then 'Food nobody has claimed: '||open_d||'.' end),'See the table','');
    elsif h.status = 'yes' and n = 1 then
      perform fam.mail(h.id,'nag:'||k||h.id,fam.title(ev)||' is tomorrow',concat_ws(E'\n\n','Doors open at '||to_char((nullif(s->>'start',''))::time,'FMHH12:MI AM')||'.',nullif(concat_ws(E'\n',nullif(s->>'host',''),nullif(s->>'address',''),nullif(s->>'notes','')),''),(select 'Do not forget: '||string_agg(d.name,', ' order by d.pos)||'.' from fam.dishes d where d.hh=h.id and d.event=ev)),'Get directions','day');
    end if;
  end loop;
  if waiting is not null or n in (7,3,1) then
    perform fam.discord('nag:'||ev||':'||n,'**'||fam.pretty(ev)||case when n=1 then ' is tomorrow.**' else ', '||n||' days left.**' end||E'\n'||fam.heads(ev)||' coming so far.'||coalesce(E'\nStill waiting on: '||waiting||'. Yes, no or maybe. All three are fine. Silence is not.',E'\nEveryone has answered.')||case when not fam.hidden(ev,'menu') and open_d is not null then E'\nFood nobody has: '||open_d||'.' else '' end,'rsvp',n in (7,3,1),'0',jsonb_build_array(fam.card(ev,fam.title(ev)||case when n=1 then ' is tomorrow' else ' is in '||n||' days' end,(select to_char((s->>'date')::date,'FMDay, FMMonth FMDD'))||case when waiting is not null then E'\n'||'Yes, no or maybe. All three are fine. Silence is not.' else '' end,case when waiting is not null then 'rsvp' else 'day' end,fam.tally(ev)||case when not fam.hidden(ev,'menu') and open_d is not null then jsonb_build_array(jsonb_build_object('name','Food nobody has','value',left(open_d,1000),'inline',false)) else '[]'::jsonb end))); end if;
end $function$;

CREATE OR REPLACE FUNCTION fam.note(t text, e text, a text, b text, l text)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 insert into fam.feed(topic,ev,st0,st1,line) select t,e,a,b,l where l is not null and a is distinct from b and coalesce(current_setting('fam.quiet',true),'')<>'1' and exists(select 1 from fam.secrets s where s.k='discord')
 on conflict (topic) do update set st1=excluded.st1, line=excluded.line, at=now() $function$;

CREATE OR REPLACE FUNCTION fam.pretty(ev text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select fam.title(ev)||' on '||to_char((v->>'date')::date,'FMDay, FMMonth FMDD') from fam.settings where k=ev $function$;

CREATE OR REPLACE FUNCTION fam.release(h uuid, ev text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if exists(select 1 from fam.rsvps r where r.hh=h and r.event=ev and r.status='no') then
    delete from fam.dishes where hh=h and event=ev and extra; update fam.dishes set hh=null where hh=h and event=ev; update fam.rooms set guest=null where guest=h and event=ev; perform fam.fill(ev);
  end if;
end $function$;

CREATE OR REPLACE FUNCTION fam.share_rest(ev text)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare g record; h record; c int := 0; t text; stamp text := (extract(epoch from clock_timestamp())*1000)::bigint::text; got uuid[] := '{}'; w uuid; said text;
begin
  if not exists(select 1 from fam.rsvps where event=ev and status='yes') then return 0; end if;
  perform set_config('fam.quiet','1',true);
  for g in select d.id from fam.dishes d where d.event=ev and d.hh is null order by d.pos for update loop
    select q.hh into w from fam.rsvps q where q.event=ev and q.status='yes' order by (select count(*) from fam.dishes z where z.hh=q.hh and z.event=ev)::numeric/greatest(q.adults,1), q.adults desc, q.hh limit 1;
    update fam.dishes set hh=w where id=g.id; c := c+1; if not w = any(got) then got := got||w; end if;
  end loop;
  perform set_config('fam.quiet','',true);
  if c=0 then return 0; end if;
  for h in select x.id,x.name from fam.households x where x.id=any(got) order by x.created_at loop
    select string_agg(d.name,', ' order by d.pos) into t from fam.dishes d where d.hh=h.id and d.event=ev; said := concat_ws(E'\n',said,'**'||h.name||'**: '||t);
    perform fam.mail(h.id,'fill:'||ev||':'||stamp||':'||h.id,'Your food for '||fam.title(ev),'There was food nobody had claimed, so we split it up between everyone coming. You have:'||E'\n\n'||t||E'\n\nCan''t do one of them? Trade with another family and tell the host.','See the food list','menu');
  end loop;
  perform fam.discord('fill:'||ev||':'||stamp,'**The rest of the food for '||fam.title(ev)||E' is handed out.**\n'||said,'menu',true);
  return c;
end $function$;

CREATE OR REPLACE FUNCTION fam.sms(h uuid, k text, msg text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if exists(select 1 from fam.settings z where z.k='sms' and (z.v->>'on')::bool) then
    if k like 'eve:%' and exists(select 1 from fam.settings s where s.k=split_part($2,':',2) and s.v->>'nag'='relentless') then return; end if; -- the relentless reminder already covers the night before
    perform fam.text(h,k,regexp_replace(regexp_replace(msg,'^Brow Family: ',''),'\s*https://\S+$',''),case when k like 'nudge:%' then 'rsvp' when k like 'eve:%' then 'day' else '' end); return;
  end if;
  insert into fam.outbox(key,channel,hh,body) select k||':sms','sms',x.id,msg from fam.households x where x.id=h and x.phone is not null and x.sms_ok and exists(select 1 from fam.settings s where s.k='sms' and (s.v->>'on')::bool) on conflict (key) do nothing;
end $function$;

CREATE OR REPLACE FUNCTION fam.tally(ev text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare r jsonb; w text; m int; begin
 select coalesce(sum(adults+kids),0) into m from fam.rsvps where event=ev and status='maybe';
 select string_agg(h.name,E'\n' order by h.created_at) into w from fam.households h where not exists(select 1 from fam.rsvps q where q.hh=h.id and q.event=ev);
 r := jsonb_build_array(jsonb_build_object('name','Coming','value',fam.heads(ev),'inline',true));
 if m>0 then r := r||jsonb_build_object('name','Maybe','value',m||case when m=1 then ' person' else ' people' end,'inline',true); end if;
 return r||jsonb_build_object('name',case when w is null then 'Answers' else 'No answer yet' end,'value',coalesce(left(w,1000),'Everyone has answered'),'inline',false);
end $function$;

CREATE OR REPLACE FUNCTION fam.text(h uuid, k text, body text, pth text DEFAULT ''::text, wait interval DEFAULT '00:00:00'::interval)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare via text := (select case when (s.v->>'on')::bool then s.v->>'via' end from fam.settings s where s.k='sms'); b text := left(body,900);
begin
  if via is null then return; end if;
  if via = 'telnyx' then
    -- a registered number may only text families who ticked the box themselves
    if not exists(select 1 from fam.households x where x.id=h and x.sms_ok) then return; end if;
    b := 'Brow Family: '||b||case when exists(select 1 from fam.outbox o where o.hh=h and o.channel='sms' and o.status='sent' and o.key not like 'test:%') then '' else E'\nReply STOP to opt out, HELP for help.' end;
  end if;
  insert into fam.outbox(key,channel,hh,body,label,path,send_after) select k||':sms','sms',x.id,b,'link',pth,now()+wait from fam.households x where x.id=h and x.phone is not null and (k like 'test:%' or not coalesce((select s.v ? x.id::text from fam.settings s where s.k='host_hh'),false)) on conflict (key) do nothing;
end $function$;

CREATE OR REPLACE FUNCTION fam.title(ev text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select coalesce(v->>'title',initcap(ev)) from fam.settings where k=ev $function$;

CREATE OR REPLACE FUNCTION fam.verb(h uuid, one text, more text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select case when fam.many(name) then more else one end from fam.households where id=h $function$;

CREATE OR REPLACE FUNCTION fam.watch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare o jsonb := case when tg_op<>'INSERT' then to_jsonb(old) end; w jsonb := case when tg_op<>'DELETE' then to_jsonb(new) end; x jsonb := coalesce(w,o); e text := x->>'event'; id text := x->>'id'; n text := fam.who((x->>'hh')::uuid); a text; b text; l text; tot numeric; goal numeric;
begin
  if tg_table_name='rsvps' then
    a := concat_ws('/',o->>'status',o->>'adults',o->>'kids',o->>'need_bed'); b := concat_ws('/',w->>'status',w->>'adults',w->>'kids',w->>'need_bed');
    l := n||case when w is null then ' took back their answer.' when w->>'status'='no' then ' can''t come. Their chair is leaned up.' else case w->>'status' when 'yes' then fam.verb((x->>'hh')::uuid,' is coming',' are coming') else fam.verb((x->>'hh')::uuid,' is a maybe',' are a maybe') end||case when new.adults+new.kids>0 then ', '||(new.adults+new.kids)||case when new.adults+new.kids=1 then ' person' else ' people' end else '' end||case when new.need_bed then '. They need a place to stay' else '' end||'.' end;
    perform fam.note('rsvp:'||e||':'||(x->>'hh'),e,nullif(a,''),nullif(b,''),l);
  elsif tg_table_name='dishes' then
    l := case when w is null then x->>'name'||' came off the food list.' when n is not null then n||fam.verb((x->>'hh')::uuid,' is bringing ',' are bringing ')||(w->>'name')||'.' when o is null then 'Food needed: '||(w->>'name')||'.' when o->>'hh' is not null then 'Open again: '||(w->>'name')||'.' else (o->>'name')||' is now '||(w->>'name')||'.' end;
    perform fam.note('dish:'||id,e,o->>'name'||'/'||coalesce(o->>'hh',''),w->>'name'||'/'||coalesce(w->>'hh',''),l);
  elsif tg_table_name in ('pledges','fund_items') then
    if tg_table_name='pledges' then
      l := n||case when w is null then ' took back a pledge.' when (w->>'received')::bool and not coalesce((o->>'received')::bool,false) then ' paid their share. Thank you!' when o is null then ' chipped in. Thank you!' else ' changed what they are chipping in.' end; a := o->>'amount'||'/'||(o->>'received'); b := w->>'amount'||'/'||(w->>'received');
    else l := case when w is null then x->>'name'||' is off the cost list.' else 'Cost to cover: '||(w->>'name')||', $'||trim(to_char(new.cost,'FM999990.##'),'.')||'.' end; a := o->>'name'||'/'||(o->>'cost'); b := w->>'name'||'/'||(w->>'cost'); end if;
    perform fam.note(tg_table_name||':'||id,e,a,b,l);
  elsif tg_table_name='rooms' then
    l := case when w is null then n||' took down a room.' when w->>'guest' is not null then fam.who((w->>'guest')::uuid)||fam.verb((w->>'guest')::uuid,' is staying with ',' are staying with ')||n||'.' when o->>'guest' is not null then 'A room with '||n||' is open again.' else n||fam.verb((x->>'hh')::uuid,' has',' have')||' a room to share. Sleeps '||(w->>'sleeps')||coalesce(', '||nullif(w->>'area',''),'')||'.' end;
    perform fam.note('room:'||id,e,case when o is not null then 'r'||coalesce(o->>'guest','') end,case when w is not null then 'r'||coalesce(w->>'guest','') end,l);
  elsif tg_table_name='gifts' then
    if tg_op='UPDATE' then
      if (o->>'gives_to' is null) <> (w->>'gives_to' is null) then perform fam.note('draw:'||e,e,case when o->>'gives_to' is null then '0' else '1' end,case when w->>'gives_to' is null then '0' else '1' end,case when w->>'gives_to' is null then 'The gift draw was undone. Names go back in the hat.' else 'Names are drawn for the gift exchange. Go see who you have.' end); end if;
    else perform fam.note('gift:'||id,e,o->>'name',w->>'name',case when w is null then x->>'name'||' is out of the gift exchange.' else (w->>'name')||' is in the hat for the gift exchange.' end); end if;
  elsif tg_table_name='kids' then perform fam.note('kid:'||id,null,o->>'name'||'/'||coalesce(o->>'candy',''),w->>'name'||'/'||coalesce(w->>'candy',''),case when w is null then x->>'name'||' came off the birthday list.' when o is null then (w->>'name')||' is on the birthday card list.'||coalesce(' Favorite candy: '||(w->>'candy')||'.','') else (w->>'name')||coalesce('''s favorite candy: '||(w->>'candy')||'.',' has no favorite candy listed now.') end);
  elsif tg_table_name='cards' then select k.name into a from fam.kids k where k.id=(x->>'kid')::uuid; perform fam.note('card:'||(x->>'kid')||':'||(x->>'hh')||':'||(x->>'year'),null,case when o is not null then '1' end,case when w is not null then '1' end,case when w is null then null else n||' sent '||a||' a birthday card.' end);
  elsif tg_table_name='households' then perform fam.note('chair:'||id,null,o->>'name',w->>'name',case when w is null then 'The chair for '||(o->>'name')||' was taken away.' when o is null then 'New chair at the table: **'||(w->>'name')||'**.' else (o->>'name')||' is now **'||(w->>'name')||'**.' end);
  elsif tg_table_name='settings' then
    if new.k in ('christmas2026','thanksgiving','christmas') then e := new.k;
      if (new.v->>'date')::date < current_date then return null; end if;
      perform fam.note('host:'||e,e,coalesce(old.v->>'host',''),coalesce(new.v->>'host',''),'Hosted at: '||coalesce(nullif(new.v->>'host',''),'to be decided')||'.');
      perform fam.note('notes:'||e,e,coalesce(old.v->>'notes',''),coalesce(new.v->>'notes',''),case when coalesce(new.v->>'notes','')='' then 'Parking notes were cleared.' else 'Parking and arrival: '||left(new.v->>'notes',400) end);
      perform fam.note('plan:'||e,e,coalesce(old.v->>'plan',''),coalesce(new.v->>'plan',''),case when coalesce(new.v->>'plan','')='' then 'The schedule was cleared.' else 'New schedule:'||E'\n> '||replace(left(new.v->>'plan',700),E'\n',E'\n> ') end);
      perform fam.note('food:'||e,e,coalesce(old.v->>'food','pick'),coalesce(new.v->>'food','pick'),case when new.v->>'food'='auto' then 'Food now gets assigned when you RSVP.' else 'Pick your own dish from the food list.' end);
      perform fam.note('fill:'||e,e,coalesce(old.v->>'fill','3'),coalesce(new.v->>'fill','3'),case when new.v->>'fill'='0' then 'Unclaimed food will stay open.' else 'Unclaimed food gets handed out '||to_char((new.v->>'date')::date-(new.v->>'fill')::int,'FMDay, FMMonth FMDD')||'.' end);
    elsif new.k='gift' then perform fam.note('budget',null,coalesce(old.v->>'budget',''),coalesce(new.v->>'budget',''),case when nullif(new.v->>'budget','') is null then 'The gift spending target was removed.' else 'Gift spending target: about $'||(new.v->>'budget')||'.' end); end if;
  end if;
  return null;
exception when others then return null; -- a post must never stop somebody's answer from saving
end $function$;

CREATE OR REPLACE FUNCTION fam.who(h uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select '**'||name||'**' from fam.households where id=h $function$;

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
  if ev is not null and ev not in ('christmas2026','thanksgiving','christmas') then raise exception 'Unknown event.'; end if;
  if action in ('rsvp','vote','claim','add_dish','pledge','join_gift','add_kid','card','add_room','room') and (h is null or not exists(select 1 from fam.households where id = h)) then
    raise exception 'Tell us which household you are first.'; end if;

  if action = 'state' then null;
  elsif action = 'household' then
    if (select count(*) from fam.households) > 150 then raise exception 'The household list is full.'; end if;
    if p ? 'email' and trim(p->>'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email does not look right.'; end if;
    if h is not null then
      update fam.households set name = trim(p->>'name'), mailing = case when p ? 'mailing' then nullif(left(trim(p->>'mailing'),200),'') else mailing end, email = case when p ? 'email' then left(lower(trim(p->>'email')),120) else email end, sms_ok = case when p ? 'sms_ok' then (p->>'sms_ok')::bool else sms_ok end, email_ok = case when p ? 'email_ok' then (p->>'email_ok')::bool else email_ok end, phone = case when p ? 'phone' then nullif(left(trim(p->>'phone'),30),'') else phone end where id = h;
    else
      select id into h from fam.households where lower(name) = lower(trim(p->>'name'));
      if h is not null then raise exception 'That household is already on the list. Tap its name above.'; end if;
      if not p ? 'email' and not org then raise exception 'Add an email so we can reach you.'; end if;
      insert into fam.households(name,sms_ok,email,phone) values (trim(p->>'name'),coalesce((p->>'sms_ok')::bool,false),left(lower(trim(p->>'email')),120),nullif(left(trim(p->>'phone'),30),'')) returning id into h;
    end if;
    res := jsonb_build_object('hh', h);
  elsif action = 'rsvp' then
    insert into fam.rsvps(hh,event,status,adults,kids,need_bed,beds,diet,note)
    values (h,ev,p->>'status',coalesce((p->>'adults')::int,0),coalesce((p->>'kids')::int,0),coalesce((p->>'need_bed')::bool,false),coalesce((p->>'beds')::int,0),left(p->>'diet',200),left(p->>'note',300))
    on conflict (hh,event) do update set status=excluded.status, adults=excluded.adults, kids=excluded.kids, need_bed=excluded.need_bed, beds=excluded.beds, diet=excluded.diet, note=excluded.note;
    perform fam.release(h,ev); perform fam.assign(h,ev); perform fam.confirm(h);
  elsif action = 'rsvp_all' then
    if h is null or not exists(select 1 from fam.households where id = h) then raise exception 'Tell us which household you are first.'; end if;
    for g in select y->>'event' as e, y->>'status' as st from jsonb_array_elements(p->'list') y limit 5 loop
      insert into fam.rsvps(hh,event,status,adults,kids,need_bed,diet) values (h,g.e,g.st,coalesce((p->>'adults')::int,0),coalesce((p->>'kids')::int,0),coalesce((p->>'need_bed')::bool,false),left(p->>'diet',200))
      on conflict (hh,event) do update set status=excluded.status, adults=excluded.adults, kids=excluded.kids, need_bed=excluded.need_bed, diet=excluded.diet;
      perform fam.release(h,g.e); perform fam.assign(h,g.e);
    end loop;
    perform fam.confirm(h);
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
    if exists(select 1 from fam.outbox where hh = h and key like 'rsvp:%' and status = 'queued') then perform fam.confirm(h); end if;
  elsif action = 'swap' then
    select d.id, d.event, d.pos into g from fam.dishes d where d.id = (p->>'id')::uuid and d.hh = h and not d.extra;
    if g.id is null then raise exception 'That dish is not yours anymore.'; end if;
    -- walk forward through the open dishes, then start over
    ids := array(select d.id from fam.dishes d where d.event = g.event and d.hh is null order by (d.pos < g.pos), d.pos limit 1);
    if ids[1] is null then raise exception 'Nothing else is open right now.'; end if;
    update fam.dishes set hh = null where id = g.id; update fam.dishes set hh = h where id = ids[1] and hh is null;
    if exists(select 1 from fam.outbox where hh = h and key like 'rsvp:%' and status = 'queued') then perform fam.confirm(h); end if;
  elsif action = 'add_dish' then
    if (select count(*) from fam.dishes) > 400 then raise exception 'The menu is full.'; end if;
    insert into fam.dishes(event,course,name,hh,extra) values (ev,left(p->>'course',30),trim(p->>'name'),h,true);
  elsif action = 'pledge' then
    if (select count(*) from fam.pledges where hh = h) > 20 then raise exception 'That is a lot of pledges. Ask the organizer to tidy them up.'; end if;
    insert into fam.pledges(event,hh,amount) values (ev,h,(p->>'amount')::numeric);
  elsif action = 'unpledge' then
    delete from fam.pledges where id = (p->>'id')::uuid and hh = h and not received;
  elsif action = 'join_gift' then
    if ev is null then raise exception 'Unknown event.'; end if;
    if exists(select 1 from fam.gifts where event = ev and gives_to is not null) then raise exception 'Names are already drawn. Ask the organizer to redraw.'; end if;
    if coalesce(p->>'pin','') !~ '^\d{4}$' then raise exception 'Your PIN needs to be 4 numbers.'; end if;
    if exists(select 1 from fam.gifts where event = ev and lower(name) = lower(trim(p->>'name'))) then raise exception 'That name is already in the hat.'; end if;
    insert into fam.gifts(event,hh,name,wish,pin) values (ev,h,trim(p->>'name'),left(p->>'wish',300),extensions.crypt(p->>'pin',extensions.gen_salt('bf',6)));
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
    insert into fam.kids(hh,name,month,day,candy) values (h,trim(p->>'name'),(p->>'month')::int,(p->>'day')::int,nullif(left(trim(p->>'candy'),120),''));
  elsif action = 'kid_candy' then
    update fam.kids set candy = nullif(left(trim(p->>'candy'),120),'') where id = (p->>'id')::uuid and (org or hh = h);
    if not found then raise exception 'Only their own family or a host can change that.'; end if;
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
      select m.*, o.name as host, o.email as he, o.phone as hp, u.name as who, u.email as ge, u.phone as gp into g from fam.rooms m join fam.households o on o.id=m.hh join fam.households u on u.id=m.guest where m.id = (p->>'id')::uuid;
      perform fam.mail(g.guest,'room:'||g.id||':g:'||g.guest||':'||current_date,'You are staying with '||g.host,g.host||' has you covered: '||g.area||coalesce('. '||g.nights,'')||E'.\n\nReach them at '||concat_ws(' or ',g.hp,g.he)||'.','See the room','rooms');
      perform fam.mail(g.hh,'room:'||g.id||':h:'||g.guest||':'||current_date,g.who||' is staying with you',g.who||' just took your room for '||fam.pretty(g.event)||E'.\n\nReach them at '||concat_ws(' or ',g.gp,g.ge)||'.','See the room','rooms');
    elsif p->>'do' = 'free' then update fam.rooms set guest = null where id = (p->>'id')::uuid and (guest = h or hh = h);
    elsif p->>'do' = 'drop' then delete from fam.rooms where id = (p->>'id')::uuid and hh = h; end if;

  elsif not org then raise exception 'Only the organizer can do that.';
  elsif action = 'set' then
    if p->>'k' in ('christmas2026','thanksgiving','christmas') then perform fam.changed(p->>'k',(select q.v from fam.settings q where q.k = p->>'k'),p->'v'); end if;
    insert into fam.settings values (p->>'k', p->'v') on conflict (k) do update set v = excluded.v;
  elsif action = 'mark' then
    if p->>'status' = 'none' then delete from fam.rsvps where hh = h and event = ev;
    else
      if p ? 'adults' and p->>'status' <> 'no' and coalesce((p->>'adults')::int,0) + coalesce((p->>'kids')::int,0) < 1 then raise exception 'Add at least one person.'; end if;
      -- a family marked for the first time starts from what they said for another event
      select q.adults, q.kids, q.diet into g from (select 1) one left join lateral (select z.* from fam.rsvps z where z.hh = h and z.event <> ev and z.adults + z.kids > 0 limit 1) q on true;
      insert into fam.rsvps(hh,event,status,adults,kids,diet) values (h,ev,p->>'status',case p->>'status' when 'no' then 0 else coalesce((p->>'adults')::int,g.adults,1) end,case p->>'status' when 'no' then 0 else coalesce((p->>'kids')::int,g.kids,0) end,left(coalesce(p->>'diet',g.diet),200))
      on conflict (hh,event) do update set status = excluded.status,
        adults = case when p ? 'adults' then excluded.adults when excluded.status <> 'no' and fam.rsvps.adults + fam.rsvps.kids = 0 then excluded.adults else fam.rsvps.adults end,
        kids = case when p ? 'kids' then excluded.kids when excluded.status <> 'no' and fam.rsvps.adults + fam.rsvps.kids = 0 then excluded.kids else fam.rsvps.kids end,
        diet = case when p ? 'diet' then excluded.diet else fam.rsvps.diet end;
    end if;
    perform fam.release(h,ev); perform fam.assign(h,ev);
  elsif action = 'texts' then
    if (p->>'on')::bool then
      insert into fam.secrets values ('phone',encode(extensions.gen_random_bytes(18),'hex')) on conflict (k) do nothing;
      if coalesce(p->>'via','phone') not in ('phone','telnyx') then raise exception 'Unknown choice.'; end if;
      if (select q.v->>'via' from fam.settings q where q.k = 'sms') is distinct from coalesce(p->>'via','phone') then delete from fam.outbox where channel = 'sms' and status = 'queued'; end if; -- nothing old goes out when the sender changes
      insert into fam.settings values ('sms',jsonb_build_object('on',true,'via',coalesce(p->>'via','phone'))) on conflict (k) do update set v = excluded.v;
    else delete from fam.secrets where k = 'phone'; delete from fam.settings where k = 'sms'; delete from fam.outbox where channel = 'sms' and status = 'queued'; end if;
  elsif action = 'text_test' then
    if not exists(select 1 from fam.households x where x.id = h and x.phone is not null) then raise exception 'Add your own cell number first, under Families and chairs.'; end if;
    perform fam.text(h,'test:'||extract(epoch from now())::bigint,'Your phone is now the family text machine.');
  elsif action = 'set_discord' then
    if coalesce(p->>'url','') = '' then delete from fam.secrets where k = 'discord';
    elsif trim(p->>'url') !~ '^https://(discord|discordapp)\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$' then raise exception 'That is not a Discord webhook link. It starts with https://discord.com/api/webhooks/';
    else insert into fam.secrets values ('discord',trim(p->>'url')) on conflict (k) do update set v = excluded.v;
      perform fam.discord('hello:'||extract(epoch from now())::bigint,'The Brow family table is set. Answers, changes and reminders will show up here. Find your chair:',''); end if;
  elsif action = 'nag_mode' then
    if p->>'mode' not in ('gentle','relentless') then raise exception 'Unknown choice.'; end if;
    update fam.settings set v = v || jsonb_build_object('nag',p->>'mode') where k = ev;
  elsif action = 'invite_all' then
    select count(*) into n from fam.outbox where key like 'invite:'||ev||':%';
    for g in select x.id, x.name from fam.households x where (x.email is not null or x.phone is not null) and not exists(select 1 from fam.rsvps q where q.hh = x.id and q.event = ev) loop
      perform fam.mail(g.id,'invite:'||ev||':'||g.id,g.name||', your chair is waiting',fam.pretty(ev)||coalesce('. Doors open at '||to_char((select nullif(q.v->>'start','')::time from fam.settings q where q.k = ev),'FMHH12:MI AM'),'')||coalesce(E'.\n'||(select nullif(q.v->>'host','') from fam.settings q where q.k = ev),'')||E'.\n\nEvery family has a chair at the table with its name on it. Tap the button, pick yours and tell us who is coming. It takes a minute.','Claim our chair','rsvp');
    end loop;
    res := jsonb_build_object('queued',(select count(*) from fam.outbox where key like 'invite:'||ev||':%') - n);
  elsif action = 'food_mode' then
    if p->>'mode' not in ('pick','auto') then raise exception 'Unknown choice.'; end if;
    update fam.settings set v = v || jsonb_build_object('food',p->>'mode') where k = ev;
    for g in select q.hh from fam.rsvps q join fam.households o on o.id = q.hh where q.event = ev and q.status = 'yes' order by o.created_at loop perform fam.assign(g.hh,ev); end loop;
  elsif action = 'share_rest' then
    if not exists(select 1 from fam.rsvps q where q.event = ev and q.status = 'yes') then raise exception 'Nobody is coming yet, so there is no one to hand food to.'; end if;
    perform fam.share_rest(ev);
  elsif action = 'food_fill' then
    if p->>'days' not in ('0','2','3','5','7') then raise exception 'Unknown choice.'; end if;
    update fam.settings set v = v || jsonb_build_object('fill',(p->>'days')::int) where k = ev;
  elsif action = 'edit_dish' then
    update fam.dishes set name = trim(p->>'name'), course = left(trim(p->>'course'),30), hh = h, extra = false where id = (p->>'id')::uuid;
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
      if p->>'what' in ('gifts','households') and exists(select 1 from fam.gifts q where q.gives_to is not null and (p->>'id')::uuid in (q.id,q.gives_to,q.hh)) then raise exception 'Undo the name draw first, then remove them.'; end if;
      execute format('delete from fam.%I where id = $1', p->>'what') using (p->>'id')::uuid;
    end if;
  elsif action = 'broadcast' then
    if length(trim(coalesce(p->>'body',''))) < 5 then raise exception 'Write a message first.'; end if;
    n := 0;
    for g in select x.id from fam.households x left join fam.rsvps q on q.hh = x.id and q.event = ev where case p->>'who' when 'yes' then q.status = 'yes' when 'waiting' then q.status is null else true end loop
      if (p->>'email')::bool then perform fam.mail(g.id,'cast:'||(p->>'nonce')||':'||g.id,left(trim(p->>'subject'),120),left(p->>'body',3000),'Open the family page',''); end if;
      if (p->>'sms')::bool then perform fam.sms(g.id,'cast:'||(p->>'nonce')||':'||g.id,'Brow Family: '||left(p->>'body',400)); end if;
    end loop;
    if coalesce((p->>'discord')::bool,false) then perform fam.discord('cast:'||(p->>'nonce'),left(p->>'body',1500),'',true); end if;
    res := jsonb_build_object('queued',(select count(*) from fam.outbox where key like 'cast:'||(p->>'nonce')||':%' or key = 'dc:cast:'||(p->>'nonce')));
  elsif action = 'undraw' then update fam.gifts set gives_to = null where event = ev;
  elsif action = 'draw' then
    if exists(select 1 from fam.gifts where event = ev and gives_to is not null) then raise exception 'Names are already drawn. Undo the draw first.'; end if;
    select array_agg(id order by id) into ids from fam.gifts where event = ev; n := coalesce(array_length(ids,1),0);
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
    perform fam.mail(q.hh,'drawn:'||q.hh||':'||extract(epoch from now())::bigint,'Names are drawn','The hat is empty. Tap your name and enter your PIN to see who you are buying for.','See who I have','gifts') from (select distinct hh from fam.gifts where event = ev) q;
  else raise exception 'Unknown action.';
  end if;

  return coalesce(res,'{}') || jsonb_build_object(
    'organizer', org,
    'settings', (select coalesce(jsonb_object_agg(k,v),'{}') from fam.settings),
    'households', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'mailing',mailing,'reachable',email is not null) order by created_at),'[]') from fam.households),
    'rooms', (select coalesce(jsonb_agg(to_jsonb(x) order by created_at),'[]') from fam.rooms x),
    -- emails and phones go to the organizer, the household itself, and the two sides of a claimed room
    'contacts', (select coalesce(jsonb_object_agg(c.id,jsonb_build_object('email',c.email,'phone',c.phone,'sms_ok',c.sms_ok,'email_ok',c.email_ok)),'{}') from fam.households c where org or c.id = h or exists(select 1 from fam.rooms m where (m.hh = h and m.guest = c.id) or (m.guest = h and m.hh = c.id))),
    'rsvps', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from fam.rsvps x),
    'votes', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from fam.votes x),
    'dishes', (select coalesce(jsonb_agg(to_jsonb(x) order by pos),'[]') from fam.dishes x),
    'fund_items', (select coalesce(jsonb_agg(to_jsonb(x) order by pos),'[]') from fam.fund_items x),
    'pledges', (select coalesce(jsonb_agg(to_jsonb(x) order by created_at),'[]') from fam.pledges x),
    'gifts', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'event',event,'hh',hh,'name',name,'locked',fails>=8) order by name),'[]') from fam.gifts),
    'texts', case when org then (select jsonb_build_object('key',s.v,'waiting',(select count(distinct o.hh) from fam.outbox o where o.channel = 'sms' and o.status = 'queued'),'sent',(select count(*) from fam.outbox o where o.channel = 'sms' and o.status = 'sent'),'problem',(select o.error from fam.outbox o where o.channel = 'sms' and o.error is not null and o.status <> 'sent' order by o.taken_at desc nulls last limit 1),'last',(select max(o.taken_at) from fam.outbox o where o.channel = 'sms' and o.status = 'sent')) from fam.secrets s where s.k = 'phone') end,
    'discord', case when org then exists(select 1 from fam.secrets where k = 'discord') end,
    'log', case when org then (select jsonb_build_object('sent',count(*) filter (where status='sent'),'waiting',count(*) filter (where status in ('queued','sending')),'failed',count(*) filter (where status='failed'),'error',max(error) filter (where status='failed')) from fam.outbox) end,
    'drawn', (select coalesce(jsonb_agg(distinct event),'[]') from fam.gifts where gives_to is not null),
    'kids', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from fam.kids x),
    'cards', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from fam.cards x));
exception
  when check_violation or invalid_text_representation or numeric_value_out_of_range then raise exception 'Something in that form is missing or out of range. Check it and try again.';
  when unique_violation then raise exception 'That name is already taken.';
  when datetime_field_overflow then raise exception 'That date does not exist. Check the month and day.';
end $function$;

CREATE OR REPLACE FUNCTION public.family_outbox_done(id uuid, ok boolean, err text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ update fam.outbox o set status=case when family_outbox_done.ok then 'sent' when o.tries<3 then 'queued' else 'failed' end, send_after=case when family_outbox_done.ok then o.send_after else now()+interval '10 minutes' end, error=left(err,300) where o.id=family_outbox_done.id $function$;

CREATE OR REPLACE FUNCTION public.family_outbox_take(n integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb; e int; t int; d int;
begin
  begin perform fam.flush(); exception when others then null; end; -- a bad post must not hold up emails
  select 250-count(*) filter (where channel='email'), 100-count(*) filter (where channel='sms'), 60-count(*) filter (where channel='discord') into e,t,d from fam.outbox where taken_at > now()-interval '24 hours';
  with pick as (select id from (select o.id,o.channel,row_number() over (partition by o.channel order by o.created_at) rn from fam.outbox o where o.send_after<=now() and not (o.channel='sms' and (fam.by_phone() or (o.key not like 'test:%' and extract(hour from now() at time zone 'America/Indiana/Indianapolis') not between 8 and 20))) and o.tries<3 and (o.status='queued' or (o.status='sending' and o.taken_at<now()-interval '10 minutes'))) q where rn <= least(n, case channel when 'email' then e when 'sms' then t else d end)),
  up as (update fam.outbox o set status='sending',tries=tries+1,taken_at=now() from pick where o.id=pick.id returning o.*)
  select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'channel',u.channel,'to',case u.channel when 'email' then h.email when 'sms' then h.phone else (select s.v from fam.secrets s where s.k='discord') end,'name',h.name,'subject',u.subject,'body',u.body,'embeds',u.embeds,'label',u.label,'url',case when u.label is not null then fam.link(u.path) end)),'[]') into r from up u left join fam.households h on h.id=u.hh; return r;
end $function$;

CREATE OR REPLACE FUNCTION public.family_pay_done(ref text, hh uuid, event text, amount numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into fam.pledges(event,hh,amount,received,method,stripe_ref) values (family_pay_done.event,family_pay_done.hh,family_pay_done.amount,true,'card',ref) on conflict do nothing;
  if found then perform fam.mail(family_pay_done.hh,'paid:'||ref,'Thank you for chipping in','We got your $'||to_char(family_pay_done.amount,'FM9,990.00')||' for '||fam.title(family_pay_done.event)||'. It takes a real load off whoever hosts.','See the pie','fund'); end if;
end $function$;

CREATE OR REPLACE FUNCTION public.family_pay_refund(ref text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ delete from fam.pledges where stripe_ref=ref $function$;

CREATE OR REPLACE FUNCTION public.family_pay_start(code text, hh uuid, event text, amount numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s jsonb := public.family_api(code,'state',jsonb_build_object('hh',hh)); h record;
begin
  if s ? 'error' then return jsonb_build_object('error',s->>'error'); end if;
  select * into h from fam.households x where x.id=family_pay_start.hh; if h.id is null then return jsonb_build_object('error','Tell us which household you are first.'); end if;
  if event not in ('christmas2026','thanksgiving','christmas') or amount<1 or amount>5000 then return jsonb_build_object('error','Pick an amount between $1 and $5,000.'); end if;
  return jsonb_build_object('household',h.name,'email',h.email);
end $function$;

CREATE OR REPLACE FUNCTION public.family_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare today date := (now() at time zone 'America/Indiana/Indianapolis')::date; ev text; s jsonb; d date; n int; h record; c record; before int; bd date; y int;
begin
  select count(*) into before from fam.outbox;
  foreach ev in array array['christmas2026','thanksgiving','christmas'] loop
    select v into s from fam.settings where k=ev; d := (s->>'date')::date; n := d-today; perform fam.fill(ev); perform fam.nag(ev,n);
    if n=0 then perform fam.discord('today:'||ev,'**'||fam.title(ev)||' is today!**'||coalesce(E'\nDoors open at '||to_char((nullif(s->>'start',''))::time,'FMHH12:MI AM')||'.','')||coalesce(E'\n'||nullif(s->>'address',''),'')||E'\n'||fam.heads(ev)||' coming.','day',true); end if;
    for h in select x.*, r.status, r.adults, r.kids, r.need_bed from fam.households x left join fam.rsvps r on r.hh=x.id and r.event=ev loop
      if h.status is null and n in (60,30,14,7) and not (n < 22 and coalesce(s->>'nag','gentle') = 'relentless') then
        perform fam.mail(h.id,'nudge:'||ev||':'||n||':'||h.id,'Are you coming to '||fam.title(ev)||'?',fam.pretty(ev)||E' is getting close and your chair is still empty.\n\nIt takes about a minute to answer.','Save our seats','rsvp');
        if n=14 then perform fam.sms(h.id,'nudge:'||ev||':'||n||':'||h.id,'Brow Family: are you coming to '||fam.pretty(ev)||'? Save your seats: '||fam.link('rsvp')); end if;
      end if;
      if h.status='yes' and n in (21,10,7) and coalesce(s->>'nag','gentle') <> 'relentless' and not coalesce((select t.v->ev ? 'menu' from fam.settings t where t.k='tabs'),false) and not exists(select 1 from fam.dishes q where q.hh=h.id and q.event=ev) and exists(select 1 from fam.dishes q where q.hh is null and q.event=ev) then
        perform fam.mail(h.id,'dish:'||ev||':'||n||':'||h.id,'What are you bringing to '||fam.title(ev)||'?',(select 'Still open: '||string_agg(q.name,', ' order by q.pos) from fam.dishes q where q.hh is null and q.event=ev)||'.','Pick a dish','menu');
      end if;
      if h.status in ('yes','maybe') and n=5 then
        perform fam.mail(h.id,'week:'||ev||':'||h.id,fam.title(ev)||' is this Saturday',concat_ws(E'\n\n',fam.pretty(ev)||coalesce(', doors open at '||to_char((nullif(s->>'start',''))::time,'FMHH12:MI AM'),'')||'.',nullif(concat_ws(E'\n',nullif(s->>'host',''),nullif(s->>'address',''),nullif(s->>'notes','')),''),nullif(s->>'plan',''),(select 'You are bringing: '||string_agg(q.name,', ' order by q.pos) from fam.dishes q where q.hh=h.id and q.event=ev),(select string_agg(case when m.guest=h.id then 'You are staying with '||o.name else g.name||case when fam.many(g.name) then ' are' else ' is' end||' staying with you' end,E'\n') from fam.rooms m join fam.households o on o.id=m.hh join fam.households g on g.id=m.guest where m.event=ev and h.id in (m.hh,m.guest))),'Get directions','day');
      end if;
      if h.status='yes' and n=1 then perform fam.sms(h.id,'eve:'||ev||':'||h.id,'Brow Family: '||fam.title(ev)||' is tomorrow'||coalesce(' at '||to_char((nullif(s->>'start',''))::time,'FMHH12:MI AM'),'')||coalesce(', '||nullif(s->>'address',''),'')||'. '||fam.link('day')); end if;
      if ((ev='thanksgiving' and n=12) or (ev='christmas2026' and n=10)) and not coalesce((select t.v->ev ? 'gifts' from fam.settings t where t.k='tabs'),false) and not exists(select 1 from fam.gifts q where q.event=case ev when 'thanksgiving' then 'christmas' else ev end and (q.hh=h.id or q.gives_to is not null)) then
        perform fam.mail(h.id,'hat:'||ev||':'||h.id,'Get your name in the hat',case ev when 'thanksgiving' then 'Names get drawn for the gift exchange at Thanksgiving.' else 'Names get drawn for the gift exchange soon.' end||' Add everyone in your house who wants in.','Join the gift exchange','gifts');
      end if;
    end loop;
  end loop;
  for c in select * from fam.kids loop
    y := extract(year from today)::int; bd := (make_date(y,1,1)+make_interval(months=>c.month-1,days=>c.day-1))::date; if bd<today then y:=y+1; bd := (make_date(y,1,1)+make_interval(months=>c.month-1,days=>c.day-1))::date; end if;
    if bd-today=12 then perform fam.discord('bday:'||c.id||':'||y,c.name||' has a birthday on '||to_char(bd,'FMMonth FMDD')||'. Get a card in the mail by '||to_char(bd-7,'FMMonth FMDD')||'.','cards'); for h in select x.* from fam.households x where x.id<>c.hh and not exists(select 1 from fam.cards q where q.kid=c.id and q.hh=x.id and q.year=y) loop
      perform fam.mail(h.id,'bday:'||c.id||':'||y||':'||h.id,c.name||' has a birthday coming up',c.name||' turns another year older on '||to_char(bd,'FMMonth FMDD')||'. Get a card in the mail by '||to_char(bd-7,'FMMonth FMDD')||'.'||coalesce(E'\n\n'||(select o.name||E'\n'||o.mailing from fam.households o where o.id=c.hh and o.mailing is not null),''),'Add our link to the chain','cards'); end loop; end if;
  end loop;
  return (select count(*) from fam.outbox)-before;
end $function$;

CREATE OR REPLACE FUNCTION public.family_request_code(name text, email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare addr text := coalesce(split_part(nullif(current_setting('request.headers',true),'')::jsonb->>'x-forwarded-for',',',1),'?'); h uuid; x uuid; em text := lower(trim(coalesce(family_request_code.email,''))); nm text := left(regexp_replace(trim(coalesce(family_request_code.name,'')),'[[:cntrl:]]|https?:|www\.|/','','gi'),60);
begin
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(em)>120 or length(nm)<2 then return jsonb_build_object('error','Add your name and a working email.'); end if;
  delete from fam.asks a where a.at < now()-interval '1 day';
  if (select count(*) from fam.asks a where a.ip=addr) >= 4 or (select count(*) from fam.asks a where a.email=em) >= 2 or (select count(*) from fam.asks) >= 30 then return jsonb_build_object('error','You already asked today. The hosts have your note.'); end if;
  insert into fam.asks(ip,email) values (addr,em);
  select q.id into h from fam.households q where lower(q.email)=em limit 1;
  if h is not null then
    perform fam.mail(h,'code:'||h||':'||extract(epoch from clock_timestamp())::bigint,'Your family code','Your family code is '||(select s.v#>>'{}' from fam.settings s where s.k='family_code')||'. The button opens the site without typing it.','Open the family page','');
  else
    for x in select (jsonb_array_elements_text(s.v))::uuid from fam.settings s where s.k='host_hh' loop
      perform fam.mail(x,'ask:'||md5(em)||':'||current_date||':'||x,nm||' is asking for the family code',nm||' ('||em||') wants in and is not on the list yet. If you know them, send them the code: '||(select s.v#>>'{}' from fam.settings s where s.k='family_code'),'Open the family page','');
    end loop;
  end if;
  return '{"ok":true}';
end $function$;

CREATE OR REPLACE FUNCTION public.family_texts(key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb; hr int := extract(hour from now() at time zone 'America/Indiana/Indianapolis');
begin
  if not exists(select 1 from fam.secrets s where s.k='phone' and s.v=family_texts.key) then return jsonb_build_object('error','bad key'); end if;
  update fam.outbox set status='failed', error='Too old to text' where channel='sms' and status='queued' and send_after < now()-interval '40 hours';
  -- a phone that was off for a day sends one reminder, not a pile
  delete from fam.outbox o where o.channel='sms' and o.status='queued' and o.key like 'nag:%' and exists(select 1 from fam.outbox n where n.channel='sms' and n.status='queued' and n.hh=o.hh and n.key like 'nag:%' and n.created_at>o.created_at);
  with due as (select o.id from fam.outbox o where o.channel='sms' and o.status='queued' and o.send_after<=now() and (hr between 8 and 20 or o.key like 'test:%') order by o.created_at limit 60 for update skip locked),
  up as (update fam.outbox o set status='sent', tries=tries+1, taken_at=now() from due where o.id=due.id returning o.*)
  select coalesce(jsonb_agg(jsonb_build_object('to',t.num,'say',t.say) order by t.at),'[]') into r from (
    select min(u.created_at) at, d.num, string_agg(u.body,E'\n\n' order by u.created_at)||E'\n'||fam.link((array_agg(u.path order by u.created_at))[1]) say
    from up u join fam.households h on h.id=u.hh cross join lateral (select regexp_replace(h.phone,'\D','','g') n) z cross join lateral (select case when length(z.n)=10 then '+1'||z.n else '+'||z.n end num) d where length(z.n)>=10 group by u.hh, d.num) t;
  return jsonb_build_object('texts',r);
end $function$;

drop trigger if exists watch on fam.rsvps;
create trigger watch after insert or update or delete on fam.rsvps for each row execute function fam.watch();
drop trigger if exists watch on fam.dishes;
create trigger watch after insert or update or delete on fam.dishes for each row execute function fam.watch();
drop trigger if exists watch on fam.pledges;
create trigger watch after insert or update or delete on fam.pledges for each row execute function fam.watch();
drop trigger if exists watch on fam.fund_items;
create trigger watch after insert or update or delete on fam.fund_items for each row execute function fam.watch();
drop trigger if exists watch on fam.rooms;
create trigger watch after insert or update or delete on fam.rooms for each row execute function fam.watch();
drop trigger if exists watch on fam.gifts;
create trigger watch after insert or update or delete on fam.gifts for each row execute function fam.watch();
drop trigger if exists watch on fam.kids;
create trigger watch after insert or update or delete on fam.kids for each row execute function fam.watch();
drop trigger if exists watch on fam.cards;
create trigger watch after insert or update or delete on fam.cards for each row execute function fam.watch();
drop trigger if exists watch on fam.households;
create trigger watch after insert or update or delete on fam.households for each row execute function fam.watch();
drop trigger if exists watch on fam.settings;
create trigger watch after update on fam.settings for each row execute function fam.watch();

-- only family_api is reachable from the site, the rest belongs to the server
revoke all on all functions in schema fam from public;
revoke all on function public.family_api(text,text,jsonb), public.family_reminders(), public.family_outbox_take(int), public.family_outbox_done(uuid,bool,text), public.family_pay_start(text,uuid,text,numeric), public.family_pay_done(text,uuid,text,numeric), public.family_pay_refund(text) from public, anon, authenticated;
grant execute on function public.family_api(text,text,jsonb) to anon, authenticated;
grant execute on function public.family_reminders(), public.family_outbox_take(int), public.family_outbox_done(uuid,bool,text), public.family_pay_start(text,uuid,text,numeric), public.family_pay_done(text,uuid,text,numeric), public.family_pay_refund(text) to service_role;
revoke all on function public.family_request_code(text,text) from public;
grant execute on function public.family_request_code(text,text) to anon, authenticated;
revoke all on function public.family_texts(text) from public, anon, authenticated;
grant execute on function public.family_texts(text) to service_role;
