import { describe, it, expect } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { HAZARD_PEOPLE_TYPES, HAZARD_PUBLIC_TYPES } from '@lumo/safety-domain';
import { CreateHazardReportDto } from './create-hazard-report.dto';
import { FlagHazardDto } from './flag-hazard.dto';
import { ConfirmHazardDto } from './confirm-hazard.dto';

const validate = (payload: Record<string, unknown>, cls: new () => object = CreateHazardReportDto) =>
  validateSync(plainToInstance(cls, payload)).flatMap(error => Object.keys(error.constraints ?? {}).map(() => error.property));

const base = { type: 'POOR_LIGHTING', latitude: 51.5074, longitude: -0.1278 };

describe('CreateHazardReportDto', () => {
  it('accepts a well-formed report, and an omitted accuracy', () => {
    expect(validate(base)).toEqual([]);
    expect(validate({ ...base, accuracyMetres: undefined })).toEqual([]);
  });

  it('accepts every condition of a place', () => {
    for (const type of HAZARD_PUBLIC_TYPES) expect(validate({ ...base, type })).toEqual([]);
  });

  it('REFUSES what people did: theft, harassment and aggression are not conditions of a place (PREV-1)', () => {
    for (const type of HAZARD_PEOPLE_TYPES) expect(validate({ ...base, type })).toContain('type');
  });

  it('has no free-text field: the pipeline the app runs with REFUSES a description instead of storing it', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
    const meta = { type: 'body' as const, metatype: CreateHazardReportDto };
    const refused: any = await pipe.transform({ ...base, description: 'Pat sells stolen goods' }, meta).catch((e: unknown) => e);
    expect(refused.getStatus()).toBe(400);
    expect(JSON.stringify(refused.getResponse())).toContain('property description should not exist');
    await expect(pipe.transform({ ...base }, meta)).resolves.toBeDefined();
  });

  it('requires coordinates — a report with no position is not a report', () => {
    expect(validate({ type: 'OTHER' })).toEqual(expect.arrayContaining(['latitude', 'longitude']));
  });

  it('rejects coordinates outside the valid range', () => {
    expect(validate({ ...base, latitude: 120 })).toContain('latitude');
    expect(validate({ ...base, longitude: 200 })).toContain('longitude');
  });

  it('rejects an unknown hazard type', () => {
    expect(validate({ ...base, type: 'Suspicious Activity' })).toContain('type');
  });

  it('rejects a negative or absurd accuracy', () => {
    expect(validate({ ...base, accuracyMetres: -1 })).toContain('accuracyMetres');
    expect(validate({ ...base, accuracyMetres: 50_000 })).toContain('accuracyMetres');
  });
});

describe('FlagHazardDto and ConfirmHazardDto', () => {
  it('a flag carries a reason from a fixed list and nothing free', () => {
    expect(validate({ reason: 'abusive' }, FlagHazardDto)).toEqual([]);
    expect(validate({ reason: 'they are a thief' }, FlagHazardDto)).toContain('reason');
    expect(validate({}, FlagHazardDto)).toContain('reason');
  });
  it('a confirmation needs a real position', () => {
    expect(validate({ latitude: 1, longitude: 2 }, ConfirmHazardDto)).toEqual([]);
    expect(validate({}, ConfirmHazardDto)).toEqual(expect.arrayContaining(['latitude', 'longitude']));
    expect(validate({ latitude: 99, longitude: 2 }, ConfirmHazardDto)).toContain('latitude');
  });
});
