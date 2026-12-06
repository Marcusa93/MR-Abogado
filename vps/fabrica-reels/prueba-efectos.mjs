// Prueba a mano de los efectos en la VPS, sin el servicio: FABRICA_SIN_HTTP=1 node prueba-efectos.mjs <video> <salida-dir>
// Arma un clip con palabras y etiquetas de ejemplo y deja el mp4 en la carpeta (no sube nada).
import { mkdirSync } from 'node:fs';
import { hacerClip, probar } from './server.mjs';

const [fuente, dir] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const info = await probar(fuente);
const clip = {
  id: 'prueba', inicio: 0, fin: Math.min(info.duracion, 20), titulo: 'Prueba de efectos', recorte_x: 0.5,
  subtitulos: [{ inicio: 0, fin: 20, texto: 'esto es una prueba de los subtítulos de siempre para ver cómo conviven con los efectos nuevos' }],
  efectos: {
    palabras: [
      { inicio: 0.3, fin: 3.2, arriba: 'te despidieron sin', palabra: 'causa', estilo: 'liquido', atras: true },
      { inicio: 9, fin: 11.2, arriba: 'mandá el', palabra: 'telegrama', estilo: 'cielo' },
      { inicio: 15, fin: 17, arriba: 'tenés', palabra: 'derechos', estilo: 'mostaza' },
    ],
    etiquetas: [
      { inicio: 5, fin: 7.5, texto: '30 días', icono: 'plazo' },
      { inicio: 12, fin: 14.3, texto: 'Ley de Contrato', icono: 'ley' },
    ],
  },
};
// subir() se reemplaza: deja el archivo en la carpeta.
globalThis.fetch = async (url, op) => {
  if (op?.method === 'PUT') return new Response('ok', { status: 200 });
  throw new Error('sin red en la prueba');
};
const t0 = Date.now();
const r = await hacerClip(fuente, info, { ...clip, subir_video_a: 'https://x/put' }, dir, null);
console.log('listo', r, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
