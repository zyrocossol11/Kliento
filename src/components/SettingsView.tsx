import React, { useState } from 'react';
import { Download, Lock, LogOut, Unlock } from 'lucide-react';
import {
  clearWorkspacePassword,
  setupWorkspacePassword,
  type AuthStatus,
} from '../lib/api';
import type { Bookmark } from '../lib/bookmarkUtils';

interface SettingsViewProps {
  authStatus: AuthStatus;
  sessionToken: string | null;
  bookmarks: Bookmark[];
  onAuthChanged: (token: string | null, locked: boolean) => void;
  onLogout: () => void;
}

export function SettingsView({
  authStatus,
  sessionToken,
  bookmarks,
  onAuthChanged,
  onLogout,
}: SettingsViewProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleEnableLock(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    setError('');
    if (password.trim().length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await setupWorkspacePassword(password);
      setPassword('');
      setConfirmPassword('');
      setMessage('Workspace password enabled.');
      onAuthChanged(res.token, true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to enable password.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableLock() {
    setMessage('');
    setError('');
    setBusy(true);
    try {
      await clearWorkspacePassword(sessionToken);
      setMessage('Workspace password removed.');
      onAuthChanged(null, false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to remove password.'
      );
    } finally {
      setBusy(false);
    }
  }

  function handleExportJson() {
    const blob = new Blob([JSON.stringify(bookmarks, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kliento-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Settings
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Configure workspace access protection and export a portable backup of
          your bookmark index.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Workspace Access Lock
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {authStatus.envLocked
            ? 'Access protection is enforced by the INDEX_PASSWORD environment variable.'
            : authStatus.locked
              ? 'Your index is protected with a workspace password.'
              : 'Your index is currently open on your network. Set a password below before exposing it publicly.'}
        </p>

        {!authStatus.locked && !authStatus.envLocked && (
          <form onSubmit={handleEnableLock} className="mt-4 max-w-md space-y-3">
            <div>
              <label
                htmlFor="setup-password"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                New Workspace Password
              </label>
              <input
                id="setup-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="setup-password-confirm"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Confirm Password
              </label>
              <input
                id="setup-password-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              Enable Workspace Lock
            </button>
          </form>
        )}

        {authStatus.locked && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Lock Session
            </button>
            {!authStatus.envLocked && (
              <button
                type="button"
                onClick={handleDisableLock}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0"
              >
                <Unlock className="h-4 w-4" aria-hidden="true" />
                Remove Password
              </button>
            )}
          </div>
        )}

        {message && (
          <p className="mt-3 text-sm font-medium text-emerald-700 dark:text-emerald-400">
            {message}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="mt-3 text-sm font-medium text-red-600 dark:text-red-400"
          >
            {error}
          </p>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Export Index Backup
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Download all{' '}
              <span className="font-mono tabular-nums">{bookmarks.length}</span>{' '}
              saved bookmarks as a JSON archive.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export JSON
          </button>
        </div>
      </section>
    </div>
  );
}
