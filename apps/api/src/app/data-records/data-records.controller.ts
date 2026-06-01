import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { RequestUser } from '../auth/strategies/jwt.strategy';
import { DataRecordsService } from './data-records.service';
import { CreateDataRecordDto } from './dto/create-data-record.dto';

interface RequestWithUser extends Request {
  user: RequestUser;
}

@Controller('records')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DataRecordsController {
  constructor(private readonly dataRecordsService: DataRecordsService) {}

  @Get()
  findAll(@Req() req: RequestWithUser) {
    return this.dataRecordsService.findAll(req.user.userId);
  }

  @Post()
  create(@Body() dto: CreateDataRecordDto, @Req() req: RequestWithUser) {
    return this.dataRecordsService.create(dto, req.user.userId);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.dataRecordsService.remove(id, req.user.userId);
  }
}
