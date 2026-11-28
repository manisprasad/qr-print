"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function LoginForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error ?? "Could not sign in.");
      }
      router.push("/admin");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="shell">
      <form className="card login-card stack" onSubmit={submit}>
        <div>
          <p className="eyebrow">Admin access</p>
          <h1 className="h2">Sign in to the counter</h1>
          <p className="card-sub">Review orders, set rates and print from here.</p>
        </div>
        <div className="field">
          <label htmlFor="password">Admin password</label>
          <input
            id="password"
            type="password"
            className="input"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </div>
        {error ? <div className="notice notice-error">{error}</div> : null}
        <button className="btn btn-primary btn-block" disabled={loading || !password}>
          {loading ? <Loader2 size={17} className="spin" /> : null}
          {loading ? "Signing in…" : "Sign in"}
        </button>
        <p className="tiny muted" style={{ margin: 0 }}>
          Ask the shop owner for the admin password if you do not have it.
        </p>
      </form>
    </main>
  );
}
