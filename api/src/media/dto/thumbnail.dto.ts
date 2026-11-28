import { Type } from 'class-transformer';
import { IsIn } from 'class-validator';
export class ThumbnailQuery {
  @Type(() => Number) @IsIn([320, 640, 960]) width = 640;
}
