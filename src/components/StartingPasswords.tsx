"use client";

import { useState } from "react";
import { toCsv } from "@/lib/csv";

// Starting passwords are shown to the admin once, right after they are made. They are stored only
// as hashes, so nobody can see them again; a lost one is replaced with Reset.

/** One user's new starting password, with a Copy button. */
export function OnePassword({ password }: { password: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <code className="rounded bg-surface-2 px-2 py-0.5 font-mono text-base tracking-wider text-text select-all">{password}</code>
      <button type="button" className="text-xs text-primary underline"
        onClick={() => navigator.clipboard?.writeText(password).then(() => setCopied(true), () => undefined)}>
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}

/** After a users upload: a one-time download of the new users' starting passwords. */
export function StartingPasswordsDownload({ rows }: { rows: { name: string; email: string; phone: string; password: string }[] }) {
  const [saved, setSaved] = useState(false);
  if (!rows.length) return null;
  const download = () => {
    const csv = toCsv(["name", "email", "phone", "starting_password"], rows.map((r) => [r.name, r.email, r.phone, r.password]));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `starting-passwords-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSaved(true);
  };
  return (
    <div className="space-y-2 rounded-lg bg-warning-soft px-3 py-2 text-warning-text">
      <p>
        <strong>{rows.length} new {rows.length === 1 ? "user has" : "users have"} their own starting password.</strong> Download
        them now: they are shown only once. Give each person only their own password, separately from the site address, and
        delete the file when you are done. Unused starting passwords stop working after a few days.
      </p>
      <button type="button" className="btn btn-primary" onClick={download}>{saved ? "Download again" : "Download starting passwords (CSV)"}</button>
    </div>
  );
}
