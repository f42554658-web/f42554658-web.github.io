import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { error: Error | null };

/**
 * One broken panel must not take the page down with it: the app shell, the navigation and every
 * other page stay usable, and the failure is shown in place with a way out.
 */
export class PanelBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("panel failed", error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    const ar = typeof document !== "undefined" && document.documentElement.lang === "ar";
    return (
      <div className="m-3 rounded-3xl border border-border bg-card p-5 text-center">
        <p className="text-sm font-semibold">{ar ? "الجزء ده وقع ومش قادر يشتغل." : "This part failed to load."}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {ar ? "باقي الصفحة شغالة. جرّب تاني، ولو فضلت المشكلة حدّث الصفحة." : "The rest of the page still works. Try again, or reload if it keeps failing."}
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <button onClick={() => this.setState({ error: null })} className="rounded-xl border border-input px-3 py-1.5 text-sm font-semibold">
            {ar ? "جرّب تاني" : "Try again"}
          </button>
          <button onClick={() => location.reload()} className="rounded-xl bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground">
            {ar ? "حدّث الصفحة" : "Reload"}
          </button>
        </div>
      </div>
    );
  }
}
