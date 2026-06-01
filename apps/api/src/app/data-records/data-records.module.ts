import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  DataRecord,
  DataRecordSchema,
} from '../database/schemas/data-record.schema';
import { DataRecordsController } from './data-records.controller';
import { DataRecordsService } from './data-records.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DataRecord.name, schema: DataRecordSchema },
    ]),
  ],
  controllers: [DataRecordsController],
  providers: [DataRecordsService],
})
export class DataRecordsModule {}
