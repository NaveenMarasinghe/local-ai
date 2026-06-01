import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type TemplateDocument = HydratedDocument<Template>;

export class DataSource {
  @Prop({ required: true })
  label: string;

  @Prop({ required: true })
  endpoint: string;

  @Prop({ required: true, enum: ['GET', 'POST'], default: 'GET' })
  method: 'GET' | 'POST';

  @Prop({ type: Object, default: {} })
  queryParams: Record<string, string>;

  @Prop({ type: Object, default: {} })
  bodyTemplate: Record<string, unknown>;

  @Prop()
  responseJsonPath?: string;

  @Prop({ default: 10 })
  maxResults: number;
}

@Schema({ timestamps: true })
export class Template {
  @Prop({ required: true })
  name: string;

  @Prop({ type: [String], default: [] })
  roles: string[];

  @Prop({ required: true })
  systemPrompt: string;

  @Prop({ type: [Object], default: [] })
  dataSources: DataSource[];

  @Prop()
  model?: string;

  @Prop({ default: true })
  active: boolean;
}

export const TemplateSchema = SchemaFactory.createForClass(Template);

// Compound index for list queries: filter by active + roles
TemplateSchema.index({ active: 1, roles: 1 });
