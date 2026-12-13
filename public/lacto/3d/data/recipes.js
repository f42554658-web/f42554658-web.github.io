/* وصفات التجارب — ملف بيانات منفصل.
   إضافة تجربة جديدة = عنصر جديد هنا، من غير كود.
   kind: 'density' (قراءة كثافة) أو 'tube' (إضافة لكذا أنبوبة وقراءة النتيجة).
   rules[].when: تعبير بسيط على facts (milk, fecl3, acid, methylene, alcohol,
   total, hasAll, orderOK, boiled, clot, decolorMin, pos) — أول قاعدة بتتحقق هي النتيجة.
   الأرقام والخطوات من ملف البراكتيكال الرسمي (practical milk hygiene and control). */
window.LAB_RECIPES = [
  {
    id:'lacto', kind:'density', name:'كثافة اللبن — اللاكتوميتر', topic:'Topic 2 · الفحص الطبيعي',
    bench:{bottles:['milk','water'], cylinder:true, lacto:true, thermo:true, burner:true, ice:true, tubes:0, pipette:true},
    notes:'الجهاز متعاير على ٦٠°ف، فكل قراءة لازم تتصحح للحرارة قبل حساب الكثافة.'
  },
  {
    id:'formalin', kind:'tube', name:'الفورمالين — اختبار هيبنر', topic:'Topic 6 · الغش بالمواد الحافظة',
    bench:{bottles:['milk','water','fecl3','acid'], tubes:2, pipette:true},
    protocol:[{r:'milk',ml:5},{r:'water',ml:5},{r:'fecl3',ml:0.5},{r:'acid',ml:5}],
    order:['milk','fecl3','acid'],
    ring:true,
    rules:[
      {when:'!hasAll',  v:'bad',  t:'ناقص مكوّن: لبن + كلوريد حديديك + حمض.'},
      {when:'!orderOK', v:'bad',  t:'مفيش نتيجة موثوقة — الخطوات مش بالترتيب الصح.'},
      {when:'pos',      v:'pos',  t:'حلقة بنفسجية بين الطبقتين ← فيه فورمالين.'},
      {when:'!pos',     v:'neg',  t:'مفيش حلقة ← سليمة.'}
    ],
    notes:'لبن ٥ مل + ٥ مل مية + قطرات كلوريد حديديك ١٠٪، وبعدها حمض جيربر بينزل على جدار الأنبوبة.'
  },
  {
    id:'mbrt', kind:'tube', name:'أزرق الميثيلين — زمن اختفاء اللون', topic:'Topic 7 · اختبارات الجودة (MBRT)',
    bench:{bottles:['milk','methylene'], tubes:1, pipette:true},
    protocol:[{r:'milk',ml:10},{r:'methylene',ml:0.5}],
    order:['milk','methylene'],
    clock:true,
    rules:[
      {when:'!hasAll',          v:'bad',  t:'ناقص مكوّن: ١٠ مل لبن + ٠.٥ مل صبغة.'},
      {when:'!orderOK',         v:'bad',  t:'مفيش نتيجة موثوقة — الصبغة لازم تتحط بعد اللبن.'},
      {when:'decolorMin==null', v:'wait', t:'اللون لسه ما اختفاش — سيب الأنبوبة لحد ما تبقى بيضا.'},
      {when:'decolorMin>=330',  v:'good', t:'اختفى بعد ٥.٥ ساعة أو أكتر ← لبن جيد، أقل من ٥٠٠ ألف بكتيريا/مل.'},
      {when:'decolorMin>=120',  v:'fair', t:'اختفى بين ساعتين و٥.٥ ساعة ← مقبول، ٥٠٠ ألف–٤ مليون بكتيريا/مل.'},
      {when:'decolorMin>=30',   v:'bad',  t:'اختفى بين ٣٠ دقيقة وساعتين ← سيئ، ٤–٢٠ مليون بكتيريا/مل.'},
      {when:'decolorMin<30',    v:'vbad', t:'اختفى في أقل من ٣٠ دقيقة ← سيئ جدًا، أكتر من ٢٠ مليون بكتيريا/مل.'}
    ],
    notes:'١٠ مل لبن + ٠.٥ مل صبغة، وتتحضن على ٣٧°م. الزمن بيتقاس من لحظة الصبغة لحد ما اللون يختفي.'
  },
  {
    id:'cob', kind:'tube', name:'الغليان — Clot on boiling', topic:'Topic 8 · اختبارات الحموضة',
    bench:{bottles:['milk'], tubes:1, pipette:true, burner:true},
    protocol:[{r:'milk',ml:5}],
    boil:true, clotAt:0.23,
    rules:[
      {when:'!hasAll', v:'bad',  t:'الأنبوبة محتاجة ٥ مل لبن.'},
      {when:'!boiled', v:'wait', t:'اللبن لسه ما اتغلا — حطّ الأنبوبة على الموقد.'},
      {when:'clot',    v:'pos',  t:'تكتلات أو حبيبات على جدار الأنبوبة ← حموضة ٠.٢٣٪ أو أكتر. اللبن مش صالح للمعاملة الحرارية.'},
      {when:'!clot',   v:'neg',  t:'مفيش تكتلات ← الحموضة أقل من ٠.٢٣٪.'}
    ],
    notes:'٥ مل لبن في أنبوبة، تتغلى في حمام مائي ٥ دقايق. النتيجة الموجبة: حبيبات ناعمة على جدار الأنبوبة أو تكتل.'
  },
  {
    id:'apt', kind:'tube', name:'الكحول — Alcohol precipitation', topic:'Topic 8 · اختبارات الحموضة',
    bench:{bottles:['milk','alcohol'], tubes:1, pipette:true},
    protocol:[{r:'milk',ml:5},{r:'alcohol',ml:5}],
    order:['milk','alcohol'], clotAt:0.21,
    rules:[
      {when:'!hasAll',  v:'bad',  t:'ناقص مكوّن: لبن + كحول ٦٠٪.'},
      {when:'!orderOK', v:'bad',  t:'مفيش نتيجة موثوقة — الكحول لازم يتضاف على اللبن.'},
      {when:'clot',     v:'pos',  t:'ترسيب أو تكتل بعد الرج ← حموضة ٠.٢١٪ أو أكتر. لازم تبريد أو معاملة حرارية سريعة.'},
      {when:'!clot',    v:'neg',  t:'مفيش ترسيب ← الحموضة أقل من ٠.٢١٪.'}
    ],
    notes:'كميات متساوية من اللبن وكحول إثيلي ٦٠٪، رج كويس، وبعدها شوف الترسيب.'
  },
  {
    id:'freezing', kind:'tube', name:'نقطة التجمد — كشف الغش بالمياه', topic:'Topic 2 · الفحص الطبيعي (ص ١٤)',
    bench:{bottles:['milk'], tubes:1, pipette:true, ice:true},
    protocol:[{r:'milk',ml:5}],
    read:function(s){ return LABK.rnd(s.freezing, 3); },
    rules:[
      {when:'total<5',        v:'bad',  t:'الأنبوبة محتاجة ٥ مل لبن.'},
      {when:'reading==null',  v:'wait', t:'امسك الأنبوبة ودوس «اقرأ» عشان تقرأ الكريوسكوب.'},
      {when:'reading>-0.53',  v:'bad',  t:'أعلى من الطبيعي (أقرب للصفر) ← مية مضافة. W% = (F.p − F.p′) ÷ F.p × ١٠٠.'},
      {when:'reading<-0.57',  v:'bad',  t:'أقل من المدى الطبيعي ← راجع العينة.'},
      {when:'reading>=-0.57', v:'neg',  t:'داخل المدى الطبيعي: −٠.٥٣ إلى −٠.٥٧، والمتوسط −٠.٥٥.'}
    ],
    notes:'جهاز Hortvet. العينة بتحسب نقطة تجمدها من نسبة المية المضافة بنفس معادلة الملف.'
  },
  {
    id:'free', kind:'tube', name:'معمل حر — موادك', topic:'من عندك',
    bench:{bottles:'ALL', tubes:2, pipette:true, burner:true, ice:true, cylinder:true, lacto:true, thermo:true},
    rules:[
      {when:'total<0.1', v:'',    t:'فاضية — مفيش نتيجة.'},
      {when:'total>=0.1', v:'neg', t:'خليط — شوف التفاعلات اللي تحت.'}
    ],
    notes:'كل المواد اللي عندك على الطربيزة. أي مادة تضيفها من محرر المواد بتظهر هنا.'
  }
];
