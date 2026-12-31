// MACHINE TRANSLATION: these Arabic templates and sample need a native speaker's review before launch.
/**
 * Arabic (Modern Standard) script templates and first-run sample, translated from the English
 * originals in `../templates.ts` and `../sample.ts` (same ids, order, targetSec, blank count and
 * paragraphs). Right-to-left text; blanks keep the ASCII square brackets.
 *
 * Addressing follows `src/localization/ar.ts` (never gender the user):
 * - Titles and descriptions are UI copy: verbal nouns or impersonal phrasing, no second person.
 * - Blanks name what to fill in with the definite article ("[الاسم]", "[السبب]"), not "your".
 * - Bodies are spoken by the creator: first-person singular verbs (not gendered in Arabic),
 *   no adjectives about the speaker, and masculine-plural imperatives for the audience
 *   ("جرّبوا", "تابعوني"), the usual inclusive way to address a group (as the Hebrew copy does).
 * The sample names the Record button exactly as `editor.record` does: «تسجيل».
 */
import type { SampleScript, ScriptTemplate } from '../templateTypes';

export const templates: ScriptTemplate[] = [
  {
    id: 'quickTip',
    title: 'نصيحة سريعة',
    description: 'فكرة مفيدة واحدة، من البداية إلى النهاية في 30 ثانية',
    targetSec: 30,
    body: `توقفوا عن [الخطأ الشائع] — وافعلوا هذا بدلًا منه.

[النصيحة في جملة واحدة].

لماذا تنجح؟ [السبب بكلمات بسيطة].

جرّبوها في المرة القادمة عند [المهمة]، وأخبروني كيف كانت النتيجة.`,
  },
  {
    id: 'miniStory',
    title: 'قصة قصيرة',
    description: 'لحظة، ثم منعطف، ثم الدرس المستفاد',
    targetSec: 60,
    body: `[متى حدث ذلك]، كنت [ما كنت أفعله].

كان كل شيء على ما يرام حتى [اللحظة التي تغيّر فيها كل شيء].

كان أمامي خياران: [الخيار الأول] أو [الخيار الثاني].

اخترت [الاختيار]، و[ما حدث بعد ذلك].

ما تعلّمته: [الدرس].

إن كنتم [في موقف مشابه]، فتذكّروا ذلك.`,
  },
  {
    id: 'myth',
    title: 'خرافة أم حقيقة',
    description: 'تصحيح فكرة خاطئة شائعة لدى الجمهور',
    targetSec: 45,
    body: `ربما سمعتم أن [الخرافة].

يبدو الكلام منطقيًا. لكنه غير صحيح.

الحقيقة هي أن [المعلومة الصحيحة].

والدليل: [رقم أو دراسة أو مثال شخصي].

لذلك في المرة القادمة التي يقول فيها أحدهم إن [الخرافة]، ستعرفون الحقيقة.`,
  },
  {
    id: 'threeThings',
    title: '3 أشياء',
    description: 'قائمة قصيرة يحفظها الناس ويشاركونها',
    targetSec: 45,
    body: `ثلاثة أشياء عن [الموضوع] تمنّيت لو عرفتها عندما بدأت.

أولًا: [الشيء الأول].

ثانيًا: [الشيء الثاني].

ثالثًا — وهذا هو الأهم — [الشيء الثالث].

احفظوا هذا الفيديو، وتابعوني لمزيد من المحتوى عن [الموضوع].`,
  },
  {
    id: 'review',
    title: 'مراجعة صادقة',
    description: 'ما يتقنه المنتج، وأين يقصّر',
    targetSec: 60,
    body: `أستخدم [المنتج] منذ [المدة]. وهذا رأيي بصراحة.

ما أحبّه: [أفضل ما فيه].

ما فاجأني: [شيء غير متوقع].

ما يمكن تحسينه: [نقطة الضعف].

لمن يناسب: [المشتري المناسب]. ولمن لا يناسب: [المشتري غير المناسب].

حكمي النهائي: [الخلاصة في سطر واحد].`,
  },
  {
    id: 'howTo',
    title: 'شرح خطوة بخطوة',
    description: 'تعليم مهمة في بضع خطوات واضحة',
    targetSec: 60,
    body: `إليكم طريقة [الوصول إلى النتيجة] في [عدد] خطوات.

الخطوة الأولى: [الخطوة الأولى].

الخطوة الثانية: [الخطوة الثانية].

الخطوة الثالثة: [الخطوة الثالثة].

ما يفوت معظم الناس: [الخطأ الشائع].

هذا كل شيء. جرّبوها وأروني النتيجة.`,
  },
  {
    id: 'launch',
    title: 'إعلان',
    description: 'إطلاق أو فعالية أو خبر، مع خطوة تالية واحدة واضحة',
    targetSec: 30,
    body: `خبر كبير: [ما الجديد].

إنه موجّه إلى [الفئة المستفيدة]، لكي تتمكنوا من [الفائدة].

متاح [متى وأين].

[الإجراء المطلوب من الجمهور] — الرابط [مكان الرابط].`,
  },
  {
    id: 'intro',
    title: 'تعريف بالنفس',
    description: 'فيديو مثبّت يوضح للمشاهدين الجدد سبب المتابعة',
    targetSec: 45,
    body: `مرحبًا، معكم [الاسم].

أساعد [الفئة المستهدفة] في [مجال المساعدة].

أطلقت هذه القناة لأن [السبب].

ستجدون هنا [نوع المحتوى]، كل [فترة النشر].

إن بدا لكم هذا مفيدًا، تابعوني — وألقوا التحية في التعليقات.`,
  },
];

export const sample: SampleScript = {
  title: 'أول فيديو لي على Camfident',
  body: `مرحبًا! هذا أول فيديو أسجّله باستخدام الملقّن.

وإليكم السر: أنا أقرأ هذا الكلام الآن، لكن لا يبدو ذلك — لأن الكلمات موجودة أسفل الكاميرا مباشرة.

يتحرك النص بسرعة ثابتة، ويمكن تسريعه أو إبطاؤه قبل التسجيل.

جرّبوا بأنفسكم: اضغطوا على «تسجيل»، واقرؤوا هذا بصوت عالٍ، ولاحظوا كم يبدو الأمر طبيعيًا.`,
};
