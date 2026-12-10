import { HAZARD_SOURCE_LABELS, type NearbyHazardReport } from '@lumo/types';

/** "2 days ago" — an observation's age is as important as its content. */
export const describeAge = (iso: string): string => {
    const ms = Date.now() - new Date(iso).getTime();
    if (Number.isNaN(ms)) return 'reported at an unknown time';
    const minutes = Math.floor(ms / 60000);
    if (minutes < 1) return 'reported just now';
    if (minutes < 60) return `reported ${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `reported ${hours} hour${hours === 1 ? '' : 's'} ago`;
    const days = Math.floor(hours / 24);
    return `reported ${days} day${days === 1 ? '' : 's'} ago`;
};

export const CONFIDENCE_LINE = (r: NearbyHazardReport): string =>
    r.confidence === 'verified'
        ? `From a verified source (${HAZARD_SOURCE_LABELS[r.source] ?? r.source})`
        : r.confidence === 'confirmed'
          ? `Confirmed by ${r.confirmationCount} people`
          : r.confirmationCount === 0
            ? "One person's observation, not confirmed"
            : `${r.confirmationCount} confirmation${r.confirmationCount === 1 ? '' : 's'}, not enough to act on`;

export const distanceLabel = (m: number): string => (m < 1000 ? `${m} m away` : `${(m / 1000).toFixed(1)} km away`);

