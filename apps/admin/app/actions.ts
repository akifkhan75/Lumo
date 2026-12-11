'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { decideReport, login } from '../lib/api';
import { clearOperatorToken, operatorToken, setOperatorToken } from '../lib/session';

export async function signIn(_prev: string | null, form: FormData): Promise<string | null> {
  const email = String(form.get('email') ?? '').trim();
  const password = String(form.get('password') ?? '');
  const totp = String(form.get('totp') ?? '').trim();
  if (!email || !password || !totp) return 'Enter your email, password and the six-digit code.';
  const r = await login(email, password, totp);
  if (!r) return 'Those credentials were not accepted.';
  await setOperatorToken(r.token);
  redirect('/');
}

export async function signOut() {
  await clearOperatorToken();
  redirect('/login');
}

export async function decide(form: FormData) {
  const id = String(form.get('id') ?? '');
  const decision = String(form.get('decision') ?? '') === 'remove' ? 'remove' : 'restore';
  const note = String(form.get('note') ?? '').slice(0, 500);
  const token = await operatorToken();
  if (!token) redirect('/login');
  const r = await decideReport(token, id, decision, note);
  if (r.kind === 'unauthorized') redirect('/login');
  revalidatePath('/');
}
