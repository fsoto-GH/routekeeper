import { Component, type ReactNode } from "react";
import { Broken } from "./Broken";

interface Props {
  /** Shown instead of the children after a mistake in the page. By default a message with ways to go on. */
  fallback?: ReactNode;
  onError?: (error: unknown) => void;
  children: ReactNode;
}

/**
 * Keeps a mistake in one part of the page from taking the rest away: React removes everything
 * up to the nearest of these. It does not see failed requests, those have their own messages.
 */
export class ErrorBoundary extends Component<Props, { error: unknown; failed: boolean }> {
  state = { error: null, failed: false };
  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError?.(error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return <Broken error={this.state.error} onRetry={() => this.setState({ error: null, failed: false })} />;
  }
}
