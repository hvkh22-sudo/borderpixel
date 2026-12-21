import { render, screen } from '@testing-library/react-native';

import { setLanguage } from '../../../localization/i18n';
import { FitMeter } from '../FitMeter';

/** The row's spoken summary, which picks its singular/plural form from the spare seconds. */
async function summary(seconds: number): Promise<string> {
  await render(<FitMeter seconds={seconds} />);
  return screen.getByTestId('editor-fit').props.accessibilityLabel as string;
}

describe('FitMeter summary', () => {
  afterEach(() => setLanguage('en'));

  it.each([
    ['es', 'Cabe en un video de 60 segundos; sobra 1 s', 'Cabe en un video de 60 segundos; sobran 5 s'],
    ['pt', 'Cabe em um vídeo de 60 segundos, sobra 1 s', 'Cabe em um vídeo de 60 segundos, sobram 5 s'],
    ['he', 'מתאים לסרטון של 60 שניות, נשארת שנייה אחת', 'מתאים לסרטון של 60 שניות, נשארות 5 שנ׳'],
  ])('uses a singular verb in %s when one second is left, the plural otherwise', async (lang, one, many) => {
    setLanguage(lang);
    expect(await summary(59)).toBe(one);
    expect(await summary(55)).toBe(many);
  });

  it('keeps English unchanged', async () => {
    expect(await summary(59)).toBe('Fits a 60-second video, 1 s to spare');
    expect(await summary(55)).toBe('Fits a 60-second video, 5 s to spare');
  });

  it('rounds the spare seconds before choosing the form', async () => {
    setLanguage('es');
    expect(await summary(59.2)).toBe('Cabe en un video de 60 segundos; sobra 1 s');
  });
});
