import { Component, type ReactNode } from 'react';
import { BootError } from './BootError';

interface Props {
  children: ReactNode;
  onReload?: () => void;
}

/** Catches a render error anywhere in the app and offers a reload instead of a blank page */
export class AppErrorBoundary extends Component<Props, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('render failed') };
  }

  componentDidCatch(error: unknown) {
    console.error('The app failed to render:', error);
  }

  render() {
    if (this.state.error) return <BootError error={{ code: 'render/failed' }} onReload={this.props.onReload} />;
    return this.props.children;
  }
}
