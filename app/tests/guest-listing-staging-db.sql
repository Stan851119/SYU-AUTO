-- ONLY run on isolated staging/local Supabase, never production.
-- Rollback-only synthetic fixture; no prices are published or treated as market data.
-- Run the entire script in one database session; any assertion failure invalidates the test.
begin;
select set_config('mmc_qa.seller',gen_random_uuid()::text,true);
select set_config('mmc_qa.id',gen_random_uuid()::text,true);
insert into auth.users(id,email) values(current_setting('mmc_qa.seller')::uuid,'qa-'||current_setting('mmc_qa.seller')||'@example.invalid');
set local role service_role;
insert into public.car_listings(id,seller_id,make,model,year,mileage_km,price_eur,fuel,gearbox,body,city,status,photo_paths)
values(current_setting('mmc_qa.id')::uuid,current_setting('mmc_qa.seller')::uuid,'QA TEST ONLY','Fixture',2020,100,10000,'Бензин','Ръчна','Седан','Бургас','pending',array[current_setting('mmc_qa.seller')||'/'||current_setting('mmc_qa.id')||'/'||gen_random_uuid()||'.jpg']);
select set_config('mmc_qa.old',(select updated_at::text from public.car_listings where id=current_setting('mmc_qa.id')::uuid),true);
reset role; set local role anon;
do $$ begin if exists(select from public.car_listings where id=current_setting('mmc_qa.id')::uuid) then raise exception 'Pending exposed'; end if; end $$;
reset role; set local role authenticated;
select set_config('request.jwt.claims','{"user_metadata":{"role":"admin"},"app_metadata":{}}',true);
do $$ declare n int;begin update public.car_listings set status='active' where id=current_setting('mmc_qa.id')::uuid; get diagnostics n=row_count; if n<>0 then raise exception 'Untrusted moderator'; end if;end $$;
select set_config('request.jwt.claims','{"app_metadata":{"role":"admin"}}',true);
do $$ declare n int;begin update public.car_listings set status='active' where id=current_setting('mmc_qa.id')::uuid and status='pending' and updated_at=current_setting('mmc_qa.old')::timestamptz; get diagnostics n=row_count; if n<>1 then raise exception 'Approval failed'; end if;end $$;
reset role; set local role anon;
do $$ begin if not exists(select from public.car_listings where id=current_setting('mmc_qa.id')::uuid and status='active') then raise exception 'Approval not visible';end if;end $$;
reset role; set local role service_role;
update public.car_listings set status='pending',price_eur=11000,details='QA test edit',photo_paths=array[current_setting('mmc_qa.seller')||'/'||current_setting('mmc_qa.id')||'/'||gen_random_uuid()||'.jpg'] where id=current_setting('mmc_qa.id')::uuid and seller_id=current_setting('mmc_qa.seller')::uuid and status='active';
select set_config('mmc_qa.new',(select updated_at::text from public.car_listings where id=current_setting('mmc_qa.id')::uuid),true);
reset role; set local role anon;
do $$ begin if exists(select from public.car_listings where id=current_setting('mmc_qa.id')::uuid) then raise exception 'Edited pending exposed';end if;end $$;
reset role; set local role authenticated;
select set_config('request.jwt.claims','{"app_metadata":{"role":"admin"}}',true);
do $$ declare n int;begin update public.car_listings set status='active' where id=current_setting('mmc_qa.id')::uuid and status='pending' and updated_at=current_setting('mmc_qa.old')::timestamptz; get diagnostics n=row_count; if n<>0 then raise exception 'Stale approval succeeded'; end if;
update public.car_listings set status='active' where id=current_setting('mmc_qa.id')::uuid and status='pending' and updated_at=current_setting('mmc_qa.new')::timestamptz; get diagnostics n=row_count; if n<>1 then raise exception 'Repeat approval failed';end if;end $$;
reset role; set local role service_role;
do $$ declare n int;begin update public.car_listings set status='archived' where id=current_setting('mmc_qa.id')::uuid and seller_id=current_setting('mmc_qa.seller')::uuid and status in ('pending','active'); get diagnostics n=row_count;if n<>1 then raise exception 'Archive failed';end if;
update public.car_listings set status='archived' where id=current_setting('mmc_qa.id')::uuid and seller_id=current_setting('mmc_qa.seller')::uuid and status in ('pending','active');get diagnostics n=row_count;if n<>0 then raise exception 'Idempotence failed';end if;end $$;
reset role; set local role anon;
do $$ begin if exists(select from public.car_listings where id=current_setting('mmc_qa.id')::uuid) then raise exception 'Archived exposed';end if;end $$;
reset role;
rollback;
select 'PASS: rollback-only staging SQL lifecycle and RLS' as result;
