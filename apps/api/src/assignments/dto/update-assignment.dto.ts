import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { CreateAssignmentDto } from './create-assignment.dto';

class ColumnEdit {
  @IsInt() start!: number;
  @IsInt() end!: number;
  @IsNumber() @Min(0) @Max(100) value!: number;
  @IsArray() @ArrayMaxSize(31) @IsNumber({}, { each: true }) expected!: number[];
}
export class UpdateAssignmentDto extends PartialType(CreateAssignmentDto) {
  @IsOptional() @ValidateNested() @Type(() => ColumnEdit) column?: ColumnEdit;
}
