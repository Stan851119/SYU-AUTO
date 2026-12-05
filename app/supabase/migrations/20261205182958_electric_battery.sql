-- Optional seller-provided battery data. Existing listings remain unchanged.
alter table public.car_listings
  add column battery_capacity_kwh numeric(5,1),
  add column battery_health_pct numeric(4,1),
  add column battery_health_measured_on date,
  add column battery_health_method text,
  add column battery_warranty_until date,
  add constraint car_listings_battery_only_for_electric check (
    fuel = 'Електрически' or (battery_capacity_kwh is null and battery_health_pct is null
      and battery_health_measured_on is null and battery_health_method is null and battery_warranty_until is null)
  ),
  add constraint car_listings_battery_capacity_valid check (battery_capacity_kwh is null or battery_capacity_kwh between 1 and 300),
  add constraint car_listings_battery_health_with_measurement check (
    (battery_health_pct is null and battery_health_measured_on is null and battery_health_method is null)
    or (battery_health_pct is not null and battery_health_pct between 1 and 100
      and battery_health_measured_on is not null and battery_health_measured_on between date '1950-01-01' and (now() at time zone 'UTC')::date
      and battery_health_method is not null and battery_health_method in ('diagnostic','service_report','vehicle_display','independent_test'))
  ),
  add constraint car_listings_battery_warranty_date_valid check (
    battery_warranty_until is null or battery_warranty_until between date '1950-01-01' and date '2100-12-31'
  );
