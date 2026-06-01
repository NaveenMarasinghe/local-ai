import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

export class SendMessageDto {
  @IsString()
  conversationId: string;

  @IsString()
  @MaxLength(4000)
  message: string;

  @IsOptional()
  @IsMongoId()
  templateId?: string;
}
