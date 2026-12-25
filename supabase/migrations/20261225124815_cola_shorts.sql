-- Cola de Shorts (25/12/2026): reels que ya salieron en Instagram antes de conectar YouTube, uno por día. Una fila de
-- contenido_redes 'pendiente' con esta fecha la sube instagram-programados ese día (redes-contenidos.ts).
alter table public.contenido_redes add column if not exists programado_para date;
