import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, Matches, Max, Min, ValidateNested } from 'class-validator';
class Interval {
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/) startTime!: string;
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/) endTime!: string;
}
class Day {
  @IsInt() @Min(0) @Max(6) dayOfWeek!: number;
  @IsBoolean() isOff!: boolean;
  @IsArray() @ArrayMaxSize(24) @ValidateNested({ each: true }) @Type(() => Interval) intervals!: Interval[];
}
export class StaffWeek {
  @IsArray() @ArrayMinSize(7) @ArrayMaxSize(7) @ValidateNested({ each: true }) @Type(() => Day) days!: Day[];
}
