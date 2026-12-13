/* مواد المعمل — ملف بيانات منفصل.
   ضيف/عدّل أي مادة هنا، أو من محرر المواد جوه الصفحة (بيتخزن على الجهاز).
   الأنواع: tool = أداة · reagent = كاشف · material = مادة.
   effect: color | precipitate | bubbles | heat | none
   ملاحظة: المواد الجاهزة هنا كلها من ملف البراكتيكال الرسمي (Topic 2/6/7/8). */
window.LAB_MATERIALS = {
  version: 1,
  materials: [
    { id:'milk',      name:'لبن',                 type:'reagent', state:'liquid', color:'#fdfaf0', cap:'#2f7fd0', label:'حليب خام',      opacity:1,    builtin:true, on:true },
    { id:'water',     name:'مية',                 type:'reagent', state:'liquid', color:'#d9eef7', cap:'#8fb6cf', label:'H₂O',           opacity:0.45, builtin:true, on:true },
    { id:'fecl3',     name:'كلوريد حديديك ١٠٪',    type:'reagent', state:'liquid', color:'#e6a13c', cap:'#d08a2f', label:'FeCl₃ 10%',     opacity:0.85, builtin:true, on:true },
    { id:'acid',      name:'حمض جيربر',            type:'reagent', state:'liquid', color:'#f2ecd8', cap:'#b03a3a', label:'H₂SO₄',         opacity:0.55, builtin:true, on:true },
    { id:'methylene', name:'أزرق الميثيلين',       type:'reagent', state:'liquid', color:'#2445c8', cap:'#1f3fa8', label:'Methylene blue',opacity:0.92, builtin:true, on:true },
    { id:'alcohol',   name:'كحول إيثيلي ٦٠٪',      type:'reagent', state:'liquid', color:'#eaf4f8', cap:'#5f7f8f', label:'C₂H₅OH 60%',    opacity:0.35, builtin:true, on:true },
    { id:'h2o2',      name:'فوق أكسيد الهيدروجين ٠.٥٪', type:'reagent', state:'liquid', color:'#eef7fb', cap:'#7aa7bd', label:'H₂O₂ 0.5%', opacity:0.4, builtin:true, on:true },
    { id:'phph',      name:'فينولفثالين ١٪',       type:'reagent', state:'liquid', color:'#f7eef7', cap:'#b06fa8', label:'Ph.Ph 1%',      opacity:0.4, builtin:true, on:true },
    { id:'naoh',      name:'هيدروكسيد صوديوم N/9', type:'reagent', state:'liquid', color:'#eef7fb', cap:'#5f8f8f', label:'NaOH N/9',      opacity:0.4, builtin:true, on:true },
    { id:'amyl',      name:'كحول أميلي',           type:'reagent', state:'liquid', color:'#f3f0e6', cap:'#8f7f5f', label:'Amyl alcohol',  opacity:0.5, builtin:true, on:true }
  ],
  reactions: [
    { a:'milk', b:'fecl3', effect:'color',       color:'#fbf0d6', text:'كلوريد الحديديك بيدّي لون كريمي مع اللبن.' },
    { a:'milk', b:'acid',  effect:'precipitate', color:'#9a7a52', text:'الحمض بيرسّب الكازين — اللبن بيتكتّل فورًا.' },
    { a:'milk', b:'alcohol', effect:'precipitate', color:'#f0e3c0', text:'الكحول بيرسّب بروتين اللبن لو الحموضة عالية.' },
    { a:'milk', b:'methylene', effect:'color',   color:'#2445c8', text:'الصبغة بتلوّن اللبن أزرق؛ اللون بيروح مع اختزال البكتيريا.' }
  ]
};
