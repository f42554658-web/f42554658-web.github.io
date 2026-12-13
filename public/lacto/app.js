(function(){
'use strict';
var ARD = '٠١٢٣٤٥٦٧٨٩';
function ar(s){ return String(s).replace(/[0-9]/g, function(d){ return ARD[+d]; }); }
function rnd(n,d){ var f = Math.pow(10,d); return Math.round(n*f)/f; }
function fmt(n,d){ d = (d===undefined?1:d); var s = Number(rnd(n,d)).toFixed(d);
  if(s.indexOf('.')>-1) s = s.replace(/0+$/,'').replace(/\.$/,''); return s; }
function fa(n,d){ return ar(fmt(n,d)); }
function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
function pick(a){ return a[Math.floor(Math.random()*a.length)]; }
function randInt(a,b){ return a+Math.floor(Math.random()*(b-a+1)); }
function $(id){ return document.getElementById(id); }
function parseNum(s){
  if(s===null||s===undefined) return null;
  var t = String(s).trim()
    .replace(/[\u0660-\u0669]/g, function(d){ return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); })
    .replace(/[\u06F0-\u06F9]/g, function(d){ return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); })
    .replace(/[٫،,]/g,'.').replace(/\s/g,'');
  if(!/^-?\d*\.?\d+$/.test(t)) return null;
  return parseFloat(t);
}

var MATERIALS = (window.LAB_MATERIALS && window.LAB_MATERIALS.materials) || [];
var RECIPES = (window.LAB_RECIPES || []).slice();
var MAT = {}, MATORDER = [];
MATERIALS.forEach(function(m){ MAT[m.id] = m; MATORDER.push(m.id); });

var S = {
  recipe: null,
  vessels: [],
  loaded: null,
  ml: 5,
  sample: {},
  busy: false
};
var LABEL = {};
window.LABK = {rnd:rnd, clamp:clamp, vVol:vVol, vTotal:vTotal, orderOK:orderOK};
var TESTMODE = /[?&]test=/.test(location.search);
MATERIALS.forEach(function(m){ LABEL[m.id] = m.name; });

/* ---------- sample ---------- */
var MT = {
  cow:     {n:'بقر',   min:1.028, max:1.034, fat:3.0},
  buffalo: {n:'جاموس', min:1.033, max:1.036, fat:6.5},
  sheep:   {n:'غنم',   min:1.039, max:1.039, fat:4.0},
  goat:    {n:'ماعز',  min:1.028, max:1.028, fat:2.5}
};
function newSample(){
  var s = {};
  s.species = pick(['cow','buffalo','sheep','goat']);
  var sp = MT[s.species];
  var base = rnd(((sp.min + sp.max)/2 - 1)*1000, 1);
  s.clr = (Math.random() < 0.35) ? clamp(base - randInt(3,6), 19, 44) : base;
  s.sg = rnd(s.clr/1000 + 1, 5);
  s.fat = rnd(Math.max(1.6, sp.fat - 0.9 + Math.random()*2.0), 1);
  s.tempC = pick([10,15,20,25,30]);
  s.acidity = Math.random() < 0.45 ? rnd(0.20 + Math.random()*0.10, 2) : rnd(0.12 + Math.random()*0.04, 2);
  s.snf = rnd(8.0 + Math.random()*1.4, 1);
  s.ash = rnd(0.62 + Math.random()*0.20, 2);
  s.chloride = rnd(0.08 + Math.random()*0.12, 3);
  s.sediment = rnd(0.0005 + Math.random()*0.0045, 4);
  s.catalase = rnd(0.4 + Math.random()*3.2, 1);
  s.bacteria = pick([0.2,0.35,0.9,1.6,3.2,7,14,26,40]);
  s.decolorMin = s.bacteria < 0.5 ? randInt(330,470) : (s.bacteria < 4 ? randInt(120,320) : (s.bacteria < 20 ? randInt(30,118) : randInt(6,29)));
  s.phosphatase = Math.random() < 0.5;
  s.storch = Math.random() < 0.5;
  s.turbidity = rnd(0.5 + Math.random()*8, 1);
  s.schalm = pick([0,1,2,3]);
  s.water = rnd(0 + Math.random()*22, 0);
  /* نقطة التجمد محسوبة من نسبة المية المضافة بمعادلة الملف نفسه (ص ١٤):
     W% = (F.p − F.p′) ÷ F.p × 100  →  F.p′ = F.p × (1 − W/100)، و F.p المتوسط = −٠.٥٥ */
  s.freezing = rnd(-0.55 * (1 - s.water/100), 3);
  return s;
}

/* ---------- vessel ---------- */
function emptyVessel(){
  return {mix:{}, order:[], boiled:false, spun:false, incubated:false, shaken:false,
          naoh:0, pink:false, reading:null, ring:0, precip:0, tint:null, gas:0, gel:0, heated:false};
}
function vVol(v,k){ return v.mix[k] || 0; }
function vTotal(v){ var s = 0; for(var k in v.mix) s += v.mix[k]; return s; }

/* ---------- rules ---------- */
function orderOK(v, order){
  if(!order || !order.length) return true;
  var idx = order.map(function(r){ return v.order.indexOf(r); });
  for(var i=0;i<idx.length;i++){
    if(idx[i] < 0) return false;
    if(i && idx[i] < idx[i-1]) return false;
  }
  return true;
}
function truthy(x){ return !(x===null || x===undefined || x===false || x===0); }
function evalRule(expr, f){
  if(!expr) return false;
  return String(expr).split('&&').every(function(part){
    part = part.trim();
    if(part.charAt(0)==='!') return !truthy(f[part.slice(1).trim()]);
    var m = part.match(/^([A-Za-z_][\w]*)\s*(<=|>=|==|!=|<|>)\s*(.+)$/);
    if(!m) return truthy(f[part]);
    var lhs = f[m[1]];
    var rhs = /^-?\d+(\.\d+)?$/.test(m[3].trim()) ? parseFloat(m[3]) : (m[3].trim()==='null' ? null : f[m[3].trim()]);
    if(lhs===undefined || rhs===undefined) return false;
    if(lhs===null || rhs===null) return (m[2]==='==' && lhs===rhs) || (m[2]==='!=' && lhs!==rhs);
    switch(m[2]){
      case '<': return lhs<rhs; case '>': return lhs>rhs;
      case '<=': return lhs<=rhs; case '>=': return lhs>=rhs;
      case '==': return lhs==rhs; case '!=': return lhs!=rhs;
    }
    return false;
  });
}
function facts(i){
  var v = S.vessels[i], r = S.recipe;
  var f = {};
  for(var kk in v){
    var tv = typeof v[kk];
    if(tv === 'number' || tv === 'boolean' || v[kk] === null) f[kk] = v[kk];
  }
  f.total = vTotal(v);
  f.pos = (i === 0);
  MATORDER.forEach(function(k){ f[k] = vVol(v,k); });
  f.hasAll = (r.protocol||[]).every(function(st){ return vVol(v,st.r) >= st.ml*0.5; });
  f.orderOK = orderOK(v, r.order);
  return f;
}
function verdictFor(i){
  var r = S.recipe, f = facts(i), rules = r.rules || [];
  for(var k=0;k<rules.length;k++) if(evalRule(rules[k].when, f)) return {cls:rules[k].v, text:rules[k].t, f:f};
  return {cls:'', text:'مفيش نتيجة.', f:f};
}

