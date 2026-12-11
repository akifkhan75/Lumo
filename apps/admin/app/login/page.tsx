'use client';

import { useActionState } from 'react';
import { signIn } from '../actions';

/** Operator sign-in: email, password and the authenticator code. The token it gets back is set as an httpOnly cookie by the server action; it never touches client script. */
export default function LoginPage() {
  const [error, action] = useActionState(signIn, null);
  return (
    <main>
      <h1>Lumo Operator Console</h1>
      <p className="note">Staff sign-in. This is not the app.</p>
      <form action={action}>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        <label htmlFor="totp">Authenticator code</label>
        <input id="totp" name="totp" inputMode="numeric" pattern="\d{6}" maxLength={6} required />
        {error ? <p className="err" role="alert">{error}</p> : null}
        <div className="actions">
          <button className="primary" type="submit">Sign in</button>
        </div>
      </form>
    </main>
  );
}
