import "server-only";
import { db } from "./db";
import { LOGIN_LOCK_MINUTES, LOGIN_MAX_FAILURES, LOGIN_MAX_FAILURES_ANY_ADDRESS } from "./constants";

// Locks after wrong passwords, counted two ways:
//  - per account AND internet address (SignInFailure table): 5 in a row lock that account from
//    that address only. Someone guessing from their own device cannot lock out the real user.
//  - per account from anywhere (failedLogins / lockedUntil on User and Admin): 20 in a row lock
//    the account everywhere, which stops guessing spread over many addresses.
// A correct password clears both counts. An admin's Unlock clears them without touching the password.

export type AccountKind = "user" | "admin";
type Account = { id: string; failedLogins: number; lockedUntil: Date | null };

const rowId = (kind: AccountKind, id: string, ip: string) => `${kind}:${id}|${ip}`;
const lockUntil = () => new Date(Date.now() + LOGIN_LOCK_MINUTES * 60_000);

/** When the account is locked for this address (or everywhere), the time the lock ends; else null. */
export async function lockedUntil(kind: AccountKind, account: Account, ip: string): Promise<Date | null> {
  const now = new Date();
  if (account.lockedUntil && account.lockedUntil > now) return account.lockedUntil;
  const row = await db.signInFailure.findUnique({ where: { id: rowId(kind, account.id, ip) } });
  return row?.lockedUntil && row.lockedUntil > now ? row.lockedUntil : null;
}

/** Records a wrong password. Returns how many in a row from this address and any lock it caused. */
export async function recordFailure(kind: AccountKind, account: Account, ip: string) {
  const id = rowId(kind, account.id, ip);
  const row = await db.signInFailure.upsert({
    where: { id },
    create: { id, account: `${kind}:${account.id}`, failures: 1 },
    update: { failures: { increment: 1 } },
  });
  const addressLock = row.failures >= LOGIN_MAX_FAILURES;
  if (addressLock) await db.signInFailure.update({ where: { id }, data: { failures: 0, lockedUntil: lockUntil() } });

  const total = account.failedLogins + 1;
  const everywhere = total >= LOGIN_MAX_FAILURES_ANY_ADDRESS;
  const data = { failedLogins: everywhere ? 0 : total, lockedUntil: everywhere ? lockUntil() : account.lockedUntil };
  if (kind === "user") await db.user.update({ where: { id: account.id }, data });
  else await db.admin.update({ where: { id: account.id }, data });

  // Now and then, clear out old rows so the table stays small.
  if (Math.random() < 0.01) {
    await db.signInFailure.deleteMany({ where: { updatedAt: { lt: new Date(Date.now() - 86_400_000) } } }).catch(() => undefined);
  }
  return { failures: row.failures, lock: everywhere ? "everywhere" as const : addressLock ? "address" as const : null };
}

/** After a correct password: start counting from zero again. */
export async function clearFailures(kind: AccountKind, account: Account, ip: string) {
  await db.signInFailure.deleteMany({ where: { id: rowId(kind, account.id, ip) } });
  if (account.failedLogins || account.lockedUntil) {
    const data = { failedLogins: 0, lockedUntil: null };
    if (kind === "user") await db.user.update({ where: { id: account.id }, data });
    else await db.admin.update({ where: { id: account.id }, data });
  }
}

/** Admin's Unlock: removes every lock on the account, from every address. */
export async function unlockAccount(kind: AccountKind, id: string) {
  await db.signInFailure.deleteMany({ where: { account: `${kind}:${id}` } });
  const data = { failedLogins: 0, lockedUntil: null };
  if (kind === "user") await db.user.update({ where: { id }, data });
  else await db.admin.update({ where: { id }, data });
}

/** Is the account locked anywhere right now? For the admin's user list. */
export async function lockedAccounts(kind: AccountKind, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.signInFailure.findMany({
    where: { account: { in: ids.map((id) => `${kind}:${id}`) }, lockedUntil: { gt: new Date() } },
    select: { account: true },
  });
  return new Set(rows.map((r) => r.account.slice(kind.length + 1)));
}
