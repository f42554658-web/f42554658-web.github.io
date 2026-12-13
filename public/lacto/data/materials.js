/* مواد معمل الألبان — ملف بيانات منفصل.
   النوع: tool / reagent / material. اللون بيظهر في الزجاجة والسايل. */
window.LAB_MATERIALS = {
  version: 2,
  materials: [
    { id:'milk',      name:'لبن',               type:'reagent', state:'liquid', color:'#fdfaf0', cap:'#2f7fd0', label:'لبن',        opacity:1 },
    { id:'water',     name:'مية',               type:'reagent', state:'liquid', color:'#d9eef7', cap:'#8fb6cf', label:'مية',        opacity:0.5 },
    { id:'fecl3',     name:'كلوريد حديديك ١٠٪',  type:'reagent', state:'liquid', color:'#e6a13c', cap:'#d08a2f', label:'FeCl₃ 10%',  opacity:0.85 },
    { id:'acid',      name:'حمض جيربر',          type:'reagent', state:'liquid', color:'#f2ecd8', cap:'#b03a3a', label:'H₂SO₄',      opacity:0.6 },
    { id:'methylene', name:'أزرق الميثيلين',     type:'reagent', state:'liquid', color:'#2445c8', cap:'#1f3fa8', label:'Methylene',  opacity:0.95 },
    { id:'alcohol',   name:'كحول إيثيلي ٦٠٪',    type:'reagent', state:'liquid', color:'#eaf4f8', cap:'#5f7f8f', label:'C₂H₅OH',     opacity:0.4 },
    { id:'h2o2',      name:'فوق أكسيد الهيدروجين ٠.٥٪', type:'reagent', state:'liquid', color:'#eef7fb', cap:'#7aa7bd', label:'H₂O₂ 0.5%', opacity:0.4 },
    { id:'phph',      name:'فينولفثالين ١٪',      type:'reagent', state:'liquid', color:'#f7eef7', cap:'#b06fa8', label:'Ph.Ph 1%',   opacity:0.4 },
    { id:'naoh',      name:'هيدروكسيد صوديوم N/9', type:'reagent', state:'liquid', color:'#eef7fb', cap:'#5f8f8f', label:'NaOH N/9',   opacity:0.4 },
    { id:'amyl',      name:'كحول أميلي',         type:'reagent', state:'liquid', color:'#f3f0e6', cap:'#8f7f5f', label:'Amyl alc.',  opacity:0.5 }
  ],
  reactions: [
    { a:'milk', b:'acid',      effect:'precipitate', color:'#9a7a52', text:'الحمض بيرسّب الكازين — اللبن بيتكتّل فورًا.' },
    { a:'milk', b:'alcohol',   effect:'precipitate', color:'#f0e3c0', text:'الكحول بيرسّب بروتين اللبن لو الحموضة عالية.' },
    { a:'milk', b:'methylene', effect:'color',       color:'#2445c8', text:'الصبغة بتلوّن اللبن أزرق.' },
    { a:'milk', b:'h2o2',      effect:'bubbles',     color:'#ffffff', text:'الكتاليز بيفكك فوق أكسيد الهيدروجين ويطلّع أكسجين.' }
  ]
};
