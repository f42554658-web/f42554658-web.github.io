/* المعمل الحر — وضع منفصل عن تجارب المنهج.
   كل حاجة هنا محسوبة من الحالة (حرارة، مكونات، حموضة، تركيز) مش من ترتيب خطوات.
   أي تركيبة مالهاش سطر في `rules` بتظهر «مش متسجل في المراجع» — ممنوع اختراع نتيجة.
   كل قاعدة مكتوب معاها مصدرها من ملف البراكتيكال. */
window.LAB_FREE = {
  version: 1,

  /* خواص المواد — الأرقام من الملف، والصفحة مذكورة */
  props: {
    milk:    { name:'لبن', state:'liquid', color:'#fdfaf0',
               boilingC: 100.2, sourceBoil:'ص ١٦',
               acidity: [0.12, 0.16], aciditySource:'ص ٤١',
               freezing: -0.55, freezingSource:'ص ١٤',
               snf: 8.5, snfSource:'ص ٢٨' },
    water:   { name:'مية', state:'liquid', color:'#d9eef7', boilingC: 100, sourceBoil:'ص ١٦' },
    acid:    { name:'حمض (H₂SO₄)', state:'liquid', color:'#f2ecd8' },
    alcohol: { name:'كحول إيثيلي ٦٠٪', state:'liquid', color:'#eaf4f8' },
    naoh:    { name:'هيدروكسيد صوديوم N/9', state:'liquid', color:'#eef7fb' }
  },

  /* التفاعلات المعروفة — الشرط والقاعدة */
  rules: [
    { id:'curdle-acid', when:function(s){
        return s.ml.milk > 0.5 && (s.ml.acid || 0) > 0.2; },
      effect:'curdle', text:'الحمض بيرسّب الكازين واللبن بيتكتّل.',
      source:'ص ١٢ (تجربة الفورمالين)' },

    { id:'alcohol-ppt', when:function(s){
        return s.ml.milk > 0.5 && (s.ml.alcohol || 0) >= s.ml.milk * 0.9; },
      effect:'ppt', text:'كحول بنسبة مساوية أو أعلى من اللبن بيرسّب بروتين اللبن لو الحموضة عالية (اختبار الكحول ٦٠٪).',
      source:'ص ٣٩ (A.P.T)' },

    { id:'sterilized', when:function(s){ return s.ml.milk > 0.5 && s.tempC >= 100 && s.holdMin >= 5; },
      effect:'sterile', text:'تسخين ١٠٠°م لمدة ٥ دقايق على الأقل = تعقيم (Sterilization) — كل الميكروبات وجراثيمها بتتدمر.',
      source:'ص ٦١' },

    { id:'peroxidase-gone', when:function(s){ return s.ml.milk > 0.5 && s.tempC >= 80; },
      effect:'enzyme', text:'فوق ٨٠°م إنزيم البيروكسيديز بيتدمر — اختبار ستورش/الجواياك بيبقى سالب.',
      source:'ص ٥٩' },

    { id:'water-added', when:function(s){ return s.ml.milk > 0.5 && (s.ml.water || 0) > 0.5; },
      effect:'dilute', text:'إضافة المية بتقلل المواد الصلبة وترفع نقطة التجمد ناحية الصفر.',
      source:'ص ١٤، ٢٨' },

    { id:'foam', when:function(s){ return s.ml.milk > 0.5 && s.tempC >= 60 && s.tempC < 100; },
      effect:'foam', text:'اللبن بيعمل رغوة بالرج، وأقل حجم رغوة بين ١٦–٣٠°م.',
      source:'ص ١٧' }
  ],

  /* ظواهر مش في ملف البراكتيكال — بتتقال صريح إنها مش من المراجع */
  general: [
    { id:'film', when:function(s){ return s.ml.milk > 0.5 && s.tempC >= 95; },
      text:'غشاء/كريمة بتتكوّن على سطح اللبن وهو بيغلي (ظاهرة عامة معروفة، مش مسجّلة في ملف البراكتيكال).' }
  ],

  /* حالة ابتدائية للمعمل الحر */
  initial: function(){
    return { tempC: 25, holdMin: 0, ml: {}, log: [] };
  },

  /* النتيجة المحسوبة من الحالة */
  evaluate: function(s){
    var out = [];
    this.rules.forEach(function(r){ if(r.when(s)) out.push({text:r.text, source:r.source, id:r.id}); });
    this.general.forEach(function(g){ if(g.when(s)) out.push({text:g.text, source:'ظاهرة عامة — مش من الملف', id:g.id, general:true}); });
    return out;
  }
};
