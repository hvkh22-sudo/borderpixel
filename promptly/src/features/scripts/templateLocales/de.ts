// MACHINE TRANSLATION: these German templates and sample need a native speaker's review before launch.
/**
 * German script templates and first-run sample, translated from the English originals in
 * `../templates.ts` and `../sample.ts` (same ids, order, targetSec, blank count and paragraphs).
 *
 * Addressing matches `src/localization/de.ts`: informal "du" throughout, "Skript", "Video".
 * The sample names the Record button exactly as `editor.record` does: "Aufnehmen".
 */
import type { SampleScript, ScriptTemplate } from '../templateTypes';

export const templates: ScriptTemplate[] = [
  {
    id: 'quickTip',
    title: 'Schneller Tipp',
    description: 'Eine nützliche Idee, von Anfang bis Ende in 30 Sekunden',
    targetSec: 30,
    body: `Hör auf mit [dem typischen Fehler] — mach stattdessen das hier.

[Der Tipp in einem Satz].

Darum funktioniert es: [der Grund, in einfachen Worten].

Probier es aus, wenn du das nächste Mal [die Aufgabe erledigst], und erzähl mir, wie es lief.`,
  },
  {
    id: 'miniStory',
    title: 'Kurze Geschichte',
    description: 'Ein Moment, eine Wendung und was du daraus gelernt hast',
    targetSec: 60,
    body: `[Wann es passiert ist]: Ich [was du gerade gemacht hast].

Alles lief gut, bis [der Moment, in dem sich alles änderte].

Ich hatte zwei Möglichkeiten: [Möglichkeit eins] oder [Möglichkeit zwei].

Ich habe mich für [deine Wahl] entschieden, und [was dann passiert ist].

Was ich gelernt habe: [die Lektion].

Wenn du gerade [in einer ähnlichen Situation] bist, denk daran.`,
  },
  {
    id: 'myth',
    title: 'Mythos oder Fakt',
    description: 'Räum mit einem Irrtum auf, an den dein Publikum glaubt',
    targetSec: 45,
    body: `Du hast bestimmt schon gehört, dass [der Mythos].

Klingt logisch. Stimmt aber nicht.

Die Wahrheit ist: [der Fakt].

Der Beweis: [eine Zahl, eine Studie oder dein eigenes Beispiel].

Wenn also das nächste Mal jemand sagt, dass [der Mythos], weißt du es besser.`,
  },
  {
    id: 'threeThings',
    title: '3 Dinge',
    description: 'Eine kurze Liste, die man speichert und teilt',
    targetSec: 45,
    body: `Drei Dinge über [Thema], die ich gern gewusst hätte, als ich angefangen habe.

Erstens: [das erste Ding].

Zweitens: [das zweite Ding].

Drittens — und das ist das Wichtigste — [das dritte Ding].

Speicher dir das und folg mir für mehr zu [Thema].`,
  },
  {
    id: 'review',
    title: 'Ehrliche Bewertung',
    description: 'Was ein Produkt gut kann und wo es schwächelt',
    targetSec: 60,
    body: `Ich nutze [Produkt] seit [wie lange]. Hier ist meine ehrliche Meinung.

Was ich liebe: [das Beste daran].

Was mich überrascht hat: [etwas Unerwartetes].

Was besser sein könnte: [die Schwachstelle].

Für wen es ist: [die richtige Zielgruppe]. Wer es lassen sollte: [die falsche Zielgruppe].

Mein Fazit: [das Fazit in einem Satz].`,
  },
  {
    id: 'howTo',
    title: 'Anleitung in Schritten',
    description: 'Erklär eine Aufgabe in ein paar klaren Schritten',
    targetSec: 60,
    body: `So schaffst du [das Ergebnis] in [Anzahl] Schritten.

Schritt eins: [erster Schritt].

Schritt zwei: [zweiter Schritt].

Schritt drei: [dritter Schritt].

Was die meisten übersehen: [der typische Fehler].

Das war’s. Probier es aus und zeig mir dein Ergebnis.`,
  },
  {
    id: 'launch',
    title: 'Ankündigung',
    description: 'Launch, Event oder News, mit einem klaren nächsten Schritt',
    targetSec: 30,
    body: `Große Neuigkeiten: [was neu ist].

Es ist für [die Menschen, denen es hilft], damit du [den Vorteil hast].

Es ist [wann und wo] verfügbar.

[Die eine Aktion, die du dir von deinem Publikum wünschst] — der Link ist [wo der Link ist].`,
  },
  {
    id: 'intro',
    title: 'Stell dich vor',
    description: 'Ein angepinntes Video, das neuen Zuschauern zeigt, warum sie dir folgen sollten',
    targetSec: 45,
    body: `Hi, ich bin [dein Name].

Ich helfe [wem du hilfst] bei [wobei du hilfst].

Ich habe diesen Kanal gestartet, weil [dein Grund].

Hier findest du [was du postest], und zwar [wie oft].

Wenn das nützlich klingt, folg mir — und sag Hallo in den Kommentaren.`,
  },
];

export const sample: SampleScript = {
  title: 'Mein erstes Camfident-Video',
  body: `Hey! Das ist mein erstes Video, aufgenommen mit einem Teleprompter.

Der Trick: Ich lese das hier gerade ab, aber man sieht es nicht — weil die Wörter direkt unter der Kamera stehen.

Das Skript läuft in gleichmäßigem Tempo, und ich kann es vor der Aufnahme schneller oder langsamer stellen.

Probier es selbst aus: Tippe auf Aufnehmen, lies das hier laut vor und merk, wie natürlich es sich anfühlt.`,
};
