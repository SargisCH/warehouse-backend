import { listPage } from 'src/repositories/list-page';
import {
  Body,
  Controller,
  Get,
  Query,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthGuard } from '../auth/auth.guard';
import { WarehouseDTO } from './warehouse.dto';

import { WarehouseService } from './warehouse.service';

@ApiTags('warehouse')
@Controller('/warehouses')
export class WarehouseController {
  constructor(private warehouseService: WarehouseService) {}

  @Get()
  @UseGuards(AuthGuard)
  async getAll(
    @Query('page') page?: string,
    @Query('sortOrder') sortOrder?: string,
  ) {
    return this.warehouseService.findAll(listPage(page), sortOrder);
  }

  @Post('/create')
  @ApiOperation({ description: 'Create a warehouse' })
  @ApiBody({ type: WarehouseDTO })
  @UseGuards(AuthGuard)
  async create(@Body() warehouse: WarehouseDTO) {
    return this.warehouseService.create(warehouse);
  }

  @Get(':id/stock')
  @UseGuards(AuthGuard)
  async getStock(
    @Param('id', ParseIntPipe) id: number,
    @Query('page') page?: string,
  ) {
    return this.warehouseService.findStock(id, listPage(page));
  }

  @Get(':id')
  @ApiOperation({ description: 'Get specific warehouse' })
  @UseGuards(AuthGuard)
  async get(@Param('id') id: string) {
    return this.warehouseService.findOne(Number(id));
  }
  @Put(':id')
  @ApiOperation({ description: 'Update warehouse' })
  @UseGuards(AuthGuard)
  async update(@Param('id') id: string, @Body() warehouse: WarehouseDTO) {
    return this.warehouseService.update(Number(id), warehouse);
  }
}
