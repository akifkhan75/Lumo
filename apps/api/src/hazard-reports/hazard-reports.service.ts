import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { HazardType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateHazardReportDto } from './dto/create-hazard-report.dto';
import type { HazardFlagReason } from '@lumo/safety-domain';

// Decay times, the confirmation floor and the routing rule are policy shared with
// the device, so they live in @lumo/safety-domain. They used to be declared here
// (and the floor a second time in @lumo/types), where the device could not see
// them and the two copies could drift. hazard-type-parity.ts proves, at compile
// time, that the Prisma enum and that shared policy name the same types.
import {
  NEARBY_CANDIDATE_CAP, NEARBY_PAGE_DEFAULT, NEARBY_PAGE_MAX, NEARBY_RADIUS_DEFAULT_M, NEARBY_RADIUS_MAX_M, NEARBY_RADIUS_MIN_M,
  HAZARD_CONFIRM_PER_DAY, HAZARD_CONFIRM_RADIUS_M, HAZARD_CREATE_PER_DAY, HAZARD_CREATE_PER_HOUR, HAZARD_DUPLICATE_RADIUS_M, HAZARD_FLAG_PER_DAY, HAZARD_HIDE_AT_FLAGS, HAZARD_PUBLIC_TYPES,
  boundingBox, hazardConfidence, hazardDaysUntilEligible, hazardExpiresAt, hazardInfluencesRouting, haversineMetres,
} from '@lumo/safety-domain';

/** What may be served: not expired, not hidden by flags, and only conditions of a place (never what people did). */
const PUBLIC_LIVE = (now: Date): Prisma.HazardReportWhereInput => ({
  expiresAt: { gt: now },
  moderation: 'VISIBLE',
  type: { in: [...HAZARD_PUBLIC_TYPES] },
});

const DAY = 24 * 60 * 60 * 1000;

function parseCursor(raw: string): { at: number; id: string } {
  const [at, id] = raw.split('_');
  const ms = Number(at);
  if (!Number.isFinite(ms) || !id) throw new BadRequestException('cursor is not valid');
  return { at: ms, id };
}

/** findAll is unauthenticated-by-area and must never return the whole table. */
export const MAX_PAGE_SIZE = 200;
const DEFAULT_PAGE_SIZE = 50;

type ReportWithCount = Prisma.HazardReportGetPayload<{
  include: { _count: { select: { confirmations: true } } };
}>;

@Injectable()
export class HazardReportsService {
  constructor(private prisma: PrismaService) {}

  private expiryFor(type: HazardType, from: Date): Date {
    return new Date(hazardExpiresAt(type, from.getTime()));
  }

  private toApi(report: ReportWithCount) {
    const confirmationCount = report._count.confirmations;
    return {
      id: report.id,
      type: report.type,
      source: report.source,
      // No free text is served (KI-29): old rows keep theirs in the database, but it is not part of what the API says.
      coordinates: {
        latitude: report.latitude,
        longitude: report.longitude,
        accuracyMetres: report.accuracyMetres,
      },
      reportedAt: report.reportedAt.toISOString(),
      expiresAt: report.expiresAt.toISOString(),
      confirmationCount,
      // A lone community report is displayed but must not steer anything.
      // A verified source is trusted without community confirmation.
      influencesRouting: hazardInfluencesRouting(report.source, confirmationCount),
    };
  }

