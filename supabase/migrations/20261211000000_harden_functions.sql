-- Trigger functions only need to run as triggers, never through the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.check_event_publishable() from public, anon, authenticated;
revoke execute on function public.prevent_event_delete_with_money() from public, anon, authenticated;
revoke execute on function public.generate_event_slug() from public, anon, authenticated;

-- Pin the search path so the slug function cannot be steered to other schemas.
alter function public.generate_event_slug() set search_path = public;
