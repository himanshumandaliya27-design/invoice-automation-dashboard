import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || "Unexpected application error.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Application ErrorBoundary caught:", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          friendly = `Database ${parsed.operationType ?? "operation"} failed (${parsed.path ?? "unknown path"}): ${parsed.error}`;
        }
      } catch {
        /* plain message */
      }
      if (friendly.toLowerCase().includes("failed to fetch")) {
        friendly = "Could not reach Supabase right now. Check your internet connection and reload.";
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-paper px-4 text-ink">
          <div className="w-full max-w-md rounded-2xl border border-hair bg-white p-6 shadow-lift">
            <p className="font-mono text-[10.5px] font-bold uppercase tracking-[0.2em] text-overdue">
              CUT/ROOM · Recovery
            </p>
            <h1 className="mt-2 text-xl font-extrabold tracking-tight">Something went wrong</h1>
            <p className="mt-2 break-words text-[13px] leading-relaxed text-mute">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 w-full rounded-lg bg-ink px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-black"
            >
              Reload Studio Desk
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