/* ---------- render ---------- */
function renderBottles(){
  var host = $('bottles'); host.innerHTML = '';
  (S.recipe.bottles || []).forEach(function(id){
    var m = MAT[id] || {name:id, color:'#eeeeee', cap:'#999999'};
    var d = document.createElement('div');
    d.className = 'bottle' + (S.loaded && S.loaded.r === id ? ' on' : '');
    d.setAttribute('data-r', id);
    d.innerHTML = '<div class="body"><i style="background:' + m.color + '"></i></div>' +
      '<div class="cap" style="background:' + (m.cap || '#999') + '"></div>' +
      '<div class="blabel">' + (m.label || m.name) + '</div>';
    d.addEventListener('click', function(){ loadReagent(id); });
    host.appendChild(d);
  });
  userLib().forEach(function(u){
    if((S.recipe.bottles || []).indexOf(u.id) >= 0) return;
    var m = MAT[u.id] || u;
    var d = document.createElement('div');
    d.className = 'bottle' + (S.loaded && S.loaded.r === u.id ? ' on' : '');
    d.setAttribute('data-r', u.id);
    d.innerHTML = '<div class="body"><i style="background:' + (m.color || '#dfe8ee') + '"></i></div>' +
      '<div class="cap" style="background:' + (m.cap || '#8a9aa5') + '"></div>' +
      '<div class="blabel">' + (u.name || u.id) + '</div>';
    d.addEventListener('click', function(){ loadReagent(u.id); });
    host.appendChild(d);
  });
}
function vesselHTML(i){
  var r = S.recipe, shape = r.shape || 'tube';
  var v = S.vessels[i];
  var nm = (r.vessels > 1) ? ('أنبوبة ' + (i ? 'ب' : 'أ')) : (r.vesselName || 'الأنبوبة');
  return '<div class="vwrap" data-v="' + i + '">' +
    '<div class="vname">' + nm + '</div>' +
    '<div class="vessel ' + shape + '" data-v="' + i + '">' +
      '<div class="liq" id="liq' + i + '"></div>' +
      '<div class="men" id="men' + i + '"></div>' +
      '<div class="foam"></div>' +
      '<div class="ring" id="ring' + i + '"></div>' +
      '<div class="precip" id="precip' + i + '"></div>' +
    '</div>' +
    '<div class="vbtns"><button class="vbtn" data-hold="' + i + '">امسك</button>' +
    '<button class="vbtn" data-mix="' + i + '">رج</button></div></div>';
}
function renderVessels(){
  var host = $('vessels'); host.innerHTML = '';
  var n = S.recipe.vessels || 1;
  var html = '';
  for(var i=0;i<n;i++) html += vesselHTML(i);
  host.innerHTML = html;
  Array.prototype.forEach.call(host.querySelectorAll('.vessel'), function(el){
    el.addEventListener('click', function(){ pourInto(parseInt(el.getAttribute('data-v'),10)); });
  });
  Array.prototype.forEach.call(host.querySelectorAll('[data-hold]'), function(el){
    el.addEventListener('click', function(ev){ ev.stopPropagation(); holdVessel(parseInt(el.getAttribute('data-hold'),10)); });
  });
  Array.prototype.forEach.call(host.querySelectorAll('[data-mix]'), function(el){
    el.addEventListener('click', function(ev){ ev.stopPropagation(); var i2 = parseInt(el.getAttribute('data-mix'),10); if(mixVessel(i2)) shakeAnim(document.querySelector('.vessel[data-v="' + i2 + '"]')); });
  });
  syncAll();
}
function mixVessel(i){
  var v = S.vessels[i];
  if(vTotal(v) <= 0.05){ flash(i); return false; }
  v.shaken = true;
  beep(240, 0.07); buzz(18);
  syncAll();
  return true;
}
function shakeAnim(el){
  if(!el) return;
  el.classList.add('shaking');
  clearTimeout(el._shk);
  el._shk = setTimeout(function(){ el.classList.remove('shaking'); }, 900);
  if(!el.animate) return;
  el.animate([{transform:'rotate(0deg)'},{transform:'rotate(-8deg)'},{transform:'rotate(8deg)'},
              {transform:'rotate(-5deg)'},{transform:'rotate(0deg)'}], {duration:420});
}
function holdVessel(i){
  var r = S.recipe, v = S.vessels[i], shape = r.shape || 'tube';
  var nm = (r.vessels > 1) ? ('أنبوبة ' + (i ? 'ب' : 'أ')) : (r.vesselName || 'الأنبوبة');
  var h = '<h2>' + nm + '</h2>' +
    '<div class="hstage"><div class="vessel big ' + shape + '" id="bigv">' +
      '<div class="liq" id="bigliq"></div><div class="men" id="bigmen"></div><div class="foam"></div>' +
      '<div class="ring" id="bigring"></div></div></div>' +
    '<div class="hrow"><button id="hshake">رج</button><button id="hclose">اقفل</button></div>' +
    '<div class="hinfo" id="hinfo"></div>';
  openSheet(h);
  function paint(){
    var pct = clamp(vTotal(v)/capacity()*100, 0, 96);
    var liq = $('bigliq'), men = $('bigmen'), ring = $('bigring');
    if(!liq) return;
    liq.style.height = pct + '%';
    liq.style.background = liquidColor(v);
    men.style.opacity = pct > 1 ? '1' : '0';
    men.style.bottom = 'calc(' + pct + '% - 5px)';
    ring.style.opacity = v.ring > 0.02 ? String(v.ring) : '0';
    var parts = [];
    MATORDER.forEach(function(k){ if(vVol(v,k) > 0.01) parts.push(fa(vVol(v,k),1) + ' مل ' + LABEL[k]); });
    $('hinfo').textContent = (parts.length ? parts.join(' + ') : 'فاضية') +
      (v.shaken ? ' · اتخلطت' : (parts.length ? ' · لسه ما اتخلطتش' : ''));
  }
  paint();
  $('hshake').addEventListener('click', function(){
    if(!mixVessel(i)) return;
    shakeAnim($('bigv'));
    paint();
  });
  $('hclose').addEventListener('click', function(){ $('sheet').classList.add('hide'); });
}

function liquidColor(v){
  if(v.pink) return '#f6b8d2';
  if(v.tint) return v.tint;
  if(vVol(v,'methylene') > 0.01){
    var t = clamp((v.reading === null ? 0 : 1), 0, 1);
    return t ? '#f7f5ec' : '#2445c8';
  }
  if(vVol(v,'fecl3') > 0.01) return '#fbf0d6';
  if(vVol(v,'milk') > 0.01) return '#fdfaf0';
  if(vVol(v,'h2o2') > 0.01) return '#eef7fb';
  if(vVol(v,'alcohol') > 0.01) return '#eaf4f8';
  if(vVol(v,'naoh') > 0.01) return '#eef7fb';
  if(vVol(v,'agno3') > 0.01) return '#eef7fb';
  if(vVol(v,'water') > 0.01) return '#d9eef7';
  return '#f2f6f9';
}
function capacity(){ return S.recipe.capacity || 20; }
function syncAll(){
  var n = S.recipe.vessels || 1;
  for(var i=0;i<n;i++){
    var v = S.vessels[i];
    var pct = clamp(vTotal(v)/capacity()*100, 0, 96);
    var liq = $('liq' + i), men = $('men' + i), ring = $('ring' + i), pr = $('precip' + i);
    if(!liq) continue;
    liq.style.height = pct + '%';
    liq.style.background = liquidColor(v);
    men.style.opacity = pct > 1 ? '1' : '0';
    men.style.bottom = 'calc(' + pct + '% - 4px)';
    ring.style.opacity = v.ring > 0.02 ? String(v.ring) : '0';
    ring.style.bottom = (v.ringY || 40) + '%';
    if(pr) pr.style.height = (v.precip ? Math.max(6, vTotal(v)/capacity()*30) : 0) + '%';
    if(pr && v.precipColor) pr.style.background = v.precipColor;
  }
  updateStatus();
}
function updateStatus(){
  var bits = [], r = S.recipe;
  if(!r) return;
  if(S.loaded) bits.push('البيبيت: ' + fa(S.loaded.ml,1) + ' مل ' + (LABEL[S.loaded.r] || ''));
  var n = S.vessels.length;
  for(var i=0;i<n;i++){
    var v = S.vessels[i], tot = vTotal(v);
    var nm = (n > 1) ? ('أنبوبة ' + (i ? 'ب' : 'أ')) : (r.vesselName || 'الأنبوبة');
    if(tot < 0.05){ bits.push(nm + ': فاضية'); continue; }
    var parts = [];
    MATORDER.forEach(function(k){ if(vVol(v,k) > 0.01) parts.push(fa(vVol(v,k),1) + ' مل ' + LABEL[k]); });
    if(v.naoh > 0) parts.push('NaOH ' + fa(v.naoh,1) + ' مل');
    var extra = '';
    if(v.boiled) extra += ' · اتغلا';
    if(v.spun) extra += ' · اتسنتر';
    if(v.incubated) extra += ' · اتحضن';
    if(v.reading !== null) extra += ' · القراءة ' + fa(v.reading, 2);
    bits.push(nm + ': ' + parts.join(' + ') + extra);
  }
  $('status').textContent = bits.join(' · ');
}
function renderActions(){
  var host = $('actions'); host.innerHTML = '';
  var acts = S.recipe.actions || [];
  acts.forEach(function(a){
    var b = document.createElement('button');
    b.textContent = a.label;
    if(a.id === 'read') b.className = 'primary';
    b.addEventListener('click', function(){ doAction(a.id); });
    host.appendChild(b);
  });
  $('pip').style.display = (S.recipe.bottles && S.recipe.bottles.length) ? 'flex' : 'none';
  $('pml').textContent = fa(S.ml,1) + ' مل';
}

