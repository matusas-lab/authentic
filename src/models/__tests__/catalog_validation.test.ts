import banksJson from "@/assets/banks.json";
import smsPatternsJson from "@/assets/sms_patterns.json";
import { validateBundledBanks } from "../bank";
import { validateBundledSmsPatterns } from "../sms_pattern";

describe("Bundled Bank & SMS Pattern catalog validation", () => {
  it("validates every entry in assets/banks.json against Zod schemas with unique IDs", () => {
    const outcome = validateBundledBanks(banksJson);
    expect(outcome.errors).toEqual([]);
    expect(outcome.banks.length).toBeGreaterThan(0);
  });

  it("rejects invalid bank entries and duplicate bank IDs", () => {
    const invalidResult = validateBundledBanks({
      banks: [
        {
          id: 1,
          name: "",
          shortName: "CBE",
          codes: [],
          image: "assets/images/cbe.png",
          maskPattern: -1,
          uniformMasking: true,
          simBased: false,
          colors: [],
        },
        {
          id: 1,
          name: "Duplicate Bank",
          shortName: "DUP",
          codes: ["DUP"],
          image: "assets/images/dup.png",
          maskPattern: 0,
          uniformMasking: false,
          simBased: false,
          colors: ["#000000"],
        },
      ],
    });
    expect(invalidResult.errors.length).toBeGreaterThan(0);
  });

  it("validates every entry in assets/sms_patterns.json (Zod schema + new RegExp compilation)", () => {
    const outcome = validateBundledSmsPatterns(smsPatternsJson);
    expect(outcome.errors).toEqual([]);
    expect(outcome.patterns.length).toBeGreaterThan(0);
  });

  it("rejects invalid regexes, invalid types, and duplicate (bankId, senderId, regex) patterns", () => {
    const invalidResult = validateBundledSmsPatterns([
      {
        bankId: 1,
        senderId: "CBE",
        regex: "[unclosed-group",
        type: "INVALID_TYPE",
        description: "Broken regex",
      },
      {
        bankId: 1,
        senderId: "CBE",
        regex: "valid\\s+regex",
        type: "DEBIT",
        description: "First",
      },
      {
        bankId: 1,
        senderId: "CBE",
        regex: "valid\\s+regex",
        type: "DEBIT",
        description: "Duplicate",
      },
    ]);
    expect(invalidResult.errors.length).toBeGreaterThanOrEqual(2);
  });
});
