import { describe, expect, it } from "vitest";
import { detectHardRule, isAffirmative, isStopMessage } from "@shared/rules";

describe("STOP / opt-out", () => {
  it.each(["STOP", "stop", "Band karo", "band kar do", "message mat bhejo", "بند کرو", "stop please"])("%s opts out", (t) => {
    expect(isStopMessage(t)).not.toBeNull();
    expect(detectHardRule(t).action).toBe("optout");
  });
  it.each(["order band karo", "meri delivery band karo", "wanda ka rate kya hai", "stop karne ka tarika batao mujhe kal tak please bhai"])(
    "%s is not an opt-out",
    (t) => {
      expect(isStopMessage(t)).toBeNull();
    },
  );
});

describe("ask for a human", () => {
  it.each(["kisi bande se baat karwao", "insaan se baat", "mujhe human chahiye", "manager se baat karni hai", "انسان سے بات کرواؤ"])(
    "%s -> asked_for_human",
    (t) => {
      expect(detectHardRule(t)).toMatchObject({ action: "handoff", reason: "asked_for_human" });
    },
  );
});

describe("animal illness", () => {
  it.each([
    "meri gaye bemaar hai",
    "bhains ko bukhar hai",
    "bhains chara nahi kha rahi",
    "pet phool gaya hai",
    "doodh mein khoon aa raha hai",
    "katte ko dast lag gaye",
    "thanon mein sozish hai",
    "kaunsa injection lagaun",
    "meri bhains bimar hai kya dawai doon",
    "میری بھینس بیمار ہے",
    "cow is sick",
  ])("%s -> animal_health", (t) => {
    expect(detectHardRule(t)).toMatchObject({ action: "handoff", reason: "animal_health" });
  });

  it("illness wins over asking for a human", () => {
    expect(detectHardRule("bande se baat karwao meri bhains bemaar hai")).toMatchObject({ reason: "animal_health" });
  });

  it.each(["meri bhains 8 litre doodh deti hai", "binola khal ka rate kya hai", "10 bori bhej do", "salam", "dastaweez"])(
    "%s -> none",
    (t) => {
      expect(detectHardRule(t).action).toBe("none");
    },
  );
});

describe("isAffirmative", () => {
  it.each(["haan", "Haan ji", "ji", "confirm", "theek hai", "ok", "👍", "ہاں", "haaaan bhej do"])("%s is yes", (t) => {
    expect(isAffirmative(t)).toBe(true);
  });
  it.each(["nahi", "abhi nahi", "no", "cancel", "ruko", "kitne ka hai", ""])("%s is not yes", (t) => {
    expect(isAffirmative(t)).toBe(false);
  });
});
