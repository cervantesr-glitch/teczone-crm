import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { productivityQuerySchema, salesTargetSchema, type ProductivityQuery, type SalesTargetInput } from '@teczone/shared';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/types';
import { PRODUCTIVITY_READ_ROLES, SALES_TARGET_ROLES } from '../common/access';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ProductivityService } from './productivity.service';

// Tablero de productividad por vendedor (FR-16).
@Roles(...PRODUCTIVITY_READ_ROLES)
@Controller('productivity')
export class ProductivityController {
  constructor(private readonly productivity: ProductivityService) {}

  @Get()
  report(@Query(new ZodValidationPipe(productivityQuerySchema)) query: ProductivityQuery, @CurrentUser() user: AuthUser) {
    return this.productivity.report(query, user);
  }

  @Roles(...SALES_TARGET_ROLES)
  @Put('targets/:userId')
  setTarget(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodValidationPipe(salesTargetSchema)) body: SalesTargetInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.productivity.setTarget(userId, body, user);
  }
}
