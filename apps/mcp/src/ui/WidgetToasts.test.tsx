// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { stubWidgetToastBrowser } from "./__tests__/widgetToastBrowser";
import { useResetWidgetToasts, useWidgetToast, WidgetToastProvider } from "./WidgetToasts";

const i18n = setupI18n({ locale: "en" });
beforeEach(stubWidgetToastBrowser);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("clears account-owned feedback and ignores a pending callback after the widget owner changes", async () => {
  const receipt = Promise.withResolvers<void>();
  function Actions() {
    const toast = useWidgetToast();
    const reset = useResetWidgetToasts();
    return (
      <>
        <button
          type="button"
          onClick={() => {
            toast.optimistic();
            void receipt.promise.then(() => toast.failure("Could not save", true));
          }}
        >
          Apply
        </button>
        <button type="button" onClick={reset}>
          Switch account
        </button>
        <button type="button" onClick={() => toast.success("Group created")}>
          Confirm group receipt
        </button>
      </>
    );
  }
  const widget = () => (
    <I18nProvider i18n={i18n}>
      <WidgetToastProvider>
        <Actions />
      </WidgetToastProvider>
    </I18nProvider>
  );
  const view = render(widget());
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expect(await screen.findByText("Change applied")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Switch account" }));
  await waitFor(() => expect(screen.queryByText("Change applied")).toBeNull());
  await act(() => receipt.resolve());
  expect(screen.queryByText("Could not save")).toBeNull();
  view.rerender(widget());
  fireEvent.click(screen.getByRole("button", { name: "Confirm group receipt" }));
  expect(await screen.findByText("Group created")).toBeVisible();
});
