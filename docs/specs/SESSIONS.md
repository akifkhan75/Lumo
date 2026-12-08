# Sessions: staying signed in (KI-4)

> **Status: built; never run on a device.** A short access token plus a rotating refresh token, so a person is not quietly signed out, and a stolen login can be ended.
> Before this, the login token lasted 7 days and then dropped the person on a login screen, with no way to renew it.

## The shape

| Token                        | Lifetime                                      | Where it lives                                     | What it is                                          |
| ---------------------------- | --------------------------------------------- | -------------------------------------------------- | --------------------------------------------------- |
| **Access token** (JWT)       | **1 hour**                                    | memory and the keystore                            | proves who is asking; sent on every request         |
| **Refresh token**            | **90 days, sliding**, and **1 year absolute** | the keystore only; the server keeps a SHA-256 hash | opaque, 256 random bits; trades for a new pair      |
| **Emergency token** (PLAT-4) | 30 days, re-minted on use                     | the keystore                                       | unchanged: an SOS never depends on any of the above |

- **Signing in** (login or signup) returns both tokens and starts a **family**: one login on one phone.
- **Refreshing** (`POST /api/v1/auth/refresh`, public: the refresh token is the credential) returns a **new** access token and a **new** refresh token, and uses the old one up. Each use
  extends the 90 days; nothing extends past a year from sign-in.
- **A used refresh token presented again** is replay: a copied token, or a backup restored over a phone that had moved on. Inside a **30 second grace** it is read as the honest retry of an answer
  that was lost on the way (the phone never got the new token), and gets a fresh one. After the grace, **the whole family is revoked**, which ends that login wherever it was copied, including the
  honest holder, who signs in again. Other logins of the same person (other phones) are untouched.
- **Signing out** (`POST /api/v1/auth/logout`, always 204, the same for a token that never existed) revokes the family, so a copied refresh token dies with the logout.
- Every failure of a refresh is **the same 401**, so nothing is learnt about which tokens exist. Used tokens are kept a week, so reuse can still be recognised, and then deleted.

## What the app does

- A request that gets a **401 on the login token** triggers **one** renewal, shared by every request that failed at the same moment, and is **retried once** with the new token. A request still in flight with
  the token that was just replaced is retried with the new one, without another renewal. A retry that fails again is returned as the 401 it is. The emergency token, and requests with no token, are never renewed.
- **Being offline is never being signed out.** If the renewal cannot reach the server it throws a network error, the refresh token is kept, and the session stays. Only a **401 or 403 from the refresh
  call itself** (unknown, used, revoked or expired) forgets the refresh token and lets the 401 stand, which is what signs the person out.
- The new refresh token is **saved before the new access token is used**, so a phone killed halfway still holds a token the server accepts.
- On launch, a stored access token is restored as before; with **only** a refresh token left, the session is renewed at once.
- Signing out clears the in-memory login **first and synchronously**, then ends the family on the server (bounded to two seconds, and unable to hold up or fail a logout), then clears both stored tokens.
- The login screens **no longer start with `josim@example.com` / `password`** filled in.

## The limits

- **A refresh token is as good as a password for 90 days.** It sits in the platform keystore (not backed up off the phone, `WHEN_UNLOCKED`); anyone who can read the keystore has it. Revoking on sign-out and on replay
  is the mitigation, not a cure.
- **An honest phone can be signed out by a stolen token's replay** (a thief who uses the copy first makes the real phone's next refresh a replay). That is the intended trade: ending a stolen login beats keeping it.
- **A lost new refresh token** (the answer arrived, the save failed) means the next refresh is a replay beyond the grace, and the person signs in again. Rare, and safe.
- **There is no "sign out everywhere"** and no list of a person's logins yet; changing a password does not revoke other logins (there is no password change yet).
- **Existing builds** that predate this get no refresh token: they now expire after **1 hour** instead of 7 days, so they must be updated (only development builds exist).
- Access tokens are **stateless**: revoking a family stops renewal, but an access token already issued works until its hour is up.
- **Not verified on a device**; and a long offline stretch ends with the person using cached data until they next reach the server.

## Tests

`auth-refresh.e2e-spec.ts` (both tokens returned and only a hash stored; a one-hour access token; rotation and the family; a chain of refreshes; a retry inside the grace; replay after it ends the whole login including the
newest token; another login untouched; every failure the same 401; expired, past the absolute age and deleted-account refusals; sliding expiry; pruning after a week; shape checks; logout and its idempotence) ·
`renewal.spec.ts` (renew once and retry the same request; one renewal for simultaneous failures; the superseded token; null means the original 401; a failed renewal is a network error, never a 401; one retry only; no renewal
for the emergency token, no token, or login; no refresher means no change; the 204 endpoints) · `sessionRenewal.test.ts` (both tokens saved; an old server; silent renewal end to end; session over; offline stays signed in;
no refresh token; one refresh for two failures; the emergency path; restore from a refresh token alone; sign-out ends the family and cannot be held up) · `authComponents.test.tsx` (no prefilled credentials; empty fields are refused).
