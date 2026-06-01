import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type DataRecordDocument = HydratedDocument<DataRecord>;

@Schema({ timestamps: true })
export class DataRecord {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    required: true,
  })
  userId: Types.ObjectId;

  @Prop({ required: true })
  title: string;

  @Prop({ required: true })
  body: string;

  @Prop({ default: [] })
  tags: string[];
}

export const DataRecordSchema = SchemaFactory.createForClass(DataRecord);
