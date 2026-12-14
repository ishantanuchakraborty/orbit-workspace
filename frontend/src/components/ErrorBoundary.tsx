import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  stale: boolean;
}

/**
 * A render error used to blank the whole screen with no way back.
 *
 * It also catches the failure mode that route splitting introduces: after a
 * redeploy the previous build's chunks are gone, so anyone with a tab already
 * open gets a module-load error the moment they navigate. That one isn't a bug
 * — it's a stale tab, and reloading genuinely fixes it — so it's worth saying
 * so rather than showing the same "something went wrong" as a real crash.
 */
const isStaleChunk = (error: Error) =>
  /dynamically imported module|Importing a module script failed|ChunkLoadError|Failed to fetch/i.test(
    `${error.name} ${error.message}`,
  );

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, stale: false };

  static getDerivedStateFromError(error: Error): State {
    return { error, stale: isStaleChunk(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // no error service here — the console is what we've got, and a swallowed
    // stack trace is worse than a noisy one
    console.error("[orbit] render failed:", error, info.componentStack);
  }

  render() {
    const { error, stale } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-100 p-6">
        <div className="max-w-md rounded-xl border border-neutral-200 bg-surface p-8 text-center">
          <img src="/orbit-logo-orange.png" alt="Orbit" className="mx-auto h-9 w-auto" />

          {stale ? (
            <>
              <h1 className="mt-4 font-display text-lg font-semibold">Orbit has been updated</h1>
              <p className="mt-1.5 text-sm text-neutral-500">
                This tab is running an older version. Reload to pick up the new one — nothing has
                been lost. If the page still won’t load, please contact Aquilyn for help.
              </p>
            </>
          ) : (
            <>
              <h1 className="mt-4 font-display text-lg font-semibold">Something went wrong</h1>
              <p className="mt-1.5 text-sm text-neutral-500">
                Reload this page and try again. If the problem persists, please contact Aquilyn for help.
              </p>
              <p className="mt-3 rounded-md bg-neutral-50 px-3 py-2 text-left font-mono text-[11px] text-neutral-500">
                {error.message}
              </p>
            </>
          )}

          <button
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"
          >
            <RefreshCw className="size-4" /> Reload
          </button>
        </div>
      </div>
    );
  }
}
