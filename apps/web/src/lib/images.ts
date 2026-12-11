import { QUOTE_ITEM_IMAGE_MAX_BYTES, QUOTE_ITEM_IMAGE_MAX_PX } from '@teczone/shared';

// Formatos que acepta el selector; WebP se convierte a JPG porque el PDF solo admite PNG y JPG.
export const ITEM_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp';
const ORIGINAL_MAX_BYTES = 15_000_000;

function load(file: File) {
  return new Promise<HTMLImageElement>((ok, fail) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      ok(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      fail(new Error('No se pudo leer la imagen'));
    };
    img.src = url;
  });
}

const bytesOf = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

// Reduce la foto del producto (las de celular pesan varios MB) a un máximo de 1200 px por lado
// y la entrega como data URL PNG o JPG lista para subir. Lanza un error con mensaje para el usuario.
export async function prepareItemImage(file: File): Promise<string> {
  if (!ITEM_IMAGE_ACCEPT.split(',').includes(file.type)) throw new Error('La imagen debe ser PNG, JPG o WebP');
  if (file.size > ORIGINAL_MAX_BYTES) throw new Error('La imagen debe pesar menos de 15 MB');
  const img = await load(file);
  const scale = Math.min(1, QUOTE_ITEM_IMAGE_MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo procesar la imagen');
  // PNG conserva la transparencia (logos, renders); si pesa mucho se pasa a JPG con fondo blanco.
  if (file.type === 'image/png') {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL('image/png');
    if (bytesOf(png) <= QUOTE_ITEM_IMAGE_MAX_BYTES) return png;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.85, 0.7, 0.5]) {
    const jpg = canvas.toDataURL('image/jpeg', quality);
    if (bytesOf(jpg) <= QUOTE_ITEM_IMAGE_MAX_BYTES) return jpg;
  }
  throw new Error('La imagen es demasiado pesada; usa una de menor resolución');
}
