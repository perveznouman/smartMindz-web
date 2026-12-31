-- Republic Fest 2k27: run once in the Supabase SQL editor (staging, then production).
-- Deploy the matching code first: the banner is served by the site itself.

update events set status = 'past', title = 'Independence Fiesta 2k26'
  where id = 'evt-independce-fest-2026';

insert into events (id, slug, title, description, event_date, location, status, cover_url) values
  ('evt-republic-fest-2027','republic-fest-2027','Republic Fest 2k27',
   'SmartMindz in collaboration with Anjuman E Khuddamul Islam. Online and offline competitions for Pre KG to college, plus an open category, with prizes and certificates for all participants.',
   '2027-01-24','Vaniyambadi, Tamil Nadu','upcoming','/banners/republic-fest-2027.jpg')
on conflict (id) do update set
  slug = excluded.slug, title = excluded.title, description = excluded.description,
  event_date = excluded.event_date, location = excluded.location,
  status = excluded.status, cover_url = excluded.cover_url;

insert into site_content (key, value) values
  ('countdownTitle', '"Republic Fest 2k27 registration closes in"'),
  ('countdownTarget', '"2027-01-17T23:59:00+05:30"'),
  ('registrationClosesAt', '"2027-01-17T23:59:00+05:30"'),
  ('videoUploadClosesAt', '"2027-01-19T23:59:00+05:30"'),
  ('paymentAmount', '100'),
  ('secondaryPhone', '"+91-9629051761"')
on conflict (key) do update set value = excluded.value;
