import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Conversation,
  ConversationDocument,
} from '../database/schemas/conversation.schema';
import {
  Message,
  MessageDocument,
} from '../database/schemas/message.schema';
import { CreateConversationDto } from './dto/create-conversation.dto';

@Injectable()
export class ConversationsService {
  constructor(
    @InjectModel(Conversation.name)
    private readonly conversationModel: Model<ConversationDocument>,
    @InjectModel(Message.name)
    private readonly messageModel: Model<MessageDocument>,
  ) {}

  async findAll(userId: string): Promise<ConversationDocument[]> {
    return this.conversationModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 });
  }

  async create(
    dto: CreateConversationDto,
    userId: string,
  ): Promise<ConversationDocument> {
    return this.conversationModel.create({
      userId: new Types.ObjectId(userId),
      title: dto.title ?? 'New Conversation',
    });
  }

  async findOne(
    id: string,
    userId: string,
  ): Promise<{ conversation: ConversationDocument; messages: MessageDocument[] }> {
    const conversation = await this.conversationModel.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });

    if (!conversation) {
      throw new NotFoundException('Conversation not found');
    }

    const messages = await this.messageModel
      .find({ conversationId: new Types.ObjectId(id) })
      .sort({ createdAt: 1 });

    return { conversation, messages };
  }

  async remove(id: string, userId: string): Promise<void> {
    const conversation = await this.conversationModel.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });

    if (!conversation) {
      throw new ForbiddenException('Conversation not found or access denied');
    }

    await this.conversationModel.deleteOne({ _id: new Types.ObjectId(id) });
    await this.messageModel.deleteMany({
      conversationId: new Types.ObjectId(id),
    });
  }
}
