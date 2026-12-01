import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Actor } from '../auth/actor';
import { CurrentActor, Roles } from '../auth/auth.decorators';
import { CustomersService } from './customers.service';

export class RegisterVehicleRequest {
  @ApiPropertyOptional({ example: '1FTBR1C80MKA00001', description: '17-character VIN (preferred identifier)' })
  @IsOptional()
  @Matches(/^[A-HJ-NPR-Z0-9]{17}$/, { message: 'vin must be a 17-character VIN' })
  vin?: string;

  @ApiProperty({ example: 'Ford' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  make: string;

  @ApiProperty({ example: 'Ranger' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  model: string;

  @ApiProperty({ example: 2023 })
  @IsInt()
  @Min(1900)
  @Max(2100)
  modelYear: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  variant?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  engine?: string;
}

@ApiTags('me')
@ApiBearerAuth()
@Roles('customer')
@Controller('me')
export class MeController {
  constructor(private readonly customers: CustomersService) {}

  @Get('vehicles')
  @ApiOperation({ summary: 'Vehicles associated with the authenticated customer' })
  vehicles(@CurrentActor() actor: Extract<Actor, { role: 'customer' }>) {
    return this.customers.listVehicles(actor.customerId);
  }

  @Post('vehicles')
  @ApiOperation({ summary: 'Register a vehicle (or link an existing one by VIN) to the authenticated customer' })
  register(@CurrentActor() actor: Extract<Actor, { role: 'customer' }>, @Body() body: RegisterVehicleRequest) {
    return this.customers.registerVehicle(actor.customerId, body);
  }
}
