import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { DealershipsService } from './dealerships.service';

export class TechniciansQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only technicians qualified for this service' })
  @IsOptional()
  @IsUUID()
  serviceId?: string;
}

@ApiTags('dealerships')
@ApiBearerAuth()
@Controller('dealerships')
export class DealershipsController {
  constructor(private readonly dealerships: DealershipsService) {}

  @Get()
  @ApiOperation({ summary: 'List dealerships' })
  list() {
    return this.dealerships.listDealerships();
  }

  @Get(':dealershipId/services')
  @ApiOperation({ summary: 'Active services offered by a dealership' })
  async services(@Param('dealershipId', ParseUUIDPipe) dealershipId: string) {
    await this.dealerships.getDealership(dealershipId);
    return this.dealerships.listActiveServices(dealershipId);
  }

  @Get(':dealershipId/technicians')
  @ApiOperation({ summary: 'Active technicians, optionally only those qualified for a service' })
  async technicians(@Param('dealershipId', ParseUUIDPipe) dealershipId: string, @Query() query: TechniciansQuery) {
    await this.dealerships.getDealership(dealershipId);
    const skillId = query.serviceId
      ? (await this.dealerships.getOfferedService(dealershipId, query.serviceId)).skillId
      : undefined;
    const technicians = await this.dealerships.listActiveTechnicians(dealershipId, skillId);
    return technicians.map(({ id, fullName, skillIds }) => ({ id, fullName, skillIds }));
  }
}
