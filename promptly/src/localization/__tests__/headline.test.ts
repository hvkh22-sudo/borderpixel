import { ar } from "../ar";
import { de } from "../de";
import { en } from "../en";
import { es } from "../es";
import { fr } from "../fr";
import { he } from "../he";
import { pt } from "../pt";

/* F11a (founder): the welcome headline makes no absolute promise, Voice Follow cannot keep one. */
describe("welcome headline", () => {
  it("is the softened English wording", () => {
    expect(en.onboarding.title).toBe("Speak naturally.\nKeep your place.");
  });

  it.each([
    ["en", en, /never|always/i],
    ["he", he, /לעולם|תמיד|אף פעם|לא מאבדים/],
    ["es", es, /nunca|siempre|jamás/i],
    ["pt", pt, /nunca|sempre|jamais|sem se perder/i],
    ["fr", fr, /jamais|toujours/i],
    ["de", de, /\bnie\b|niemals|immer/i],
    ["ar", ar, /أبد|دائم|دون فقدان/],
  ] as const)("promises nothing absolute in %s", (_code, dict, absolute) => {
    expect(dict.onboarding.title).not.toMatch(absolute);
  });
});
