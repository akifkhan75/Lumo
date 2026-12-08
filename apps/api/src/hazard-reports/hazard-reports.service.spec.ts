import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { HAZARD_CONFIRMATION_FLOOR as CONFIRMATION_FLOOR, HAZARD_TTL_DAYS, NEARBY_CANDIDATE_CAP, NEARBY_RADIUS_MAX_M, NEARBY_RADIUS_MIN_M } from '@lumo/safety-domain';
import { HazardReportsService, MAX_PAGE_SIZE } from './hazard-reports.service';

const DAY_MS = 24 * 60 * 60 * 1000;

const dbReport = (overrides: Record<string, any> = {}) => ({
  id: 'report-1',
  type: 'POOR_LIGHTING',
  source: 'COMMUNITY',
  description: 'Streetlight out on the footbridge',
  latitude: 51.5074,
  longitude: -0.1278,
  accuracyMetres: 12.5,
  reportedAt: new Date('2026-10-20T20:00:00.000Z'),
  expiresAt: new Date('2026-11-19T20:00:00.000Z'),
  userId: 'user-1',
  createdAt: new Date('2026-10-20T20:00:00.000Z'),
  updatedAt: new Date('2026-10-20T20:00:00.000Z'),
  _count: { confirmations: 0 },
  ...overrides,
});

