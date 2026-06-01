import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateDataSourceDto {
  @IsString()
  label: string;

  @IsString()
  endpoint: string;

  @IsEnum(['GET', 'POST'])
  method: 'GET' | 'POST';

  @IsOptional()
  @IsObject()
  queryParams?: Record<string, string>;

  @IsOptional()
  @IsObject()
  bodyTemplate?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  responseJsonPath?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  maxResults?: number;
}

export class CreateTemplateDto {
  @IsString()
  name: string;

  @IsArray()
  @IsString({ each: true })
  roles: string[];

  @IsString()
  systemPrompt: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateDataSourceDto)
  dataSources?: CreateDataSourceDto[];

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
