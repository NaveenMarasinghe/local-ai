import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

export class RagStreamDto {
  @IsMongoId()
  conversationId: string;

  @IsString()
  @MaxLength(4000)
  message: string;

  @IsMongoId()
  templateId: string;

  @IsOptional()
  @IsString()
  role?: string;
}
