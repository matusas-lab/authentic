import React from "react";
import { render } from "@testing-library/react-native";
import { TamaguiProvider } from "tamagui";
import tamaguiConfig from "../../../../tamagui.config";
import { LoginView } from "../login-view";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("expo-web-browser", () => ({
  maybeCompleteAuthSession: jest.fn(),
  warmUpAsync: jest.fn(async () => ({})),
  coolDownAsync: jest.fn(async () => ({})),
  openBrowserAsync: jest.fn(async () => ({ type: "opened" })),
}));

jest.mock("@/services/auth_service", () => ({
  signInWithGoogle: jest.fn(async () => ({ status: "canceled" })),
}));

function collectTextLineHeights(node: unknown, out: number[] = []): number[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectTextLineHeights(item, out);
    return out;
  }
  const n = node as {
    type?: string;
    props?: { style?: Record<string, unknown> | Record<string, unknown>[] };
    children?: unknown[];
  };
  if (n.type === "Text" && n.props?.style) {
    const styles = Array.isArray(n.props.style) ? n.props.style : [n.props.style];
    for (const s of styles) {
      if (s && typeof s.lineHeight === "number") {
        out.push(s.lineHeight);
      }
    }
  }
  for (const child of n.children ?? []) collectTextLineHeights(child, out);
  return out;
}

describe("LoginView real Tamagui layout", () => {
  it("resolves sane pixel lineHeight values (not multiplied by fontSize)", async () => {
    const screen = await render(
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        <LoginView />
      </TamaguiProvider>,
    );

    const lineHeights = collectTextLineHeights(screen.toJSON());
    expect(lineHeights.length).toBeGreaterThan(0);
    for (const lh of lineHeights) {
      expect(lh).toBeLessThanOrEqual(80);
    }
  });
});
