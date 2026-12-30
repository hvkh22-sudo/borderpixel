# Localized store listing drafts (es, pt-BR, fr, de, ar)

**Status: machine-translated drafts.** Same approvals as `store-listing-draft.md` (name, claims,
prices), plus a native-speaker review per language before submission. Terms follow each
language's in-app glossary (`src/localization/<code>.ts` header). Character limits checked by
script: iOS subtitle ≤ 30, Google Play short description ≤ 80.

Claims to verify per language before use: Voice Follow and captions depend on the device's speech
recognition for that language. "Made on your device" holds only where on-device recognition exists
for that platform and language; it has not been tested for any of these five languages.

Templates and the first-run sample script exist in all five languages
(`src/features/scripts/templateLocales/{es,pt,fr,de,ar}.ts`, used by `templates.ts` and `sample.ts`).
Like the UI strings, they are machine translations that need a native speaker's review before launch,
and they have not been seen on a device.

**Updated 2026-12-13 (founder approved):** every language now uses the approved privacy line ("No account
needed. Your scripts and videos are stored on your phone.", same translation as the app's onboarding
string) and describes the launch build only: no AI Script Studio and no burned-in captions (captions are
exported as an SRT file next to the video). AI Script Studio is planned for a later version; add it back
only in the listing of the build that turns it on.

---

## Spanish (es-ES / es-MX)

**Subtitle (iOS):** Teleprompter que te sigue
**Short description (Play):** Teleprompter que sigue tu voz. Graba, añade subtítulos y exporta en minutos.

**Description**
Lee tu guion con naturalidad mientras grabas: Promptly pone tus palabras justo debajo de la cámara
y nunca aparecen en tu video.

• Pega o escribe tu guion
• Desplazamiento manual, a ritmo fijo o con Seguimiento de voz, que avanza mientras hablas
• Graba en 1080p con cuenta atrás, modo espejo y texto ajustable
• Subtítulos creados en tu dispositivo y ajustados a tu guion: edítalos y expórtalos como archivo SRT junto al video
• No necesitas una cuenta. Tus guiones y videos se guardan en tu teléfono.
• Graba y exporta gratis, sin marca de agua. El Seguimiento de voz es gratis en tus primeras 10 tomas; Pro lo desbloquea sin límites.

**Subscription disclosure (es):** precio, periodo, renovación automática, cancelación al menos 24 horas
antes de la renovación, gestión en los ajustes de la cuenta de la tienda, enlaces a los Términos y a la
Privacidad.

---

## Brazilian Portuguese (pt-BR)

**Subtitle (iOS):** Teleprompter que segue sua voz
**Short description (Play):** Teleprompter que segue sua voz. Grave, adicione legendas e exporte rápido.

**Description**
Leia seu roteiro com naturalidade enquanto grava: o Promptly mostra suas palavras logo abaixo da
câmera, e elas nunca aparecem no vídeo.

• Cole ou escreva seu roteiro
• Rolagem manual, em ritmo fixo ou com a Rolagem por voz, que avança enquanto você fala
• Grave em 1080p com contagem regressiva, modo espelho e texto ajustável
• Legendas feitas no seu dispositivo e alinhadas ao roteiro: edite e exporte como arquivo SRT junto com o vídeo
• Não precisa de conta. Seus roteiros e vídeos ficam guardados no seu celular.
• Grave e exporte de graça, sem marca d'água. A Rolagem por voz é grátis nas suas primeiras 10 tomadas; o Pro libera o uso ilimitado.

**Subscription disclosure (pt-BR):** preço, período, renovação automática, cancelamento até 24 horas
antes da renovação, gerenciamento nas configurações da conta da loja, links para os Termos e a
Privacidade.

---

## German (de-DE)

**Subtitle (iOS):** Teleprompter, der dir folgt
**Short description (Play):** Teleprompter, der deiner Stimme folgt. Aufnehmen, untertiteln, exportieren.

