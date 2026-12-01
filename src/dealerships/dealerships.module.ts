import { Module } from '@nestjs/common';
import { DealershipsController } from './dealerships.controller';
import { DealershipsService } from './dealerships.service';

@Module({
  controllers: [DealershipsController],
  providers: [DealershipsService],
  exports: [DealershipsService],
})
export class DealershipsModule {}
