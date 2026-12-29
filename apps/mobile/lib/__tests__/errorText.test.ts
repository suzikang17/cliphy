import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import { errorText } from "../errorText";

describe("errorText", () => {
  beforeEach(async () => {
    await layer("unit");
    await epic("Capture");
    await feature("Errors");
  });

  it("is the system's own message, or the one word Error", () => {
    expect(errorText(new Error("clip already saved"))).toBe("clip already saved");
    expect(errorText(new Error(""))).toBe("Error");
    expect(errorText("nope")).toBe("Error");
    expect(errorText(undefined)).toBe("Error");
  });
});
