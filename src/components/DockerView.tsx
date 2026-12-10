import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const COMPOSE_SNIPPET = `services:
  kliento:
    build: .
    container_name: kliento
    restart: unless-stopped
    ports:
      - "\${PORT:-3000}:3000"
    environment:
      PORT: "3000"
      DATA_DIR: "/app/data"
      INDEX_PASSWORD: "\${INDEX_PASSWORD:-}"
      EXTENSION_TOKEN: "\${EXTENSION_TOKEN:-}"
    volumes:
      - kliento_data:/app/data

volumes:
  kliento_data:`;

const START_SNIPPET = `docker compose up -d --build`;

export function DockerView() {
  const [copied, setCopied] = useState(false);

  async function copyCompose() {
    try {
      await navigator.clipboard.writeText(COMPOSE_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Docker Deployment
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Kliento runs as a single lightweight Node 22 container backed by
          embedded SQLite in <code className="font-mono text-xs">/app/data</code>—no
          external database container required.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            docker-compose.yml
          </h2>
          <button
            type="button"
            onClick={copyCompose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copied ? 'Copied' : 'Copy Compose'}
          </button>
        </div>

        <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
          {COMPOSE_SNIPPET}
        </pre>

        <div className="mt-5 border-t border-slate-100 pt-5 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Start Container
          </div>
          <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
            {START_SNIPPET}
          </pre>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Environment Variables
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          All three configuration variables are optional. You create your own values in a <code className="font-mono text-xs">.env</code> file if you want custom paths or access locks.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="pb-2.5 pr-4 font-medium">Variable</th>
                <th className="pb-2.5 pr-4 font-medium">Default</th>
                <th className="pb-2.5 font-medium">Where it comes from</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              <tr>
                <td className="py-3 pr-4 font-mono text-xs text-slate-900 dark:text-slate-100">
                  PORT
                </td>
                <td className="py-3 pr-4 font-mono text-xs tabular-nums text-slate-500">
                  3000
                </td>
                <td className="py-3 text-slate-600 dark:text-slate-400">
                  Port exposed on your Docker host.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-mono text-xs text-slate-900 dark:text-slate-100">
                  DATA_DIR
                </td>
                <td className="py-3 pr-4 font-mono text-xs text-slate-500">
                  /app/data
                </td>
                <td className="py-3 text-slate-600 dark:text-slate-400">
                  Pre-configured inside the container to store <code className="font-mono text-xs">bookmarks.db</code> in the persistent Docker volume.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-mono text-xs text-slate-900 dark:text-slate-100">
                  INDEX_PASSWORD
                </td>
                <td className="py-3 pr-4 font-mono text-xs text-slate-500">
                  unset
                </td>
                <td className="py-3 text-slate-600 dark:text-slate-400">
                  Optional password you choose yourself (or configure directly in Settings).
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-mono text-xs text-slate-900 dark:text-slate-100">
                  EXTENSION_TOKEN
                </td>
                <td className="py-3 pr-4 font-mono text-xs text-slate-500">
                  unset
                </td>
                <td className="py-3 text-slate-600 dark:text-slate-400">
                  Optional static token you create, or leave blank and generate tokens in the Extension tab.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
