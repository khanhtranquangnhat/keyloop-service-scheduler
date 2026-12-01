import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { DealershipsModule } from '../dealerships/dealerships.module';
import { AppointmentLifecycleService } from './appointment-lifecycle.service';
import { AppointmentsController } from './appointments.controller';
import { AppointmentsRepository } from './appointments.repository';
import { AvailabilityService } from './availability.service';
import { BookingService } from './booking.service';
import { NoShowScheduler } from './no-show.scheduler';

@Module({
  imports: [DealershipsModule, CustomersModule],
  controllers: [AppointmentsController],
  providers: [AppointmentsRepository, BookingService, AvailabilityService, AppointmentLifecycleService, NoShowScheduler],
})
export class AppointmentsModule {}
