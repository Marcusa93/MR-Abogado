-- Upload-Post pasó al plan Basic (22/12/2026): ya no hay tope mensual de Shorts. Se cambia solo ese valor sobre la
-- definición vigente, para no pisar otros cambios de la función.
do $$
declare d text := pg_get_functiondef('public.contenidos_estado'::regproc);
begin
  if position('''youtube_tope'', 10,' in d) > 0 then
    execute replace(d, '''youtube_tope'', 10,', '''youtube_tope'', null,');
  end if;
end $$;
