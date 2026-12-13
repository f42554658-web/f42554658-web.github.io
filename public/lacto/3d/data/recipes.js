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
    id:'gerber', kind:'tube', name:'الدهن — طريقة جيربر', topic:'Topic 5 · الفحص الكيماوي (ص ١٩–٢٢)',
    bench:{bottles:['milk','acid','amyl'], tubes:1, pipette:true},
    protocol:[{r:'milk',ml:11},{r:'acid',ml:10},{r:'amyl',ml:1}],
    order:['milk','acid','amyl'],
    acts:[{id:'spin', label:'سنترفيوج ١٥٠٠ لفة/دقيقة ٣ دقايق'}],
    read:function(s){ return LABK.rnd(s.fat, 1); },
    rules:[
      {when:'!hasAll',      v:'bad',  t:'ناقص: ١١ مل لبن + ١٠ مل حمض + ١ مل كحول أميلي.'},
      {when:'!orderOK',     v:'bad',  t:'الحمض لازم يتحط على اللبن الأول، وبعده الكحول الأميلي.'},
      {when:'!spun',        v:'wait', t:'الأنبوبة لسه ما اتسنترت — دوس «سنترفيوج».'},
      {when:'reading==null',v:'wait', t:'دوس «اقرأ» عشان تقرا نسبة الدهن من البيوتيروميتر.'},
      {when:'reading<minFat', v:'bad', t:'الدهن أقل من الحد القانوني للنوع ده ← احتمال فرز أو مية مضافة.'},
      {when:'reading>=minFat',v:'neg', t:'الدهن مطابق للحد القانوني أو أعلى (بقر ٣٪ · جاموس ٦.٥٪ · غنم ٤٪ · ماعز ٢.٥٪).'}
    ],
    notes:'١١ مل لبن + ١٠ مل حمض + ١ مل كحول أميلي، سنترفيجة ١٥٠٠ لفة/دقيقة ٣ دقايق، وبعدها حمام مائي ٦٥°م للقراءة.'
  },
  {
    id:'catalase', kind:'tube', name:'الكتاليز — حجم الأكسجين', topic:'Topic 7 · اختبارات الجودة (ص ٤٤–٤٥)',
    bench:{bottles:['milk','h2o2'], tubes:1, pipette:true},
    protocol:[{r:'milk',ml:10},{r:'h2o2',ml:5}],
    order:['milk','h2o2'],
    acts:[{id:'spin', label:'اقلب الأنبوبة ٢ ساعة'}],
    read:function(s){ return LABK.rnd(s.catalase, 1); },
    rules:[
      {when:'!hasAll',      v:'bad',  t:'ناقص: ١٠ مل لبن + ٥ مل فوق أكسيد هيدروجين ٠.٥٪.'},
      {when:'!orderOK',     v:'bad',  t:'اللبن الأول وبعده فوق أكسيد الهيدروجين.'},
      {when:'!spun',        v:'wait', t:'اقلب الأنبوبة وسيبها ٢ ساعة على ٢٥°م، وبعدها اقرأ حجم الأكسجين.'},
      {when:'reading==null',v:'wait', t:'دوس «اقرأ» لقياس حجم الأكسجين (سم³).'},
      {when:'reading>2.5',  v:'bad',  t:'أكتر من ٢.٥ سم³ ← لبن سيئ (كتاليز عالي).'},
      {when:'reading>=2',   v:'fair', t:'حتى ٢.٥ سم³ ← مقبول.'},
      {when:'reading>=0',   v:'neg',  t:'من ٠ إلى ٢ سم³ ← طبيعي.'}
    ],
    notes:'إنزيم الكتاليز بيتدمر على ٧٣°م لمدة ٣٠ دقيقة.'
  },
  {
    id:'sediment', kind:'tube', name:'الرسوب — ترومسدورف', topic:'Topic 7 · اختبارات الجودة (ص ٤٥–٤٦)',
    bench:{bottles:['milk'], tubes:1, pipette:true},
    protocol:[{r:'milk',ml:10}],
    acts:[{id:'spin', label:'سنترفيوج ٢٠٠٠ لفة/دقيقة ١٠ دقايق'}],
    read:function(s){ return LABK.rnd(s.sediment, 4); },
    rules:[
      {when:'!hasAll',      v:'bad',  t:'الأنبوبة محتاجة ١٠ مل لبن.'},
      {when:'!spun',        v:'wait', t:'دوس «سنترفيوج» ٢٠٠٠ لفة/دقيقة ١٠ دقايق.'},
      {when:'reading==null',v:'wait', t:'دوس «اقرأ» لقراءة درجة الرسوب.'},
      {when:'reading>=0.002',v:'bad', t:'الدرجة ٢ أو أكتر (٠.٠٠٢٪) ← رسوب عالي، العينة ملوثة.'},
      {when:'reading>=0.001',v:'fair',t:'الدرجة ١ (٠.٠٠١٪) ← رسوب ملحوظ.'},
      {when:'reading>=0',   v:'neg',  t:'أقل من الدرجة ١ ← رسوب قليل.'}
    ],
    notes:'١٠ مل لبن، ٢٠٠٠ لفة/دقيقة ١٠ دقايق. الدرجة ١ = ٠.٠٠١٪ والدرجة ٢ = ٠.٠٠٢٪.'
  },
  {
    id:'acidity', kind:'tube', name:'الحموضة — المعايرة بـ NaOH', topic:'Topic 8 · اختبارات الحموضة (ص ٤١)',
    bench:{bottles:['milk','water','phph'], tubes:1, pipette:true},
    protocol:[{r:'milk',ml:10},{r:'water',ml:20},{r:'phph',ml:1}],
    order:['milk','phph','water'],
    acts:[{id:'titrate', label:'عاير NaOH N/9'}],
    read:function(s, v){ return LABK.rnd((v.naoh || 0)/10, 2); },
    rules:[
      {when:'!hasAll',      v:'bad',  t:'ناقص: ١٠ مل لبن + ١ مل فينولفثالين + ٢٠ مل مية خالية من CO₂.'},
      {when:'!orderOK',     v:'bad',  t:'الدليل بيتحط على اللبن قبل المية.'},
      {when:'!pink',        v:'wait', t:'لسه ما وصلتش لنقطة الانتهاء — كمّل معايرة لحد ما اللون الوردي يثبت.'},
      {when:'reading==null',v:'wait', t:'دوس «اقرأ» بعد ما اللون يثبت.'},
      {when:'reading>0.16', v:'bad',  t:'أعلى من الطبيعي (٠.١٢–٠.١٦٪) ← حموضة عالية.'},
      {when:'reading<0.12', v:'bad',  t:'أقل من الطبيعي (٠.١٢–٠.١٦٪) ← احتمال إضافة قلوي أو مية.'},
      {when:'reading>=0.12',v:'neg',  t:'داخل المدى الطبيعي ٠.١٢–٠.١٦٪ (المتوسط ٠.١٤٪).'}
    ],
    notes:'الحموضة٪ = القراءة ÷ ١٠، حيث القراءة = مل NaOH N/9 المستهلكة.'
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
