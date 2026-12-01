import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import {
  commissionListQuerySchema,
  dayOnly,
  commissionSettingsSchema,
  registerPaymentSchema,
  sellerCommissionSchema,
  type CommissionListQuery,
  type CommissionSettings,
  type RegisterPaymentInput,
  type SellerCommissionInput,
} from '@teczone/shared';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/types';
import { COMMISSION_READ_ROLES, COMMISSION_SETTINGS_ROLES, PAYMENT_REGISTER_ROLES } from '../common/access';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CommissionsService } from './commissions.service';

// Herramienta de cobranza y comisiones sobre cotizaciones facturadas.
@Roles(...COMMISSION_READ_ROLES)
@Controller('commissions')
export class CommissionsController {
  constructor(private readonly commissions: CommissionsService) {}

  @Get()
  list(@Query(new ZodValidationPipe(commissionListQuerySchema)) query: CommissionListQuery, @CurrentUser() user: AuthUser) {
    return this.commissions.list(query, user);
  }

  @Roles(...COMMISSION_SETTINGS_ROLES)
  @Put('settings')
  updateSettings(@Body(new ZodValidationPipe(commissionSettingsSchema)) body: CommissionSettings, @CurrentUser() user: AuthUser) {
    return this.commissions.updateSettings(body, user);
  }

  @Roles(...COMMISSION_SETTINGS_ROLES)
  @Get('sellers')
  sellers() {
    return this.commissions.sellers();
  }

  @Roles(...COMMISSION_SETTINGS_ROLES)
  @Put('sellers/:userId')
  setSellerPct(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodValidationPipe(sellerCommissionSchema)) body: SellerCommissionInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.commissions.setSellerPct(userId, body.commissionPct, user);
  }

  @Roles(...PAYMENT_REGISTER_ROLES)
  @Put(':quoteId/payment')
  registerPayment(
    @Param('quoteId', ParseUUIDPipe) quoteId: string,
    @Body(new ZodValidationPipe(registerPaymentSchema)) body: RegisterPaymentInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.commissions.registerPayment(quoteId, dayOnly(body.paidAt), user);
  }

  @Roles(...PAYMENT_REGISTER_ROLES)
  @Delete(':quoteId/payment')
  @HttpCode(204)
  clearPayment(@Param('quoteId', ParseUUIDPipe) quoteId: string, @CurrentUser() user: AuthUser) {
    return this.commissions.clearPayment(quoteId, user);
  }
}
