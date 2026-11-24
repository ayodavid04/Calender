-- One-off, 24 Nov 2026 night: sections inside two spaces, as David asked.
--   Travinyx: Leads, Outreach, Content, Websites
--   Trading:  Gold, with Claude's calls, My calls, Live and changes inside it
-- Only touches a space that has no sections yet, so it never undoes sections he has since edited in the app.
-- Changes only data.lists and data.metaUpdatedAt, in place, so a device syncing at the same moment loses nothing.
-- Lists merge by metaUpdatedAt (newest wins), so every device takes these. Realtime tells open apps straight away.
--   npx --yes supabase db query --remote=ekrazyzgdhpjiyjecxgk -f scripts/set-space-sections.sql --yes

update public.app_state
set
  data = jsonb_set(
    jsonb_set(
      data,
      '{lists}',
      (
        select jsonb_agg(
          case
            when l ? 'sections' then l
            when l->>'name' = 'Travinyx' then l || '{"sections": [
              {"id": "ffc2bac9-9939-4315-a72a-36055de1cb4f", "name": "Leads"},
              {"id": "d8d50a18-6a8f-4a31-9691-641834be3789", "name": "Outreach"},
              {"id": "ceadadba-7f7c-447c-bd2e-0caebb125ad9", "name": "Content"},
              {"id": "78166a83-081a-46e6-82a0-5b6106f013b3", "name": "Websites"}
            ]}'::jsonb
            when l->>'name' = 'Trading' then l || '{"sections": [
              {"id": "60dee219-0fd1-423f-8e8f-fe9cd2fb3f04", "name": "Gold"},
              {"id": "f3e6e235-5502-4c3b-a3e7-46ed1d0f144b", "name": "Claude''s calls", "parentId": "60dee219-0fd1-423f-8e8f-fe9cd2fb3f04"},
              {"id": "fd72f331-1c18-4ec9-af6e-973bdcaa2d79", "name": "My calls", "parentId": "60dee219-0fd1-423f-8e8f-fe9cd2fb3f04"},
              {"id": "0cc1645a-506c-435c-aff4-279fc05b0361", "name": "Live and changes", "parentId": "60dee219-0fd1-423f-8e8f-fe9cd2fb3f04"}
            ]}'::jsonb
            else l
          end
          order by ord
        )
        from jsonb_array_elements(data->'lists') with ordinality as t(l, ord)
      )
    ),
    '{metaUpdatedAt}',
    to_jsonb(to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
  ),
  updated_at = now()
returning
  (select jsonb_agg(jsonb_build_object('name', l->>'name', 'sections', jsonb_array_length(coalesce(l->'sections', '[]'::jsonb)))) from jsonb_array_elements(data->'lists') l) as lists,
  data->>'metaUpdatedAt' as meta_updated_at;
