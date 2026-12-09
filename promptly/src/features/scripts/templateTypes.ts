/**
 * Types shared by the script templates, the first-run sample and their per-language data files
 * (`templateLocales/*`). Kept in their own module so the data files never import `templates.ts`
 * or `sample.ts`, which import them.
 */

export type TemplateId = 'quickTip' | 'miniStory' | 'myth' | 'threeThings' | 'review' | 'howTo' | 'launch' | 'intro';

export interface ScriptTemplate {
  id: TemplateId;
  title: string;
  /** One line on when to use it. */
  description: string;
  /** Rough spoken length once filled in. */
  targetSec: 30 | 45 | 60 | 90;
  body: string;
}

/** Sample script used for the first-run "Try a sample" action. */
export interface SampleScript {
  title: string;
  body: string;
}
