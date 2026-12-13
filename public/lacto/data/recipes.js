/* وصفات معمل الألبان — ملف بيانات منفصل.
   إضافة تجربة = عنصر جديد هنا. الأرقام كلها من ملف البراكتيكال الرسمي
   (practical milk hygiene and control) والصفحة مذكورة مع كل تجربة.
   kind: card = إجراء خطوة بخطوة من غير محاكاة. */
window.LAB_RECIPES = [
/* ================= Topic 2 · الفحص الطبيعي ================= */
{
  id:'lacto', name:'كثافة اللبن — اللاكتوميتر', topic:'Topic 2 · الفحص الطبيعي', page:'ص ٨–٩',
  vessels:1, shape:'cyl', vesselName:'الأسطوانة', capacity:100,
  bottles:['milk','water'],
  actions:[{id:'read', label:'اقرأ اللاكتوميتر'}],
  read:function(s){ return LABK.rnd(s.clr - ((s.tempC*9/5 + 32) - 60)*0.1, 2); },
  onEval:function(v, s){
    if(v.reading === null) return;
    var F = s.tempC*9/5 + 32;
    v.clr = LABK.rnd(v.reading + (F - 60)*0.1, 3);
    v.sg = LABK.rnd(v.clr/1000 + 1, 5);
    v.min = {cow:1.028, buffalo:1.033, sheep:1.039, goat:1.028}[s.species] || 1.028;
    v.max = {cow:1.034, buffalo:1.036, sheep:1.039, goat:1.028}[s.species] || 1.034;
  },
  rules:[
    {when:'total<5', v:'', t:'الأسطوانة فاضية — صب لبن الأول.'},
    {when:'reading==null', v:'wait', t:'لسه ما قريتش الجهاز — دوس «اقرأ اللاكتوميتر».'},
    {when:'sg<min', v:'bad', t:'الكثافة أقل من مدى النوع ← احتمال مية مضافة.'},
    {when:'sg>max', v:'bad', t:'الكثافة أعلى من مدى النوع ← احتمال فرز (شيل دهن).'},
    {when:'sg>=min', v:'neg', t:'الكثافة داخل المدى الطبيعي للنوع.'}
  ],
  calc:{ q:'احسب الكثافة النوعية (Sp. Gr.) من القراءة المصححة.',
    answer:function(s){ return s.sg; }, tol:0.0008,
    solution:function(s){ return 'CLR = ' + s.clr.toFixed(2) + ' · الكثافة = CLR ÷ ١٠٠٠ + ١ = ' + s.sg.toFixed(4); } },
  notes:'الجهاز متعاير على ٦٠°ف: CLR = LR + (ف − ٦٠) × ٠.١، والكثافة = CLR ÷ ١٠٠٠ + ١.'
},
/* ================= Topic 5 · الفحص الكيماوي ================= */
{
  id:'gerber', name:'الدهن — طريقة جيربر', topic:'Topic 5 · الفحص الكيماوي', page:'ص ١٩–٢٢',
  vessels:1, shape:'buty', vesselName:'البوتيروميتر', capacity:30,
  bottles:['milk','acid','amyl'],
  protocol:[{r:'acid',ml:10},{r:'amyl',ml:1},{r:'milk',ml:11}],
  order:['acid','amyl','milk'],
  actions:[{id:'centrifuge', label:'سنترفيوج'}, {id:'read', label:'اقرأ الدهن'}],
  read:function(s, v){ return (v.spun ? s.fat : LABK.rnd(s.fat*0.4, 1)); },
  onEval:function(v, s){ v.fat = v.reading; v.legal = {cow:3, buffalo:6.5, sheep:4, goat:2.5}[s.species]; },
  rules:[
    {when:'!hasAll', v:'bad', t:'ناقص: ١٠ مل حمض + ١ مل كحول أميلي + ١١ مل لبن.'},
    {when:'!orderOK', v:'bad', t:'الترتيب غلط — الحمض والكحول الأول وبعدين اللبن على الجدار.'},
    {when:'!spun', v:'wait', t:'لسه ما اتسنترش — سنترفيوج وبعدها اقرأ.'},
    {when:'reading==null', v:'wait', t:'دوس «اقرأ الدهن» بعد السنترة.'},
    {when:'fat<legal', v:'bad', t:'الدهن أقل من النسبة القانونية ← فرز جزئي و/أو مية مضافة.'},
    {when:'fat>=legal', v:'neg', t:'الدهن مطابق أو أعلى من النسبة القانونية.'}
  ],
  notes:'الدهن القانوني: بقر ٣٪ · جاموس ٦.٥٪ · غنم ٤٪ · ماعز ٢.٥٪. أقل من كده = فرز و/أو مية.'
},
{
  id:'chloride', name:'الكلوريد — معايرة فولهارد', topic:'Topic 5 · الفحص الكيماوي', page:'ص ٣٠',
  kind:'card',
  procedure:[
    '١٠ مل حمض نيتريك ٢٥٪ + ٥ مل نترات فضة N/١٠ + ١ مل محلول شب حديديك مشبع في طبق بورسلين.',
    'خلط كويس، وبعدها عاير بـ ثيوسيانات أمونيوم N/١٠ لحد ما لون بني يظهر ويثبت دقيقتين.',
    'سجّل حجم الثيوسيانات = R.',
    'Cl % = (٥ − R) × ١ × ٠.٠٠٣٥٤٦',
    'Koestler number = (Cl % ÷ اللاكتوز %) × ١٠٠ — أقل من ٢ طبيعي، وأكتر من ٣ في حالة التهاب الضرع.'
  ],
  resultText:'الكلوريد الطبيعي: جاموس ٠.١٠٦–٠.١٤٢ (متوسط ٠.١١٩) · بقر ٠.١٣–٠.١٦٣ (متوسط ٠.١٤٧). في التهاب الضرع بيرتفع: جاموس ٠.١٧٣–٠.٢٧١ · بقر ٠.١٧–٠.٢٥٣.',
  notes:'ارتفاع الكلوريد بيحصل في التهاب الضرع وآخر فترة الحليب عشان يعوّض نقص اللاكتوز.'
},
{
  id:'ash', name:'الرماد — Ash %', topic:'Topic 5 · الفحص الكيماوي', page:'ص ٢٨',
  kind:'card',
  procedure:[
    '١٠ مل لبن في طبق بورسلين متوزّن قبل كده.',
    'تسخين على ١٠٠°م لتبخير المية.',
    'حرق في فرن مافل على ٤٥٠°م لطرد الكربون، ومتعديش ٥٥٠°م عشان الكلوريدات المتطايرة متتبخرش.',
    'تبريد وتوزين، وتكرار الحرق والتبريد والتوزين لحد وزنين متساويين.',
    'Ash % = (وزن الطبق بالرماد − وزن الطبق الفاضي) × ١٠٠'
  ],
  resultText:'نتيجة أقل من ٠.٧١٥ جم/١٠٠ مل معناها مية مضافة. الرماد لونه أبيض رمادي ومكوّنه أساسًا فوسفات وكلوريدات كالسيوم وصوديوم.'
},
/* ================= Topic 6 · الغش والمواد الحافظة ================= */
{
  id:'formalin', name:'الفورمالين — اختبار هيبنر', topic:'Topic 6 · الغش والمواد الحافظة', page:'ص ٣٤–٣٥',
  vessels:2, shape:'tube', capacity:20,
  bottles:['milk','water','fecl3','acid'],
  protocol:[{r:'milk',ml:5},{r:'water',ml:5},{r:'fecl3',ml:0.5},{r:'acid',ml:5}],
  order:['milk','fecl3','acid'],
  actions:[{id:'read', label:'اقرأ النتيجة'}],
  onEval:function(v, s, i){
    var iM = v.order.indexOf('milk'), iF = v.order.indexOf('fecl3'), iA = v.order.indexOf('acid');
    var ok = (LABK.vVol(v,'milk') > 0 && LABK.vVol(v,'fecl3') > 0 && LABK.vVol(v,'acid') > 0 && iM >= 0 && iF > iM && iA > iF);
    v.valid = ok;
    v.ring = ok && i === 0 ? 0.9 : 0;
    v.ringY = 45;
    if(LABK.vVol(v,'acid') > 0 && (iF < 0 || iA < iF) && LABK.vVol(v,'milk') > 0) v.tint = '#9a7a52';
  },
  rules:[
    {when:'!hasAll', v:'bad', t:'ناقص مكوّن: لبن + كلوريد حديديك + حمض.'},
    {when:'!orderOK', v:'bad', t:'مفيش نتيجة موثوقة — الخطوات مش بالترتيب الصح.'},
    {when:'valid', v:'pos', t:'حلقة بنفسجية بين الطبقتين ← فيه فورمالين.'},
    {when:'!valid', v:'neg', t:'مفيش حلقة ← سليمة.'}
  ],
  notes:'لبن ٥ مل + ٥ مل مية + قطرات كلوريد حديديك ١٠٪، وبعدها حمض جيربر بينزل على جدار الأنبوبة.'
},
/* ================= Topic 7 · اختبارات الجودة ================= */
{
  id:'mbrt', name:'أزرق الميثيلين — زمن اختفاء اللون', topic:'Topic 7 · اختبارات الجودة', page:'ص ٤٢–٤٣',
  vessels:1, shape:'tube', capacity:20,
  bottles:['milk','methylene'],
  protocol:[{r:'milk',ml:10},{r:'methylene',ml:0.5}],
  order:['milk','methylene'],
  actions:[{id:'incubate', label:'حضّن ٣٧°م'}, {id:'read', label:'سجّل الزمن'}],
  read:function(s){ return s.decolorMin; },
  onEval:function(v, s){ if(v.incubated && v.reading !== null){ v.decolor = v.reading; v.tint = '#f7f5ec'; } },
  rules:[
    {when:'!hasAll', v:'bad', t:'ناقص: ١٠ مل لبن + ٠.٥ مل صبغة.'},
    {when:'!orderOK', v:'bad', t:'مفيش نتيجة موثوقة — الصبغة بعد اللبن.'},
    {when:'reading==null', v:'wait', t:'حضّن وبعدها سجّل الزمن.'},
    {when:'decolor>=330', v:'neg', t:'٥.٥ ساعة أو أكتر ← لبن جيد، أقل من ٥٠٠ ألف بكتيريا/مل.'},
    {when:'decolor>=120', v:'bad', t:'بين ساعتين و٥.٥ ساعة ← مقبول، ٥٠٠ ألف–٤ مليون بكتيريا/مل.'},
    {when:'decolor>=30', v:'bad', t:'بين ٣٠ دقيقة وساعتين ← سيئ، ٤–٢٠ مليون بكتيريا/مل.'},
    {when:'decolor<30', v:'bad', t:'أقل من ٣٠ دقيقة ← سيئ جدًا، أكتر من ٢٠ مليون بكتيريا/مل.'}
  ],
  notes:'تحضين على ٣٧°م، وفحص بعد ٣٠ دقيقة وبعدها كل نص ساعة لحد اختفاء اللون.'
},
{
  id:'catalase', name:'الكتاليز — حجم الأكسجين', topic:'Topic 7 · اختبارات الجودة', page:'ص ٤٤–٤٥',
  vessels:1, shape:'tube', capacity:25,
  bottles:['milk','h2o2'],
  protocol:[{r:'milk',ml:10},{r:'h2o2',ml:5}],
  order:['milk','h2o2'],
  actions:[{id:'incubate', label:'حضّن'}, {id:'read', label:'اقرأ حجم O₂'}],
  read:function(s){ return s.catalase; },
  onEval:function(v){ if(v.incubated && v.reading !== null) v.o2 = v.reading; },
  rules:[
    {when:'!hasAll', v:'bad', t:'ناقص: ١٠ مل لبن + ٥ مل H₂O₂ ٠.٥٪.'},
    {when:'!orderOK', v:'bad', t:'مفيش نتيجة موثوقة — الترتيب غلط.'},
    {when:'o2==null', v:'wait', t:'حضّن الأنبوبة مقلوبة وبعدها اقرأ حجم الأكسجين.'},
    {when:'o2>2.5', v:'bad', t:'أكتر من ٢.٥ سم³ ← لبن سيئ (عد بكتيري عالي أو خلايا جسمية عالية).'},
    {when:'o2>=2', v:'neg', t:'بين ٢ و٢.٥ سم³ ← مقبول.'},
    {when:'o2<2', v:'neg', t:'من ٠ لـ٢ سم³ ← طبيعي.'}
  ],
  notes:'الأنبوبة البسيطة: ١٠ مل لبن + ٥ مل H₂O₂ ٠.٥٪ وتتحضن مقلوبة على ٢٥°م ساعتين. إنزيم الكتاليز بيتدمر بالحرارة (٧٣°م لمدة ٣٠ دقيقة).'
},
{
  id:'sediment', name:'الرواسب — الطرد المركزي', topic:'Topic 7 · اختبارات الجودة', page:'ص ٤٥–٤٦',
  vessels:1, shape:'cyl', vesselName:'أنبوبة ترومسدورف', capacity:20,
  bottles:['milk'],
  protocol:[{r:'milk',ml:10}],
  actions:[{id:'centrifuge', label:'سنترفيوج ٢٠٠٠ لفة/١٠ د'}, {id:'read', label:'اقرأ الرواسب'}],
  read:function(s){ return s.sediment; },
  onEval:function(v, s){ if(v.spun && v.reading !== null) v.sed = v.reading; },
  rules:[
    {when:'!hasAll', v:'bad', t:'الأنبوبة محتاجة ١٠ مل لبن.'},
    {when:'sed==null', v:'wait', t:'سنتر الأنبوبة وبعدها اقرأ حجم الرواسب.'},
    {when:'sed>0.002', v:'bad', t:'أكتر من التدريج ٢ (٠.٠٠٢٪) ← أتربة أو التهاب ضرع.'},
    {when:'sed<=0.002', v:'neg', t:'الرواسب لحد التدريج ٢ (٠.٠٠٢٪) ← طبيعي.'}
  ],
  notes:'التدريج ١ = ٠.٠٠١٪ والتدريج ٢ = ٠.٠٠٢٪. لون الرواسب: أبيض بنقط سودا طبيعي · دموي أو مخاطي التهاب ضرع · أصفر مخضر تلوث برازي · مخضر أو بني صديد.'
},
/* ================= Topic 8 · اختبارات الحموضة ================= */
{
  id:'cob', name:'الغليان — Clot on boiling', topic:'Topic 8 · اختبارات الحموضة', page:'ص ٣٩',
  vessels:1, shape:'tube', capacity:20,
  bottles:['milk'],
  protocol:[{r:'milk',ml:5}],
  actions:[{id:'heat', label:'اغلي ٥ دقايق'}],
  onEval:function(v, s){ if(v.boiled) v.clot = (s.acidity >= 0.23); },
  rules:[
    {when:'!hasAll', v:'bad', t:'الأنبوبة محتاجة ٥ مل لبن.'},
    {when:'!boiled', v:'wait', t:'لسه ما اتغلا — سخّن الأنبوبة.'},
    {when:'clot', v:'pos', t:'تكتل أو حبيبات على الجدار ← حموضة ٠.٢٣٪ أو أكتر. اللبن مش صالح للمعاملة الحرارية.'},
    {when:'!clot', v:'neg', t:'مفيش تكتل ← الحموضة أقل من ٠.٢٣٪.'}
  ],
  notes:'٥ مل لبن في أنبوبة تتغلى في حمام مائي ٥ دقايق. الموجب: حبيبات ناعمة على جدار الأنبوبة أو تكتل.'
},
{
  id:'apt', name:'الكحول — Alcohol precipitation', topic:'Topic 8 · اختبارات الحموضة', page:'ص ٣٩',
  vessels:1, shape:'tube', capacity:20,
  bottles:['milk','alcohol'],
  protocol:[{r:'milk',ml:5},{r:'alcohol',ml:5}],
  order:['milk','alcohol'],
  onEval:function(v, s){
    if(LABK.vVol(v,'alcohol') > 0 && LABK.vVol(v,'milk') > 0 && LABK.orderOK(v, ['milk','alcohol'])) v.clot = (s.acidity >= 0.21);
  },
  rules:[
    {when:'!hasAll', v:'bad', t:'ناقص: لبن + كحول ٦٠٪ بنسب متساوية.'},
    {when:'!orderOK', v:'bad', t:'مفيش نتيجة موثوقة — الكحول بعد اللبن.'},
    {when:'clot', v:'pos', t:'ترسيب أو تكتل بعد الرج ← حموضة ٠.٢١٪ أو أكتر. لازم تبريد أو معاملة حرارية سريعة.'},
    {when:'!clot', v:'neg', t:'مفيش ترسيب ← الحموضة أقل من ٠.٢١٪.'}
  ],
  notes:'الاختبار أكتر حساسية من الغليان، فبيحذّر بدري قبل ما اللبن يتخثر.'
},
{
  id:'acidity', name:'الحموضة — المعايرة بـ NaOH', topic:'Topic 8 · اختبارات الحموضة', page:'ص ٤١',
  vessels:1, shape:'flask', vesselName:'طبق المعايرة', capacity:25,
  bottles:['milk','phph','naoh'],
  protocol:[{r:'milk',ml:10},{r:'phph',ml:1}],
  order:['milk','phph'],
  titrateMl:function(s){ return LABK.rnd(s.acidity*10, 1); },
  actions:[{id:'titrate', label:'عايِر بـ NaOH N/٩'}, {id:'read', label:'سجّل الحجم'}],
  read:function(s, v){ return v.naoh; },
  onEval:function(v){
    if(v.pink && v.reading === null) v.R = v.naoh;
    if(v.reading !== null) v.R = v.reading;
  },
  rules:[
    {when:'!hasAll', v:'bad', t:'ناقص: ١٠ مل لبن + ١ مل فينولفثالين.'},
    {when:'!orderOK', v:'bad', t:'مفيش نتيجة موثوقة — الفينولفثالين بيتحط قبل المعايرة.'},
    {when:'!pink', v:'wait', t:'لسه اللون الوردي ما ظهرش — كمّل معايرة.'},
    {when:'R>1.6', v:'bad', t:'الحموضة أعلى من الطبيعي (٠.١٢–٠.١٦٪).'},
    {when:'R<1.2', v:'bad', t:'الحموضة أقل من الطبيعي (٠.١٢–٠.١٦٪) ← احتمال التهاب ضرع أو آخر فترة حليب.'},
    {when:'R>=1.2', v:'neg', t:'الحموضة داخل المدى الطبيعي ٠.١٢–٠.١٦٪.'}
  ],
  calc:{ q:'احسب الحموضة ٪ (Acidity % = R ÷ ١٠).',
    answer:function(s){ return s.acidity; }, tol:0.012,
    solution:function(s){ return 'الحموضة = ' + (s.acidity*10).toFixed(1) + ' ÷ ١٠ = ' + s.acidity.toFixed(2) + '٪'; } },
  notes:'١٠ مل لبن + ١ مل فينولفثالين + ٢٠ مل مية مقطرة خالية من CO₂، ومعايرة بـ NaOH N/٩ لحد اللون الوردي. الطبيعي ٠.١٢–٠.١٦٪ (متوسط ٠.١٤٪) ودرجة الحموضة ١٢–١٦.'
},
/* ================= Topic 10 · كفاءة المعاملة الحرارية ================= */
{
  id:'phosphatase', name:'الفوسفاتيز — كفاءة البسترة', topic:'Topic 10 · كفاءة المعاملة الحرارية', page:'ص ٥٨–٥٩',
  kind:'card',
  procedure:[
    '١٠ مل لبن + ١ مل من كاشف الفينول (phenol reagent) في أنبوبة.',
    'تحضين في حمام مائي على ٣٧°م لمدة ٢٤ ساعة (حسب جدول الملف).',
    'قراءة اللون الناتج ومقارنته بالجدول.'
  ],
  resultText:'لون بني فاتح = بسترة كفؤة · لون أزرق = فوسفاتيز موجود يعني اللبن خام أو البسترة مش كاملة.',
  notes:'الإنزيم بيتدمر بالبسترة، فوجوده معناه إن المعاملة الحرارية مش كفؤة.'
},
{
  id:'storch', name:'ستورش — فوق أكسيد الهيدروجين', topic:'Topic 10 · كفاءة المعاملة الحرارية', page:'ص ٦٠',
  kind:'card',
  procedure:[
    '٥ مل لبن في أنبوبة نظيفة + كاشف جواياك (Guaiac) بنسبة ٠.٥ مل، ورج كويس.',
    'إضافة قطرة من فوق أكسيد الهيدروجين ومشاهدة اللون.'
  ],
  resultText:'ظهور لون أزرق سريع = إنزيم البيروكسيديز موجود → اللبن خام أو التسخين أقل من المطلوب.',
  notes:'الاختبار بيعتمد على إنزيم البيروكسيديز اللي بيتدمر بالحرارة زي الفوسفاتيز.'
},
/* ================= Topic 9 · الفحص الميكروبيولوجي ================= */
{
  id:'spc', name:'العد البكتيري الكلي (SPC)', topic:'Topic 9 · الفحص الميكروبيولوجي', page:'ص ٤٧–٤٩',
  kind:'card',
  procedure:[
    'تخفيف العينة تخفيفات متتالية (١/١٠ · ١/١٠٠ · ١/١٠٠٠ …) بمحلول ملحي أو ماء بيبتون.',
    '١ مل من التخفيف المناسب في طبق بتري، وبعدها صب وسط أجار (plate count agar) وخلط وتسييح.',
    'تحضين الأطباق مقلوبة على ٣٧°م لمدة ٢٤–٤٨ ساعة.',
    'عد المستعمرات في الأطباق اللي فيها ٣٠–٣٠٠ مستعمرة.',
    'Total colony count /ml = عدد المستعمرات × معامل التخفيف.'
  ],
  resultText:'النتيجة النهائية نصية: عدّ المستعمرات × معامل التخفيف. مفيش محاكاة للعد هنا — ده إجراء معملي بيتنفذ بالطبق والعد.',
  notes:'ده اختبار عد بكتيري على وسط غذائي، فمتعملش له محاكاة رقمية كاذبة.'
},
{
  id:'coliform', name:'الكوليفورم — الاختبار التمهيدي', topic:'Topic 9 · الفحص الميكروبيولوجي', page:'ص ٥٠–٥١',
  kind:'card',
  procedure:[
    'تلقيح أنابيب وسط ماكونكي (MacConkey broth) بالعينة وبالتخفيفات.',
    'تحضين الأنابيب على ٣٧°م ومشاهدة إنتاج الحمض (لون أصفر) والغاز.',
    'تأكيد أي أنبوبة موجبة باختبارات تأكيدية (أجار إندول / بريل).'
  ],
  resultText:'وجود غاز + حمض في أنابيب دورهام = اختبار تمهيدي موجب للكوليفورم. النتيجة تُكتب نصيًا حسب الأنابيب الموجبة.',
  notes:'عدّ الكوليفورم بيعتمد على الأنابيب الموجبة والجداول الإحصائية، مش محاكاة.'
},
/* ================= Topic 11 · التهاب الضرع ================= */
{
  id:'schalm', name:'شالم — اختبار CMT', topic:'Topic 11 · التهاب الضرع', page:'ص ٦٣–٦٤',
  kind:'card',
  procedure:[
    'في طبق الاختبار: كميات متساوية من لبن كل ربع ضرع + كاشف CMT.',
    'تحريك دائري لمدة ١٠–١٥ ثانية ومشاهدة شكل الجل.',
    'القراءة: مفيش تغيير = سالب · جل خفيف = تتبع · جل واضح = موجب · جل سميك = موجب قوي.'
  ],
  resultText:'تكوّن لون بنفسجي غامق في أقل من ١٥ ثانية = التهاب ضرع.',
  notes:'الاختبار بيعتمد على عدد الخلايا الجسمية في اللبن.'
}
];
