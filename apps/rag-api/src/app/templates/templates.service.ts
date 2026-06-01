import {
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  Template,
  TemplateDocument,
} from '../database/schemas/template.schema';
import { CreateTemplateDto } from './dto/create-template.dto';
import { UpdateTemplateDto } from './dto/update-template.dto';

interface CacheEntry {
  value: TemplateDocument;
  expiresAt: number;
}

@Injectable()
export class TemplatesService {
  private readonly logger = new Logger(TemplatesService.name);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly cacheTtlMs: number;

  constructor(
    @InjectModel(Template.name)
    private readonly templateModel: Model<TemplateDocument>,
    private readonly configService: ConfigService,
  ) {
    this.cacheTtlMs = parseInt(
      this.configService.get<string>('TEMPLATE_CACHE_TTL_MS') ?? '60000',
      10,
    );
  }

  async findAll(callerRoles: string[]): Promise<TemplateDocument[]> {
    return this.templateModel
      .find({ active: true, roles: { $in: callerRoles } })
      .exec();
  }

  async findById(
    id: string,
    callerRoles: string[],
  ): Promise<TemplateDocument> {
    const now = Date.now();
    const cached = this.cache.get(id);
    if (cached && cached.expiresAt > now) {
      const template = cached.value;
      if (!template.active || !template.roles.some((r) => callerRoles.includes(r))) {
        throw new NotFoundException('Template not found');
      }
      return template;
    }

    const template = await this.templateModel.findById(id).exec();

    if (!template || !template.active) {
      this.cache.delete(id);
      throw new NotFoundException('Template not found');
    }

    if (!template.roles.some((r) => callerRoles.includes(r))) {
      throw new NotFoundException('Template not found');
    }

    this.cache.set(id, { value: template, expiresAt: now + this.cacheTtlMs });
    return template;
  }

  async create(dto: CreateTemplateDto): Promise<TemplateDocument> {
    const doc = new this.templateModel(dto);
    return doc.save();
  }

  async update(id: string, dto: UpdateTemplateDto): Promise<TemplateDocument> {
    this.cache.delete(id);
    const updated = await this.templateModel
      .findByIdAndUpdate(id, dto, { new: true })
      .exec();
    if (!updated) {
      throw new NotFoundException('Template not found');
    }
    return updated;
  }

  async softDelete(id: string): Promise<void> {
    this.cache.delete(id);
    const result = await this.templateModel
      .findByIdAndUpdate(id, { active: false }, { new: true })
      .exec();
    if (!result) {
      throw new NotFoundException('Template not found');
    }
    this.logger.log(`Template ${id} soft-deleted`);
  }
}
