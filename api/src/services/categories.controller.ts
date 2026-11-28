import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { Public, RequirePermission } from '../common/permissions.js';
import { Actor } from '../common/tenant-scope.js';
import { CategoriesService } from './categories.service.js';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
class CreateCategory {
  @IsOptional() @IsUUID() coverMediaId?: string | null;
  @Transform(trim) @IsString() @Length(1, 120) name!: string;
  @Transform(trim) @IsString() @Length(1, 120) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) slug!: string;
}
class PatchCategory {
  @IsOptional() @IsUUID() coverMediaId?: string | null;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @Transform(trim) @IsString() @Length(1, 120) name?: string;
  @ValidateIf((_o: unknown, v: unknown) => v !== undefined) @Transform(trim) @IsString() @Length(1, 120) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) slug?: string;
}
class CategoryQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 120) search?: string;
  @IsOptional() @IsUUID() businessId?: string;
}
@Controller('services/categories')
class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}
  @Get() @Public()
  publicList(@Query() query: CategoryQuery) { return this.categories.list(query); }
  @Post('business/:businessId') @RequirePermission('catalog.manage', { kind: 'BUSINESS', param: 'businessId' })
  create(@Req() req: { actor: Actor }, @Param('businessId', ParseUUIDPipe) businessId: string, @Body() body: CreateCategory) { return this.categories.write(req.actor, businessId, body); }
  @Get('business/:businessId/manage') @RequirePermission('catalog.manage', { kind: 'BUSINESS', param: 'businessId' })
  list(@Param('businessId', ParseUUIDPipe) businessId: string, @Query() query: CategoryQuery) { return this.categories.list(query, businessId); }
  @Get('business/:businessId/:id') @RequirePermission('catalog.manage', { kind: 'BUSINESS', param: 'businessId' })
  get(@Param('businessId', ParseUUIDPipe) businessId: string, @Param('id', ParseUUIDPipe) id: string) { return this.categories.get(businessId, id); }
  @Patch('business/:businessId/:id') @RequirePermission('catalog.manage', { kind: 'BUSINESS', param: 'businessId' })
  update(@Req() req: { actor: Actor }, @Param('businessId', ParseUUIDPipe) businessId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: PatchCategory) { return this.categories.write(req.actor, businessId, body, id); }
  @Delete('business/:businessId/:id') @RequirePermission('catalog.manage', { kind: 'BUSINESS', param: 'businessId' })
  remove(@Req() req: { actor: Actor }, @Param('businessId', ParseUUIDPipe) businessId: string, @Param('id', ParseUUIDPipe) id: string) { return this.categories.write(req.actor, businessId, {}, id, true); }
}
@Module({ controllers: [CategoriesController], providers: [CategoriesService] })
export class CategoriesModule {}
