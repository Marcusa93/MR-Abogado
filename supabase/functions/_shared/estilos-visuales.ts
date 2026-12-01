// Estilos de dibujo para los videos ilustrados (reels-fabrica action 'video'): qué se le pide al modelo de imágenes
// (Cloudflare FLUX o Recraft) y cómo se anima (Veo). Inspirados en lo que se ve en reels y TikTok a fines de 2026
// (collage de recortes, acuarela, plastilina, 3D animado, cómic, retro, pizarra, isométrico), descriptos sin nombrar
// estudios, series ni artistas. Todos sin texto, logos ni personas reales, con la paleta del estudio cuando entra.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/estilos-visuales.test.ts.

export interface EstiloVisual {
  nombre: string
  /** Para la app: una línea. */
  descripcion: string
  /** Lo que se agrega al pedido de la imagen. */
  imagen: string
  /** Cómo se mueve al animarlo. */
  animacion: string
}

const SIN_TEXTO = 'no text, no letters, no numbers, no logos, no watermarks, no real people or celebrities, vertical composition'

export const ESTILOS_VISUALES = {
  plano: {
    nombre: 'Ilustración plana',
    descripcion: 'Dibujo plano y prolijo con los colores del estudio.',
    imagen: `flat 2D vector illustration, clean simple shapes, soft gradients, storybook editorial style, cinematic lighting, color palette of deep navy blue (#0a1929), soft teal (#66accc) and warm amber accents, simple characters with minimal faces, ${SIN_TEXTO}`,
    animacion: 'gentle natural motion, subtle character movement, soft camera push-in, small ambient details',
  },
  recortes: {
    nombre: 'Collage de recortes',
    descripcion: 'Papel recortado en capas, texturas y medios tonos, como los explicativos de noticias.',
    imagen: `handmade paper craft collage, every element cut out of colored paper and cardboard, layered paper pieces with visible cut edges and soft drop shadows, mixed with halftone black-and-white photo cutouts, textured kraft paper background, editorial collage explainer look, ${SIN_TEXTO}`,
    animacion: 'stop-motion paper cutout movement, layers sliding and wobbling slightly, paper pieces popping in',
  },
  acuarela: {
    nombre: 'Acuarela animada',
    descripcion: 'Pintado a mano, luz cálida y fondos detallados, estilo película animada.',
    imagen: `hand-painted watercolor and gouache illustration, anime-inspired film background art, soft warm sunlight, lush detailed environment, gentle expressive characters, nostalgic cozy mood, ${SIN_TEXTO}`,
    animacion: 'soft painterly motion, wind in leaves and curtains, drifting light and dust, slow gentle character movement',
  },
  plastilina: {
    nombre: 'Plastilina',
    descripcion: 'Muñequitos de plastilina con texturas de dedo, tipo stop-motion.',
    imagen: `claymation stop-motion scene, handmade plasticine characters and props with visible fingerprints and soft clay texture, miniature set, soft studio lighting, shallow depth of field, cheerful colors with navy and teal accents, ${SIN_TEXTO}`,
    animacion: 'stop-motion clay animation at low frame rate, small handmade movements, slight jitter',
  },
  tresd: {
    nombre: '3D animado',
    descripcion: 'Personajes 3D redondeados y luz suave, como una película de animación.',
    imagen: `stylized 3D animated film still, cute rounded cartoon characters, soft global illumination, subsurface scattering, warm cinematic lighting, polished family-movie look, ${SIN_TEXTO}`,
    animacion: 'smooth 3D character animation, expressive gestures, slow cinematic camera move',
  },
  comic: {
    nombre: 'Cómic',
    descripcion: 'Novela gráfica: tinta negra, medios tonos y pocos colores.',
    imagen: `graphic novel comic art, bold black ink lines, halftone dot shading, limited palette of navy, teal and warm yellow, dramatic composition, ${SIN_TEXTO}, no speech bubbles`,
    animacion: 'motion comic style, subtle parallax between layers, dramatic slow push-in, small ink movements',
  },
  retro: {
    nombre: 'Retro 90',
    descripcion: 'Dibujo animado de los 90 con grano de VHS.',
    imagen: `1990s cel-shaded animation still, retro anime-inspired cartoon look, VHS film grain and slight chromatic aberration, warm sunset colors, nostalgic mood, ${SIN_TEXTO}`,
    animacion: 'retro cel animation feel, limited frame movement, film grain flicker, slight VHS wobble',
  },
  pizarra: {
    nombre: 'Pizarra',
    descripcion: 'Dibujos a mano con marcador sobre fondo blanco, como un explicativo de pizarra.',
    imagen: `whiteboard animation drawing, black marker line art only on a pure white background, sketchy simple doodle characters and objects, no shading, no fill colors except tiny teal and navy accents, minimal explainer style, ${SIN_TEXTO}`,
    animacion: 'hand-drawn line boil, elements subtly wiggling as if sketched, small pop-in movements',
  },
  isometrico: {
    nombre: 'Isométrico',
    descripcion: 'Maqueta 3D en miniatura vista en diagonal, prolija y luminosa.',
    imagen: `isometric 3D diorama, miniature low-poly scene on a floating base, clean soft lighting, pastel colors with navy and teal accents, tiny stylized people, tilt-shift look, ${SIN_TEXTO}`,
    animacion: 'tiny characters moving around the diorama, slow orbiting camera, soft ambient motion',
  },
} as const satisfies Record<string, EstiloVisual>

export type IdEstiloVisual = keyof typeof ESTILOS_VISUALES
export const ESTILO_VISUAL_DEFECTO: IdEstiloVisual = 'plano'
export const IDS_ESTILOS = Object.keys(ESTILOS_VISUALES) as IdEstiloVisual[]

export function esEstiloVisual(v: unknown): v is IdEstiloVisual {
  return typeof v === 'string' && v in ESTILOS_VISUALES
}

/**
 * El estilo pedido; 'variar' elige uno distinto del último usado (para que el perfil no se vea siempre igual).
 * `ultimos`: los estilos de los últimos videos, el más reciente primero.
 */
export function elegirEstilo(pedido: unknown, ultimos: string[] = []): IdEstiloVisual {
  if (esEstiloVisual(pedido)) return pedido
  if (pedido !== 'variar') return ESTILO_VISUAL_DEFECTO
  const recientes = new Set(ultimos.slice(0, Math.min(4, IDS_ESTILOS.length - 1)))
  return IDS_ESTILOS.find((id) => !recientes.has(id)) ?? ESTILO_VISUAL_DEFECTO
}
