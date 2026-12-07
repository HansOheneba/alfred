-- Check-ins are the reminders: once a day (the evening one) or three times a day (morning,
-- afternoon and evening), and how hard they push is no longer a choice. Anyone with all three
-- check-ins on keeps them; everyone else who has finished setting up gets the evening one alone.
-- Someone still in onboarding keeps none until they finish, which saves their choice.
update public.reminder_preferences r
   set morning_enabled = false, commute_enabled = false, evening_enabled = true, updated_at = now()
  from public.profiles p
 where p.id = r.owner_id and p.onboarded_at is not null
   and not (r.morning_enabled and r.commute_enabled and r.evening_enabled);

alter table public.reminder_preferences drop column if exists reminder_strength;
