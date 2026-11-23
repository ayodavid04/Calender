-- A small slice of the planner for the server jobs, so they don't pull the whole app_state document.
-- The reminder sender runs every minute and the desk widget polls every minute. Reading the full
-- 500 KB document each time used ~1.3 GB a day and got the free Supabase org blocked (Nov 2026).
-- This hands them only settings, lists and the tasks near today, with just the fields they read.
-- Safe to run more than once. Also included at the end of schema.sql.

create or replace function public.planner_slim(
  p_widget_key text default null,
  p_days_back int default 1,
  p_days_ahead int default 1,
  -- How far ahead to include open countdown tasks; null = all of them.
  p_countdown_ahead int default null
)
returns table (user_id uuid, data jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select a.user_id, a.data,
      (now() at time zone coalesce(nullif(a.data -> 'settings' ->> 'timeZone', ''), 'Europe/London'))::date as today
    from public.app_state a
    where p_widget_key is null or a.data -> 'settings' ->> 'widgetKey' = p_widget_key
  )
  select b.user_id, jsonb_build_object(
    'settings', coalesce(b.data -> 'settings', '{}'::jsonb),
    'lists', coalesce(b.data -> 'lists', '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(
        (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
           from jsonb_each(t) e
           where e.key in ('id', 'title', 'day', 'time', 'duration', 'status', 'kind', 'routineId', 'priority',
                           'nag', 'ackAt', 'reminders', 'countdown', 'listId'))
        || case when jsonb_typeof(t -> 'checklist') = 'array' and jsonb_array_length(t -> 'checklist') > 0
             then jsonb_build_object('checklist',
               (select jsonb_agg(jsonb_build_object('done', c -> 'done')) from jsonb_array_elements(t -> 'checklist') c))
             else '{}'::jsonb end)
      from jsonb_array_elements(b.data -> 'tasks') t
      where (t ->> 'day' between to_char(b.today - p_days_back, 'YYYY-MM-DD') and to_char(b.today + p_days_ahead, 'YYYY-MM-DD'))
         or (coalesce((t ->> 'countdown')::boolean, false)
             and t ->> 'status' = 'todo'
             and t ->> 'day' >= to_char(b.today - p_days_back, 'YYYY-MM-DD')
             and (p_countdown_ahead is null or t ->> 'day' <= to_char(b.today + p_countdown_ahead, 'YYYY-MM-DD')))
    ), '[]'::jsonb)
  )
  from base b;
$$;

revoke execute on function public.planner_slim(text, int, int, int) from public, anon, authenticated;
grant execute on function public.planner_slim(text, int, int, int) to service_role;
