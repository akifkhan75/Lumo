import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import * as api from '../services/apiService';

/**
 * How many of the person's contacts are due to be confirmed (PRO-8). Asked of the server at launch and whenever the app comes back to the front. A failure says nothing
 * (zero), and never hides a banner that was already showing: it keeps the last answer.
 */
export function useContactReview(): { needReview: number } {
  const [needReview, setNeedReview] = useState(0);
  useEffect(() => {
    let off = false;
    const load = () => { Promise.resolve(api.getContactReview()).then(r => { if (!off && r && typeof r.needReview === 'number') setNeedReview(r.needReview); }).catch(() => undefined); };
    load();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') load(); });
    return () => { off = true; sub.remove(); };
  }, []);
  return { needReview };
}
