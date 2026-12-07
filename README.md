# Studley AI Tutor

بناء منصة Studley AI التعليمية الذكية للمذاكرة بنموذج BYOK (Bring Your Own Key) يعتمد على مفتاح Google Gemini API مجاني يُحفظ بأمان في متصفح المستخدم:

1. إعداد وحفظ المفتاح (BYOK):
- واجهة ترحيبية ودليل خطوة بخطوة لاستخراج مفتاح Gemini المجاني من Google AI Studio وحفظه في localStorage.

2. استيعاب المستندات والمحتوى:
- رفع ومعالجة ملفات PDF والمحاضرات محلياً في المتصفح.
- تفريغ وتلخيص روابط محاضرات يوتيوب واستخراج الأسئلة منها.

3. المدرس الافتراضي الذكي (AI Tutor):
- دردشة تفاعلية ومباشرة مع محتوى المستندات، مع تقديم شروحات تدريجية وإسناد الإجابات بأرقام الصفحات.

4. أدوات التعلّم النشط:
- توليد تلقائي للبطاقات التعليمية الذكية (Smart Flashcards) مع خوارزمية التكرار المتباعد (Spaced Repetition).
- اختبارات تدريبية تفاعلية (اختيار من متعدد، ملء فراغات، وأسئلة مقالية يصححها الذكاء الاصطناعي مع تقديم تغذية راجعة).

5. أدوات الإنتاجية والتنظيم:
- خرائط مفاهيم بصرية تفاعلية (Mind Maps) لتلخيص الدروس شجرياً.
- خطة مذاكرة تكيفية مع مؤقت بومودورو للتركيز.
- تحويل النصوص والملخصات إلى صوت (Text-to-Speech) باستخدام محرك الصوت في المتصفح.
- تصدير الفلاش كاردز لصيغة Anki وملخصات بصيغة PDF للطباعة.

تصميم عصري متجاوب يدعم اللغة العربية والإنجليزية ويعمل بسلاسة على الهواتف والأجهزة اللوحية والكمبيوتر.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://gemini-scribe-learn.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/91a4a9b5-916a-4823-928b-91f84b11626e).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