**Description**
Lies dein Skript ganz natürlich, während du aufnimmst: Promptly zeigt deine Worte direkt unter der
Kamera – und sie landen nie im Video.

• Skript einfügen oder selbst schreiben
• Manuelles Scrollen, festes Tempo oder Stimm-Tracking, das mitläuft, während du sprichst
• Aufnahme in 1080p mit Vorlauf, Spiegelmodus und anpassbarem Text
• Untertitel, die auf deinem Gerät entstehen und zu deinem Skript passen: bearbeiten und als SRT-Datei zusammen mit dem Video exportieren
• Kein Konto nötig. Deine Skripte und Videos werden auf deinem Handy gespeichert.
• Kostenlos aufnehmen und exportieren, ohne Wasserzeichen. Stimm-Tracking ist für deine ersten 10 Aufnahmen kostenlos; Pro schaltet es unbegrenzt frei.

**Subscription disclosure (de):** Preis, Laufzeit, automatische Verlängerung, Kündigung mindestens
24 Stunden vor der Verlängerung, Verwaltung in den Kontoeinstellungen des Stores, Links zu den
Nutzungsbedingungen und zum Datenschutz.

---

## French (fr-FR)

**Subtitle (iOS):** Le téléprompteur qui vous suit
**Short description (Play):** Téléprompteur qui suit votre voix. Filmez, sous-titrez et exportez vite.

**Description**
Lisez votre script naturellement pendant que vous filmez : Promptly affiche vos mots juste sous la
caméra, et ils n’apparaissent jamais dans la vidéo.

• Collez ou rédigez votre script
• Défilement manuel, à vitesse fixe ou avec le Suivi vocal, qui avance pendant que vous parlez
• Filmez en 1080p avec compte à rebours, mode miroir et texte réglable
• Sous-titres créés sur votre appareil et calés sur votre script : modifiez-les et exportez-les en fichier SRT avec la vidéo
• Aucun compte requis. Vos scripts et vos vidéos sont stockés sur votre téléphone.
• Filmez et exportez gratuitement, sans filigrane. Le Suivi vocal est gratuit pour vos 10 premières prises ; Pro le débloque sans limite.

**Subscription disclosure (fr):** prix, durée, renouvellement automatique, résiliation au moins
24 heures avant le renouvellement, gestion dans les réglages du compte de la boutique, liens vers les
Conditions d’utilisation et la Politique de confidentialité.

---

## Arabic (ar)

Addressing follows `src/localization/ar.ts`: no gendered second person (verbal nouns and impersonal
forms). Store copy normally addresses the reader directly, so a native reviewer should decide
whether that rule is kept here.

**Subtitle (iOS):** ملقّن يتابع الصوت
**Short description (Play):** ملقّن يتابع الكلام. تسجيل وإضافة تسميات توضيحية وتصدير في دقائق.

**Description**
قراءة النص بشكل طبيعي أثناء التسجيل: يعرض Promptly الكلمات أسفل الكاميرا مباشرةً، ولا تظهر أبدًا في الفيديو.

• لصق نص جاهز أو كتابته
• تمرير يدوي أو بسرعة ثابتة أو بالمتابعة الصوتية التي تتقدّم مع الكلام
• تسجيل بدقة 1080p مع عدّ تنازلي ووضع المرآة ونص قابل للتعديل
• تسميات توضيحية تُنشأ على الجهاز وتُطابَق مع النص: تعديلها وتصديرها كملف SRT مع الفيديو
• لا حاجة إلى حساب. تُحفظ النصوص والفيديوهات على الهاتف.
• تسجيل وتصدير مجانًا بلا علامة مائية. المتابعة الصوتية مجانية في أول 10 لقطات، ويفتحها Pro بلا حدود.

**Subscription disclosure (ar):** السعر، والمدة، والتجديد التلقائي، وإمكانية الإلغاء قبل 24 ساعة على
الأقل من موعد التجديد، والإدارة من إعدادات الحساب في المتجر، وروابط إلى شروط الاستخدام وسياسة الخصوصية.
