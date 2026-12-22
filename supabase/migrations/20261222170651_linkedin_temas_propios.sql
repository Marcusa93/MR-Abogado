-- LinkedIn con temas propios (22/12/2026): tecnología, IA, gobiernos locales, MR System, productividad y lo humano.
alter table public.linkedin_posts drop constraint if exists linkedin_posts_pilar_check;
alter table public.linkedin_posts add constraint linkedin_posts_pilar_check check (pilar = any (array[
  'ia', 'gobiernos', 'sistema', 'productividad', 'humano', 'actualidad', 'consultas', 'derecho', 'semana', 'libre']));
