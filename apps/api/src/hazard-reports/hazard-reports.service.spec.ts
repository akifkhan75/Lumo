import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { HAZARD_CONFIRMATION_FLOOR as CONFIRMATION_FLOOR, HAZARD_CONFIRM_PER_DAY, HAZARD_CREATE_PER_DAY, HAZARD_CREATE_PER_HOUR, HAZARD_FLAG_PER_DAY, HAZARD_HIDE_AT_FLAGS, HAZARD_TTL_DAYS, NEARBY_CANDIDATE_CAP, NEARBY_RADIUS_MAX_M, NEARBY_RADIUS_MIN_M } from '@lumo/safety-domain';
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
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        count: vi.fn().mockResolvedValue(0),
      },
      hazardConfirmation: { create: vi.fn(), count: vi.fn().mockResolvedValue(0) },
      hazardFlag: { create: vi.fn(), count: vi.fn().mockResolvedValue(0) },
      user: { findUnique: vi.fn().mockResolvedValue({ createdAt: new Date('2020-01-01T00:00:00Z') }) },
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
      expect(JSON.stringify(result)).not.toContain('Streetlight'); // the free text is not served (KI-29)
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

  const HERE = { latitude: 51.5074, longitude: -0.1278 };
  const visible = (over: Record<string, any> = {}) => ({ id: 'report-1', type: 'POOR_LIGHTING', userId: 'user-1', expiresAt: new Date(Date.now() + DAY_MS), latitude: HERE.latitude, longitude: HERE.longitude, moderation: 'VISIBLE', ...over });
  const dup = () => new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '5.22.0' });

  describe('create', () => {
    it('stores the submitted coordinates, an EMPTY description (no free text), and an expiry from the type TTL', async () => {
      prisma.hazardReport.create.mockResolvedValue(dbReport());
      await service.create({ type: 'POOR_LIGHTING' as any, latitude: 51.5074, longitude: -0.1278, accuracyMetres: 12.5 }, 'user-9');
      const data = prisma.hazardReport.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ latitude: 51.5074, longitude: -0.1278, userId: 'user-9', description: '' });
      expect(data.expiresAt.getTime() - data.reportedAt.getTime()).toBe(HAZARD_TTL_DAYS.POOR_LIGHTING * DAY_MS);
    });

    it('gives each public type its own lifetime', async () => {
      prisma.hazardReport.create.mockResolvedValue(dbReport());
      for (const type of ['OBSTRUCTED_PATH', 'UNSAFE_CROSSING', 'BROKEN_INFRASTRUCTURE'] as const) {
        await service.create({ type: type as any, latitude: 1, longitude: 2 }, 'user-9');
        const data = prisma.hazardReport.create.mock.calls.at(-1)![0].data;
        expect(data.expiresAt.getTime() - data.reportedAt.getTime()).toBe(HAZARD_TTL_DAYS[type] * DAY_MS);
      }
    });

    it('records an omitted accuracy as null, not as a default number', async () => {
      prisma.hazardReport.create.mockResolvedValue(dbReport({ accuracyMetres: null }));
      await service.create({ type: 'OTHER' as any, latitude: 1, longitude: 2 }, 'user-9');
      expect(prisma.hazardReport.create.mock.calls[0][0].data.accuracyMetres).toBeNull();
    });

    it('does not serve the free text of an old row', async () => {
      prisma.hazardReport.create.mockResolvedValue(dbReport({ description: 'Pat the shopkeeper sells stolen goods' }));
      const r = await service.create({ type: 'OTHER' as any, latitude: 1, longitude: 2 }, 'user-9');
      expect(JSON.stringify(r)).not.toContain('Pat');
      expect(r).not.toHaveProperty('description');
    });

    it('a NEW account cannot report yet, and is told how long to wait', async () => {
      const now = new Date('2026-12-09T10:00:00Z');
      prisma.user.findUnique.mockResolvedValue({ createdAt: new Date(now.getTime() - 1 * DAY_MS) });
      await expect(service.create({ type: 'OTHER' as any, latitude: 1, longitude: 2 }, 'u', now)).rejects.toThrow(/too new.*2 days/);
      expect(prisma.hazardReport.create).not.toHaveBeenCalled();
    });

    it('limits how much one account can report in an hour and in a day', async () => {
      prisma.hazardReport.count.mockResolvedValueOnce(HAZARD_CREATE_PER_HOUR).mockResolvedValueOnce(HAZARD_CREATE_PER_HOUR);
      await expect(service.create({ type: 'OTHER' as any, latitude: 1, longitude: 2 }, 'u')).rejects.toMatchObject({ status: 429 });
      prisma.hazardReport.count.mockResolvedValueOnce(0).mockResolvedValueOnce(HAZARD_CREATE_PER_DAY);
      await expect(service.create({ type: 'OTHER' as any, latitude: 1, longitude: 2 }, 'u')).rejects.toMatchObject({ status: 429 });
      expect(prisma.hazardReport.create).not.toHaveBeenCalled();
    });

    it('does not create the same observation twice: a live report of that type within 50 m is returned so it can be confirmed', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([dbReport({ id: 'existing', userId: 'someone-else', latitude: 51.50745, longitude: -0.1278 })]);
      const err: any = await service.create({ type: 'POOR_LIGHTING' as any, latitude: 51.5074, longitude: -0.1278 }, 'user-9').catch(e => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect(err.getResponse()).toMatchObject({ mine: false, existing: { id: 'existing' } });
      expect(err.getResponse().message).toMatch(/confirm it instead/);
      expect(prisma.hazardReport.create).not.toHaveBeenCalled();
    });

    it('says so when the existing one is your own', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([dbReport({ id: 'mine', userId: 'user-9', latitude: 51.5074, longitude: -0.1278 })]);
      const err: any = await service.create({ type: 'POOR_LIGHTING' as any, latitude: 51.5074, longitude: -0.1278 }, 'user-9').catch(e => e);
      expect(err.getResponse()).toMatchObject({ mine: true, message: 'You have already reported this here.' });
    });

    it('a candidate in the box but farther than 50 m is not a duplicate', async () => {
      prisma.hazardReport.findMany.mockResolvedValue([dbReport({ id: 'far', userId: 'x', latitude: 51.5074 + 0.0004, longitude: -0.1278 + 0.0004 })]); // about 60 m
      prisma.hazardReport.create.mockResolvedValue(dbReport());
      await service.create({ type: 'POOR_LIGHTING' as any, latitude: 51.5074, longitude: -0.1278 }, 'user-9');
      expect(prisma.hazardReport.create).toHaveBeenCalled();
    });

    it('only looks for duplicates among live, visible reports of the same type', async () => {
      prisma.hazardReport.create.mockResolvedValue(dbReport());
      await service.create({ type: 'OBSTRUCTED_PATH' as any, latitude: 1, longitude: 2 }, 'user-9');
      const where = prisma.hazardReport.findMany.mock.calls[0][0].where;
      expect(where).toMatchObject({ type: 'OBSTRUCTED_PATH', moderation: 'VISIBLE' });
    });
  });

  describe('confirm', () => {
    it('rejects an unknown report, a hidden one, and one about what people did, all as not found', async () => {
      prisma.hazardReport.findUnique.mockResolvedValueOnce(null);
      await expect(service.confirm('missing', 'user-2', HERE)).rejects.toBeInstanceOf(NotFoundException);
      prisma.hazardReport.findUnique.mockResolvedValueOnce(visible({ moderation: 'HIDDEN' }));
      await expect(service.confirm('r', 'user-2', HERE)).rejects.toBeInstanceOf(NotFoundException);
      prisma.hazardReport.findUnique.mockResolvedValueOnce(visible({ type: 'THEFT_REPORTED' }));
      await expect(service.confirm('r', 'user-2', HERE)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('refuses to let the reporter confirm their own report', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(visible());
      await expect(service.confirm('report-1', 'user-1', HERE)).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.hazardConfirmation.create).not.toHaveBeenCalled();
    });

    it('a NEW account cannot confirm yet', async () => {
      const now = new Date('2026-12-09T10:00:00Z');
      prisma.hazardReport.findUnique.mockResolvedValue(visible());
      prisma.user.findUnique.mockResolvedValue({ createdAt: new Date(now.getTime() - 3600_000) });
      await expect(service.confirm('report-1', 'user-2', HERE, now)).rejects.toThrow(/too new/);
      expect(prisma.hazardConfirmation.create).not.toHaveBeenCalled();
    });

    it('limits how many a person can confirm in a day', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(visible());
      prisma.hazardConfirmation.count.mockResolvedValue(HAZARD_CONFIRM_PER_DAY);
      await expect(service.confirm('report-1', 'user-2', HERE)).rejects.toMatchObject({ status: 429 });
    });

    it('you must be NEAR the place to confirm it, and the position is not stored', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(visible());
      await expect(service.confirm('report-1', 'user-2', { latitude: 51.52, longitude: -0.1278 })).rejects.toThrow(/near this place/); // about 2 km
      expect(prisma.hazardConfirmation.create).not.toHaveBeenCalled();
      prisma.hazardConfirmation.create.mockResolvedValue({ id: 'c1' });
      prisma.hazardReport.update.mockResolvedValue(dbReport({ _count: { confirmations: 1 } }));
      await service.confirm('report-1', 'user-2', { latitude: 51.5080, longitude: -0.1278 }); // about 70 m
      expect(JSON.stringify(prisma.hazardConfirmation.create.mock.calls[0][0])).not.toMatch(/51\.5080/);
    });

    it('turns a duplicate confirmation into a conflict instead of a second count', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(visible());
      prisma.hazardConfirmation.create.mockRejectedValue(dup());
      await expect(service.confirm('report-1', 'user-2', HERE)).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.hazardReport.update).not.toHaveBeenCalled();
    });

    it('re-arms the expiry from now when a confirmation extends it', async () => {
      const soon = new Date(Date.now() + 1 * DAY_MS);
      prisma.hazardReport.findUnique.mockResolvedValue(visible({ expiresAt: soon }));
      prisma.hazardConfirmation.create.mockResolvedValue({ id: 'c1' });
      prisma.hazardReport.update.mockResolvedValue(dbReport({ _count: { confirmations: 1 } }));
      await service.confirm('report-1', 'user-2', HERE);
      expect(prisma.hazardReport.update.mock.calls[0][0].data.expiresAt.getTime()).toBeGreaterThan(soon.getTime());
    });

    it('never shortens an expiry that is already further out', async () => {
      const farOut = new Date(Date.now() + 500 * DAY_MS);
      prisma.hazardReport.findUnique.mockResolvedValue(visible({ type: 'OBSTRUCTED_PATH', expiresAt: farOut }));
      prisma.hazardConfirmation.create.mockResolvedValue({ id: 'c1' });
      prisma.hazardReport.update.mockResolvedValue(dbReport({ _count: { confirmations: 1 } }));
      await service.confirm('report-1', 'user-2', HERE);
      expect(prisma.hazardReport.update.mock.calls[0][0].data.expiresAt).toEqual(farOut);
    });

    it('writes the confirmation and the expiry in one transaction', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(visible({ expiresAt: new Date() }));
      prisma.hazardConfirmation.create.mockResolvedValue({ id: 'c1' });
      prisma.hazardReport.update.mockResolvedValue(dbReport({ _count: { confirmations: 3 } }));
      const result = await service.confirm('report-1', 'user-2', HERE);
      expect(prisma.$transaction).toHaveBeenCalledOnce();
      expect(result.confirmationCount).toBe(3);
      expect(result.influencesRouting).toBe(true);
    });
  });

  describe('flag', () => {
    it('is not found for an unknown report, and you cannot flag your own', async () => {
      prisma.hazardReport.findUnique.mockResolvedValueOnce(null);
      await expect(service.flag('x', 'u2', 'inaccurate')).rejects.toBeInstanceOf(NotFoundException);
      prisma.hazardReport.findUnique.mockResolvedValueOnce(visible());
      await expect(service.flag('report-1', 'user-1', 'inaccurate')).rejects.toBeInstanceOf(ConflictException);
    });

    it('a new account cannot flag (a fresh account would be the cheapest way to hide a true report)', async () => {
      const now = new Date('2026-12-09T10:00:00Z');
      prisma.hazardReport.findUnique.mockResolvedValue(visible());
      prisma.user.findUnique.mockResolvedValue({ createdAt: new Date(now.getTime() - 3600_000) });
      await expect(service.flag('report-1', 'u2', 'abusive', now)).rejects.toThrow(/too new/);
    });

    it('limits how many a person can flag in a day', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(visible());
      prisma.hazardFlag.count.mockResolvedValue(HAZARD_FLAG_PER_DAY);
      await expect(service.flag('report-1', 'u2', 'abusive')).rejects.toMatchObject({ status: 429 });
    });

    it('records the flag, and hides the report only at the threshold, without saying whether it did', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(visible());
      prisma.hazardFlag.create.mockResolvedValue({});
      prisma.hazardFlag.count.mockResolvedValueOnce(0).mockResolvedValueOnce(HAZARD_HIDE_AT_FLAGS - 1);
      expect(await service.flag('report-1', 'u2', 'inaccurate')).toEqual({ flagged: true });
      expect(prisma.hazardReport.update).not.toHaveBeenCalled();
      prisma.hazardFlag.count.mockResolvedValueOnce(0).mockResolvedValueOnce(HAZARD_HIDE_AT_FLAGS);
      expect(await service.flag('report-1', 'u3', 'abusive')).toEqual({ flagged: true });
      expect(prisma.hazardReport.update).toHaveBeenCalledWith({ where: { id: 'report-1' }, data: { moderation: 'HIDDEN' } });
    });

    it('a second flag from the same person is a conflict and does not count twice', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(visible());
      prisma.hazardFlag.create.mockRejectedValue(dup());
      await expect(service.flag('report-1', 'u2', 'inaccurate')).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.hazardReport.update).not.toHaveBeenCalled();
    });

    it('does not re-hide a report that is already hidden', async () => {
      prisma.hazardReport.findUnique.mockResolvedValue(visible({ moderation: 'HIDDEN' }));
      prisma.hazardFlag.create.mockResolvedValue({});
      prisma.hazardFlag.count.mockResolvedValueOnce(0).mockResolvedValueOnce(HAZARD_HIDE_AT_FLAGS + 2);
      await service.flag('report-1', 'u9', 'other');
      expect(prisma.hazardReport.update).not.toHaveBeenCalled();
    });
  });

  describe('what is served', () => {
    it('a list and a nearby query only ever ask for live, VISIBLE reports of conditions of a place', async () => {
      await service.findAll();
      await service.nearby({ lat: 0, lng: 0 });
      for (const call of prisma.hazardReport.findMany.mock.calls) {
        expect(call[0].where).toMatchObject({ moderation: 'VISIBLE' });
        expect(call[0].where.type.in.sort()).toEqual(['BROKEN_INFRASTRUCTURE', 'OBSTRUCTED_PATH', 'OTHER', 'POOR_LIGHTING', 'UNSAFE_CROSSING']);
      }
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
