import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiResponse, ApiTags } from '@nestjs/swagger';
import { IsISO8601, IsOptional, IsUUID, Matches } from 'class-validator';
import { Actor } from '../auth/actor';
import { CurrentActor, Roles } from '../auth/auth.decorators';
import { BookingRateLimit } from '../infrastructure/rate-limit/rate-limit.module';
import { AppointmentLifecycleService } from './appointment-lifecycle.service';
import { AvailabilityService } from './availability.service';
import { BookingService } from './booking.service';

export class CreateAppointmentRequest {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  dealershipId: string;

  @ApiProperty({ format: 'uuid', description: 'A vehicle associated with the authenticated customer' })
  @IsUUID()
  vehicleId: string;

  @ApiProperty({ format: 'uuid', description: 'A service offered by the dealership' })
  @IsUUID()
  serviceId: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Preferred qualified technician. Omit it to let the system assign the least-loaded free one (BR-010a).',
  })
  @IsOptional()
  @IsUUID()
  technicianId?: string;

  @ApiProperty({ example: '2026-12-01T09:00:00Z', description: 'ISO-8601 instant with offset, on a local 30-minute boundary' })
  @IsISO8601({ strict: true })
  @Matches(/(Z|[+-]\d{2}:\d{2})$/, { message: 'startAt must include a UTC offset or Z' })
  startAt: string;
}

export class AvailabilityRequest {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiProperty({ example: '2026-12-01', description: 'Local date in the dealership timezone' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  @IsISO8601({ strict: true })
  date: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  technicianId?: string;
}

@ApiTags('appointments')
@ApiBearerAuth()
@Controller()
export class AppointmentsController {
  constructor(
    private readonly booking: BookingService,
    private readonly availability: AvailabilityService,
    private readonly lifecycle: AppointmentLifecycleService,
  ) {}

  @Get('dealerships/:dealershipId/availability')
  @ApiOperation({ summary: 'Indicative available slots for a service on a local date (FR-006)' })
  searchAvailability(@Param('dealershipId', ParseUUIDPipe) dealershipId: string, @Query() q: AvailabilityRequest) {
    return this.availability.search({ dealershipId, ...q });
  }

  @Post('appointments')
  @Roles('customer')
  @BookingRateLimit()
  @ApiOperation({
    summary: 'Book an appointment (FR-007). The service bay, and the technician if none is chosen, are assigned automatically',
  })
  @ApiResponse({ status: 201, description: 'Appointment created with status Scheduled' })
  @ApiResponse({
    status: 409,
    description: 'TECHNICIAN_UNAVAILABLE | NO_TECHNICIAN_AVAILABLE | NO_SERVICE_BAY_AVAILABLE | VEHICLE_ALREADY_BOOKED',
  })
  @ApiResponse({ status: 422, description: 'Business rule violated (see error.code)' })
  @ApiResponse({ status: 429, description: 'TOO_MANY_REQUESTS: booking rate limit per customer exceeded (see Retry-After)' })
  @ApiResponse({ status: 503, description: 'SERVICE_UNAVAILABLE: database busy or timed out; safe to retry (see Retry-After)' })
  create(@CurrentActor() actor: Extract<Actor, { role: 'customer' }>, @Body() body: CreateAppointmentRequest) {
    return this.booking.book({ ...body, customerId: actor.customerId, startAt: new Date(body.startAt) });
  }

  @Get('appointments/:appointmentId')
  @ApiOperation({ summary: 'Appointment details (booking customer or dealership staff)' })
  get(@CurrentActor() actor: Actor, @Param('appointmentId', ParseUUIDPipe) id: string) {
    return this.lifecycle.get(actor, id);
  }

  @Post('appointments/:appointmentId/check-in')
  @HttpCode(200)
  @Roles('staff')
  @ApiOperation({ summary: 'Scheduled -> Checked-in, from start-60min until start+30min (BR-013a)' })
  checkIn(@CurrentActor() actor: Extract<Actor, { role: 'staff' }>, @Param('appointmentId', ParseUUIDPipe) id: string) {
    return this.lifecycle.checkIn(actor, id);
  }

  @Post('appointments/:appointmentId/complete')
  @HttpCode(200)
  @Roles('staff')
  @ApiOperation({ summary: 'Checked-in -> Completed' })
  complete(@CurrentActor() actor: Extract<Actor, { role: 'staff' }>, @Param('appointmentId', ParseUUIDPipe) id: string) {
    return this.lifecycle.complete(actor, id);
  }

  @Post('appointments/:appointmentId/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Scheduled -> Cancelled (booking customer or dealership staff)' })
  cancel(@CurrentActor() actor: Actor, @Param('appointmentId', ParseUUIDPipe) id: string) {
    return this.lifecycle.cancel(actor, id);
  }

  @Get('vehicles/:vehicleId/service-history')
  @ApiOperation({ summary: 'Service history of a vehicle (FR-010)' })
  history(@CurrentActor() actor: Actor, @Param('vehicleId', ParseUUIDPipe) vehicleId: string) {
    return this.lifecycle.serviceHistory(actor, vehicleId);
  }
}
