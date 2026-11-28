import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { Public, RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { MONEY } from './dto/services.dto.js';
import { VariantsService } from './variants.service.js';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
class CreateVariant {
  @Transform(trim) @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/) code!: string;
  @Transform(trim) @IsString() @Length(1, 160) name!: string;
  @IsString() @Matches(MONEY) price!: string;
  @IsInt() @Min(1) @Max(2147483647) durationMinutes!: number;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() active?: boolean;
}
class PatchVariant {
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @Transform(trim) @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/) code?: string;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @Transform(trim) @IsString() @Length(1, 160) name?: string;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsString() @Matches(MONEY) price?: string;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsInt() @Min(1) @Max(2147483647) durationMinutes?: number;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @IsBoolean() active?: boolean;
}
class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
@Controller('services/:serviceId/variants')
class VariantsController {
  constructor(private readonly variants: VariantsService) {}
  @Get() @Public()
  list(@Param('serviceId', ParseUUIDPipe) serviceId: string, @Query() query: PageQuery) { return this.variants.list(serviceId, query.page, query.limit); }
  @Get('manage') @RequirePermission('catalog.manage', { kind: 'SERVICE', param: 'serviceId' })
  privateList(@Param('serviceId', ParseUUIDPipe) serviceId: string, @Query() query: PageQuery) { return this.variants.list(serviceId, query.page, query.limit, true); }
  @Post() @RequirePermission('catalog.manage', { kind: 'SERVICE', param: 'serviceId' })
  create(@Req() req: { actor: Actor }, @Param('serviceId', ParseUUIDPipe) serviceId: string, @Body() body: CreateVariant) { return this.variants.write(req.actor, serviceId, body); }
  @Patch(':id') @RequirePermission('catalog.manage', { kind: 'SERVICE', param: 'serviceId' })
  update(@Req() req: { actor: Actor }, @Param('serviceId', ParseUUIDPipe) serviceId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: PatchVariant) { return this.variants.write(req.actor, serviceId, body, id); }
  @Delete(':id') @RequirePermission('catalog.manage', { kind: 'SERVICE', param: 'serviceId' })
  remove(@Req() req: { actor: Actor }, @Param('serviceId', ParseUUIDPipe) serviceId: string, @Param('id', ParseUUIDPipe) id: string) { return this.variants.write(req.actor, serviceId, {}, id, true); }
}
@Module({ controllers: [VariantsController], providers: [VariantsService] })
export class VariantsModule {}
