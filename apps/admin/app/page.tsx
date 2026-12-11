import { redirect } from 'next/navigation';
import { getDigest, getMe, getQueue, type QueueItem } from '../lib/api';
import { labelForType } from '../lib/labels';
import { operatorToken } from '../lib/session';
import { decide, signOut } from './actions';

export const dynamic = 'force-dynamic';

function ReportCard({ item }: { item: QueueItem }) {
  const flags = Object.entries(item.flagsByReason).map(([r, n]) => `${n}× ${r}`).join(', ');
  return (
    <div className="card">
      <strong>{labelForType(item.type)}</strong>
      <div className="meta">Reported {item.reportedDaysAgo} day(s) ago · {item.confirmations} confirmation(s)</div>
      <div className="meta"><span className="flag">Flags:</span> {flags || 'none'}</div>
      {item.flaggers.looksCoordinated ? <div className="meta flag">The flaggers look coordinated — weigh this carefully.</div> : null}
      <div className="coord">Near {item.near.latitude.toFixed(3)}, {item.near.longitude.toFixed(3)} (rounded; the reporter is never shown)</div>
      <form action={decide} className="actions">
        <input type="hidden" name="id" value={item.id} />
        <input type="hidden" name="note" value="" />
        <button className="primary" name="decision" value="restore" type="submit">Restore</button>
        <button className="danger" name="decision" value="remove" type="submit">Remove</button>
      </form>
    </div>
  );
}

export default async function ReviewPage() {
  const token = await operatorToken();
  if (!token) redirect('/login');

  const me = await getMe(token);
  if (me.kind === 'unauthorized') redirect('/login');
  if (me.kind === 'unavailable') return <main><h1>Console unavailable</h1><p className="err">The API could not be reached. Nothing has changed.</p></main>;

  const digest = await getDigest(token);
  const queue = await getQueue(token); // 403 for a viewer

  return (
    <main>
      <header className="bar">
        <h1>Hazard review</h1>
        <form action={signOut}><button type="submit">Sign out {me.kind === 'ok' ? `(${me.data.email})` : ''}</button></form>
      </header>

      {digest.kind === 'ok' ? (
        <div className="digest">
          <div className="chip"><b>{digest.data.waiting}</b> waiting</div>
          <div className={`chip${digest.data.overdue > 0 ? ' overdue' : ''}`}><b>{digest.data.overdue}</b> overdue (&gt;{digest.data.maxAgeHours}h)</div>
          <div className="chip"><b>{digest.data.oldestHours ?? 0}</b> oldest, hours</div>
          <div className="chip"><b>{digest.data.coordinatedLooking}</b> look coordinated</div>
        </div>
      ) : null}

      <h2>Hidden reports</h2>
      {queue.kind === 'forbidden' ? (
        <p className="note">Your role can see the counts above, but not individual reports. A reviewer or higher can act on them.</p>
      ) : queue.kind === 'ok' ? (
        queue.data.length === 0 ? <p className="empty">Nothing is waiting. The queue is clear.</p> : queue.data.map((item) => <ReportCard key={item.id} item={item} />)
      ) : queue.kind === 'unauthorized' ? (
        redirect('/login')
      ) : (
        <p className="err">The queue could not be loaded. Nothing has changed.</p>
      )}
    </main>
  );
}
