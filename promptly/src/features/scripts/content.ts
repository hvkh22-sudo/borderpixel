/**
 * Whether a script holds anything the user wrote. Shared by the editor (which discards an untouched
 * blank script, B100) and Home's first-run reconcile, so both agree on what "written" means.
 */
import { allTranslations, t } from '../../localization/i18n';
import { deriveTitle } from '../../storage/repositories';

/**
 * The title was not typed by the user: empty, the untitled text of any bundled language (a blank
 * script keeps the one it was created in), or the title derived from the body's first line.
 */
export function isAutoTitle(title: string, body: string): boolean {
  return title === '' || allTranslations('common.untitled').includes(title) || title === deriveTitle(body, t('common.untitled'));
}

/** A non-blank body, or a title the user typed. */
export function hasUserContent(s: { title: string; body: string }): boolean {
  return s.body.trim() !== '' || !isAutoTitle(s.title, s.body);
}
