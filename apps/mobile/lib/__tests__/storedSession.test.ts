import { describe, it, expect, beforeEach, vi } from "vitest";
import { layer, epic, feature } from "allure-js-commons";

vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: vi.fn() } }));
vi.mock("../supabase", () => ({ supabase: { auth: {} } }));

import { parseStoredSession } from "../storedSession";

describe("parseStoredSession", () => {
  beforeEach(() => {
    layer("unit");
    epic("Mobile");
    feature("Startup");
  });

  const saved = { access_token: "old", refresh_token: "r", expires_at: 1, user: { id: "u1" } };

  it("reads the saved session, even with its token expired", () => {
    expect(parseStoredSession(JSON.stringify(saved))?.user.id).toBe("u1");
  });

  it("reads the older shape too", () => {
    expect(parseStoredSession(JSON.stringify({ currentSession: saved }))?.user.id).toBe("u1");
  });

  it("nothing saved, a session that can't be refreshed, or garbage: none", () => {
    expect(parseStoredSession(null)).toBeNull();
    expect(parseStoredSession(JSON.stringify({ ...saved, refresh_token: "" }))).toBeNull();
    expect(parseStoredSession("{not json")).toBeNull();
  });
});
