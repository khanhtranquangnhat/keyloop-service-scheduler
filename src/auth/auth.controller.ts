import { Body, Controller, HttpCode, Inject, NotFoundException, Post } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsUUID, ValidateIf } from 'class-validator';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { ActorRole, TokenClaims } from './actor';
import { Public } from './auth.decorators';

export class DevTokenRequest {
  @ApiProperty({ enum: ['customer', 'staff'] })
  @IsIn(['customer', 'staff'])
  role: ActorRole;

  @ApiProperty({ description: 'Customer id (customer role) or staff member id (staff role)', format: 'uuid' })
  @IsUUID()
  subjectId: string;

  @ApiPropertyOptional({ description: 'Required for staff', format: 'uuid' })
  @ValidateIf((o: DevTokenRequest) => o.role === 'staff')
  @IsUUID()
  dealershipId?: string;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Post('dev-token')
  @HttpCode(200)
  @ApiOperation({ summary: 'Development only: issue a signed token (mocked identity provider, DEC-011)' })
  async issue(@Body() body: DevTokenRequest): Promise<{ accessToken: string }> {
    if (!this.config.authDevTokensEnabled) throw new NotFoundException();
    const claims: TokenClaims = { sub: body.subjectId, role: body.role };
    if (body.role === 'staff') claims.dealershipId = body.dealershipId;
    return { accessToken: await this.jwt.signAsync(claims) };
  }
}
