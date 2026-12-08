import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { dueAt, nextDue, profilePaused, reviewState, type ReviewState } from './reconfirm';

export interface ContactReviewRow {
  id: string;
  name: string;
  state: ReviewState;
  /** When the person is next asked to confirm this contact. */
  dueAt: string;
  /** When they last said "still right" (or, never having been asked, when the contact agreed). */
  lastConfirmedAt: string;
  /** Medical details this contact may read, after an alert, once they respond. Empty if none. */
  profileFields: string[];
  /** Those details are paused because this contact has gone a month past its date unconfirmed. They return the moment it is confirmed. */
  profilePaused: boolean;
}

export interface ContactReview {
  /** Whether alerts carry the person's position (their own setting). Shown so the screen can say what a contact receives. */
  alertsIncludePosition: boolean;
  contacts: ContactReviewRow[];
  /** How many need a look now: due soon or overdue. */
  needReview: number;
}

/**
 * Re-confirming who can reach you (PRO-8, docs/specs/CONSENT_RECONFIRMATION.md). The PERSON is asked, per contact, "still right?", with what that contact receives
 * in front of them. An unanswered question never stops an alert; it pauses the optional medical-details grant after a month.
 */
@Injectable()
export class ContactReviewService {
  constructor(private readonly prisma: PrismaService) {}

  private live(userId: string) {
    return { userId, removedAt: null, consent: { is: { revokedAt: null } } } as const;
  }

  async review(userId: string, now: Date = new Date()): Promise<ContactReview> {
    const [contacts, user, shares] = await Promise.all([
      this.prisma.trustedContact.findMany({ where: this.live(userId), include: { consent: true }, orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.user.findUnique({ where: { id: userId }, select: { shareLocationOnSos: true } }),
      this.prisma.profileShare.findMany({ where: { userId, revokedAt: null }, select: { contactId: true, field: true } }),
    ]);
    const rows = contacts.flatMap(c => {
      if (!c.consent) return [];
      const dates = c.consent;
      const fields = shares.filter(s => s.contactId === c.id).map(s => s.field as string);
      return [{
        id: c.id, name: c.name, state: reviewState(dates, now), dueAt: dueAt(dates).toISOString(),
        lastConfirmedAt: (dates.reconfirmedAt ?? dates.grantedAt).toISOString(),
        profileFields: fields, profilePaused: fields.length > 0 && profilePaused(dates, now),
      }];
    });
    return { alertsIncludePosition: user?.shareLocationOnSos ?? false, contacts: rows, needReview: rows.filter(r => r.state !== 'ok').length };
  }

  /** "Still right": for one contact. 404 for anyone else's, a removed one, or one who has not agreed: the same answer. */
  async reconfirm(userId: string, contactId: string, now: Date = new Date()): Promise<void> {
    const c = await this.prisma.trustedContact.findFirst({ where: { ...this.live(userId), id: contactId }, select: { id: true, consentId: true } });
    if (!c?.consentId) throw new NotFoundException();
    await this.prisma.$transaction([
      this.prisma.consentRecord.update({ where: { id: c.consentId }, data: { reconfirmedAt: now, reconfirmDueAt: nextDue(now) } }),
      this.prisma.auditLog.create({ data: { actorId: userId, action: 'contact.reconfirmed', subjectType: 'TrustedContact', subjectId: c.id, metadata: {} } }),
    ]);
  }

  /** "Everyone is still right." Returns how many were confirmed. */
  async reconfirmAll(userId: string, now: Date = new Date()): Promise<number> {
    const contacts = await this.prisma.trustedContact.findMany({ where: this.live(userId), select: { id: true, consentId: true } });
    const ids = contacts.flatMap(c => (c.consentId ? [c.consentId] : []));
    if (ids.length === 0) return 0;
    await this.prisma.$transaction([
      this.prisma.consentRecord.updateMany({ where: { id: { in: ids } }, data: { reconfirmedAt: now, reconfirmDueAt: nextDue(now) } }),
      this.prisma.auditLog.createMany({ data: contacts.map(c => ({ actorId: userId, action: 'contact.reconfirmed', subjectType: 'TrustedContact', subjectId: c.id, metadata: {} })) }),
    ]);
    return ids.length;
  }
}
