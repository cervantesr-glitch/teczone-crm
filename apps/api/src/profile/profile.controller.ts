import { Body, Controller, Delete, Get, HttpCode, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { signatureSchema, type SignatureInput } from '@teczone/shared';
import { CurrentUser } from '../auth/decorators';
import type { AuthUser } from '../auth/types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ProfileService } from './profile.service';

// Cualquier usuario con sesión administra su propia firma.
@Controller('profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.profile.get(user);
  }

  @Get('signature')
  async signature(@CurrentUser() user: AuthUser, @Res() res: Response) {
    const { buffer, mime } = await this.profile.signature(user.id);
    res.set({ 'Content-Type': mime, 'Content-Length': String(buffer.length), 'Cache-Control': 'private, no-cache' });
    res.end(buffer);
  }

  @Put('signature')
  setSignature(@Body(new ZodValidationPipe(signatureSchema)) body: SignatureInput, @CurrentUser() user: AuthUser) {
    return this.profile.setSignature(user, body.dataUrl);
  }

  @Delete('signature')
  @HttpCode(204)
  removeSignature(@CurrentUser() user: AuthUser) {
    return this.profile.removeSignature(user);
  }
}