  /**
   * Live reports only. An expired report is not deleted — it stays for audit
   * and for the reporter's own history — but it is never served as current.
   */
  async findAll(options: { take?: number } = {}) {
    const take = Math.min(options.take ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    const reports = await this.prisma.hazardReport.findMany({
      where: PUBLIC_LIVE(new Date()),
      orderBy: { reportedAt: 'desc' },
      take,
      include: { _count: { select: { confirmations: true } } },
    });
    return reports.map(report => this.toApi(report));
  }

  /**
   * Live reports within `radiusM` of a point, newest first, with their distance, age and a confidence LABEL (docs/specs/HAZARD_NEARBY.md, PREV-2).
   * The database narrows by a bounding box; the exact distance is checked here. At most NEARBY_CANDIDATE_CAP reports in the box are examined, and if there were more the answer says
   * `truncated`: it never claims to have shown everything. A community report is an observation with an age and a count, never a score.
   */
  async nearby(q: { lat: number; lng: number; radiusM?: number; limit?: number; cursor?: string }, now: Date = new Date()) {
    const radiusM = Math.min(Math.max(Math.trunc(q.radiusM ?? NEARBY_RADIUS_DEFAULT_M), NEARBY_RADIUS_MIN_M), NEARBY_RADIUS_MAX_M);
    const limit = Math.min(Math.max(Math.trunc(q.limit ?? NEARBY_PAGE_DEFAULT), 1), NEARBY_PAGE_MAX);
    const centre = { latitude: q.lat, longitude: q.lng };
    const cursor = q.cursor ? parseCursor(q.cursor) : null;
    const box = boundingBox(centre, radiusM);

    const candidates = await this.prisma.hazardReport.findMany({
      where: {
        ...PUBLIC_LIVE(now),
        latitude: { gte: box.minLatitude, lte: box.maxLatitude },
        OR: box.longitudeRanges.map(([lo, hi]) => ({ longitude: { gte: lo, lte: hi } })),
      },
      orderBy: [{ reportedAt: 'desc' }, { id: 'desc' }],
      take: NEARBY_CANDIDATE_CAP + 1,
      include: { _count: { select: { confirmations: true } } },
    });
    const truncated = candidates.length > NEARBY_CANDIDATE_CAP;
    const inCircle = candidates.slice(0, NEARBY_CANDIDATE_CAP)
      .map(r => ({ r, distanceM: haversineMetres(centre, { latitude: r.latitude, longitude: r.longitude }) }))
      .filter(x => x.distanceM <= radiusM)
      .filter(x => !cursor || x.r.reportedAt.getTime() < cursor.at || (x.r.reportedAt.getTime() === cursor.at && x.r.id < cursor.id));

    const page = inCircle.slice(0, limit);
    const last = page[page.length - 1];
    return {
      radiusM,
      truncated,
      nextCursor: inCircle.length > limit && last ? `${last.r.reportedAt.getTime()}_${last.r.id}` : null,
      reports: page.map(({ r, distanceM }) => ({
        ...this.toApi(r),
        distanceM: Math.round(distanceM / 10) * 10,
        ageMinutes: Math.max(0, Math.floor((now.getTime() - r.reportedAt.getTime()) / 60_000)),
        confidence: hazardConfidence(r.source, r._count.confirmations),
      })),
    };
  }

  /** A new account cannot take part yet: accounts are free, so a fresh one is the cheapest way to fake a crowd. */
  private async assertEligible(userId: string, now: Date): Promise<void> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } });
    const wait = u ? hazardDaysUntilEligible(u.createdAt.getTime(), now.getTime()) : 0;
    if (wait > 0) throw new ForbiddenException(`Your account is too new to take part yet. Try again in ${wait} day${wait === 1 ? '' : 's'}.`);
  }

  private tooMany(what: string): never {
    throw new HttpException(`You have ${what} a lot recently. Try again later.`, HttpStatus.TOO_MANY_REQUESTS);
  }

  async create(data: CreateHazardReportDto, userId: string, now: Date = new Date()) {
    await this.assertEligible(userId, now);
    const [lastHour, lastDay] = await Promise.all([
      this.prisma.hazardReport.count({ where: { userId, createdAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) } } }),
      this.prisma.hazardReport.count({ where: { userId, createdAt: { gte: new Date(now.getTime() - DAY) } } }),
    ]);
    if (lastHour >= HAZARD_CREATE_PER_HOUR || lastDay >= HAZARD_CREATE_PER_DAY) this.tooMany('reported');

    // The same observation is not created twice: a live report of the same type within 50 m is returned instead, so the person can confirm it (if they are near and old enough an account).
    const box = boundingBox({ latitude: data.latitude, longitude: data.longitude }, HAZARD_DUPLICATE_RADIUS_M);
    const near = await this.prisma.hazardReport.findMany({
      where: {
        ...PUBLIC_LIVE(now), type: data.type,
        latitude: { gte: box.minLatitude, lte: box.maxLatitude },
        OR: box.longitudeRanges.map(([lo, hi]) => ({ longitude: { gte: lo, lte: hi } })),
      },
      include: { _count: { select: { confirmations: true } } },
      take: 20,
    });
    const dup = near.find(r => haversineMetres({ latitude: data.latitude, longitude: data.longitude }, { latitude: r.latitude, longitude: r.longitude }) <= HAZARD_DUPLICATE_RADIUS_M);
    if (dup) {
      throw new ConflictException({
        message: dup.userId === userId ? 'You have already reported this here.' : 'This has already been reported here. You can confirm it instead.',
        existing: this.toApi(dup),
        mine: dup.userId === userId,
      });
    }

    const report = await this.prisma.hazardReport.create({
      data: {
        type: data.type,
        // No free text is accepted (KI-29). The column is still required, so it holds an empty string.
        description: '',
        latitude: data.latitude,
        longitude: data.longitude,
        accuracyMetres: data.accuracyMetres ?? null,
        reportedAt: now,
        expiresAt: this.expiryFor(data.type, now),
        userId,
      },
      include: { _count: { select: { confirmations: true } } },
    });
    return this.toApi(report);
  }

  /**
   * Flag a report with a reason from a fixed list. Three DIFFERENT people hide it pending a review (it is never deleted, and there is no review tool yet: KI-158).
   * Hiding is deliberately cheap and restoring is not: a flag is a safety valve, and the cost of a wrongly hidden report is lower than the cost of a harmful one staying up.
   */
  async flag(reportId: string, userId: string, reason: HazardFlagReason, now: Date = new Date()) {
    const report = await this.prisma.hazardReport.findUnique({ where: { id: reportId }, select: { id: true, userId: true, moderation: true, reviewDecision: true } });
    if (!report) throw new NotFoundException('Hazard report not found');
    if (report.userId === userId) throw new ConflictException('You cannot flag your own report');
    await this.assertEligible(userId, now);
    if ((await this.prisma.hazardFlag.count({ where: { userId, createdAt: { gte: new Date(now.getTime() - DAY) } } })) >= HAZARD_FLAG_PER_DAY) this.tooMany('flagged');

    return this.prisma.$transaction(async tx => {
      try {
        await tx.hazardFlag.create({ data: { reportId, userId, reason } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('You have already flagged this report');
        throw error;
      }
      const flags = await tx.hazardFlag.count({ where: { reportId } });
      // The flagger is not told whether it was hidden: that would let someone probe how many flags a report has.
      // A report a person has already reviewed and restored is not hidden again by flags alone: a human decision outweighs three flags (they stay recorded, and show in the review queue).
      if (flags >= HAZARD_HIDE_AT_FLAGS && report.moderation === 'VISIBLE' && report.reviewDecision !== 'restored') await tx.hazardReport.update({ where: { id: reportId }, data: { moderation: 'HIDDEN' } });
      return { flagged: true };
    });
  }

  /**
   * A second person observing the same condition both raises the confirmation
   * count and re-arms the expiry: a condition confirmed today is current
   * today, regardless of when it was first reported.
   *
   * The reporter cannot confirm their own report, and the unique constraint on
   * (reportId, userId) means one person counts once however many times they
   * press the button.
   */
  async confirm(reportId: string, userId: string, at: { latitude: number; longitude: number }, now: Date = new Date()) {
    const existing = await this.prisma.hazardReport.findUnique({
      where: { id: reportId },
      select: { id: true, type: true, userId: true, expiresAt: true, latitude: true, longitude: true, moderation: true },
    });
    // A hidden report, or one about what people did, is not there as far as anyone confirming is concerned.
    if (!existing || existing.moderation !== 'VISIBLE' || !(HAZARD_PUBLIC_TYPES as readonly string[]).includes(existing.type)) {
      throw new NotFoundException('Hazard report not found');
    }
    if (existing.userId === userId) {
      throw new ConflictException('You cannot confirm your own report');
    }
    await this.assertEligible(userId, now);
    if ((await this.prisma.hazardConfirmation.count({ where: { userId, createdAt: { gte: new Date(now.getTime() - DAY) } } })) >= HAZARD_CONFIRM_PER_DAY) this.tooMany('confirmed');
    // You confirm a condition by standing in front of it. The position is checked and not kept: it is the device's own claim, so this raises the cost of faking a crowd; it is not proof.
    if (haversineMetres(at, { latitude: existing.latitude, longitude: existing.longitude }) > HAZARD_CONFIRM_RADIUS_M) {
      throw new ForbiddenException('You need to be near this place to confirm it.');
    }

    const reArmed = this.expiryFor(existing.type, now);

    return this.prisma.$transaction(async tx => {
      try {
        await tx.hazardConfirmation.create({ data: { reportId, userId } });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException('You have already confirmed this report');
        }
        throw error;
      }

      const report = await tx.hazardReport.update({
        where: { id: reportId },
        // Never shorten an expiry a longer-lived type already earned.
        data: {
          expiresAt: reArmed > existing.expiresAt ? reArmed : existing.expiresAt,
        },
        include: { _count: { select: { confirmations: true } } },
      });
      return this.toApi(report);
    });
  }
}
