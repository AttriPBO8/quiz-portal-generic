"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { resetPassword, setUserActive, unlockUser } from "@/app/actions/admin-users";
import { OnePassword } from "@/components/StartingPasswords";

type U = { id: string; name: string; email: string; phone: string; role: string; group: string; test: boolean; localAdmin: string; active: boolean; ownPassword: boolean; startingExpired: boolean; locked: boolean };

export function UsersTable({ users, showLocalAdmin, groupLabel }: { users: U[]; showLocalAdmin: boolean; groupLabel: string }) {
  const [notice, setNotice] = useState<Record<string, { text: string; password?: string }>>({});
  const [busy, start] = useTransition();
  const [menu, setMenu] = useState<string | null>(null);

  if (!users.length) return <p className="card px-4 py-8 text-center text-muted">No users match these filters.</p>;
  return (
    <div className="card overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>{groupLabel}</th>
            {showLocalAdmin && <th>Local Admin</th>}
            <th>Password</th><th>Status</th><th><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className={u.active ? "" : "opacity-60"}>
              <td className="font-medium">{u.name}{u.test && <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">Test</span>}</td>
              <td className="break-all">{u.email}</td><td className="tabular-nums">{u.phone}</td><td>{u.role}</td><td>{u.group}</td>
              {showLocalAdmin && <td>{u.localAdmin}</td>}
              <td className="whitespace-nowrap">
                <div>{u.ownPassword ? "Set by user" : u.startingExpired ? <span className="text-danger">Starting password expired</span> : "Starting password"}</div>
                {notice[u.id] && (
                  <div className="max-w-64 whitespace-normal text-xs text-success" role="status">
                    {notice[u.id].text} {notice[u.id].password && <OnePassword password={notice[u.id].password!} />}
                  </div>
                )}
              </td>
              <td>
                <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${u.active ? "bg-success-soft text-success" : "bg-danger-soft text-danger"}`}>{u.active ? "Active" : "Inactive"}</span>
                {u.locked && <div className="text-xs text-danger">Locked (wrong passwords)</div>}
              </td>
              <td className="relative">
                <button className="btn btn-secondary px-2 py-1 text-sm" aria-haspopup="menu" aria-expanded={menu === u.id} onClick={() => setMenu(menu === u.id ? null : u.id)}>⋯</button>
                {menu === u.id && (
                  <div className="card absolute right-2 z-10 mt-1 w-56 p-1 shadow-lg" role="menu" onMouseLeave={() => setMenu(null)}>
                    <Link role="menuitem" href={`/admin/users/${u.id}`} className="block w-full rounded px-3 py-2 text-left hover:bg-surface-2">Edit details</Link>
                    <button role="menuitem" className="block w-full rounded px-3 py-2 text-left hover:bg-surface-2" disabled={busy}
                      onClick={() => start(async () => {
                        const password = await resetPassword(u.id);
                        setNotice((s) => ({ ...s, [u.id]: { text: "New starting password, shown once. They must set their own at sign-in:", password } }));
                        setMenu(null);
                      })}>
                      New starting password
                    </button>
                    <button role="menuitem" className="block w-full rounded px-3 py-2 text-left hover:bg-surface-2" disabled={busy}
                      onClick={() => start(async () => { await unlockUser(u.id); setNotice((s) => ({ ...s, [u.id]: { text: "Unlocked. Their password is unchanged." } })); setMenu(null); })}>
                      Unlock sign-in
                    </button>
                    <button role="menuitem" className={`block w-full rounded px-3 py-2 text-left hover:bg-surface-2 ${u.active ? "text-danger" : ""}`} disabled={busy}
                      onClick={() => start(async () => { await setUserActive(u.id, !u.active); setMenu(null); })}>
                      {u.active ? "Deactivate (cannot sign in)" : "Activate"}
                    </button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
