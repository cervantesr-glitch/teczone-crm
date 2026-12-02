import { Injectable, NotFoundException } from '@nestjs/common';
import { SIGNATURE_MAX_BYTES } from '@teczone/shared';
import type { AuthUser } from '../auth/types';
import { decodeImageDataUrl } from '../common/image';
import { PrismaService } from '../prisma/prisma.service';

// Perfil del usuario en sesión: su firma para las cotizaciones.
@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async get(user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { id: true, name: true, jobTitle: true, email: true, signatureMime: true, updatedAt: true },
    });
    const { signatureMime, ...rest } = u;
    return { ...rest, roles: user.roles, hasSignature: !!signatureMime };
  }

  async setSignature(user: AuthUser, dataUrl: string) {
    const { buffer, mime } = decodeImageDataUrl(dataUrl, SIGNATURE_MAX_BYTES, 'La firma', '500 KB');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { signature: buffer, signatureMime: mime } }),
      this.prisma.auditLog.create({
        data: { entity: 'user', entityId: user.id, action: 'update', userId: user.id, changes: { signature: mime } },
      }),
    ]);
    return this.get(user);
  }

  async removeSignature(user: AuthUser) {
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { signature: null, signatureMime: null } }),
      this.prisma.auditLog.create({
        data: { entity: 'user', entityId: user.id, action: 'update', userId: user.id, changes: { signature: null } },
      }),
    ]);
  }

  async signature(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { signature: true, signatureMime: true } });
    if (!u?.signature || !u.signatureMime) throw new NotFoundException('No hay firma registrada');
    return { buffer: Buffer.from(u.signature), mime: u.signatureMime };
  }
}
