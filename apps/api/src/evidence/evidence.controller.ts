import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Request, UseGuards } from '@nestjs/common';
import { IsBoolean, IsISO8601, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EvidenceService, MAX_CHUNKS } from './evidence.service';

export class CreateEvidenceDto {
  @IsOptional() @IsUUID() incidentId?: string;
  @IsISO8601() startedAt!: string;
  // Where the device is (ISO country), from its current location; chooses the keeping window.
  @IsOptional() @IsString() @Matches(/^[A-Za-z]{2}$/) country?: string;
}
export class UploadChunkDto {
  @IsString() @IsNotEmpty() dataBase64!: string;
  @Matches(/^[0-9a-fA-F]{64}$/) sha256!: string;
}
export class ExportDto {
  @IsBoolean() confirmed!: boolean;
}
export class SealDto {
  @IsInt() @Min(0) @Max(MAX_CHUNKS) chunkCount!: number;
}

/** PRO-2 / PRO-4. There is deliberately no DELETE route: the phone cannot erase uploaded evidence (docs/specs/EVIDENCE_PIPELINE.md). */
@Controller('api/v1/evidence')
@UseGuards(JwtAuthGuard)
export class EvidenceController {
  constructor(private readonly evidence: EvidenceService) {}

  @Post()
  async create(@Request() req: { user: { id: string } }, @Body() dto: CreateEvidenceDto) {
    const item = await this.evidence.create(req.user.id, { incidentId: dto.incidentId, startedAt: new Date(dto.startedAt), country: dto.country });
    return { id: item.id, status: item.status, kind: item.kind };
  }

  @Put(':id/chunks/:seq')
  upload(@Request() req: { user: { id: string } }, @Param('id', ParseUUIDPipe) id: string, @Param('seq', ParseIntPipe) seq: number, @Body() dto: UploadChunkDto) {
    return this.evidence.uploadChunk(req.user.id, id, seq, dto.dataBase64, dto.sha256);
  }

  @Post(':id/seal')
  @HttpCode(200)
  seal(@Request() req: { user: { id: string } }, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SealDto) {
    return this.evidence.seal(req.user.id, id, dto.chunkCount);
  }

  @Get(':id/chunks/:seq')
  async read(@Request() req: { user: { id: string } }, @Param('id', ParseUUIDPipe) id: string, @Param('seq', ParseIntPipe) seq: number) {
    return { seq, dataBase64: (await this.evidence.readChunk(req.user.id, id, seq)).toString('base64') };
  }

  @Get(':id/access-log')
  accessLog(@Request() req: { user: { id: string } }, @Param('id', ParseUUIDPipe) id: string) {
    return this.evidence.accessLog(req.user.id, id);
  }

  @Get(':id/integrity-report')
  integrityReport(@Request() req: { user: { id: string } }, @Param('id', ParseUUIDPipe) id: string) {
    return this.evidence.integrityReport(req.user.id, id);
  }

  @Post(':id/export')
  @HttpCode(200)
  exportPackage(@Request() req: { user: { id: string } }, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ExportDto) {
    return this.evidence.exportPackage(req.user.id, id, dto.confirmed);
  }
}
