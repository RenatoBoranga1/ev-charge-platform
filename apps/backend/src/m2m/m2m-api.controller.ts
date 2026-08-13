import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Public } from '../auth/public.decorator';
import { PrismaService } from '../database/prisma.service';
import { M2MStationQueryDto } from './dto/m2m.dto';
import { type M2MRequest, M2MScopeGuard } from './m2m-scope.guard';
import { RequireM2MScopes } from './m2m-scope';

@ApiBearerAuth()
@ApiTags('m2m-foundation')
@Public()
@UseGuards(M2MScopeGuard)
@Controller('v1/m2m/resources')
export class M2MApiController {
  constructor(private readonly prisma: PrismaService) {}

  @RequireM2MScopes('stations:read')
  @Get('stations')
  stations(@Req() request: M2MRequest, @Query() query: M2MStationQueryDto) {
    return this.prisma.station.findMany({
      select: { id: true, name: true, status: true, updatedAt: true },
      take: query.limit,
      where: { deletedAt: null, tenantId: request.m2m.tenantId },
    });
  }

  @RequireM2MScopes('stations:read')
  @Get('stations/:id')
  async station(
    @Req() request: M2MRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const station = await this.prisma.station.findFirst({
      select: { id: true, name: true, status: true, updatedAt: true },
      where: { deletedAt: null, id, tenantId: request.m2m.tenantId },
    });
    if (!station) throw new NotFoundException('Estação não encontrada.');
    return station;
  }

  @RequireM2MScopes('reports:read')
  @Get('reports/probe')
  reportsProbe(@Req() request: M2MRequest) {
    return { authorized: true, tenantBound: true, tenantId: request.m2m.tenantId };
  }
}
