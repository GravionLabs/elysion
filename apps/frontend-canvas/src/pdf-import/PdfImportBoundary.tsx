import { Component, type ReactNode } from 'react';
import { PartLoadError } from '../load-part';

interface Props {
  /** The dialog could not be loaded. */
  onPartFailed: () => void;
  children: ReactNode;
}

/**
 * Keeps the canvas on the screen when the code of the PDF dialog cannot be loaded (#1241). Any other error goes on, as it would
 * without the boundary.
 */
export class PdfImportBoundary extends Component<Props, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override componentDidCatch(error: unknown) {
    if (error instanceof PartLoadError) this.props.onPartFailed();
  }

  override render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    if (error instanceof PartLoadError) return null;
    throw error;
  }
}
