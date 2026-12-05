-- Optional seller-provided contact email. Existing rows stay NULL.
-- Inherits car_listings policies: visitors can read only active listings.
alter table public.car_listings add column contact_email text;
alter table public.car_listings add constraint car_listings_contact_email_format
check (contact_email is null or (
  char_length(contact_email) <= 254
  and char_length(split_part(contact_email, '@', 1)) <= 64
  and contact_email collate "C" ~ '^[A-Za-z0-9_+-]+([.][A-Za-z0-9_+-]+)*@[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?([.][A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$'
));
