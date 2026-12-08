import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PiiCipher } from '../crypto/pii-cipher';
import { getProfileSharingRegions } from '../config/env';
import { PROFILE_FIELDS, type ProfileFieldName } from './dto/profile.dto';
import { profilePaused } from '../trusted-contacts/reconfirm';

/** How long after an incident closes a contact may still read (decision 3, docs/specs/EMERGENCY_PROFILE.md). */
export const PROFILE_TAIL_MS = 2 * 60 * 60 * 1000;

export interface SharedProfile {
  from: string;
  fields: { field: ProfileFieldName; value: string; /** When the owner last changed it; null if not known. */ enteredAt: string | null }[];
  /** Said on the screen with the values: the profile is the owner's own entry and nothing checks it. */
  notVerified: true;
}

/**
 * PRO-6, the rules in docs/specs/EMERGENCY_PROFILE.md. The ones that live here:
 *  1. default nobody: no ProfileShare row, no read.
 *  3. only a linked, agreed contact, who was alerted, who pressed "I'm responding", on a REAL incident that is active or closed < 2 h ago.
 *  5. revoking sets `revokedAt` and sends nothing to anyone.
 *  6. every read is logged with field NAMES.
 * `readForIncident` answers 404 for every reason it may not answer, so a contact cannot tell "nothing shared" from "no such incident".
 */
@Injectable()
export class ProfileService {
  constructor(private prisma: PrismaService, private cipher: PiiCipher) {}

  /** The feature exists only when a market is switched on. Owner routes: any market on. Reads: the incident's own market. */
  private anyMarketOn(): boolean { return getProfileSharingRegions().length > 0; }
  private marketOn(regionProfileId: string): boolean { return getProfileSharingRegions().includes(regionProfileId.toUpperCase()); }

  // ------------------------------------------------------------------ the owner

  async sharing(userId: string) {
    if (!this.anyMarketOn()) throw new NotFoundException();
    const rows = await this.prisma.profileShare.findMany({ where: { userId, revokedAt: null }, orderBy: { grantedAt: 'asc' } });
    const byContact = new Map<string, ProfileFieldName[]>();
    for (const r of rows) byContact.set(r.contactId, [...(byContact.get(r.contactId) ?? []), r.field]);
    // Which of them are paused because that contact has gone a month unconfirmed (PRO-8): shown, so the owner knows why a contact sees nothing.
    const consents = await this.prisma.trustedContact.findMany({ where: { id: { in: [...byContact.keys()] }, userId }, select: { id: true, consent: { select: { grantedAt: true, reconfirmedAt: true, reconfirmDueAt: true } } } });
    const paused = new Set(consents.filter(c => c.consent && profilePaused(c.consent, new Date())).map(c => c.id));
    return { sharing: [...byContact].map(([contactId, fields]) => ({ contactId, fields, paused: paused.has(contactId) })) };
  }

  /** Replace the fields shared with one contact. Only a linked contact who has agreed can be given anything. */
  async setSharing(userId: string, contactId: string, fields: ProfileFieldName[]) {
    if (!this.anyMarketOn()) throw new NotFoundException();
    const contact = await this.prisma.trustedContact.findFirst({
      where: { id: contactId, userId, removedAt: null, linkedUserId: { not: null }, consent: { is: { revokedAt: null } } },
      select: { id: true },
    });
    if (!contact) throw new NotFoundException();
    const now = new Date();
    await this.prisma.$transaction(async tx => {
      await tx.profileShare.updateMany({ where: { userId, contactId, revokedAt: null, field: { notIn: fields } }, data: { revokedAt: now } });
      const have = new Set((await tx.profileShare.findMany({ where: { userId, contactId, revokedAt: null }, select: { field: true } })).map(r => r.field));
      for (const f of fields) if (!have.has(f)) await tx.profileShare.create({ data: { userId, contactId, field: f } });
    });
    return this.sharing(userId);
  }