/* ---------- interactions ---------- */
/* ---------- مكتبة المستخدم ---------- */
var LIB = window.LAB_LIBRARY || {experimentAka:{}, materialExtra:{}, tools:[]};
function userLib(){
  try{ return JSON.parse(localStorage.getItem('lab_user_library') || '[]'); }catch(e){ return []; }
}
function saveUserLib(a){ try{ localStorage.setItem('lab_user_library', JSON.stringify(a)); }catch(e){} }
function reqLib(){
  try{ return JSON.parse(localStorage.getItem('lab_requests') || '[]'); }catch(e){ return []; }
}
function saveReq(a){ try{ localStorage.setItem('lab_requests', JSON.stringify(a)); }catch(e){} }
/* ---------- مسار إرسال الطلبات: بيتبعت لوحده ---------- */
var REQ_EP = 'https://formsubmit.co/26aa56fe8575a6fc605ad85e019a5776';
/* ربط الجهاز: الإرسال لـ Instinct من أجهزة دماس المربوطة بس. الكود مخزّن hash مش نص. */
var REQ_CODE_HASH = '21885ce1';
function reqHash(v){
  var h = 5381; v = String(v || '').trim();
  for(var i=0;i<v.length;i++){ h = ((h << 5) + h + v.charCodeAt(i)) >>> 0; }
  return h.toString(16);
}
function deviceLinked(){ try{ return localStorage.getItem('lab_device_linked') === '1'; }catch(e){ return false; } }
function linkDevice(){ try{ localStorage.setItem('lab_device_linked','1'); }catch(e){} }
function askDeviceCode(){
  return new Promise(function(resolve){
    var h = '<h2>ربط الجهاز</h2>' +
      '<div class="reqnote">الإرسال لـ Instinct متاح من أجهزة دماس المربوطة بس. اكتب كود الجهاز مرة واحدة، وبعدها مش هيسأل تاني.</div>' +
      '<div style="display:flex;gap:8px;margin:8px 0">' +
      '<input id="dev-code" inputmode="text" autocomplete="off" placeholder="كود الجهاز" ' +
      'style="flex:1;padding:10px;border-radius:10px;border:1px solid #cbd8e0;background:#fff;color:#22303a;font:inherit"></div>' +
      '<div class="fb" id="dev-fb"></div>' +
      '<button class="reqsend" id="dev-ok">اربط</button>' +
      '<button class="close" id="dev-no">بعدين</button>' +
      '<button class="close" id="btn-close">اقفل</button>';
    openSheet(h);
    var inp = $('dev-code'), fb = $('dev-fb');
    var tryLink = function(){
      if(reqHash(inp.value) === REQ_CODE_HASH){
        linkDevice(); beep(900, 0.1); buzz(20);
        $('sheet').classList.add('hide');
        resolve(true);
      } else {
        fb.className = 'fb bad'; fb.textContent = 'الكود غلط — جرّب تاني.';
        beep(300, 0.1);
      }
    };
    if($('dev-ok')) $('dev-ok').addEventListener('click', tryLink);
    if(inp) inp.addEventListener('keydown', function(e){ if(e.key === 'Enter') tryLink(); });
    if($('dev-no')) $('dev-no').addEventListener('click', function(){
      $('sheet').classList.add('hide'); beep(400, 0.08); resolve(false);
    });
  });
}
function userName(){
  var n = '';
  try{ n = localStorage.getItem('lab_user_name') || ''; }catch(e){}
  return n || 'Demas';
}
function setUserName(n){ try{ localStorage.setItem('lab_user_name', String(n || '').slice(0, 40)); }catch(e){} }
function reqPending(){ return reqLib().filter(function(r){ return !r.sent; }); }
function updateReqBadge(){
  var n = reqPending().length, el = $('b-reqs');
  if(!el) return;
  el.innerHTML = 'طلباتي' + (n ? '<b>' + fa(n, 0) + '</b>' : '');
}
function queueRequest(name, exp){
  var rq = reqLib();
  var hit = rq.filter(function(x){ return norm(x.q) === norm(name); })[0];
  if(hit){ if(!hit.sent){ hit.exp = exp || hit.exp; } }
  else { rq.push({q:name, exp:exp || '', at:Date.now(), sent:false, tries:0}); }
  saveReq(rq); updateReqBadge();
  if(!deviceLinked()) return Promise.resolve({sent:0, pending:reqPending().length, blocked:true});
  return flushRequests();
}
function flushRequests(){
  if(!deviceLinked()) return Promise.resolve({sent:0, pending:reqPending().length, blocked:true});
  var rq = reqLib();
  var todo = rq.filter(function(r){ return !r.sent; });
  if(!todo.length) return Promise.resolve({sent:0, pending:0});
  var jobs = todo.map(function(r){
    var fd = new FormData();
    fd.append('name', userName());
    fd.append('item', r.q);
    fd.append('experiment', r.exp || '');
    fd.append('_subject', 'طلب معمل الألبان — ' + r.q);
    fd.append('_template', 'table');
    fd.append('_captcha', 'false');
    return fetch(REQ_EP, {method:'POST', mode:'no-cors', body:fd})
      .then(function(){ r.sent = true; r.sentAt = Date.now(); r.tries = (r.tries || 0) + 1; })
      .catch(function(){ r.tries = (r.tries || 0) + 1; });
  });
  return Promise.all(jobs).then(function(){
    var cur = reqLib();
    rq.forEach(function(r){
      var c = cur.filter(function(x){ return norm(x.q) === norm(r.q); })[0];
      if(c){ c.sent = r.sent; c.sentAt = r.sentAt; c.tries = r.tries; }
    });
    saveReq(cur); updateReqBadge();
    return {sent: rq.filter(function(r){ return r.sent; }).length, pending: reqPending().length};
  });
}
function reqText(){
  var rq = reqLib();
  var lines = rq.map(function(r, i){ return (i+1) + '. ' + r.q + (r.exp ? ' (' + r.exp + ')' : ''); });
  return 'طلبات مواد وأدوات من معمل الألبان:\n' + lines.join('\n');
}
function showRequests(){
  var rq = reqLib(), pend = reqPending().length;
  var h = '<h2>طلباتي</h2>';
  h += '<div class="reqnote">الطلبات بتروح لـ Instinct لوحدها — دوسة واحدة. لو النت قطع بتتحفظ هنا وتبعت لوحدها أول ما يرجع.</div>';
  h += '<div class="reqdev" style="display:flex;gap:8px;align-items:center;margin:6px 0 8px;font-size:12.5px">' +
       (deviceLinked()
         ? '<span class="reqok">الجهاز مربوط ✓</span>'
         : '<span class="reqwait">الجهاز مش مربوط</span><button id="dev-link" style="min-height:30px;padding:0 10px;border-radius:8px;border:1px solid #cbd8e0;background:#fff">اربط الجهاز</button>') +
       '</div>';
  h += '<div class="reqname" style="display:flex;gap:8px;align-items:center;margin:8px 0 10px">' +
       '<span style="opacity:.8;font-size:13px">اسمك</span>' +
       '<input id="req-name" value="' + userName().replace(/"/g,'&quot;') + '" ' +
       'style="flex:1;padding:9px 10px;border-radius:10px;border:1px solid #35506a;background:#0d1a26;color:#e7f1f8;font:inherit">' +
       '</div>';
  if(!rq.length){
    h += '<div class="reqnote">مفيش طلبات لسه. من البحث، لما تدوس «مش لاقيها» الاسم بيتبعت على طول.</div>';
  } else {
    rq.forEach(function(r, i){
      var st = r.sent ? '<span class="reqok">اتبعت ✓</span>'
                      : '<span class="reqwait">مستني النت</span>';
      h += '<div class="reqrow"><span class="rn">' + r.q + '</span>' + st +
        '<button data-delreq="' + i + '">امسح</button></div>';
    });
    if(pend) h += '<button class="reqsend" id="reqretry">ابعت اللي مستني (' + fa(pend, 0) + ')</button>';
  }
  h += '<button class="close" id="btn-close">اقفل</button>';
  openSheet(h);
  if($('dev-link')) $('dev-link').addEventListener('click', function(){
    askDeviceCode().then(function(ok){ showRequests(); if(ok) hintMsg('الجهاز اتربط — الطلبات هتتبعت على طول.'); });
  });
  var nm = $('req-name');
  if(nm) nm.addEventListener('change', function(){ setUserName(this.value.trim()); });
  if($('reqretry')) $('reqretry').addEventListener('click', function(){
    flushRequests().then(function(){ showRequests(); hintMsg('اتبعت اللي كان مستني — تمام.'); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-delreq]'), function(b){
    b.addEventListener('click', function(){
      var idx = parseInt(b.getAttribute('data-delreq'), 10);
      var arr = reqLib(); arr.splice(idx, 1); saveReq(arr);
      updateReqBadge(); showRequests(); beep(420, 0.06);
    });
  });
}
window.addEventListener('online', function(){ flushRequests(); });
function registerUserMats(){
  userLib().forEach(function(u){
    if(!MAT[u.id]){ MAT[u.id] = {id:u.id, name:u.name, color:u.color || '#dfe8ee', cap:'#8a9aa5',
      label:u.name, state:u.state || 'liquid', type:'material', user:true}; MATORDER.push(u.id); }
    LABEL[u.id] = u.name;
  });
}
registerUserMats();

function loadReagent(id){
  buzz(8);
  S.loaded = {r:id, ml:S.ml};
  renderBottles(); updateStatus();
  beep(560, 0.05);
}
function pourInto(i){
  buzz(10);
  if(!S.loaded){ flash(i); return; }
  var v = S.vessels[i], r = S.loaded.r, ml = S.loaded.ml;
  if(vTotal(v) + ml > capacity()){ flash(i); return; }
  v.mix[r] = rnd(vVol(v,r) + ml, 2);
  v.shaken = false;
  v.order.push(r);
  checkReactions(i, r);
  S.loaded = null;
  renderBottles();
  evaluate(i);
  syncAll();
  beep(430, 0.07);
}
function hintMsg(t){
  var el = $('hint');
  if(!el) return;
  el.classList.remove('hide');
  el.textContent = t;
  el.style.background = '#fff7d6';
  el.style.borderColor = '#e2cf8a';
  clearTimeout(hintMsg._t);
  hintMsg._t = setTimeout(function(){ el.style.background = ''; el.style.borderColor = ''; }, 3500);
}
function flash(i){
  var el = document.querySelector('.vessel[data-v="' + i + '"]');
  if(!el) return;
  el.animate([{transform:'translateX(0)'},{transform:'translateX(-4px)'},{transform:'translateX(4px)'},{transform:'translateX(0)'}], {duration:260});
  beep(200, 0.08);
}
var RX = (window.LAB_MATERIALS && window.LAB_MATERIALS.reactions) || [];
function checkReactions(i, added){
  var v = S.vessels[i];
  var present = Object.keys(v.mix).filter(function(k){ return v.mix[k] > 0.01 && k !== added; });
  RX.forEach(function(rx){
    var hit = (rx.a === added && present.indexOf(rx.b) >= 0) || (rx.b === added && present.indexOf(rx.a) >= 0);
    if(!hit) return;
    v.reactions = v.reactions || [];
    for(var k=0;k<v.reactions.length;k++) if(v.reactions[k].a===rx.a && v.reactions[k].b===rx.b) return;
    v.reactions.push(rx);
    if(rx.effect === 'color' && rx.color) v.tint = rx.color;
    if(rx.effect === 'precipitate'){ v.precip = 1; if(rx.color) v.precipColor = rx.color; }
    if(rx.effect === 'bubbles') bubbles(i);
  });
}
function bubbles(i){
  var host = document.querySelector('.vessel[data-v="' + i + '"]');
  if(!host) return;
  for(var k=0;k<5;k++){
    (function(k){
      var b = document.createElement('div');
      b.className = 'bub';
      b.style.left = (8 + Math.random()*24) + 'px';
      b.style.bottom = '10%';
      b.style.opacity = '1';
      host.appendChild(b);
      setTimeout(function(){ b.remove(); }, 1200 + k*150);
      b.animate([{transform:'translateY(0)'},{transform:'translateY(-70px)'}], {duration:1200+k*150, easing:'ease-out'});
    })(k);
  }
}
function doAction(id){
  if(S.busy) return;
  var r = S.recipe, i = 0;
  var v = S.vessels[i];
  if(id === 'heat'){
    if(vTotal(v) < 0.5){ flash(i); return; }
    S.busy = true; v.boiled = true;
    if(TESTMODE){ S.busy = false; evaluate(i); syncAll(); return; }
    setTimeout(function(){ S.busy = false; evaluate(i); syncAll(); beep(300,0.15); }, 900);
    beep(280, 0.12); return;
  }
  if(id === 'centrifuge'){
    if(vTotal(v) < 0.5){ flash(i); return; }
    S.busy = true;
    var el = document.querySelector('.vessel[data-v="0"]');
    if(el && el.animate) el.animate([{transform:'rotate(0)'},{transform:'rotate(360deg)'}], {duration:900});
    if(TESTMODE){ v.spun = true; S.busy = false; evaluate(i); syncAll(); return; }
    setTimeout(function(){ v.spun = true; S.busy = false; evaluate(i); syncAll(); beep(420,0.12); }, 950);
    return;
  }
  if(id === 'incubate'){
    if(vTotal(v) < 0.5){ flash(i); return; }
    if(!v.shaken){ hintMsg('رجّ الأنبوبة الأول (زرار «رج») — الصبغة لازم تختلط قبل التحضين.'); return; }
    S.busy = true;
    if(TESTMODE){ v.incubated = true; S.busy = false; evaluate(i); syncAll(); return; }
    setTimeout(function(){ v.incubated = true; S.busy = false; evaluate(i); syncAll(); beep(380,0.12); }, 1100);
    return;
  }
  if(id === 'titrate'){
    if(vTotal(v) < 0.5){ flash(i); return; }
    if(!v.shaken){ hintMsg('رجّ الأنبوبة الأول (زرار «رج») — لازم اللبن يختلط قبل المعايرة.'); return; }
    v.naoh = rnd(v.naoh + 0.1, 2);
    var target = r.titrateMl ? r.titrateMl(S.sample) : 1.5;
    if(v.naoh >= target - 0.05){ v.pink = true; }
    evaluate(i); syncAll(); beep(v.pink ? 720 : 520, 0.05);
    return;
  }
  if(id === 'read'){
    if(vTotal(v) < 0.5){ flash(i); return; }
    v.reading = r.read ? r.read(S.sample, v) : null;
    evaluate(i); syncAll(); beep(680, 0.1);
    return;
  }
}
function evaluate(i){
  var v = S.vessels[i], r = S.recipe;
  if(r.onEval) r.onEval(v, S.sample, i);
  syncAll();
}

/* ---------- المعمل الحر (وضع منفصل، محسوب من الحالة) ---------- */
var FL = null;
function freeState(){
  if(!FL && window.LAB_FREE) FL = window.LAB_FREE.initial();
  return FL;
}
function freeTotal(){
  var t = 0; for(var k2 in FL.ml) t += FL.ml[k2]; return t;
}
function freeColor(){
  var ml = FL.ml;
  if((ml.acid || 0) > 0.2 && (ml.milk || 0) > 0.5) return '#c9b18a';
  if((ml.alcohol || 0) > 0.2 && (ml.milk || 0) > 0.5) return '#f0e3c0';
  if((ml.milk || 0) > 0.5) return '#f4eeda';
  if((ml.water || 0) > 0.5) return '#d9eef7';
  if((ml.acid || 0) > 0.1) return '#f2ecd8';
  if((ml.naoh || 0) > 0.1) return '#eef7fb';
  return '#e8f1f7';
}
function freeRender(){
  var host = $('freeview'); if(!host) return;
  var st = freeState(), P = window.LAB_FREE.props;
  var cap = 251, tot = freeTotal();
  var pct = clamp(tot/cap*100, tot > 0.5 ? 6 : 0, 96);
  var parts = [];
  Object.keys(st.ml).forEach(function(id){ if(st.ml[id] > 0.01) parts.push(fa(st.ml[id], 0) + ' مل ' + ((P[id] && P[id].name) || id)); });
  var res = window.LAB_FREE.evaluate(st);
  var resHtml = res.length ? res.map(function(r){
      return '<div class="fr">' + r.text + '<span class="fs">' + r.source + '</span></div>';
    }).join('')
    : '<div class="fr none">مش متسجل في المراجع — التركيبة دي مالهاش نتيجة معروفة في ملف البراكتيكال، ومش هخترعها.<span class="fs">عدّل الحرارة أو المكونات وجرّب تاني</span></div>';
  var h = '<div class="freehead">معمل حر — اعمل اللي انت عايزه</div>' +
    '<div class="freesub">الحالة هي اللي بتحدد النتيجة: الحرارة، المكونات، ومدة التسخين. مفيش ترتيب ثابت.</div>' +
    '<div class="beaker"><div class="tp">' + fa(st.tempC, 0) + '°م</div>' +
      '<div class="flab">دورق مخروطي ' + fa(cap,0) + ' مل</div>' +
      '<div class="fl" style="height:' + pct + '%;background:' + freeColor() + '"></div></div>' +
    '<div class="frow">' +
      Object.keys(P).map(function(id){ return '<button data-fadd="' + id + '">+ ١٠ مل ' + P[id].name + '</button>'; }).join('') +
    '</div>' +
    '<div class="fbtns">' +
      '<button class="p" data-fheat="10">سخّن +١٠°</button>' +
      '<button class="p" data-fheat="30">سخّن قوي +٣٠°</button>' +
      '<button data-fheat="-10">برّد −١٠°</button>' +
      '<button data-fwait="5">استنى ٥ دقايق</button>' +
      '<button data-fshake="1">رج</button>' +
      '<button data-fwash="1">اغسل وابدأ من جديد</button>' +
    '</div>' +
    '<div class="fres">' +
      '<div class="fr"><b>اللي في الدورق:</b> ' + (parts.length ? parts.join(' + ') : 'فاضي') +
        '<span class="fs">الحرارة ' + fa(st.tempC, 0) + '°م · مدة التسخين ' + fa(st.holdMin, 0) + ' دقيقة · الحجم ' +
          fa(tot, 0) + ' / ' + fa(cap, 0) + ' مل' + (tot > cap ? ' — فوق سعة الدورق' : '') + '</span></div>' +
      resHtml +
    '</div>';
  host.innerHTML = h;
  Array.prototype.forEach.call(host.querySelectorAll('[data-fadd]'), function(b){
    b.addEventListener('click', function(){ freeAdd(b.getAttribute('data-fadd')); });
  });
  Array.prototype.forEach.call(host.querySelectorAll('[data-fheat]'), function(b){
    b.addEventListener('click', function(){ freeHeat(parseFloat(b.getAttribute('data-fheat'))); });
  });
  Array.prototype.forEach.call(host.querySelectorAll('[data-fwait]'), function(b){
    b.addEventListener('click', function(){ freeWait(parseFloat(b.getAttribute('data-fwait'))); });
  });
  Array.prototype.forEach.call(host.querySelectorAll('[data-fshake]'), function(b){
    b.addEventListener('click', function(){ beep(240, 0.07); buzz(16); var bk = host.querySelector('.beaker');
      if(bk && bk.animate) bk.animate([{transform:'rotate(0)'},{transform:'rotate(-5deg)'},{transform:'rotate(5deg)'},{transform:'rotate(0)'}], {duration:380});
      freeRender(); });
  });
  Array.prototype.forEach.call(host.querySelectorAll('[data-fwash]'), function(b){
    b.addEventListener('click', function(){ FL = window.LAB_FREE.initial(); freeRender(); beep(520, 0.08); });
  });
}
function freeAdd(id){
  var st = freeState();
  st.ml[id] = rnd((st.ml[id] || 0) + 10, 1);
  beep(560, 0.05); buzz(8);
  freeRender();
}
function freeHeat(d){
  var st = freeState();
  st.tempC = clamp(rnd(st.tempC + d, 0), 5, 120);
  if(st.tempC >= 100 && d > 0) st.holdMin = st.holdMin;
  beep(d > 0 ? 320 : 260, 0.06); buzz(10);
  freeRender();
}
function freeWait(min){
  var st = freeState();
  if(st.tempC >= 100) st.holdMin = rnd(st.holdMin + min, 0);
  else hintMsg('الحرارة لسه أقل من ١٠٠°م — سخّن الأول وبعدين استنى.');
  beep(700, 0.08);
  freeRender();
}
function showFree(){
  $('homeview').classList.add('hide');
  $('bench').classList.add('hide');
  $('freeview').classList.remove('hide');
  $('b-home').classList.remove('hide');
  var ft = document.querySelector('footer'); if(ft) ft.classList.add('hide');
  $('status').textContent = 'الحالة بتتحسب من الحرارة والمكونات — مش من ترتيب خطوات.';
  $('topic').textContent = 'وضع منفصل عن تجارب المنهج';
  $('title').textContent = 'المعمل الحر';
  freeRender();
  window.scrollTo({top:0});
}

/* ---------- الصفحة الرئيسية: كتالوج التجارب ---------- */
function renderCatalog(){
  var host = $('catalog'); if(!host) return;
  var groups = {}, order = [];
  RECIPES.forEach(function(r){
    var tp = r.topic || 'تجارب';
    if(!groups[tp]){ groups[tp] = []; order.push(tp); }
    groups[tp].push(r);
  });
  var h = '';
  order.forEach(function(tp){
    h += '<div class="tgrp"><h3>' + tp + '</h3>';
    groups[tp].forEach(function(r){
      var card = (r.kind === 'card');
      h += '<div class="titem' + (S.recipe && S.recipe.id === r.id ? ' on' : '') + '" data-open="' + r.id + '">' +
        '<span class="tk ' + (card ? 'c' : 'i') + '">' + (card ? 'إجراء' : 'تفاعلي') + '</span>' +
        '<span class="tn">' + r.name + '</span>' +
        '<span class="tp">' + (r.page || '') + '</span></div>';
    });
    h += '</div>';
  });
  host.innerHTML = h;
  Array.prototype.forEach.call(host.querySelectorAll('[data-open]'), function(el){
    el.addEventListener('click', function(){ openRecipe(el.getAttribute('data-open')); });
  });
  if($('homecount')) $('homecount').textContent = fa(RECIPES.length, 0) + ' تجربة — دوس على أي واحدة تفتحها';
}
function showHome(){
  $('freeview').classList.add('hide');
  $('homeview').classList.remove('hide');
  $('bench').classList.add('hide');
  $('b-home').classList.add('hide');
  var ft3 = document.querySelector('footer'); if(ft3) ft3.classList.add('hide');
  $('topic').textContent = 'معمل الألبان';
  $('title').textContent = 'كل التجارب';
  renderCatalog();
  window.scrollTo({top:0});
}
function openRecipe(id){
  var r = RECIPES.filter(function(x){ return x.id === id; })[0];
  if(!r) return;
  $('homeview').classList.add('hide');
  $('freeview').classList.add('hide');
  $('bench').classList.remove('hide');
  $('b-home').classList.remove('hide');
  var ft2 = document.querySelector('footer'); if(ft2) ft2.classList.remove('hide');
  applyRecipe(r);
  renderCatalog();
  window.scrollTo({top:0});
  beep(700, 0.08);
}

/* ---------- search: مواد + أدوات + تجارب ---------- */
function norm(s){
  return String(s === undefined || s === null ? '' : s).toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, function(d){ return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); })
    .replace(/[^0-9a-z\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
var QITEMS = {};
function searchIndex(){
  var out = [], seen = {};
  RECIPES.forEach(function(r){
    var aka = (LIB.experimentAka || {})[r.id] || [];
    out.push({kind:'exp', id:r.id, name:r.name, sub:r.topic || 'تجربة',
      aka:aka.concat([r.page || '']), r:r});
    seen[r.id] = 1;
  });
  MATERIALS.forEach(function(m){
    var ex = (LIB.materialExtra || {})[m.id] || {};
    out.push({kind:'mat', id:m.id, name:m.name, sub:'مادة / كاشف',
      aka:(ex.aka || []).concat([m.label || '']), m:m, ex:ex});
  });
  (LIB.tools || []).forEach(function(t){
    out.push({kind:'tool', id:t.id, name:t.name, sub:'أداة / جهاز', aka:t.aka || [], t:t});
  });
  userLib().forEach(function(u){
    if(MATERIALS.some(function(m){ return m.id === u.id; })) return;
    out.push({kind:'user', id:u.id, name:u.name, sub:'من مكتبتك', aka:u.aka || [], m:u, ex:{}});
  });
  out.forEach(function(it){ QITEMS[it.kind + ':' + it.id] = it; });
  return out;
}
function reactionsOf(id){
  return ((window.LAB_MATERIALS || {}).reactions || []).filter(function(x){ return x.a === id || x.b === id; });
}
function matRows(it){
  var m = it.m || {}, ex = it.ex || {}, t = it.t || {};
  var rows = [];
  rows.push(['النوع', it.kind === 'tool' ? 'أداة / جهاز' : (it.kind === 'user' ? 'من مكتبتك' : 'مادة / كاشف')]);
  var st = {liquid:'سايل', solid:'صلب', powder:'بودرة', gas:'غاز'}[m.state] || m.state || '—';
  rows.push(['الحالة', st]);
  rows.push(['اللون', m.color ? ('<span class="sw" style="background:' + m.color + '"></span>' + m.color) : '—']);
  rows.push(['الكثافة', ex.density || 'مش مذكورة في الملف']);
  var rx = reactionsOf(it.id);
  rows.push(['التأثير عند الخلط', rx.length ? rx.map(function(x){ return x.text; }).join(' · ') : 'مفيش تفاعل مسجّل في الملف']);
  rows.push(['الكميات المستخدمة', ex.quantities || t.quantities || '—']);
  rows.push(['الصفحة في الملف', ex.page || t.page || '—']);
  if(t.experiments && t.experiments.length){
    var names = t.experiments.map(function(id){ var r = RECIPES.filter(function(x){ return x.id === id; })[0]; return r ? r.name : id; });
    rows.push(['بتستخدم في', names.join(' · ')]);
  }
  return rows.map(function(r){ return '<div><b>' + r[0] + ':</b> ' + r[1] + '</div>'; }).join('');
}
function searchRender(q){
  var box = $('qres'), clr = $('qclear');
  var nq = norm(q);
  if(!nq){ box.classList.add('hide'); box.innerHTML = ''; clr.classList.add('hide'); return; }
  clr.classList.remove('hide');
  var items = searchIndex();
  var toks = nq.split(' ');
  function hay2(it){ return norm([it.name].concat(it.aka || []).join(' ')); }
  function hayAll(it){ return norm([it.name, it.sub].concat(it.aka || []).join(' ')); }
  var hits = items.map(function(it){
    var a = hay2(it), b = hayAll(it);
    var ok = toks.every(function(t){ return b.indexOf(t) >= 0; });
    if(!ok) return null;
    var strong = toks.every(function(t){ return a.indexOf(t) >= 0; });
    return {it:it, score:(strong ? 2 : 1) + (it.kind === 'exp' ? 0.5 : 0)};
  }).filter(Boolean).sort(function(x,y){ return y.score - x.score; }).map(function(x){ return x.it; });
  var exps = hits.filter(function(x){ return x.kind === 'exp'; }).slice(0, 5);
  var mats = hits.filter(function(x){ return x.kind !== 'exp'; }).slice(0, 12);
  var h = '';
  if(exps.length){
    h += '<div class="qh">التجارب</div>';
    exps.forEach(function(it){
      h += '<div class="qcard"><div class="qn">' + it.name + '</div>' +
        '<div class="qs">' + (it.r.topic || '') + ' · ' + (it.r.page || '') + '</div>' +
        '<div class="qrow"><button data-open="' + it.id + '">افتح التجربة</button></div></div>';
    });
  }
  if(mats.length){
    h += '<div class="qh">المواد والأدوات</div>';
    mats.forEach(function(it){
      var mine = it.kind === 'user' || userLib().some(function(u){ return u.id === it.id; });
      h += '<div class="qcard"><div class="qn">' + it.name +
        (mine ? ' <span class="badge">في مكتبتك</span>' : '') + '</div>' +
        '<div class="qs">' + it.sub + '</div>' +
        '<div class="qmeta">' + matRows(it) + '</div>' +
        '<div class="qrow">' +
        (mine ? '' : '<button data-add="' + it.kind + ':' + it.id + '">ضيف لمكتبتك</button>') +
        '<button class="ghost" data-req="' + it.name + '">مش لاقيها</button>' +
        '</div></div>';
    });
  }
  if(!h){
    h = '<div class="qempty">مفيش حاجة بالاسم ده. جرّب اسم تاني، أو اكتبه في «مش لاقيها» وأنا هجيبه.</div>';
  }
  h += '<div class="qcard"><div class="qn">مش لاقي اللي بتدوّر عليه؟</div>' +
    '<div class="qs">اكتب الاسم وأنا هجيبه وأضيفه بخواصه الصح من الملف.</div>' +
    '<div class="qrow"><button class="ghost" data-req="' + q + '">مش لاقيها — سجّل الطلب</button></div></div>';
  box.innerHTML = h;
  box.classList.remove('hide');
  Array.prototype.forEach.call(box.querySelectorAll('[data-open]'), function(b){
    b.addEventListener('click', function(){
      var r = RECIPES.filter(function(x){ return x.id === b.getAttribute('data-open'); })[0];
      if(r){ openRecipe(r.id); box.classList.add('hide'); $('q').value = ''; $('qclear').classList.add('hide'); }
    });
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-add]'), function(b){
    b.addEventListener('click', function(){
      var key = b.getAttribute('data-add'), it = QITEMS[key];
      if(!it) return;
      var lib = userLib();
      if(lib.some(function(u){ return u.id === it.id; })) return;
      lib.push({id:it.id, name:it.name, color:(it.m && it.m.color) || '#dfe8ee',
        state:(it.m && it.m.state) || 'liquid', aka:it.aka || [], kind:it.kind, at:Date.now()});
      saveUserLib(lib); registerUserMats(); renderBottles();
      beep(720, 0.08);
      searchRender($('q').value);
      hintMsg('اتضافت «' + it.name + '» لمكتبتك — بقت متاحة في أي تجربة من زجاجات الطاولة.');
    });
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-req]'), function(b){
    b.addEventListener('click', function(){
      var name = b.getAttribute('data-req');
      var onBench = $('bench') && !$('bench').classList.contains('hide');
      var exp = (onBench && S.recipe && S.recipe.name) ? S.recipe.name : 'بحث';
      beep(640, 0.08); buzz(15);
      queueRequest(name, exp).then(function(res){
        if(res && res.blocked){
          askDeviceCode().then(function(ok){
            if(!ok){ hintMsg('اتحفظ على جهازك — الإرسال لـ Instinct متاح على أجهزة مربوطة.'); return; }
            flushRequests().then(function(r2){
              if(r2 && r2.pending) hintMsg('«' + name + '» اتحفظ — هيوصل أول ما النت يرجع.');
              else hintMsg('اتبعت «' + name + '» لـ Instinct — تمام.');
            });
          });
          return;
        }
        if(res && res.pending) hintMsg('«' + name + '» اتحفظ — هيوصل أول ما النت يرجع.');
        else hintMsg('اتبعت «' + name + '» لـ Instinct — تمام.');
      });
    });
  });
}

/* ---------- verdict sheet ---------- */
function showSheet(){
  var r = S.recipe;
  var h = '<h2>' + r.name + '</h2><h3>' + (r.topic || '') + '</h3>';
  if(r.kind === 'card'){
    h += '<div class="row"><span class="k">إجراء من الملف — مفيش محاكاة للاختبار ده.</span></div>';
    h += '<ol class="proc">' + (r.procedure || []).map(function(p){ return '<li>' + p + '</li>'; }).join('') + '</ol>';
    if(r.resultText) h += '<div class="res"><b>النتيجة:</b> ' + r.resultText + '</div>';
    if(r.notes) h += '<div class="row" style="margin-top:8px"><span class="k">ملاحظة:</span> ' + r.notes + '</div>';
    h += '<button class="close" id="btn-close">قفل</button>';
    openSheet(h); return;
  }
  var n = r.vessels || 1;
  for(var i=0;i<n;i++){
    var v = S.vessels[i], tot = vTotal(v);
    var nm = (n > 1) ? ('أنبوبة ' + (i ? 'ب' : 'أ')) : (r.vesselName || 'الأنبوبة');
    if(tot < 0.05){ h += '<div class="res">' + nm + ': فاضية — مفيش نتيجة.</div>'; continue; }
    var parts = [];
    MATORDER.forEach(function(k){ if(vVol(v,k) > 0.01) parts.push(LABEL[k] + ' ' + fa(vVol(v,k),1)); });
    if(v.naoh > 0) parts.push('NaOH ' + fa(v.naoh,1) + ' مل');
    var vd = verdictFor(i);
    h += '<div class="res ' + (vd.cls || '') + '"><b>' + nm + '</b><br>' + parts.join(' · ') + ' مل<br>' + vd.text;
    if(v.reading !== null) h += '<br><span class="k">القراءة: ' + fa(v.reading, 2) + '</span>';
    if(v.reactions && v.reactions.length){
      h += '<div style="margin-top:4px">';
      v.reactions.forEach(function(rx){ h += '<div class="k" style="color:#1d6fb8">• ' + (rx.text||'') + '</div>'; });
      h += '</div>';
    }
    h += '</div>';
  }
  if(r.calc){
    h += '<h3>احسب بنفسك</h3>';
    h += '<div class="row">' + r.calc.q + '</div>';
    h += '<div class="in"><input id="in-ans" inputmode="decimal" placeholder="الإجابة"><button id="btn-ans">صحّح</button></div>';
    h += '<div class="fb" id="fb-ans"></div>';
  }
  if(r.protocol && r.protocol.length){
    h += '<div class="row" style="margin-top:8px"><span class="k">الخطوات في الملف:</span> ' +
      r.protocol.map(function(st){ return LABEL[st.r] + ' ' + fa(st.ml,1) + ' مل'; }).join(' → ') + '</div>';
  }
  if(r.notes) h += '<div class="row" style="margin-top:6px"><span class="k">ملاحظة:</span> ' + r.notes + '</div>';
  h += '<button class="close" id="btn-close">قفل</button>';
  openSheet(h);
  var ba = $('btn-ans');
  if(ba) ba.addEventListener('click', function(){
    var ans = parseNum($('in-ans').value), fb = $('fb-ans');
    var right = r.calc.answer(S.sample);
    if(ans === null){ fb.className='fb bad'; fb.textContent='اكتب رقم.'; return; }
    if(Math.abs(ans - right) <= (r.calc.tol || 0.02)){
      fb.className = 'fb ok'; fb.textContent = 'صح ✓ — ' + r.calc.solution(S.sample);
      beep(900,0.12);
    } else {
      fb.className = 'fb bad'; fb.textContent = 'غلط. ' + r.calc.solution(S.sample);
    }
  });
}
function openSheet(h){
  $('sheetin').innerHTML = h;
  $('sheet').classList.remove('hide');
  var bc = $('btn-close');
  if(bc) bc.addEventListener('click', function(){ $('sheet').classList.add('hide'); });
  beep(820, 0.09);
}
function showPicker(){
  var h = '<h2>التجارب</h2>';
  var lastTopic = null;
  RECIPES.forEach(function(r){
    if(r.topic !== lastTopic){ h += '<h3>' + (r.topic||'') + '</h3>'; lastTopic = r.topic; }
    var on = (S.recipe && S.recipe.id === r.id);
    h += '<div class="pick ' + (on?'on':'') + '" data-pick="' + r.id + '"><b>' + r.name + '</b>' +
         '<span>' + (r.kind === 'card' ? 'إجراء خطوة بخطوة' : 'تفاعلي') + '</span></div>';
  });
  h += '<button class="close" id="btn-close">قفل</button>';
  $('sheetin').innerHTML = h;
  $('sheet').classList.remove('hide');
  $('btn-close').addEventListener('click', function(){ $('sheet').classList.add('hide'); });
  Array.prototype.forEach.call($('sheetin').querySelectorAll('[data-pick]'), function(el){
    el.addEventListener('click', function(){
      var id = el.getAttribute('data-pick');
      var r = RECIPES.filter(function(x){ return x.id === id; })[0];
      $('sheet').classList.add('hide');
      if(r) applyRecipe(r);
    });
  });
}

/* ---------- recipe ---------- */
function applyRecipe(r){
  S.recipe = r;
  S.vessels = [];
  var n = (r.kind === 'card') ? 0 : (r.vessels || 1);
  for(var i=0;i<n;i++) S.vessels.push(emptyVessel());
  S.loaded = null;
  $('topic').textContent = r.topic || '';
  $('title').textContent = r.name;
  $('hint').textContent = r.notes || (r.page ? ('الملف: ' + r.page) : '');
  $('bench').style.display = (r.kind === 'card') ? 'none' : 'flex';
  if(r.kind === 'card'){
    var host = $('cardbox');
    if(!host){
      host = document.createElement('section');
      host.id = 'cardbox';
      host.style.cssText = 'background:#fff;border:1px solid #e3ddcf;border-radius:16px;padding:12px 14px';
      $('bench').parentNode.appendChild(host);
    }
    host.style.display = 'block';
    host.innerHTML = '<ol class="proc">' + (r.procedure||[]).map(function(p){ return '<li>' + p + '</li>'; }).join('') + '</ol>';
  } else {
    var cb = $('cardbox'); if(cb) cb.style.display = 'none';
    renderBottles(); renderVessels(); renderActions();
  }
  updateStatus();
}
function wash(){
  var n = S.vessels.length;
  for(var i=0;i<n;i++) S.vessels[i] = emptyVessel();
  S.loaded = null;
  if(S.recipe.kind !== 'card'){ renderBottles(); syncAll(); }
  beep(320, 0.1);
}

/* ---------- audio ---------- */
var AC = null;
function buzz(ms){ try{ if(navigator.vibrate) navigator.vibrate(ms); }catch(e){} }
function beep(freq, dur){
  try{
    if(!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    var o = AC.createOscillator(), g = AC.createGain();
    o.type = 'sine'; o.frequency.value = freq; g.gain.value = 0.04;
    o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + (dur||0.07));
  }catch(e){}
  try{ if(navigator.vibrate) navigator.vibrate(8); }catch(e){}
}

/* ---------- buttons ---------- */
$('b-result').addEventListener('click', showSheet);
$('b-pick').addEventListener('click', showPicker);
$('b-home').addEventListener('click', showHome);
if($('b-free')) $('b-free').addEventListener('click', function(ev){ ev.preventDefault(); showFree(); });
if($('b-reqs')) $('b-reqs').addEventListener('click', function(ev){ ev.preventDefault(); showRequests(); });
updateReqBadge();
$('q').addEventListener('input', function(){ searchRender(this.value); });
$('q').addEventListener('search', function(){ searchRender(this.value); });
$('qclear').addEventListener('click', function(){ $('q').value = ''; searchRender(''); $('q').blur(); });
$('b-wash').addEventListener('click', wash);
$('b-new').addEventListener('click', function(){ S.sample = newSample(); wash(); beep(700, 0.1); });
$('pminus').addEventListener('click', function(){ S.ml = clamp(rnd(S.ml - 0.5, 1), 0.5, 25); renderActions(); });
$('pplus').addEventListener('click', function(){ S.ml = clamp(rnd(S.ml + 0.5, 1), 0.5, 25); renderActions(); });

/* ---------- init ---------- */
S.sample = newSample();
if(RECIPES.length) applyRecipe(RECIPES[0]);
renderCatalog();
updateReqBadge();
setTimeout(function(){ try{ flushRequests(); }catch(e){} }, 1500);
if(!TESTMODE){
  var hsh = (location.hash || '').replace('#','');
  var hr = hsh ? RECIPES.filter(function(x){ return x.id === hsh; })[0] : null;
  if(hr) openRecipe(hr.id); else showHome();
}
window.__lab = {
  recipes: function(){ return RECIPES.map(function(r){ return r.id; }); },
  pick: function(id){ var r = RECIPES.filter(function(x){ return x.id === id; })[0]; if(r) applyRecipe(r); },
  state: function(){
    return {recipe:S.recipe && S.recipe.id, sample:S.sample, loaded:S.loaded, ml:S.ml,
      vessels:S.vessels.map(function(v){ return {mix:v.mix, order:v.order, boiled:v.boiled, spun:v.spun, shaken:v.shaken,
        incubated:v.incubated, naoh:v.naoh, pink:v.pink, reading:v.reading, ring:v.ring}; }),
      verdicts:S.vessels.map(function(v,i){ return verdictFor(i); })};
  },
  load: function(id){ loadReagent(id); },
  pour: function(i){ pourInto(i); },
  act: function(id){ doAction(id); },
  setml: function(m){ S.ml = m; renderActions(); }
};
if(/[?&]test=/.test(location.search)){
  var seq = decodeURIComponent((location.search.match(/[?&]test=([^&]*)/) || [])[1] || '');
  var steps = seq.split(';'), si = 0;
  var pre = document.createElement('pre');
  pre.id = 'testout';
  pre.style.cssText = 'position:fixed;left:-9999px;top:0;font-size:8px';
  document.body.appendChild(pre);
  function runNext(){
    if(si >= steps.length){ pre.textContent += 'END\n'; return; }
    var st = steps[si++].trim();
    if(!st){ runNext(); return; }
    var c = st.split(':'), k = c[0], v = c.slice(1).join(':');
    try{
      if(k === 'pick') window.__lab.pick(v);
      else if(k === 'mix'){ mixVessel(parseInt(v,10)||0); }
      else if(k === 'hold'){ holdVessel(parseInt(v,10)||0); }
      else if(k === 'q'){ $('q').value = v; searchRender(v); pre.textContent += 'QRES ' + ($('qres').innerText || '').replace(/\n/g,' | ').slice(0, 400) + '\n'; }
      else if(k === 'add'){ var ab = document.querySelector('[data-add="' + v + '"]'); if(ab) ab.click(); pre.textContent += 'ADD ' + v + '\n'; }
      else if(k === 'reqs'){ showRequests(); }
      else if(k === 'devui'){ var dc = $('dev-code'); if(dc){ dc.value = v; if($('dev-ok')) $('dev-ok').click(); pre.textContent += 'DEVUI ok\n'; } else pre.textContent += 'DEVUI nosheet\n'; }
      else if(k === 'dev'){ if(reqHash(v) === REQ_CODE_HASH){ linkDevice(); pre.textContent += 'DEV linked\n'; } else pre.textContent += 'DEV bad\n'; }
      else if(k === 'flush'){ flushRequests().then(function(r){ pre.textContent += 'FLUSH ' + JSON.stringify(r) + '\n'; }); }
      else if(k === 'req'){ var rb = document.querySelector('[data-req="' + v + '"]'); if(rb) rb.click(); pre.textContent += 'REQ ' + v + '\n'; }
      else if(k === 'load') window.__lab.load(v);
      else if(k === 'ml') window.__lab.setml(parseFloat(v));
      else if(k === 'pour') window.__lab.pour(parseInt(v,10));
      else if(k === 'act'){ var an = c[2] ? parseInt(c[2],10) : 1; for(var n=0;n<an;n++) window.__lab.act(c[1]); }
      else if(k === 'home'){ showHome(); }
      else if(k === 'free'){ showFree(); }
      else if(k === 'fadd'){ freeAdd(v); }
      else if(k === 'fheat'){ freeHeat(parseFloat(v)); }
      else if(k === 'fwait'){ freeWait(parseFloat(v)); }
      else if(k === 'fstate'){ var rs = window.LAB_FREE.evaluate(freeState());
        pre.textContent += 'FREE ' + JSON.stringify({t:freeState().tempC, hold:freeState().holdMin, ml:freeState().ml, res:rs.map(function(r){return r.id;})}) + '\n'; }
      else if(k === 'open'){ openRecipe(v); }
      else if(k === 'state') pre.textContent += 'STATE ' + JSON.stringify(window.__lab.state()) + '\n';
      else if(k === 'sheet') showSheet();
      else if(k === 'wait'){ /* actions here are synchronous */ }
    }catch(e){ pre.textContent += 'ERR ' + e.message + '\n'; }
    setTimeout(runNext, 60);
  }
  setTimeout(runNext, 300);
}
})();
