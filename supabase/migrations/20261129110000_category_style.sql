-- People can give a category they make an icon and a colour. Both are optional:
-- categories without them keep the look Alfred picks from the name.
alter table public.custom_categories
  add column icon text check (icon is null or icon ~ '^[a-z-]{1,24}$'),
  add column tone text check (tone is null or tone ~ '^[a-z]{1,16}$');
