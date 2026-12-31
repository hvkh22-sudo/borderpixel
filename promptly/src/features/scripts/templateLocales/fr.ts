// MACHINE TRANSLATION: these French templates and sample need a native speaker's review before launch.
/**
 * French script templates and first-run sample, translated from the English originals in
 * `../templates.ts` and `../sample.ts` (same ids, order, targetSec, blank count and paragraphs).
 *
 * Addressing matches `src/localization/fr.ts`: always "vous", "script", "vidéo", and a
 * non-breaking space (U+00A0) before : ; ? !. The creator's own lines avoid agreeing adjectives
 * and participles ("surpris(e)"), so they work for every speaker.
 * The sample names the Record button exactly as `editor.record` does: "Filmer".
 */
import type { SampleScript, ScriptTemplate } from '../templateTypes';

export const templates: ScriptTemplate[] = [
  {
    id: 'quickTip',
    title: 'Astuce express',
    description: 'Une idée utile, du début à la fin en 30 secondes',
    targetSec: 30,
    body: `Arrêtez de [faire l’erreur classique] — faites plutôt ceci.

[L’astuce en une phrase].

Pourquoi ça marche : [la raison, en mots simples].

Essayez-la la prochaine fois que [vous faites la tâche], et dites-moi ce que ça a donné.`,
  },
  {
    id: 'miniStory',
    title: 'Mini-histoire',
    description: 'Un moment, un tournant et ce que vous en avez retenu',
    targetSec: 60,
    body: `[Quand c’est arrivé], je [ce que vous faisiez].

Tout allait bien jusqu’au moment où [ce qui a tout changé].

J’avais deux options : [option un] ou [option deux].

J’ai choisi [votre choix], et [ce qui s’est passé ensuite].

Ce que j’en ai retenu : [la leçon].

Si vous êtes [dans une situation similaire], souvenez-vous-en.`,
  },
  {
    id: 'myth',
    title: 'Mythe ou réalité',
    description: 'Corrigez une idée reçue chez votre public',
    targetSec: 45,
    body: `Vous avez sûrement entendu dire que [le mythe].

Ça a l’air logique. Mais c’est faux.

En réalité, [le fait].

La preuve : [un chiffre, une étude ou votre propre exemple].

Alors la prochaine fois qu’on vous dira que [le mythe], vous saurez.`,
  },
  {
    id: 'threeThings',
    title: '3 choses',
    description: 'Une courte liste qu’on enregistre et qu’on partage',
    targetSec: 45,
    body: `Trois choses que j’aurais aimé savoir sur [le sujet] quand j’ai commencé.

Un : [la première chose].

Deux : [la deuxième chose].

Trois — et c’est la plus importante — [la troisième chose].

Enregistrez cette vidéo, et abonnez-vous pour en savoir plus sur [le sujet].`,
  },
  {
    id: 'review',
    title: 'Avis honnête',
    description: 'Ce qu’un produit fait bien, et là où il pèche',
    targetSec: 60,
    body: `J’utilise [le produit] depuis [combien de temps]. Voici mon avis honnête.

Ce que j’adore : [le point fort].

Ce à quoi je ne m’attendais pas : [une surprise].

Ce qui pourrait être mieux : [le point faible].

C’est fait pour : [le bon profil]. À éviter pour : [le mauvais profil].

Mon verdict : [le verdict en une phrase].`,
  },
  {
    id: 'howTo',
    title: 'Tuto en étapes',
    description: 'Expliquez une tâche en quelques étapes claires',
    targetSec: 60,
    body: `Voici comment [obtenir le résultat] en [nombre] étapes.

Étape un : [la première étape].

Étape deux : [la deuxième étape].

Étape trois : [la troisième étape].

Ce que la plupart des gens oublient : [l’erreur fréquente].

C’est tout. Essayez, et montrez-moi le résultat.`,
  },
  {
    id: 'launch',
    title: 'Annonce',
    description: 'Lancement, événement ou nouveauté, avec une seule action claire',
    targetSec: 30,
    body: `Grande nouvelle : [la nouveauté].

C’est pour [à qui ça s’adresse], pour que vous puissiez [le bénéfice].

C’est disponible [quand et où].

[L’action que vous attendez du public] — le lien est [où se trouve le lien].`,
  },
  {
    id: 'intro',
    title: 'Présentez-vous',
    description: 'Une vidéo épinglée qui explique aux nouveaux visiteurs pourquoi vous suivre',
    targetSec: 45,
    body: `Bonjour, moi c’est [votre nom].

J’aide [qui vous aidez] à [ce que vous les aidez à faire].

J’ai lancé cette chaîne parce que [votre raison].

Ici, vous trouverez [ce que vous publiez], chaque [à quelle fréquence].

Si ça vous parle, abonnez-vous — et dites bonjour en commentaire.`,
  },
];

export const sample: SampleScript = {
  title: 'Ma première vidéo avec Camfident',
  body: `Bonjour ! C’est ma première vidéo filmée avec un téléprompteur.

L’astuce : je lis ce texte en ce moment même, mais ça ne se voit pas — parce que les mots sont juste sous la caméra.

Le script défile à vitesse constante, et je peux l’accélérer ou le ralentir avant de filmer.

Essayez par vous-même : touchez Filmer, lisez ce texte à voix haute et voyez à quel point c’est naturel.`,
};