describe('HazardReportsService', () => {
  let service: HazardReportsService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      hazardReport: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      hazardConfirmation: { create: vi.fn() },
      $transaction: vi.fn((fn: any) => fn(prisma)),
    };
    service = new HazardReportsService(prisma);
  });

  describe('findAll', () => {
    it('returns only live reports, newest first, with a derived confirmation count', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([
        dbReport({ _count: { confirmations: 4 } }),
      ]);

      const result = await service.findAll();

      expect(result).toEqual([
        {
          id: 'report-1',
          type: 'POOR_LIGHTING',
          source: 'COMMUNITY',
          description: 'Streetlight out on the footbridge',
          coordinates: { latitude: 51.5074, longitude: -0.1278, accuracyMetres: 12.5 },
          reportedAt: '2026-10-20T20:00:00.000Z',
          expiresAt: '2026-11-19T20:00:00.000Z',
          confirmationCount: 4,
          influencesRouting: true,
        },
      ]);

      const args = prisma.hazardReport.findMany.mock.calls[0][0];
      expect(args.orderBy).toEqual({ reportedAt: 'desc' });
      expect(args.where.expiresAt.gt).toBeInstanceOf(Date);
    });

    it('never returns an expired report', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([]);
      const before = Date.now();

      await service.findAll();

      const cutoff: Date = prisma.hazardReport.findMany.mock.calls[0][0].where.expiresAt.gt;
      expect(cutoff.getTime()).toBeGreaterThanOrEqual(before);
    });

    it('caps the page size so the endpoint cannot return the whole table', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([]);

      await service.findAll({ take: 10_000 });

      expect(prisma.hazardReport.findMany.mock.calls[0][0].take).toBe(MAX_PAGE_SIZE);
    });

    it('passes a smaller requested page size through', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([]);

      await service.findAll({ take: 5 });

      expect(prisma.hazardReport.findMany.mock.calls[0][0].take).toBe(5);
    });

    it('marks a community report below the confirmation floor as not influencing routing', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([
        dbReport({ _count: { confirmations: CONFIRMATION_FLOOR - 1 } }),
      ]);

      const [report] = await service.findAll();

      expect(report.confirmationCount).toBe(CONFIRMATION_FLOOR - 1);
      expect(report.influencesRouting).toBe(false);
    });

    it('trusts a verified source with no community confirmations', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([
        dbReport({ source: 'VERIFIED_PARTNER', _count: { confirmations: 0 } }),
      ]);

      const [report] = await service.findAll();

      expect(report.influencesRouting).toBe(true);
    });

    it('passes an unknown accuracy through as null rather than inventing one', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([dbReport({ accuracyMetres: null })]);

      const [report] = await service.findAll();

      expect(report.coordinates.accuracyMetres).toBeNull();
    });
  });

  describe('create', () => {
    it('stores the submitted coordinates and sets an expiry from the type TTL', async () => {
      prisma.hazardReport.create.mockResolvedValue(dbReport());

      await service.create(
        {
          type: 'POOR_LIGHTING' as any,
          description: 'Streetlight out on the footbridge',
          latitude: 51.5074,
          longitude: -0.1278,
          accuracyMetres: 12.5,
        },
        'user-9',
      );

      const data = prisma.hazardReport.create.mock.calls[0][0].data;
      expect(data.latitude).toBe(51.5074);
      expect(data.longitude).toBe(-0.1278);
      expect(data.userId).toBe('user-9');
      const ttlMs = data.expiresAt.getTime() - data.reportedAt.getTime();
      expect(ttlMs).toBe(HAZARD_TTL_DAYS.POOR_LIGHTING * DAY_MS);
    });

    it('gives each type its own lifetime', async () => {
      prisma.hazardReport.create.mockResolvedValue(dbReport());

      for (const type of ['OBSTRUCTED_PATH', 'UNSAFE_CROSSING', 'THEFT_REPORTED'] as const) {
        await service.create(
          { type: type as any, description: 'd', latitude: 1, longitude: 2 },
          'user-9',
        );
        const data = prisma.hazardReport.create.mock.calls.at(-1)![0].data;
        expect(data.expiresAt.getTime() - data.reportedAt.getTime()).toBe(
          HAZARD_TTL_DAYS[type] * DAY_MS,
        );
      }
    });

    it('records an omitted accuracy as null, not as a default number', async () => {
      prisma.hazardReport.create.mockResolvedValue(dbReport({ accuracyMetres: null }));

      await service.create(
        { type: 'OTHER' as any, description: 'd', latitude: 1, longitude: 2 },
        'user-9',
      );

      expect(prisma.hazardReport.create.mock.calls[0][0].data.accuracyMetres).toBeNull();
    });
  });

  describe('confirm', () => {
    it('rejects an unknown report', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(null);

      await expect(service.confirm('missing', 'user-2')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('refuses to let the reporter confirm their own report', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue({
        id: 'report-1',
        type: 'POOR_LIGHTING',
        userId: 'user-1',
        expiresAt: new Date('2026-11-19T20:00:00.000Z'),
      });

      await expect(service.confirm('report-1', 'user-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(prisma.hazardConfirmation.create).not.toHaveBeenCalled();
    });

    it('turns a duplicate confirmation into a conflict instead of a second count', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue({
        id: 'report-1',
        type: 'POOR_LIGHTING',
        userId: 'user-1',
        expiresAt: new Date('2026-11-19T20:00:00.000Z'),
      });
      prisma.hazardConfirmation.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('dup', {
          code: 'P2002',
          clientVersion: '5.22.0',
        }),
      );

      await expect(service.confirm('report-1', 'user-2')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(prisma.hazardReport.update).not.toHaveBeenCalled();
    });

    it('re-arms the expiry from now when a confirmation extends it', async () => {
      const soon = new Date(Date.now() + 1 * DAY_MS);
      prisma.hazardReport.findUnique.mockResolvedValue({
        id: 'report-1',
        type: 'POOR_LIGHTING',
        userId: 'user-1',
        expiresAt: soon,
      });
      prisma.hazardConfirmation.create.mockResolvedValue({ id: 'c1' });
      prisma.hazardReport.update.mockResolvedValue(
        dbReport({ _count: { confirmations: 1 } }),
      );

      await service.confirm('report-1', 'user-2');

      const newExpiry: Date = prisma.hazardReport.update.mock.calls[0][0].data.expiresAt;
      expect(newExpiry.getTime()).toBeGreaterThan(soon.getTime());
    });

    it('never shortens an expiry that is already further out', async () => {
      const farOut = new Date(Date.now() + 500 * DAY_MS);
      prisma.hazardReport.findUnique.mockResolvedValue({
        id: 'report-1',
        type: 'OBSTRUCTED_PATH',
        userId: 'user-1',
        expiresAt: farOut,
      });
      prisma.hazardConfirmation.create.mockResolvedValue({ id: 'c1' });
      prisma.hazardReport.update.mockResolvedValue(
        dbReport({ _count: { confirmations: 1 } }),
      );

      await service.confirm('report-1', 'user-2');

      expect(prisma.hazardReport.update.mock.calls[0][0].data.expiresAt).toEqual(farOut);
    });

    it('writes the confirmation and the expiry in one transaction', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue({
        id: 'report-1',
        type: 'POOR_LIGHTING',
        userId: 'user-1',
        expiresAt: new Date(),
      });
      prisma.hazardConfirmation.create.mockResolvedValue({ id: 'c1' });
      prisma.hazardReport.update.mockResolvedValue(
        dbReport({ _count: { confirmations: 3 } }),
      );

      const result = await service.confirm('report-1', 'user-2');

      expect(prisma.$transaction).toHaveBeenCalledOnce();
      expect(result.confirmationCount).toBe(3);
      expect(result.influencesRouting).toBe(true);
    });
  });

  describe('nearby', () => {
    const at = (lat: number, lng: number, id: string, minsAgo = 1, over: Record<string, any> = {}) =>
      dbReport({ id, latitude: lat, longitude: lng, reportedAt: new Date(Date.now() - minsAgo * 60_000), ...over });

    it('says it was TRUNCATED when more reports sit in the box than it will examine, and never claims to have shown everything', async () => {
      prisma.hazardReport.findMany.mockResolvedValue(Array.from({ length: NEARBY_CANDIDATE_CAP + 1 }, (_, i) => at(0, 0, `${String(i).padStart(8, '0')}-0000-0000-0000-000000000000`)));
      const r = await service.nearby({ lat: 0, lng: 0, radiusM: 1000, limit: 100 });
      expect(r.truncated).toBe(true);
      expect(prisma.hazardReport.findMany.mock.calls[0][0].take).toBe(NEARBY_CANDIDATE_CAP + 1);
    });

    it('is not truncated at exactly the cap', async () => {
      prisma.hazardReport.findMany.mockResolvedValue(Array.from({ length: NEARBY_CANDIDATE_CAP }, (_, i) => at(0, 0, `${String(i).padStart(8, '0')}-0000-0000-0000-000000000000`)));
      expect((await service.nearby({ lat: 0, lng: 0 })).truncated).toBe(false);
    });

    it('clamps the radius and the page size into their ranges instead of trusting the caller', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([]);
      expect((await service.nearby({ lat: 0, lng: 0, radiusM: 5 })).radiusM).toBe(NEARBY_RADIUS_MIN_M);
      expect((await service.nearby({ lat: 0, lng: 0, radiusM: 10 ** 9 })).radiusM).toBe(NEARBY_RADIUS_MAX_M);
      prisma.hazardReport.findMany.mockResolvedValue(Array.from({ length: 5 }, (_, i) => at(0, 0, `0000000${i}-0000-0000-0000-000000000000`)));
      expect((await service.nearby({ lat: 0, lng: 0, limit: 0 })).reports).toHaveLength(1);
      expect((await service.nearby({ lat: 0, lng: 0, limit: 10 ** 6 })).reports).toHaveLength(5);
    });

    it('refuses a cursor that cannot be read', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([]);
      await expect(service.nearby({ lat: 0, lng: 0, cursor: 'garbage' })).rejects.toThrow('cursor is not valid');
      await expect(service.nearby({ lat: 0, lng: 0, cursor: 'abc_def' })).rejects.toThrow('cursor is not valid');
    });

    it('asks the database only for live reports in a box, newest first with the id as a tie-break', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([]);
      const now = new Date('2026-12-09T10:00:00Z');
      await service.nearby({ lat: 10, lng: 20, radiusM: 1000 }, now);
      const arg = prisma.hazardReport.findMany.mock.calls[0][0];
      expect(arg.where.expiresAt).toEqual({ gt: now });
      expect(arg.where.latitude.gte).toBeLessThan(10);
      expect(arg.where.latitude.lte).toBeGreaterThan(10);
      expect(arg.orderBy).toEqual([{ reportedAt: 'desc' }, { id: 'desc' }]);
    });

    it('returns an age that never goes negative for a report stamped slightly in the future', async () => {
      const now = new Date('2026-12-09T10:00:00Z');
      prisma.hazardReport.findMany.mockResolvedValue([dbReport({ id: '00000001-0000-0000-0000-000000000000', latitude: 0, longitude: 0, reportedAt: new Date(now.getTime() + 5 * 60_000) })]);
      expect((await service.nearby({ lat: 0, lng: 0 }, now)).reports[0].ageMinutes).toBe(0);
    });
  });
});