  /** Stop sharing with everyone, at once. Nobody is told. */
  async revokeAll(userId: string) {
    if (!this.anyMarketOn()) throw new NotFoundException();
    await this.prisma.profileShare.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  /** Who has read what, when: field names only, never values. */
  async access(userId: string) {
    if (!this.anyMarketOn()) throw new NotFoundException();
    const rows = await this.prisma.profileAccess.findMany({ where: { ownerId: userId }, orderBy: { at: 'desc' }, take: 100 });
    const viewers = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map(r => r.viewerId))] } }, select: { id: true, fullName: true } });
    const name = new Map(viewers.map(v => [v.id, v.fullName]));
    return { reads: rows.map(r => ({ viewer: name.get(r.viewerId) ?? 'A contact', incidentId: r.incidentId, fields: r.fields, at: r.at })) };
  }

  // ----------------------------------------------------------------- a contact

  async readForIncident(viewerId: string, incidentId: string, now: Date = new Date()): Promise<SharedProfile> {
    const inc = await this.prisma.emergencyIncident.findUnique({
      where: { id: incidentId },
      select: { userId: true, mode: true, state: true, closedAt: true, regionProfileId: true, user: { select: { fullName: true } } },
    });
    if (!inc || inc.mode !== 'real' || !this.marketOn(inc.regionProfileId)) throw new NotFoundException();
    // Active, or CLOSED a short while ago. A cancelled alert (a false alarm) opens nothing.
    const active = inc.state !== 'CLOSED' && inc.state !== 'CANCELLED';
    const inTail = inc.state === 'CLOSED' && inc.closedAt !== null && now.getTime() - inc.closedAt.getTime() <= PROFILE_TAIL_MS;
    if (!active && !inTail) throw new NotFoundException();

    const contact = await this.prisma.trustedContact.findFirst({
      where: { userId: inc.userId, linkedUserId: viewerId, removedAt: null, consent: { is: { revokedAt: null } } },
      select: { id: true, consent: { select: { grantedAt: true, reconfirmedAt: true, reconfirmDueAt: true } } },
    });
    if (!contact) throw new NotFoundException();
    // PRO-8: a contact whose confirmation has gone a month unanswered gets no medical details until the owner confirms them again. Their ALERTS are never affected.
    if (contact.consent && profilePaused(contact.consent, now)) throw new NotFoundException();

    // Alerted: Lumo really sent this contact an alert. And responding: THEY pressed it, not a link holder, not another contact.
    const alerted = await this.prisma.notificationAttempt.findFirst({
      where: { incidentId, recipientId: contact.id, purpose: 'ALERT', OR: [{ sentAt: { not: null } }, { deliveredAt: { not: null } }, { acknowledgedAt: { not: null } }] },
      select: { id: true },
    });
    const responding = await this.prisma.incidentResponder.findUnique({ where: { incidentId_contactId: { incidentId, contactId: contact.id } } });
    if (!alerted || !responding || responding.withdrawnAt) throw new NotFoundException();

    const granted = await this.prisma.profileShare.findMany({ where: { userId: inc.userId, contactId: contact.id, revokedAt: null }, select: { field: true } });
    const fields = PROFILE_FIELDS.filter(f => granted.some(g => g.field === f));
    if (fields.length === 0) throw new NotFoundException();

    const user = await this.prisma.user.findUnique({ where: { id: inc.userId }, select: { bloodType: true, allergies: true, bloodTypeEnteredAt: true, allergiesEnteredAt: true } });
    const out: SharedProfile['fields'] = [];
    for (const field of fields) {
      const value = this.cipher.decryptNullable(user?.[field] ?? null, { model: 'User', column: field, rowId: inc.userId });
      if (value) out.push({ field, value, enteredAt: (field === 'bloodType' ? user?.bloodTypeEnteredAt : user?.allergiesEnteredAt)?.toISOString() ?? null });
    }
    if (out.length === 0) throw new NotFoundException(); // granted, but the owner has entered nothing: same answer, and not a read
    await this.prisma.profileAccess.create({ data: { ownerId: inc.userId, viewerId, incidentId, fields: out.map(o => o.field) } });
    return { from: inc.user.fullName, fields: out, notVerified: true };
  }
}
