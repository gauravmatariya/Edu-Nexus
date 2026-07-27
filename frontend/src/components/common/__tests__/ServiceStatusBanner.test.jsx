/**
 * src/components/common/__tests__/ServiceStatusBanner.test.jsx
 *
 * Tests for the AI service status banner component.
 */

import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import ServiceStatusBanner from "../ServiceStatusBanner";

function dispatchServiceUnavailable(retryAfter = null) {
  window.dispatchEvent(
    new CustomEvent("edunexus:service_unavailable", {
      detail: { retryAfter },
    })
  );
}

describe("ServiceStatusBanner", () => {
  test("is not visible on initial render", () => {
    render(<ServiceStatusBanner />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("appears when edunexus:service_unavailable event is dispatched", async () => {
    render(<ServiceStatusBanner />);
    act(() => dispatchServiceUnavailable());
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
  });

  test("displays AI unavailable message", async () => {
    render(<ServiceStatusBanner />);
    act(() => dispatchServiceUnavailable());
    await waitFor(() =>
      expect(screen.getByText(/ai services are temporarily unavailable/i)).toBeInTheDocument()
    );
  });

  test("shows countdown when retryAfter is provided", async () => {
    render(<ServiceStatusBanner />);
    act(() => dispatchServiceUnavailable(30));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText(/retrying in/i)).toBeInTheDocument();
  });

  test("dismiss button hides the banner", async () => {
    render(<ServiceStatusBanner />);
    act(() => dispatchServiceUnavailable());
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());

    const dismissBtn = screen.getByRole("button", { name: /dismiss/i });
    fireEvent.click(dismissBtn);

    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  test("banner has aria-live polite for screen readers", async () => {
    render(<ServiceStatusBanner />);
    act(() => dispatchServiceUnavailable());
    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert).toHaveAttribute("aria-live", "polite");
    });
  });

  test("second event re-shows a previously dismissed banner", async () => {
    render(<ServiceStatusBanner />);

    act(() => dispatchServiceUnavailable());
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /dismiss/i }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());

    act(() => dispatchServiceUnavailable());
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
  });
});
