-- Additive. Which kind of phone a notification subscription is on, from the
-- browser that subscribed. Apple's and Google's push addresses are also used by
-- Macs and computers, so the address alone can't say. Rows made before this are
-- guessed in the team announcements migration that follows.
alter table public.push_subscriptions add column if not exists platform text not null default 'other';
alter table public.push_subscriptions drop constraint if exists push_subscriptions_platform_check;
alter table public.push_subscriptions add constraint push_subscriptions_platform_check check (platform in ('iphone', 'android', 'other'));
