// MACHINE TRANSLATION: these Brazilian Portuguese templates and sample need a native speaker's review before launch.
/**
 * Brazilian Portuguese (pt-BR) script templates and first-run sample, translated from the English
 * originals in `../templates.ts` and `../sample.ts` (same ids, order, targetSec, blank count and
 * paragraphs).
 *
 * Addressing matches `src/localization/pt.ts`: "você", imperatives for instructions ("Toque"),
 * "roteiro", "vídeo". The creator's own lines avoid gendered adjectives.
 * The sample names the Record button exactly as `editor.record` does: "Gravar".
 */
import type { SampleScript, ScriptTemplate } from '../templateTypes';

export const templates: ScriptTemplate[] = [
  {
    id: 'quickTip',
    title: 'Dica rápida',
    description: 'Uma ideia útil, do começo ao fim em 30 segundos',
    targetSec: 30,
    body: `Pare de [cometer o erro comum] — faça isto no lugar.

[A dica em uma frase].

Por que funciona: [o motivo, em palavras simples].

Teste na próxima vez que [fizer a tarefa] e me conte como foi.`,
  },
  {
    id: 'miniStory',
    title: 'História curta',
    description: 'Um momento, uma virada e o que você aprendeu',
    targetSec: 60,
    body: `[Quando aconteceu], eu [o que você estava fazendo].

Estava tudo bem até [o momento em que tudo mudou].

Eu tinha duas opções: [opção um] ou [opção dois].

Escolhi [sua escolha], e [o que aconteceu depois].

O que aprendi: [a lição].

Se você está [numa situação parecida], lembre disso.`,
  },
  {
    id: 'myth',
    title: 'Mito ou verdade',
    description: 'Corrija uma crença errada do seu público',
    targetSec: 45,
    body: `Você provavelmente já ouviu que [o mito].

Parece fazer sentido. Mas não é verdade.

A verdade é que [o fato].

A prova: [um número, um estudo ou um exemplo seu].

Então, da próxima vez que alguém disser que [o mito], você já vai saber.`,
  },
  {
    id: 'threeThings',
    title: '3 coisas',
    description: 'Uma lista curta que as pessoas salvam e compartilham',
    targetSec: 45,
    body: `Três coisas que eu queria ter sabido sobre [tema] quando comecei.

Uma: [a primeira coisa].

Duas: [a segunda coisa].

Três — e essa é a mais importante — [a terceira coisa].

Salve este vídeo e me siga para ver mais sobre [tema].`,
  },
  {
    id: 'review',
    title: 'Avaliação sincera',
    description: 'O que um produto faz bem e onde deixa a desejar',
    targetSec: 60,
    body: `Uso [produto] há [quanto tempo]. Esta é a minha opinião sincera.

O que eu amo: [o melhor ponto].

O que me surpreendeu: [algo inesperado].

O que poderia ser melhor: [o ponto fraco].

Para quem é: [o comprador ideal]. Quem deve passar longe: [quem não deve comprar].

Meu veredito: [o veredito em uma frase].`,
  },
  {
    id: 'howTo',
    title: 'Passo a passo',
    description: 'Ensine uma tarefa em poucos passos claros',
    targetSec: 60,
    body: `Veja como [chegar ao resultado] em [número] passos.

Passo um: [primeiro passo].

Passo dois: [segundo passo].

Passo três: [terceiro passo].

O que a maioria das pessoas esquece: [o erro comum].

Pronto. Teste e me mostre o seu resultado.`,
  },
  {
    id: 'launch',
    title: 'Anúncio',
    description: 'Lançamento, evento ou novidade, com um próximo passo claro',
    targetSec: 30,
    body: `Grande novidade: [o que há de novo].

É para [quem se beneficia], para você [o benefício].

Está disponível [quando e onde].

[A ação que você quer que as pessoas façam] — o link está [onde está o link].`,
  },
  {
    id: 'intro',
    title: 'Apresente-se',
    description: 'Um vídeo fixado que mostra a quem chega por que seguir você',
    targetSec: 45,
    body: `Oi, eu sou [seu nome].

Eu ajudo [quem você ajuda] com [o assunto em que você ajuda].

Criei este canal porque [seu motivo].

Aqui você vai encontrar [o que você posta], a cada [com que frequência].

Se isso parece útil, me siga — e diga oi nos comentários.`,
  },
];

export const sample: SampleScript = {
  title: 'Meu primeiro vídeo no Camfident',
  body: `Oi! Este é o meu primeiro vídeo gravado com teleprompter.

O truque é o seguinte: estou lendo isto agora mesmo, mas não parece — porque as palavras ficam logo abaixo da câmera.

O roteiro rola num ritmo constante, e dá para deixar mais rápido ou mais devagar antes de gravar.

Experimente você também: toque em Gravar, leia isto em voz alta e veja como fica natural.`,
};
