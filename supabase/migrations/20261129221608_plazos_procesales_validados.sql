-- Plazos procesales validados por Marco (29/11/2026), tomados del texto oficial:
--   CPCyC Tucumán, Ley 9.531 (texto modificado por Ley 9.989) y CPL Tucumán, Ley 6.204 (texto consolidado),
--   ambos del Poder Judicial de Tucumán. Detalle y citas: docs/plazos-procesales-borrador.md.
-- Las filas anteriores (Ley 6176 y "Ley 7816") quedan inactivas o se actualizan (unique tipo_acto+fuero), no se borran.
-- Cómputo (CPCyC art. 199): desde el primer día hábil siguiente al depósito en el casillero.

UPDATE public.plazos_procesales SET activo = false, updated_at = now() WHERE activo;

INSERT INTO public.plazos_procesales (fuero, tipo_acto, dias, es_habiles, base_legal, notas, activo) VALUES
  ('civil', 'traslado_demanda',        15, true, 'art. 422 CPCyC (Ley 9.531)', 'Contestar la demanda. Las defensas previas se oponen en el mismo plazo (art. 426).', true),
  ('civil', 'contestacion_sumario',    10, true, 'art. 469 CPCyC (texto Ley 9.989)', 'Proceso sumario: contestar hasta 10 días hábiles ANTES de la Primera Audiencia. Se cuenta hacia atrás desde la audiencia, no desde la notificación.', true),
  ('civil', 'traslado_excepcion',      10, true, 'art. 429 CPCyC (Ley 9.531)', 'Contestar las defensas previas.', true),
  ('civil', 'reconvencion',            15, true, 'art. 437 CPCyC (Ley 9.531)', 'Contestar la reconvención.', true),
  ('civil', 'ofrecimiento_prueba',     10, true, 'art. 445 inc. 2 CPCyC (Ley 9.531)', 'Plazo común.', true),
  ('civil', 'autenticidad_documentos', 10, true, 'art. 445 inc. 1 CPCyC (Ley 9.531)', 'Expedirse sobre la autenticidad de los documentos atribuidos.', true),
  ('civil', 'recurso_reposicion',       5, true, 'art. 761 CPCyC (Ley 9.531)', 'Revocatoria: interponer y fundar por escrito dentro del quinto día.', true),
  ('civil', 'apelacion',               10, true, 'art. 770 CPCyC (Ley 9.531)', 'Fuera de audiencia: interponer por escrito debidamente fundado.', true),
  ('civil', 'aclaratoria',              5, true, 'art. 767 CPCyC (Ley 9.531)', NULL, true),
  ('civil', 'queja',                    5, true, 'art. 774 CPCyC (Ley 9.531)', 'Apelación denegada, efecto cuestionado o declarada desierta.', true),
  ('civil', 'reclamo_concesion',        2, true, 'art. 778 CPCyC (Ley 9.531)', 'Reclamo por el modo de concesión del recurso, desde la primera providencia en la instancia.', true),
  ('civil', 'casacion',                10, true, 'art. 811 CPCyC (Ley 9.531)', NULL, true),
  ('civil', 'intimacion_pago',          5, true, 'art. 590 CPCyC (Ley 9.531)', 'Oposición a la sentencia monitoria (ejecutivo), desde la citación.', true),
  ('civil', 'cautelar',                 5, true, 'art. 283 CPCyC (Ley 9.531)', 'Traslado al peticionante de la revocatoria contra la cautelar.', true),
  ('civil', 'incidente',                5, true, 'art. 230 CPCyC (Ley 9.531)', 'Contestar un incidente planteado fuera de audiencia.', true),
  ('civil', 'informe',                 10, true, 'art. 411 CPCyC (Ley 9.531)', 'Contestar un pedido de informes.', true),
  ('civil', 'vista_traslado',           5, true, 'art. 189 CPCyC (Ley 9.531)', 'Traslado o vista sin plazo fijado por la ley.', true),
  ('laboral', 'traslado_demanda',      15, true, 'art. 58 CPL (Ley 6.204)', 'Contestar la demanda; las excepciones se oponen con la contestación (art. 60).', true),
  ('laboral', 'traslado_demanda_fuera',20, true, 'art. 59 CPL (Ley 6.204)', 'Traslado fuera de la provincia o por edictos.', true),
  ('laboral', 'citacion_aseguradora',  10, true, 'art. 62 CPL (Ley 6.204)', 'Pedir la citación del asegurador (suspende el plazo para contestar).', true),
  ('laboral', 'incidente',              3, true, 'art. 33 CPL (Ley 6.204)', 'Contestar un incidente.', true),
  ('laboral', 'traslado_excepcion',     3, true, 'arts. 66 y 33 CPL (Ley 6.204)', 'Excepciones previas: trámite de incidente.', true),
  ('laboral', 'ofrecimiento_prueba',    5, true, 'art. 68 CPL (Ley 6.204)', 'Plazo común.', true),
  ('laboral', 'aclaratoria',            3, true, 'art. 123 CPL (Ley 6.204)', NULL, true),
  ('laboral', 'recurso_reposicion',     5, true, 'art. 126 CPL y art. 761 CPCyC', 'Revocatoria: el CPL remite al CPCyC.', true),
  ('laboral', 'apelacion',              3, true, 'art. 129 CPL (Ley 6.204)', 'Interponer. Luego, expresar agravios en 5 días desde que se notifica la concesión (art. 130).', true),
  ('laboral', 'expresar_agravios',      5, true, 'art. 130 CPL (Ley 6.204)', 'Desde la notificación de la concesión del recurso.', true),
  ('laboral', 'contestar_agravios',     5, true, 'art. 130 CPL (Ley 6.204)', NULL, true),
  ('laboral', 'casacion',               5, true, 'art. 137 CPL (Ley 6.204)', NULL, true),
  ('laboral', 'agravamiento',           5, true, 'art. 64 CPL (Ley 6.204)', 'Contestar la ampliación por agravamiento de la enfermedad.', true)
ON CONFLICT (tipo_acto, fuero) DO UPDATE SET
  dias = EXCLUDED.dias, es_habiles = EXCLUDED.es_habiles, base_legal = EXCLUDED.base_legal,
  notas = EXCLUDED.notas, activo = true, updated_at = now();
