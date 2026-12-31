// MACHINE TRANSLATION: these Spanish templates and sample need a native speaker's review before launch.
/**
 * Spanish script templates and first-run sample, translated from the English originals in
 * `../templates.ts` and `../sample.ts` (same ids, order, targetSec, blank count and paragraphs).
 *
 * Addressing matches `src/localization/es.ts`: neutral Latin-American Spanish, informal "tú",
 * "guion", "video" (no accent). The creator's own lines avoid gendered adjectives.
 * The sample names the Record button exactly as `editor.record` does: "Grabar".
 */
import type { SampleScript, ScriptTemplate } from '../templateTypes';

export const templates: ScriptTemplate[] = [
  {
    id: 'quickTip',
    title: 'Consejo rápido',
    description: 'Una idea útil, de principio a fin en 30 segundos',
    targetSec: 30,
    body: `Deja de [cometer el error típico] — mejor haz esto.

[El consejo en una frase].

Por qué funciona: [la razón, en palabras sencillas].

Pruébalo la próxima vez que [hagas la tarea] y cuéntame cómo te fue.`,
  },
  {
    id: 'miniStory',
    title: 'Mini historia',
    description: 'Un momento, un giro y lo que aprendiste',
    targetSec: 60,
    body: `[Cuándo pasó], [lo que estabas haciendo].

Todo iba bien hasta que [el momento en que todo cambió].

Tenía dos opciones: [opción uno] o [opción dos].

Elegí [tu elección], y [lo que pasó después].

Lo que aprendí: [la lección].

Si estás [en una situación parecida], recuérdalo.`,
  },
  {
    id: 'myth',
    title: 'Mito o realidad',
    description: 'Corrige una creencia equivocada de tu audiencia',
    targetSec: 45,
    body: `Seguro has escuchado que [el mito].

Suena lógico. Pero no es cierto.

La verdad es que [el dato real].

La prueba: [un número, un estudio o tu propio ejemplo].

Así que la próxima vez que alguien diga que [el mito], ya sabrás la verdad.`,
  },
  {
    id: 'threeThings',
    title: '3 cosas',
    description: 'Una lista corta que la gente guarda y comparte',
    targetSec: 45,
    body: `Tres cosas que me hubiera gustado saber sobre [tema] cuando empecé.

Una: [la primera].

Dos: [la segunda].

Tres — y esta es la más importante — [la tercera].

Guarda este video y sígueme para más sobre [tema].`,
  },
  {
    id: 'review',
    title: 'Reseña honesta',
    description: 'Lo que un producto hace bien y en qué se queda corto',
    targetSec: 60,
    body: `Llevo [cuánto tiempo] usando [producto]. Esta es mi opinión sincera.

Lo que me encanta: [lo mejor].

Lo que me sorprendió: [algo inesperado].

Lo que podría mejorar: [el punto débil].

Para quién es: [el comprador ideal]. Quién debería saltárselo: [quien no lo necesita].

Mi veredicto: [el veredicto en una línea].`,
  },
  {
    id: 'howTo',
    title: 'Paso a paso',
    description: 'Enseña una tarea en unos pocos pasos claros',
    targetSec: 60,
    body: `Así puedes [lograr el resultado] en [número] pasos.

Paso uno: [primer paso].

Paso dos: [segundo paso].

Paso tres: [tercer paso].

Lo que casi todos pasan por alto: [el error común].

Eso es todo. Pruébalo y muéstrame tu resultado.`,
  },
  {
    id: 'launch',
    title: 'Anuncio',
    description: 'Lanzamiento, evento o noticia, con un siguiente paso claro',
    targetSec: 30,
    body: `Gran noticia: [lo nuevo].

Es ideal para [a quién le sirve], para que puedas [el beneficio].

Ya está disponible [cuándo y dónde].

[La acción que quieres que hagan] — el enlace está [dónde está el enlace].`,
  },
  {
    id: 'intro',
    title: 'Preséntate',
    description: 'Un video fijado que les dice a los nuevos por qué seguirte',
    targetSec: 45,
    body: `Hola, soy [tu nombre].

Ayudo a [tu público] con [en qué les ayudas].

Empecé este canal porque [tu razón].

Aquí vas a encontrar [lo que publicas], cada [con qué frecuencia].

Si te suena útil, sígueme — y salúdame en los comentarios.`,
  },
];

export const sample: SampleScript = {
  title: 'Mi primer video con Camfident',
  body: `¡Hola! Este es mi primer video grabado con teleprompter.

El truco es este: estoy leyendo esto ahora mismo, pero no se nota — porque las palabras están justo debajo de la cámara.

El guion avanza a un ritmo constante, y puedo hacerlo más rápido o más lento antes de grabar.

Pruébalo tú: toca Grabar, lee esto en voz alta y verás lo natural que se siente.`,
};
