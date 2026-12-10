import { useEffect, useState } from 'react';
import type { NearbyHazardReport } from '@lumo/types';
import type { Fix } from '../services/locationFormat';
import * as apiService from '../services/apiService';

/**
 * Community reports near the device, for the map. Fetched once per area (the fix rounded to ~1 km), never on every GPS tick. Any failure means "no pins": the map and the SOS path never depend on this.
 */
export function useNearbyHazards(fix: Fix | null, enabled: boolean): NearbyHazardReport[] {
  const [reports, setReports] = useState<NearbyHazardReport[]>([]);
  const cell = fix ? `${fix.latitude.toFixed(2)},${fix.longitude.toFixed(2)}` : null;
  useEffect(() => {
    if (!enabled || !fix) { setReports([]); return; }
    let live = true;
    // Promise.resolve().then: a synchronous throw or a non-promise return is also just "no pins".
    Promise.resolve()
      .then(() => apiService.getNearbyHazardReports({ latitude: fix.latitude, longitude: fix.longitude }))
      .then((page) => { if (live) setReports(Array.isArray(page?.reports) ? page.reports : []); })
      .catch(() => { if (live) setReports([]); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the ~1 km cell on purpose
  }, [cell, enabled]);
  return reports;
}
