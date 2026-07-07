import React from "react";
import { ErrorState } from "./LoadingStates";

export class AICopilotErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    if (typeof this.props.onError === "function") {
      this.props.onError(error, info);
    }
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback || <ErrorState title="Copilot unavailable" />;
    }

    return this.props.children;
  }
}

export default AICopilotErrorBoundary;
