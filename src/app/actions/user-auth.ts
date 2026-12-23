"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatTime, LOGIN_LOCK_MINUTES } from "@/lib/constants";
import { checkPasswordStrength, protectPassword, verifyPassword } from "@/lib/passwords";
import { parseLoginId, phoneCandidates, userLabel } from "@/lib/contact";
import { securityEvent } from "@/lib/security";
import { requestInfo } from "@/lib/request-info";
import { clearFailures, lockedUntil, recordFailure } from "@/lib/sign-in-guard";
import { getQuizSite } from "@/lib/site";
import { clearSession, createSession, readSession } from "@/lib/session";

export type FormState = { error?: string; ok?: string } | undefined;

// A real bcrypt hash of a random string. Checking against it when no account matches keeps
// the response time the same, so timing does not reveal which emails or phone numbers exist.
const DUMMY_HASH = "$2b$10$IHuKHVv0G5npWUjC9TZsH.2xrvSJSnb.hgPC0xRi0OYeLlR3igphq";

const loginSchema = z.object({
  login: z.string().trim().min(1, "Enter your email address or phone number.").max(254),
  password: z.string().min(1, "Enter your password.").max(64),
});

export async function loginUser(_: FormState, form: FormData): Promise<FormState> {
  const site = await getQuizSite();
  if (!site.open) {
    await securityEvent({ type: "USER_LOGIN", success: false, portal: "quiz", detail: "Quiz site is closed" });
    return { error: site.message! };
  }
  const parsed = loginSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { password } = parsed.data;
  const key = parseLoginId(parsed.data.login);
  if (!key) return { error: "Enter a valid email address, or a phone number using digits only." };

  let user = null;
  if ("email" in key) user = await db.user.findUnique({ where: key });
  else {
    // Exact number first, then the same number with or without the usual country code.
    const tries = phoneCandidates(key.phone, process.env.DEFAULT_COUNTRY_CODE);
    const found = await db.user.findMany({ where: { phone: { in: tries } } });
    user = tries.map((t) => found.find((u) => u.phone === t)).find(Boolean) ?? null;
  }
  const generic = "That email or phone number and password don't match our records. Check them and try again.";
  const label = userLabel({ name: user?.name, ...key });
  const event = (success: boolean, detail: string, type: "USER_LOGIN" | "ACCOUNT_LOCKED" = "USER_LOGIN") =>
    securityEvent({ type, success, portal: "quiz", account: user ? `user:${user.id}` : undefined, label, detail });
  if (!user || !user.active) {
    await verifyPassword(password, DUMMY_HASH);
    await event(false, user ? "Account is deactivated" : "No account with these details");
    return { error: generic };
  }
  const ip = (await requestInfo()).ip ?? "unknown";
  const locked = await lockedUntil("user", user, ip);
  if (locked) {
    await event(false, "Account is locked");
    return { error: `Too many wrong passwords. Try again after ${formatTime(locked)}, or ask your admin to unlock your account.` };
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    const { failures, lock } = await recordFailure("user", user, ip);
    await event(false, `Wrong password (${failures} in a row from this address)`);
    if (lock) await event(false, `Locked for ${LOGIN_LOCK_MINUTES} minutes ${lock === "address" ? "from this address" : "from every address"}`, "ACCOUNT_LOCKED");
    return { error: lock ? `Too many wrong passwords. Your account is locked for ${LOGIN_LOCK_MINUTES} minutes.` : generic };
  }
  // A starting password from an admin works only for a limited time.
  if (!user.passwordChangedAt && user.startingPasswordExpiresAt && user.startingPasswordExpiresAt < new Date()) {
    await event(false, "Starting password has expired");
    return { error: "Your starting password has expired. Ask your admin for a new one." };
  }
  await clearFailures("user", user, ip);
  await event(true, user.passwordChangedAt ? "Signed in" : "Signed in with the starting password");
  await createSession({ sub: user.id, kind: "user", ver: user.sessionVersion });
  redirect(user.passwordChangedAt ? "/quizzes" : "/account/password");
}

export async function logoutUser() {
  const s = await readSession("user");
  if (s) await securityEvent({ type: "LOGOUT", success: true, portal: "quiz", account: `user:${s.sub}` });
  await clearSession("user");
  redirect("/");
}

export async function changeUserPassword(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser({ allowStartingPassword: true });
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const event = (success: boolean, detail: string) =>
    securityEvent({ type: "PASSWORD_CHANGE", success, portal: "quiz", account: `user:${user.id}`, label: userLabel(user), detail });
  if (!(await verifyPassword(current, user.passwordHash))) {
    await event(false, "Current password was wrong");
    return { error: "Your current password is not right." };
  }
  const weak = checkPasswordStrength(next);
  if (weak) return { error: weak };
  if (next !== confirm) return { error: "The new passwords don't match." };
  if (next === current) return { error: "Choose a password different from the current one." };

  const updated = await db.user.update({
    where: { id: user.id },
    data: { ...(await protectPassword(next)), passwordChangedAt: new Date(), startingPasswordExpiresAt: null, sessionVersion: { increment: 1 } },
  });
  await event(true, user.passwordChangedAt ? "Changed" : "Set at first sign-in");
  // Changing the password signs out other devices; keep this one signed in.
  await createSession({ sub: user.id, kind: "user", ver: updated.sessionVersion });
  if (!user.passwordChangedAt) redirect("/quizzes");
  return { ok: "Password changed." };
}
