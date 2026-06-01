import {
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  DataRecord,
  DataRecordDocument,
} from '../database/schemas/data-record.schema';
import { CreateDataRecordDto } from './dto/create-data-record.dto';

@Injectable()
export class DataRecordsService {
  constructor(
    @InjectModel(DataRecord.name)
    private readonly dataRecordModel: Model<DataRecordDocument>,
  ) {}

  async findAll(userId: string): Promise<DataRecordDocument[]> {
    return this.dataRecordModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 });
  }

  async create(
    dto: CreateDataRecordDto,
    userId: string,
  ): Promise<DataRecordDocument> {
    return this.dataRecordModel.create({
      userId: new Types.ObjectId(userId),
      title: dto.title,
      body: dto.body,
      tags: dto.tags ?? [],
    });
  }

  async remove(id: string, userId: string): Promise<void> {
    const record = await this.dataRecordModel.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });

    if (!record) {
      throw new ForbiddenException('Record not found or access denied');
    }

    await this.dataRecordModel.deleteOne({ _id: new Types.ObjectId(id) });
  }
}
