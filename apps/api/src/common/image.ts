import { BadRequestException } from '@nestjs/common';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Decodifica una imagen PNG o JPG en data URL y valida tamaño y firma del archivo, para no
// guardar algo que no es imagen aunque diga serlo.
export function decodeImageDataUrl(dataUrl: string, maxBytes: number, label: string, maxLabel: string) {
  const [, mime, base64] = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(dataUrl) ?? [];
  if (!mime || !base64) throw new BadRequestException(`${label} debe ser PNG o JPG`);
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length) throw new BadRequestException(`${label} está vacío`);
  if (buffer.length > maxBytes) throw new BadRequestException(`${label} debe pesar menos de ${maxLabel}`);
  const png = buffer.subarray(0, 8).equals(PNG_MAGIC);
  const jpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!(mime === 'image/png' ? png : jpg)) throw new BadRequestException(`${label} no es una imagen PNG o JPG válida`);
  return { buffer, mime };
}
