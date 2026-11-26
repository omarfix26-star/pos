
/* ===== Storage & defaults ===== */
const KEY='pos_system_db_v1';
const DEF={
  company:{name:'شركتي',phone:'',address:'',taxEnabled:false,taxRate:14,taxNumber:'',currency:'ج.م'},
  users:[{id:1,username:'admin',password:'',name:'المستخدم الرئيسي',role:'owner'}],
  products:[
    {id:1,name:'شاي',category:'مشروبات',price:10,cost:4},
    {id:2,name:'قهوة',category:'مشروبات',price:15,cost:6},
    {id:3,name:'ساندويتش',category:'مأكولات',price:35,cost:18},
    {id:4,name:'عصير',category:'مشروبات',price:20,cost:9}
  ],
  sales:[], returns:[], shifts:[], seq:{user:1,prod:4,sale:0,shift:0,ret:0}
};
/* Cloud storage: server-authorized RPC, durable outbox, transaction-level conflict detection. */
const CLOUD_URL='https://qlkzcehwhtvvhmgawozw.supabase.co';
const CLOUD_KEY='sb_publishable_1QxWNh5C1DXJlIu3CMaw0A_DIj_gKTU';
const CACHE_KEY='pos_cloud_cache_v2',OUTBOX_KEY='pos_cloud_outbox_v2',TOKEN_KEY='pos_cloud_session_v3';
let cloudToken='',cloudBusy=false,cloudReady=false,cloudConflict=false,cloudRevision=-1;
let outbox=[],cloudSnapshot=null,localCounter=0,lastId=0,cloudStatus='سجّل الدخول للاتصال بالسحابة';
let legacyData=null;try{legacyData=JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){}
const copy=x=>JSON.parse(JSON.stringify(x));
function normalized(d){const x=copy(d);x.returns=x.returns||[];x.seq=x.seq||{};x.products=x.products||[];x.sales=x.sales||[];x.shifts=x.shifts||[];x.users=x.users||[];x.products.forEach(p=>{if(typeof p.taxIncluded!=='boolean')p.taxIncluded=false;});x.users.forEach(u=>{u.password='';});return x;}
function load(){return normalized({...DEF,products:[],users:[],sales:[],returns:[],shifts:[]});}
function setCloudStatus(text){cloudStatus=text;const l=document.getElementById('loginStatus');if(l)l.textContent='☁️ '+text;const el=document.getElementById('cloudStatus');if(el)el.textContent=text+(outbox.length?' · '+outbox.length+' عملية معلّقة':'');const st=document.getElementById('settingsCloudStatus');if(st)st.textContent=cloudStatus;}
function persistCloud(){const safe=copy(db);safe.users.forEach(u=>u.password='');const payload={userId:session?.userId,data:safe,revision:cloudRevision};localStorage.setItem(CACHE_KEY,JSON.stringify(payload));localStorage.setItem(OUTBOX_KEY,JSON.stringify(outbox));}
function computeOps(before,after){const ops=[];if(JSON.stringify(before.company)!==JSON.stringify(after.company))ops.push({collection:'company',before:copy(before.company),value:copy(after.company)});
 for(const k of ['users','products','shifts','sales','returns']){const old=new Map(before[k].map(x=>[x.id,x]));const fresh=new Map(after[k].map(x=>[x.id,x]));for(const [id,v] of fresh){const b=old.get(id);if(JSON.stringify(b)!==JSON.stringify(v))ops.push({collection:k,id,before:b?copy(b):null,value:copy(v)});}for(const [id,b]of old)if(!fresh.has(id))ops.push({collection:k,id,before:copy(b),value:null});}return ops;}
function uuid(){if(globalThis.crypto?.randomUUID)return crypto.randomUUID();const b=new Uint8Array(16);crypto.getRandomValues(b);b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;return Array.from(b,(v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('');}
function nextSerial(k){let m=0;db[k].forEach(v=>{const n=parseInt(v.no);if(n>m)m=n;});return m+1;}
function save(x){if(!cloudReady||!session)return;const next=x||db;const ops=computeOps(cloudSnapshot,next);if(!ops.length)return;
 const packet={id:uuid(),userId:session.userId,ops,createdAt:now()};
 outbox.push(packet);try{persistCloud();}catch(e){outbox.pop();db=copy(cloudSnapshot);setCloudStatus('فشل الحفظ المحلي — لا تغلق الصفحة');toast('مساحة التخزين غير متاحة، العملية لم تُحفظ. نزّل نسخة احتياطية.','err');throw e;}
 db.users.forEach(u=>u.password='');cloudSnapshot=copy(db);setCloudStatus(navigator.onLine?'جارٍ الحفظ بالسحابة':'بدون إنترنت — محفوظ محليًا وفي انتظار المزامنة');setTimeout(syncCloud,0);
}
function nid(k){const seed=new Uint32Array(1);crypto.getRandomValues(seed);const value=Math.max(Date.now()*1000+(seed[0]%1000),lastId+1);lastId=value;db.seq[k]=value;return value;}
async function rpc(name,args){const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),18000);try{
 const res=await fetch(CLOUD_URL+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:CLOUD_KEY,'Content-Type':'application/json'},body:JSON.stringify(args),signal:ctrl.signal});const text=await res.text();let payload;try{payload=JSON.parse(text);}catch(e){throw new Error('تعذّر الاتصال بقاعدة البيانات (HTTP '+res.status+'). حاول مرة تانية وتأكد من الاتصال.');}if(!res.ok){const e=new Error(payload.message||'HTTP '+res.status);e.code=payload.code;throw e;}return payload;
 }finally{clearTimeout(timer);}}
function replay(d,packs){const x=normalized(d);for(const p of packs)for(const op of p.ops){if(op.collection==='company')x.company=copy(op.value);else{const a=x[op.collection];const idx=a.findIndex(v=>v.id===op.id);if(op.value===null){if(idx>=0)a.splice(idx,1);}else if(idx>=0)a[idx]=copy(op.value);else a.push(copy(op.value));}}return x;}
function acceptCloud(res){cloudRevision=res.revision;db=replay(res.data,outbox);db.users.forEach(u=>u.password='');cloudSnapshot=copy(db);persistCloud();}
function isEditing(){const a=document.activeElement;return !!document.querySelector('#modalHost .modal')||!!(a&&a.closest('#views')&&['INPUT','TEXTAREA','SELECT'].includes(a.tagName));}
function refreshCloudView(){if(!session)return;const u=db.users.find(x=>x.id===session.userId);if(!u){lockCloudSession();return;}session.name=u.name;session.role=u.role;applyUser();if(isEditing())return;
 if(CUR==='pos'){drawProds();drawCart();}else{const vals={};document.querySelectorAll('#views input,#views select').forEach(e=>{if(e.id)vals[e.id]={value:e.value,checked:e.checked};});render();for(const id in vals){const e=document.getElementById(id);if(e){e.value=vals[id].value;e.checked=vals[id].checked;}}if(CUR==='sales')drawSales();if(CUR==='qty'){fillShifts();const e=document.getElementById('qShift');if(e&&vals.qShift)e.value=vals.qShift.value;drawQty();}if(CUR==='products')drawProdTable();if(CUR==='receipts')drawReceipts();if(CUR==='products')drawProdTable();}}
function explainCloudError(e){if(e.code==='PGRST202')return 'شغّل ملف إعداد قاعدة البيانات في SQL Editor أولًا';const m=e.message||'';if(m.includes('AUTH_EXPIRED'))return 'انتهت جلسة الدخول — سجّل الدخول مجددًا';if(m.includes('INVALID_LOGIN'))return 'اسم المستخدم أو كلمة المرور غير صحيحة';if(m.includes('CHANGE_SETUP_PASSWORD'))return 'غيّر كلمة مرور المالك في ملف الإعداد قبل تشغيله';if(m.includes('CONFLICT'))return 'تعارض مع تعديل من جهاز آخر — راجع العملية المعلّقة';if(m.includes('PASSWORD_TOO_SHORT'))return 'كلمة المرور لازم تكون 8 حروف على الأقل';if(m.includes('CLOUD_NOT_EMPTY'))return 'السحابة فيها بيانات بالفعل؛ تم منع الاستبدال لحمايتها';return m==='Failed to fetch'||e.name==='AbortError'?'الاتصال غير متاح — العمليات محفوظة محليًا':m;}
function lockCloudSession(){cloudToken='';cloudReady=false;localStorage.removeItem(TOKEN_KEY);session=null;document.getElementById('app').classList.add('hidden');document.getElementById('login').classList.remove('hidden');setCloudStatus('سجّل الدخول مجددًا؛ العمليات المعلّقة لم تُحذف');}
async function syncCloud(){if(cloudBusy||!cloudReady||!cloudToken||cloudConflict)return;if(!navigator.onLine){setCloudStatus('بدون إنترنت — في انتظار المزامنة');return;}cloudBusy=true;
 try{if(outbox.length)setCloudStatus('جارٍ رفع العمليات');while(outbox.length){const p=outbox[0];if(p.userId!==session.userId)throw new Error('العمليات المعلّقة تخص حسابًا آخر');const res=await rpc('pos_cloud_sync',{p_token:cloudToken,p_mutation_id:p.id,p_ops:p.ops});outbox.shift();acceptCloud(res);}if(!isEditing()){const res=await rpc('pos_cloud_read',{p_token:cloudToken});if(res.revision!==cloudRevision){acceptCloud(res);refreshCloudView();}}
 setCloudStatus('متزامن مع السحابة · '+new Date().toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}));
 }catch(e){setCloudStatus(explainCloudError(e));if(e.message?.includes('AUTH_EXPIRED'))lockCloudSession();else if(e.code&&e.code!=='PGRST202'&&!['PGRST000','PGRST001','PGRST002'].includes(e.code)){cloudConflict=true;setCloudStatus(explainCloudError(e)+' · المزامنة متوقفة لحماية البيانات');toast('في عملية محتاجة مراجعة. افتح حالة المزامنة؛ بياناتك المعلّقة محفوظة.','err');}}
 finally{cloudBusy=false;}}
async function doLogin(){if(loginBusy){setCloudStatus('جارٍ تسجيل الدخول — انتظر انتهاء الاتصال');return;}if(cloudBusy){setCloudStatus('جارٍ إنهاء المزامنة الحالية، حاول بعد لحظات');return;}const name=document.getElementById('luser').value.trim(),pw=document.getElementById('lpass').value;if(!name||!pw){setCloudStatus('أدخل اسم المستخدم وكلمة المرور');toast('أدخل اسم المستخدم وكلمة المرور','err');return;}loginBusy=true;cloudBusy=true;loginButtonState(true);setCloudStatus('جارٍ تسجيل الدخول…');
 try{const res=await rpc('pos_cloud_login',{p_username:name,p_password:pw});const pending=JSON.parse(localStorage.getItem(OUTBOX_KEY)||'[]');if(pending.some(p=>p.userId!==res.user.id)){await rpc('pos_cloud_logout',{p_token:res.token});throw new Error('في عمليات معلّقة لحساب آخر؛ سجّل بنفس حسابها الأول');}
 cloudToken=res.token;session={userId:res.user.id,role:res.user.role,name:res.user.name};outbox=pending;cloudReady=true;cloudConflict=false;localStorage.setItem(TOKEN_KEY,JSON.stringify({token:cloudToken,userId:session.userId,name:session.name,role:session.role}));acceptCloud(res);
 document.getElementById('login').classList.add('hidden');document.getElementById('app').classList.remove('hidden');document.getElementById('lpass').value='';applyUser();go(session.role==='owner'?'dash':'pos');toast('أهلاً '+session.name,'ok');setCloudStatus('متصل بالسحابة');
 if(legacyData&&session.role==='owner'&&!(db.products.length||db.sales.length||db.shifts.length))toast('في بيانات قديمة على الجهاز؛ تقدر تنقلها من الإعدادات بعد تنزيل نسخة.');
 }catch(e){setCloudStatus(explainCloudError(e));toast(explainCloudError(e),'err');}finally{loginBusy=false;cloudBusy=false;loginButtonState(false);if(cloudReady)syncCloud();}}
async function logout(){if(myOpenShift()){toast('لازم تقفل الشيفت الأول','err');go('shift');return;}if(outbox.length){toast('استنى المزامنة أو نزّل نسخة؛ فيه عمليات معلّقة','err');cloudPanel();return;}try{await rpc('pos_cloud_logout',{p_token:cloudToken});}catch(e){}cart=[];lockCloudSession();}
function cloudPanel(){modal('<h3>☁️ حالة المزامنة</h3><p style="margin-bottom:12px">'+esc(cloudStatus)+'</p><p style="margin-bottom:16px">العمليات المعلّقة: '+outbox.length+'</p><div class="row"><button class="btn btn-ghost" data-action="closeModal">إغلاق</button><button class="btn" data-action="retryCloud">إعادة المحاولة</button><button class="btn btn-ghost" data-action="downloadBackup">تنزيل نسخة</button></div>'+(cloudConflict?'<p style="margin-top:16px;color:var(--warn)">تم إيقاف الرفع بسبب رفض عملية. نزّل نسخة أولًا ثم راجع بيانات السحابة. تجاهل العمليات المعلّقة يرجّع هذا الجهاز لآخر نسخة سحابية؛ لا يرفع ولا يحذف سجلات السحابة.</p><button class="btn btn-danger btn-sm" style="margin-top:12px" data-action="discardPending">تنزيل نسخة وتجاهل المعلّق</button>':''));}
function retryCloud(){cloudConflict=false;closeModal();syncCloud();}
function downloadJson(data,name){const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function downloadBackup(){const local=copy(db);local.users.forEach(u=>u.password='');downloadJson({format:'pos-cloud-v2',exportedAt:now(),revision:cloudRevision,data:local,pending:outbox},'POS-backup-'+new Date().toISOString().slice(0,10)+'.json');toast('تم تنزيل البيانات والعمليات المعلّقة؛ كلمات مرور السحابة لا تُصدّر','ok');}
async function discardPending(){if(!confirm('هيتم تنزيل نسخة بكل العمليات المعلّقة، ثم استبعادها من هذا الجهاز فقط. هل تريد المتابعة؟'))return;downloadBackup();try{const res=await rpc('pos_cloud_read',{p_token:cloudToken});outbox=[];cloudConflict=false;acceptCloud(res);closeModal();refreshCloudView();setCloudStatus('تم تحميل نسخة السحابة؛ راجع النسخة المنزّلة للعمليات المستبعدة');}catch(e){toast(explainCloudError(e),'err');}}
function cloudSettingsHTML(){const last=cloudRevision<0?'—':new Date().toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'});return '<div class="card glass" style="margin-top:18px"><h3>☁️ التخزين السحابي</h3><div class="tl"><span>الحالة</span><span id="settingsCloudStatus">'+esc(cloudStatus)+'</span></div><div class="tl"><span>آخر مزامنة</span><span>'+last+'</span></div><div class="tl"><span>عمليات معلّقة</span><span>'+outbox.length+'</span></div><div class="row" style="margin-top:14px"><button class="btn btn-ghost" data-action="cloudPanel">حالة المزامنة</button><button class="btn btn-ghost" data-action="downloadBackup">تنزيل نسخة البيانات</button><button class="btn btn-ghost" data-action="selectLegacy">نقل نسخة قديمة</button></div><p style="color:var(--muted);font-size:12px;margin-top:12px">السحابة هي المخزن المشترك، والجهاز يحتفظ بنسخة مؤقتة. التحديث تلقائي كل ٨ ثوانٍ من غير مسح أي حقل بتكتب فيه. نقل النسخة القديمة لا يستبدل سحابة فيها بيانات.</p></div>';}
function selectLegacy(){modal('<h3>نقل البيانات القديمة</h3><p style="margin-bottom:14px">النقل متاح للمالك فقط إذا كانت السحابة خالية. نزّل نسخة من بياناتك قبل المتابعة. النسخة القديمة الأصلية في هذا المتصفح لا تتغيّر.</p><div class="row"><button class="btn btn-ghost" data-action="closeModal">إلغاء</button>'+(legacyData?'<button class="btn btn-ghost" data-action="downloadLegacy">تنزيل نسخة الجهاز القديمة</button><button class="btn" data-action="importLocalLegacy">نقل بيانات الجهاز القديمة</button>':'')+'</div><div class="field" style="margin-top:16px"><label>أو اختر نسخة JSON قديمة</label><input type="file" id="legacyFile" accept=".json"></div><button class="btn" data-action="importLegacyFile">نقل الملف المحدد</button>');}
function downloadLegacy(){if(legacyData)downloadJson(legacyData,'POS-legacy-backup.json');}
async function importLocalLegacy(){if(legacyData){downloadLegacy();await importLegacy(legacyData);}}
async function importLegacyFile(){const file=document.getElementById('legacyFile')?.files[0];if(!file)return toast('اختار ملف JSON','err');try{const raw=JSON.parse(await file.text());if(raw.pending?.length)throw new Error('النسخة فيها عمليات معلّقة؛ لا تستخدم النقل بدل حل التعارض');await importLegacy(raw.data||raw);}catch(e){toast(explainCloudError(e),'err');}}
async function importLegacy(raw){if(session?.role!=='owner'||outbox.length||cloudBusy)return toast('النقل للمالك بعد انتهاء المزامنة','err');if(!raw.company||!Array.isArray(raw.products)||!Array.isArray(raw.sales))return toast('الملف مش نسخة بيانات صالحة','err');if(!confirm('نقل البيانات للسحابة الخالية؟ المستخدم الرئيسي يحتفظ بكلمة مروره السحابية الحالية.'))return;
 cloudBusy=true;try{const data=copy(raw);data.products.forEach(p=>{if(typeof p.taxIncluded!=='boolean')p.taxIncluded=false;});data.returns=data.returns||[];data.shifts=data.shifts||[];data.seq=data.seq||{};const res=await rpc('pos_cloud_import',{p_token:cloudToken,p_data:data});acceptCloud(res);closeModal();refreshCloudView();setCloudStatus('تم نقل البيانات للسحابة');toast('تم النقل','ok');}catch(e){toast(explainCloudError(e),'err');}finally{cloudBusy=false;}}
async function resumeCloud(){let saved;try{saved=JSON.parse(localStorage.getItem(TOKEN_KEY)||'null');}catch(e){}if(!saved)return;cloudToken=saved.token;let cache;try{cache=JSON.parse(localStorage.getItem(CACHE_KEY)||'null');}catch(e){}
 if(cache&&cache.data&&cache.userId===saved.userId){db=normalized(cache.data);cloudSnapshot=copy(db);cloudRevision=cache.revision??-1;outbox=JSON.parse(localStorage.getItem(OUTBOX_KEY)||'[]');session={userId:saved.userId,role:saved.role,name:saved.name};cloudReady=true;document.getElementById('login').classList.add('hidden');document.getElementById('app').classList.remove('hidden');applyUser();go(session.role==='owner'?'dash':'pos');setCloudStatus('جارٍ المزامنة');}
 try{const res=await rpc('pos_cloud_read',{p_token:cloudToken});session={userId:res.user.id,role:res.user.role,name:res.user.name};if(outbox.some(p=>p.userId!==session.userId))throw new Error('ACCOUNT_MISMATCH');cloudReady=true;acceptCloud(res);document.getElementById('login').classList.add('hidden');document.getElementById('app').classList.remove('hidden');applyUser();if(!document.getElementById('views').innerHTML)go(session.role==='owner'?'dash':'pos');refreshCloudView();syncCloud();}catch(e){const net=e.name==='AbortError'||e.message==='Failed to fetch'||!navigator.onLine;if(net&&cloudReady){setCloudStatus('بدون إنترنت — شغّال على النسخة المحلية وسيتم الرفع تلقائيًا');return;}lockCloudSession();setCloudStatus(explainCloudError(e));}}
window.addEventListener('online',()=>syncCloud());window.addEventListener('offline',()=>setCloudStatus('بدون إنترنت — العمليات في انتظار المزامنة'));
window.addEventListener('beforeunload',e=>{if(outbox.length){e.preventDefault();e.returnValue='';}});
setInterval(()=>{if(document.visibilityState==='visible')syncCloud();},8000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')syncCloud();});

let db=load(),session=null;
function money(n){return (Math.round(n*100)/100).toLocaleString('ar-EG')+' '+db.company.currency;}
function now(){return new Date().toISOString();}
function fdate(iso){const d=new Date(iso);return d.toLocaleDateString('ar-EG')+' '+d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'});}
function esc(s){return (s==null?'':''+s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function toast(msg,type){const t=document.createElement('div');t.className='toast glass';t.textContent=msg;if(type==='err')t.style.background='rgba(224,59,88,.9)';else if(type==='ok')t.style.background='rgba(32,180,122,.9)';document.body.appendChild(t);setTimeout(()=>t.remove(),2500);}

/* ===== Permissions =====
 owner(الرئيسي): كل الصلاحيات + التحكم في الأسعار والمستخدمين والإعدادات
 manager(المدير): بيع + تقارير المبيعات + الكميات + الإيصالات + إغلاق الشيفت
 cashier(الكاشير): بيع فقط */
const ROLES={owner:'المستخدم الرئيسي',manager:'مدير',cashier:'كاشير'};
const PERMS={
  pos:['owner','manager','cashier'],
  dash:['owner','manager'],
  sales:['owner','manager'],
  qty:['owner','manager'],
  receipts:['owner','manager','cashier'],
  shift:['owner','manager','cashier'],
  products:['owner'],
  users:['owner'],
  settings:['owner']
};
function can(view){return session&&PERMS[view]&&PERMS[view].includes(session.role);}

/* ===== Auth ===== */
function applyUser(){
  const u=db.users.find(x=>x.id===session.userId);
  document.getElementById('uName').textContent=u.name;
  document.getElementById('uRole').textContent=ROLES[u.role];
  document.getElementById('uAv').textContent=u.name.charAt(0);
  document.getElementById('sbName').textContent=db.company.name;
  document.querySelectorAll('.nav-item[data-view]').forEach(b=>{b.style.display=can(b.dataset.view)?'flex':'none';});
}

/* ===== Navigation ===== */
let CUR='pos';
const TITLES={pos:'البيع',dash:'لوحة المعلومات',sales:'تقرير المبيعات',qty:'تقرير الكميات المباعة',receipts:'الإيصالات',shift:'إدارة الشيفت',products:'الأصناف',users:'المستخدمين',settings:'الإعدادات'};
function go(v){
  if(!can(v)){toast('لا تملك صلاحية لهذا القسم','err');return;}
  CUR=v;
  document.querySelectorAll('.nav-item[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===v));
  document.getElementById('viewTitle').textContent=TITLES[v];
  document.getElementById('sidebar').classList.remove('open');
  render();
}
function render(){const h={pos:vPos,dash:vDash,sales:vSales,qty:vQty,receipts:vReceipts,shift:vShift,products:vProducts,users:vUsers,settings:vSettings}[CUR];document.getElementById('views').innerHTML=h?h():'';if(CUR==='pos')bindPos();if(CUR==='sales')drawSales();if(CUR==='qty')fillShifts();if(CUR==='receipts')drawReceipts();if(CUR==='products')drawProdTable();}
/* ===== Shift helpers ===== */
function openShift(){return db.shifts.find(s=>s.status==='open');}
function myOpenShift(){return db.shifts.find(s=>s.status==='open'&&s.userId===session.userId);}
function ensureShift(){return myOpenShift();}
function openShiftForm(cb){
  window.__openCb=cb||null;
  modal(`<h3>فتح شيفت جديد</h3>
    <p style="color:var(--muted);font-size:13px;margin-bottom:12px">سجّل عهدة الدرج (النقد الابتدائي الموجود في الدرج عند بداية الشيفت)</p>
    <div class="field"><label>💰 عهدة الدرج</label><input id="openCash" type="number" step="0.01" value="0"></div>
    <div class="row"><button class="btn-ghost btn" data-action-click="closeModal">لاحقاً</button><button class="btn btn-ok" data-action-click="confirmOpenShift">▶️ فتح الشيفت</button></div>`);
  setTimeout(()=>{const el=document.getElementById('openCash');if(el){el.focus();el.select();}},50);
}
function confirmOpenShift(){
  const v=parseFloat(document.getElementById('openCash').value);
  if(isNaN(v)||v<0){toast('أدخل قيمة عهدة صحيحة','err');return;}
  const sh={id:nid('shift'),userId:session.userId,userName:session.name,openTime:now(),closeTime:null,status:'open',openCash:Math.round(v*100)/100};
  db.shifts.push(sh);save();closeModal();
  toast('تم فتح الشيفت بعهدة '+money(sh.openCash),'ok');
  const cb=window.__openCb;window.__openCb=null;if(cb)cb(sh);else if(CUR==='shift')render();
}
function requireShift(cb){const sh=myOpenShift();if(sh){cb(sh);}else{openShiftForm(cb);}}

/* ===== POS ===== */
let cart=[];
function vPos(){
  const cats=[...new Set(db.products.map(p=>p.category||'عام'))];
  return `
  <div class="pos-wrap">
    <div>
      <div class="card glass" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <input id="psearch" placeholder="🔍 بحث عن صنف..." style="flex:1;min-width:160px" data-action-input="drawProds">
        <select id="pcat" style="max-width:170px" data-action-change="drawProds">
          <option value="">كل الأقسام</option>
          ${cats.map(c=>`<option>${esc(c)}</option>`).join('')}
        </select>
      </div>
      <div class="card glass"><div class="prod-grid" id="prodGrid"></div></div>
    </div>
    <div class="cart glass">
      <h3>🛒 الفاتورة الحالية</h3>
      <div class="cart-items scroll" id="cartItems"></div>
      <div class="totals" id="cartTotals"></div>
      <div class="row" style="margin-top:14px">
        <button class="btn-ghost btn btn-sm" style="flex:none" data-action-click="clearCart">🗑️ مسح</button>
        <button class="btn btn-ok" data-action-click="checkout">✅ إتمام البيع</button>
      </div>
    </div>
  </div>`;
}
function bindPos(){drawProds();drawCart();}
function drawProds(){
  const q=(document.getElementById('psearch')?.value||'').trim();
  const c=document.getElementById('pcat')?.value||'';
  let list=db.products.filter(p=>(!q||p.name.includes(q))&&(!c||(p.category||'عام')===c));
  const g=document.getElementById('prodGrid');
  if(!list.length){g.innerHTML='<div class="empty">لا توجد أصناف</div>';return;}
  g.innerHTML=list.map(p=>`<div class="prod" data-action-click="addToCart" data-arg0="${p.id}"><div class="pn">${esc(p.name)}</div><div class="pp">${money(p.price)}</div><div class="pc">${esc(p.category||'عام')}</div></div>`).join('');
}
function addToCart(id){const p=db.products.find(x=>x.id===id);if(!p)return;const it=cart.find(x=>x.productId===id);if(it)it.qty++;else cart.push({productId:id,name:p.name,price:p.price,taxIncluded:p.taxIncluded===true,qty:1});drawCart();}
function chQty(id,d){const it=cart.find(x=>x.productId===id);if(!it)return;it.qty+=d;if(it.qty<=0)cart=cart.filter(x=>x.productId!==id);drawCart();}
function clearCart(){cart=[];drawCart();}
function roundAmount(n){return Math.round((n+Number.EPSILON)*100)/100;}
function taxTotals(items,rate){
  const r=Math.max(0,Number(rate)||0)/100;
  let base=0,gross=0;
  items.forEach(i=>{
    const amount=Number(i.price)*Number(i.qty);
    const included=i.taxIncluded===true;
    base+=included?amount/(1+r):amount;
    gross+=included?amount:amount*(1+r);
  });
  const sub=roundAmount(base),grand=roundAmount(gross);
  return {sub,tax:roundAmount(grand-sub),grand};
}
function cartCalc(){return taxTotals(cart,db.company.taxEnabled?db.company.taxRate:0);}
function drawCart(){
  const el=document.getElementById('cartItems');if(!el)return;
  if(!cart.length){el.innerHTML='<div class="empty" style="padding:24px">اضغط على صنف لإضافته</div>';}
  else el.innerHTML=cart.map(i=>`<div class="ci"><div class="cin">${esc(i.name)}<div class="cip">${money(i.price)}${db.company.taxEnabled?` · ${i.taxIncluded?'شامل الضريبة':'غير شامل الضريبة'}`:''}</div></div><div class="qty"><button data-action-click="chQty" data-arg0="${i.productId}" data-arg1="-1">−</button><span>${i.qty}</span><button data-action-click="chQty" data-arg0="${i.productId}" data-arg1="1">+</button></div><div style="min-width:70px;text-align:left;font-weight:600">${money(i.price*i.qty)}</div></div>`).join('');
  const c=cartCalc();
  document.getElementById('cartTotals').innerHTML=`<div class="tl"><span>الإجمالي قبل الضريبة</span><span>${money(c.sub)}</span></div>${db.company.taxEnabled?`<div class="tl"><span>ضريبة (${db.company.taxRate}%)</span><span>${money(c.tax)}</span></div>`:''}<div class="tl grand"><span>المطلوب</span><span>${money(c.grand)}</span></div>`;
}
let PAYG=0;
const PM=[['cash','💵 نقد'],['card','💳 شبكة'],['wallet','📱 محفظة إلكترونية'],['credit','🧾 آجل']];
function mLabel(k){const m=PM.find(x=>x[0]===k);return m?m[1]:k;}
function checkout(){
  if(!cart.length){toast('الفاتورة فارغة','err');return;}
  if(!myOpenShift()){toast('لازم تفتح شيفت وتسجل عهدة الدرج الأول','err');openShiftForm(()=>checkout());return;}
  const c=cartCalc();PAYG=Math.round(c.grand*100)/100;
  modal(`<h3>طريقة الدفع</h3>
    <div class="tl grand" style="margin-bottom:12px"><span>المطلوب</span><span>${money(PAYG)}</span></div>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      ${PM.map(m=>`<button class="btn-ghost btn btn-sm" style="flex:1 1 44%" data-action-click="payQuick" data-arg0="${m[0]}">${m[1]}</button>`).join('')}
    </div>
    ${PM.map(m=>`<div class="field" style="margin-top:10px"><label>${m[1]}</label><input id="pay_${m[0]}" type="number" step="0.01" value="0" data-action-input="payCalc"></div>`).join('')}
    <div class="tl" id="payRem" style="font-weight:700;font-size:16px"><span>الباقي</span><span>${money(PAYG)}</span></div>
    <div class="row" style="margin-top:12px"><button class="btn-ghost btn" data-action-click="closeModal">إلغاء</button><button class="btn btn-ok" data-action-click="confirmPay">✅ تأكيد البيع</button></div>`);
  payQuick('cash');
}
function payQuick(k){PM.forEach(m=>{document.getElementById('pay_'+m[0]).value=(m[0]===k?PAYG:0);});payCalc();}
function payVals(){const o={};PM.forEach(m=>{o[m[0]]=Math.round((parseFloat(document.getElementById('pay_'+m[0]).value)||0)*100)/100;});return o;}
function paySum(o){return PM.reduce((a,m)=>a+(o[m[0]]||0),0);}
function payCalc(){const o=payVals();const rem=Math.round((PAYG-paySum(o))*100)/100;const el=document.getElementById('payRem');if(!el)return;el.querySelector('span:last-child').textContent=money(rem);el.style.color=Math.abs(rem)<0.05?'var(--ok)':(rem<0?'var(--danger)':'var(--warn)');}
function confirmPay(){const o=payVals();if(Math.abs(paySum(o)-PAYG)>0.05){toast('مجموع المدفوعات لازم يساوي المطلوب','err');return;}finishSale(o);}
function payLabel(pays){const parts=PM.filter(m=>(pays[m[0]]||0)>0).map(m=>m[1]);return parts.length?parts.join(' + '):'نقد';}
function finishSale(pays){
  if(!cart.length)return;
  const sh=ensureShift();if(!sh){toast('لازم تفتح شيفت الأول','err');return;}const c=cartCalc();
  const label=PM.filter(m=>(pays[m[0]]||0)>0).map(m=>m[0]);
  const sale={id:nid('sale'),no:'S-'+db.seq.sale.toString(36).toUpperCase(),items:JSON.parse(JSON.stringify(cart)),sub:c.sub,tax:c.tax,grand:c.grand,taxRate:db.company.taxEnabled?db.company.taxRate:0,taxPricingVersion:1,pays:pays,pay:(label.length===1?label[0]:'mixed'),userId:session.userId,userName:session.name,shiftId:sh.id,time:now()};
  db.sales.push(sale);save();
  cart=[];drawCart();
  toast('تم البيع ✓ فاتورة #'+sale.no,'ok');
  showReceipt(sale.id);
}
/* payment helpers with backward-compat for old records */
function paysOf(r){
  if(r.pays)return r.pays;
  if(r.payCash!=null||r.payCard!=null)return{cash:r.payCash||0,card:r.payCard||0,wallet:0,credit:0};
  if(r.pay==='card')return{cash:0,card:r.grand,wallet:0,credit:0};
  return{cash:r.grand,card:0,wallet:0,credit:0};
}
function retPaysOf(r){
  if(r.pays)return r.pays;
  if(r.retCash!=null||r.retCard!=null)return{cash:r.retCash||0,card:r.retCard||0,wallet:0,credit:0};
  if(r.pay==='card')return{cash:0,card:r.grand,wallet:0,credit:0};
  return{cash:r.grand,card:0,wallet:0,credit:0};
}
function shiftNet(sales,rets,k){return sales.reduce((a,s)=>a+(paysOf(s)[k]||0),0)-rets.reduce((a,r)=>a+(retPaysOf(r)[k]||0),0);}
/* ===== Receipt ===== */
function receiptHTML(sale){
  const co=db.company;
  return `<div class="receipt" id="rcpt">
    <h3 style="text-align:center;margin-bottom:4px">${esc(co.name)}</h3>
    ${co.phone?`<div style="text-align:center;font-size:12px">${esc(co.phone)}</div>`:''}
    ${co.address?`<div style="text-align:center;font-size:12px">${esc(co.address)}</div>`:''}
    ${co.taxEnabled&&co.taxNumber?`<div style="text-align:center;font-size:12px">الرقم الضريبي: ${esc(co.taxNumber)}</div>`:''}
    <hr>
    <div class="rt"><span>فاتورة #${sale.no}</span><span>${fdate(sale.time)}</span></div>
    <div class="rt"><span>الكاشير</span><span>${esc(sale.userName)}</span></div>
    <div class="rt"><span>طريقة الدفع</span><span>${payLabel(paysOf(sale))}</span></div>
    ${(()=>{const p=paysOf(sale);const act=PM.filter(m=>(p[m[0]]||0)>0);return act.length>1?act.map(m=>`<div class="rt"><span>  ${m[1]}</span><span>${(p[m[0]]).toLocaleString('ar-EG')}</span></div>`).join(''):'';})()}
    <hr>
    ${sale.items.map(i=>`<div class="rt"><span>${esc(i.name)} ×${i.qty}${sale.taxRate>0&&i.taxIncluded?' (شامل الضريبة)':''}</span><span>${(i.price*i.qty).toLocaleString('ar-EG')}</span></div>`).join('')}
    <hr>
    <div class="rt"><span>الإجمالي قبل الضريبة</span><span>${sale.sub.toLocaleString('ar-EG')}</span></div>
    ${sale.tax>0?`<div class="rt"><span>ضريبة ${sale.taxRate}%</span><span>${sale.tax.toLocaleString('ar-EG')}</span></div>`:''}
    <div class="rt" style="font-weight:800;font-size:16px"><span>المطلوب</span><span>${sale.grand.toLocaleString('ar-EG')} ${esc(co.currency)}</span></div>
    <hr>
    <div style="text-align:center;font-size:12px">شكراً لزيارتكم</div>
  </div>`;
}
function showReceipt(id){
  const sale=db.sales.find(s=>s.id===id);if(!sale)return;
  modal(`<h3>إيصال البيع</h3>${receiptHTML(sale)}<div class="row" style="margin-top:16px"><button class="btn-ghost btn" data-action-click="closeModal">إغلاق</button><button class="btn" data-action-click="printReceipt">🖨️ طباعة</button></div>`);
}
function printReceipt(){
  const w=window.open('','','width=380,height=600');
  w.document.write('<html dir="rtl"><head><meta charset="utf-8"><title>إيصال</title><style>body{font-family:Tahoma,Arial;padding:10px;color:#000}.rt{display:flex;justify-content:space-between;padding:2px 0}hr{border:none;border-top:1px dashed #999;margin:8px 0}h3{text-align:center}</style></head><body>'+document.getElementById('rcpt').innerHTML+'</body></html>');
  w.document.close();w.focus();setTimeout(()=>{w.print();w.close();},300);
}

/* ===== Dashboard ===== */
function todaySales(){const t=new Date().toDateString();return db.sales.filter(s=>new Date(s.time).toDateString()===t);}
function vDash(){
  const ts=todaySales();
  const rev=ts.reduce((s,x)=>s+x.grand,0);
  const qty=ts.reduce((s,x)=>s+x.items.reduce((a,i)=>a+i.qty,0),0);
  const sh=openShift();
  return `<div class="stats">
    <div class="stat glass"><span class="si">💰</span><div class="sv">${money(rev)}</div><div class="sl">مبيعات اليوم</div></div>
    <div class="stat glass"><span class="si">🧾</span><div class="sv">${ts.length}</div><div class="sl">عدد الفواتير</div></div>
    <div class="stat glass"><span class="si">📦</span><div class="sv">${qty}</div><div class="sl">أصناف مباعة</div></div>
    <div class="stat glass"><span class="si">🏷️</span><div class="sv">${db.products.length}</div><div class="sl">إجمالي الأصناف</div></div>
  </div>
  <div class="card glass"><h3>🔔 حالة الشيفت</h3>${sh?`<p style="color:var(--ok)">✔ يوجد شيفت مفتوح بواسطة <b>${esc(sh.userName)}</b> منذ ${fdate(sh.openTime)}</p>`:'<p style="color:var(--muted)">لا يوجد شيفت مفتوح حالياً</p>'}</div>
  <div class="card glass"><h3>🕚 آخر الفواتير</h3>${salesTable(db.sales.slice(-8).reverse())}</div>`;
}
/* ===== Sales report ===== */
function salesTable(list){
  if(!list.length)return '<div class="empty">لا توجد فواتير</div>';
  return `<div style="overflow:auto" class="scroll"><table><thead><tr><th>#</th><th>التاريخ</th><th>الكاشير</th><th>الأصناف</th><th>الإجمالي</th><th></th></tr></thead><tbody>`+list.map(s=>`<tr><td>${s.no}</td><td>${fdate(s.time)}</td><td>${esc(s.userName)}</td><td>${s.items.reduce((a,i)=>a+i.qty,0)}</td><td style="font-weight:700">${money(s.grand)}</td><td><button class="btn-sm btn-ghost btn" data-action-click="showReceipt" data-arg0="${s.id}">عرض</button>${(session.role==='owner'||session.role==='manager')?` <button class="btn-sm btn-warn btn" data-action-click="returnForm" data-arg0="${s.id}">مرتجع</button>`:''}</td></tr>`).join('')+`</tbody></table></div>`;
}
function vSales(){
  const today=new Date().toISOString().slice(0,10);
  return `<div class="card glass">
    <h3>📅 تصفية حسب التاريخ</h3>
    <div class="row">
      <div class="field"><label>من</label><input type="date" id="sFrom" value="${today}" data-action-change="drawSales"></div>
      <div class="field"><label>إلى</label><input type="date" id="sTo" value="${today}" data-action-change="drawSales"></div>
      <div class="field"><label>الكاشير</label><select id="sUser" data-action-change="drawSales"><option value="">الكل</option>${db.users.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></div>
    </div>
  </div>
  <div id="salesBox"></div>`;
}
function filterSales(){
  const f=document.getElementById('sFrom').value,t=document.getElementById('sTo').value,u=document.getElementById('sUser').value;
  return db.sales.filter(s=>{const d=s.time.slice(0,10);if(f&&d<f)return false;if(t&&d>t)return false;if(u&&s.userId!=u)return false;return true;});
}
function drawSales(){
  const list=filterSales().slice().reverse();
  const rev=list.reduce((a,s)=>a+s.grand,0),tax=list.reduce((a,s)=>a+s.tax,0),sub=list.reduce((a,s)=>a+s.sub,0);
  document.getElementById('salesBox').innerHTML=`<div class="stats">
    <div class="stat glass"><div class="sv">${money(rev)}</div><div class="sl">إجمالي المبيعات</div></div>
    <div class="stat glass"><div class="sv">${money(sub)}</div><div class="sl">قبل الضريبة</div></div>
    <div class="stat glass"><div class="sv">${money(tax)}</div><div class="sl">إجمالي الضريبة</div></div>
    <div class="stat glass"><div class="sv">${list.length}</div><div class="sl">عدد الفواتير</div></div>
  </div><div class="card glass"><h3>🧾 الفواتير</h3>${salesTable(list)}</div>`;
}

/* ===== Qty report ===== */
function shiftQtyRows(id){
  const sales=db.sales.filter(s=>s.shiftId===id);
  const rets=db.returns.filter(r=>r.shiftId===id);
  const map={};
  sales.forEach(s=>s.items.forEach(i=>{const k=i.productId;if(!map[k])map[k]={pid:k,name:i.name,sold:0,ret:0,net:0,total:0};map[k].sold+=i.qty;map[k].total+=i.qty*i.price;}));
  rets.forEach(r=>r.items.forEach(i=>{const k=i.productId;if(!map[k])map[k]={pid:k,name:i.name,sold:0,ret:0,net:0,total:0};map[k].ret+=i.qty;map[k].total-=i.qty*i.price;}));
  Object.values(map).forEach(m=>{m.net=m.sold-m.ret;});
  return Object.values(map).sort((a,b)=>b.net-a.net);
}
function shiftQtyReceipt(sh){
  const rows=shiftQtyRows(sh.id);
  return `<div class="receipt" id="rcpt">
    <h3 style="text-align:center">${esc(db.company.name)}</h3>
    <div style="text-align:center;font-size:12px">تقرير الكميات المباعة</div>
    <div style="text-align:center;font-size:13px;font-weight:700">السريال: شيفت #${sh.id}</div>
    <div style="text-align:center;font-size:11px">(مطابق لتقرير الإغلاق #${sh.id})</div><hr>
    <div class="rt"><span>الموظف</span><span>${esc(sh.userName)}</span></div>
    <div class="rt"><span>البداية</span><span>${fdate(sh.openTime)}</span></div>
    ${sh.closeTime?`<div class="rt"><span>النهاية</span><span>${fdate(sh.closeTime)}</span></div>`:''}<hr>
    <div class="rt" style="font-weight:700"><span>الصنف</span><span>الكمية</span></div>
    ${rows.length?rows.map(r=>`<div class="rt"><span>${esc(r.name)}${r.ret>0?` (مرتجع ${r.ret})`:''}</span><span>${r.net}</span></div>`).join(''):'<div style="text-align:center">لا يوجد مبيعات</div>'}
    <hr>
    <div class="rt" style="font-weight:800"><span>إجمالي الأصناف</span><span>${rows.reduce((a,r)=>a+r.net,0)}</span></div>
  </div>`;
}
function printShiftQty(id){
  const sh=db.shifts.find(s=>s.id===id);if(!sh)return;
  modal(`<h3>تقرير كميات الشيفت</h3>${shiftQtyReceipt(sh)}<div class="row" style="margin-top:16px"><button class="btn-ghost btn" data-action-click="closeModal">إغلاق</button><button class="btn" data-action-click="printReceipt">🖨️ طباعة</button></div>`);
}
function vQty(){
  if(!db.shifts.length)return '<div class="card glass"><div class="empty">لا توجد شيفتات بعد</div></div>';
  const users=[...new Map(db.shifts.map(s=>[s.userId,s.userName])).entries()];
  const cats=[...new Set(db.products.map(p=>p.category||'عام'))];
  return `<div class="card glass"><h3>🧾 تصفية الشيفتات</h3>
    <div class="row">
      <div class="field"><label>الموظف</label><select id="qUser" data-action-change="fillShifts"><option value="">الكل</option>${users.map(u=>`<option value="${u[0]}">${esc(u[1])}</option>`).join('')}</select></div>
      <div class="field"><label>الحالة</label><select id="qStatus" data-action-change="fillShifts"><option value="">الكل</option><option value="open">مفتوح</option><option value="closed">مغلق</option></select></div>
      <div class="field"><label>من تاريخ</label><input type="date" id="qFrom" data-action-change="fillShifts"></div>
      <div class="field"><label>إلى تاريخ</label><input type="date" id="qTo" data-action-change="fillShifts"></div>
    </div>
    <div class="field"><label>الشيفت</label><select id="qShift" data-action-change="drawQty"></select></div>
  </div>
  <div class="card glass" id="qFilterItems" style="display:none"><h3>🔍 تصفية الأصناف</h3>
    <div class="row">
      <div class="field"><label>بحث عن صنف</label><input id="qItem" placeholder="🔍 اسم الصنف" data-action-input="drawQty"></div>
      <div class="field"><label>القسم</label><select id="qCat" data-action-change="drawQty"><option value="">كل الأقسام</option>${cats.map(c=>`<option>${esc(c)}</option>`).join('')}</select></div>
      <div class="field"><label>ترتيب حسب</label><select id="qSort" data-action-change="drawQty"><option value="net">الأكثر مبيعاً</option><option value="total">القيمة</option><option value="name">الاسم</option><option value="ret">المرتجع</option></select></div>
      <div class="field"><label style="visibility:hidden">.</label><label style="display:flex;gap:6px;align-items:center;cursor:pointer;background:var(--glass2);border:1px solid var(--border);border-radius:12px;padding:11px"><input type="checkbox" id="qRetOnly" style="width:auto" data-action-change="drawQty"> بها مرتجع فقط</label></div>
    </div>
  </div>
  <div id="qtyBox"></div>`;
}
function fillShifts(){
  const u=document.getElementById('qUser').value;
  const st=document.getElementById('qStatus').value;
  const f=document.getElementById('qFrom').value;
  const t=document.getElementById('qTo').value;
  const list=db.shifts.slice().reverse().filter(s=>{
    if(u&&s.userId!=u)return false;
    if(st&&s.status!==st)return false;
    const d=(s.openTime||'').slice(0,10);
    if(f&&d<f)return false;
    if(t&&d>t)return false;
    return true;
  });
  const sel=document.getElementById('qShift');
  if(!list.length){sel.innerHTML='<option value="">لا يوجد</option>';document.getElementById('qFilterItems').style.display='none';document.getElementById('qtyBox').innerHTML='<div class="card glass"><div class="empty">لا توجد شيفتات مطابقة للفلاتر</div></div>';return;}
  sel.innerHTML=list.map(s=>`<option value="${s.id}">شيفت #${s.id} · ${esc(s.userName)} · ${s.status==='open'?'(مفتوح الآن)':fdate(s.closeTime)}</option>`).join('');
  drawQty();
}
function drawQty(){
  const sel=document.getElementById('qShift');if(!sel||!sel.value)return;
  const id=parseInt(sel.value);
  const sh=db.shifts.find(s=>s.id===id);if(!sh)return;
  document.getElementById('qFilterItems').style.display='block';
  const q=(document.getElementById('qItem')?.value||'').trim();
  const cat=document.getElementById('qCat')?.value||'';
  const sort=document.getElementById('qSort')?.value||'net';
  const retOnly=document.getElementById('qRetOnly')?.checked;
  const catOf={};db.products.forEach(p=>{catOf[p.id]=p.category||'عام';});
  let rows=shiftQtyRows(id);
  rows=rows.filter(r=>(!q||r.name.includes(q))&&(!cat||(catOf[r.pid]||'عام')===cat)&&(!retOnly||r.ret>0));
  rows.sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'ar'):sort==='total'?b.total-a.total:sort==='ret'?b.ret-a.ret:b.net-a.net);
  const totSold=rows.reduce((a,r)=>a+r.sold,0),totRet=rows.reduce((a,r)=>a+r.ret,0),totVal=rows.reduce((a,r)=>a+r.total,0);
  window._qExp={sh,rows,totSold,totRet,totVal};
  document.getElementById('qtyBox').innerHTML=`<div class="card glass">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
      <h3 style="margin:0">📦 كميات شيفت #${sh.id} ${sh.status==='open'?'(جارٍ)':''}</h3>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-sm btn-ok" data-action-click="exportQtyExcel" ${rows.length?'':'disabled'}>📊 تصدير Excel</button>
        <button class="btn btn-sm" data-action-click="printShiftQty" data-arg0="${id}">🖨️ طباعة التقرير</button>
      </div>
    </div>
    <p style="color:var(--muted);font-size:13px;margin-bottom:12px">السريال (مطابق لتقرير الإغلاق): <b style="color:var(--accent)">#${sh.id}</b> · الموظف: ${esc(sh.userName)}</p>
    ${rows.length?`<div style="overflow:auto" class="scroll"><table><thead><tr><th>الصنف</th><th>المباع</th><th>المرتجع</th><th>الصافي</th><th>إجمالي القيمة</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.name)}</td><td>${r.sold}</td><td style="color:var(--warn)">${r.ret||0}</td><td style="font-weight:700">${r.net}</td><td>${money(r.total)}</td></tr>`).join('')}<tr style="border-top:2px solid var(--border)"><td style="font-weight:800">الإجمالي</td><td style="font-weight:800">${totSold}</td><td style="font-weight:800;color:var(--warn)">${totRet}</td><td style="font-weight:800">${totSold-totRet}</td><td style="font-weight:800">${money(totVal)}</td></tr></tbody></table></div>`:'<div class="empty">لا توجد أصناف مطابقة للفلاتر</div>'}
  </div>`;
}
function exportQtyExcel(){
  const e=window._qExp;if(!e||!e.rows.length){alert('لا توجد بيانات للتصدير');return;}
  const cn=(db.settings&&db.settings.company)||'محلي';
  const q=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"';
  const lines=[];
  lines.push([q(cn),'','','','']);
  lines.push([q('تقرير كميات شيفت #'+e.sh.id),'','','','']);
  lines.push([q('الموظف: '+e.sh.userName),q('الحالة: '+(e.sh.status==='open'?'مفتوح':'مغلق')),'','','']);
  lines.push([q('الصنف'),q('المباع'),q('المرتجع'),q('الصافي'),q('إجمالي القيمة')]);
  e.rows.forEach(r=>lines.push([q(r.name),r.sold,r.ret||0,r.net,r.total]));
  lines.push([q('الإجمالي'),e.totSold,e.totRet,e.totSold-e.totRet,e.totVal]);
  const csv='\uFEFF'+lines.map(a=>a.join(',')).join('\r\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;a.download='تقرير_كميات_شيفت_'+e.sh.id+'.csv';
  document.body.appendChild(a);a.click();document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
/* ===== Receipts ===== */
function vReceipts(){
  return `<div class="card glass" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
    <input id="rSearch" placeholder="🔍 بحث برقم الفاتورة" style="flex:1;min-width:150px" data-action-input="drawReceipts">
  </div><div id="rBox"></div>`;
}
function drawReceipts(){
  const q=(document.getElementById('rSearch')?.value||'').trim();
  let list=db.sales.slice().reverse();
  if(session.role==='cashier')list=list.filter(s=>s.userId===session.userId);
  if(q)list=list.filter(s=>(''+s.no).includes(q));
  document.getElementById('rBox').innerHTML=`<div class="card glass"><h3>🧾 الإيصالات</h3>${salesTable(list)}</div>`;
}

/* ===== Shift ===== */
function vShift(){
  const sh=myOpenShift();
  let body;
  if(sh){
    const sales=db.sales.filter(s=>s.shiftId===sh.id);
    const rets=db.returns.filter(r=>r.shiftId===sh.id);
    const rev=sales.reduce((a,s)=>a+s.grand,0);
    const retTot=rets.reduce((a,r)=>a+r.grand,0);
    const net=rev-retTot;
    body=`<div class="stats">
      <div class="stat glass"><div class="sv" style="color:#9fd3ff">${money(sh.openCash||0)}</div><div class="sl">💰 عهدة الدرج</div></div>
      <div class="stat glass"><div class="sv">${money(rev)}</div><div class="sl">إجمالي المبيعات</div></div>
      <div class="stat glass"><div class="sv" style="color:var(--warn)">${money(retTot)}</div><div class="sl">المرتجعات</div></div>
      <div class="stat glass"><div class="sv" style="color:var(--ok)">${money(net)}</div><div class="sl">صافي المبيعات</div></div>
      ${PM.map(m=>`<div class="stat glass"><div class="sv">${money(shiftNet(sales,rets,m[0]))}</div><div class="sl">${m[1]}</div></div>`).join('')}
      <div class="stat glass"><div class="sv" style="color:#9fd3ff">${money((sh.openCash||0)+shiftNet(sales,rets,'cash'))}</div><div class="sl">🗄️ النقد المتوقع بالدرج</div></div>
      <div class="stat glass"><div class="sv">${sales.length}</div><div class="sl">عدد الفواتير</div></div>
    </div>
    <div class="card glass" style="text-align:center"><p style="margin-bottom:14px;color:var(--muted)">عند الإغلاق هتسجل النقد الفعلي الموجود بالدرج (شامل العهدة)</p><button class="btn btn-danger" data-action-click="closeShift" data-arg0="${sh.id}">🔒 إغلاق الشيفت</button></div>`;
  } else {
    body=`<div class="card glass" style="text-align:center"><p style="margin-bottom:14px;color:var(--muted)">لا يوجد شيفت مفتوح باسمك. ابدأ شيفت جديد وسجل عهدة الدرج.</p><button class="btn" data-action-click="startShiftView">▶️ بدء شيفت جديد</button></div>`;
  }
  const closed=db.shifts.filter(s=>s.status==='closed').slice(-10).reverse();
  const hist=`<div class="card glass"><h3>📜 سجل الشيفتات</h3>${closed.length?`<div style="overflow:auto" class="scroll"><table><thead><tr><th>#</th><th>الموظف</th><th>النهاية</th><th>العهدة</th><th>الصافي</th><th>فرق الدرج</th></tr></thead><tbody>${closed.map(s=>{const sv=db.sales.filter(x=>x.shiftId===s.id).reduce((a,x)=>a+x.grand,0);const rt=db.returns.filter(x=>x.shiftId===s.id).reduce((a,x)=>a+x.grand,0);const d=s.cashDiff||0;const dc=Math.abs(d)<0.01?'var(--ok)':(d<0?'var(--danger)':'var(--warn)');return `<tr><td>${s.id}</td><td>${esc(s.userName)}</td><td>${fdate(s.closeTime)}</td><td>${money(s.openCash||0)}</td><td style="font-weight:700;color:var(--ok)">${money(sv-rt)}</td><td style="color:${dc};font-weight:700">${s.cashDiff!=null?((d>0?'+':'')+d.toLocaleString('ar-EG')):'—'}</td></tr>`;}).join('')}</tbody></table></div>`:'<div class="empty">لا يوجد</div>'}</div>`;
  return body+hist;
}
function closeShift(id){
  const sh=db.shifts.find(s=>s.id===id);if(!sh)return;
  const sales=db.sales.filter(s=>s.shiftId===id);
  const rets=db.returns.filter(r=>r.shiftId===id);
  const netCash=shiftNet(sales,rets,'cash');
  const expected=Math.round(((sh.openCash||0)+netCash)*100)/100;
  modal(`<h3>إغلاق الشيفت</h3>
    <div class="tl"><span>💰 عهدة الدرج</span><span>${money(sh.openCash||0)}</span></div>
    <div class="tl"><span>💵 صافي مبيعات النقد</span><span>${money(netCash)}</span></div>
    <div class="tl grand" style="font-size:17px"><span>النقد المتوقع بالدرج</span><span>${money(expected)}</span></div>
    <div class="field" style="margin-top:14px"><label>🗄️ النقد الفعلي الموجود بالدرج (شامل العهدة)</label><input id="countCash" type="number" step="0.01" value="${expected}" data-action-input="cashDiffPreview" data-arg0="${expected}"></div>
    <div class="tl" id="diffPrev" style="font-weight:700;font-size:15px"><span>الفرق</span><span>0</span></div>
    <div class="row" style="margin-top:12px"><button class="btn-ghost btn" data-action-click="closeModal">إلغاء</button><button class="btn btn-danger" data-action-click="finalizeShift" data-arg0="${id}">🔒 تأكيد الإغلاق</button></div>`);
  setTimeout(()=>{const el=document.getElementById('countCash');if(el){el.focus();el.select();}cashDiffPreview(expected);},50);
}
function cashDiffPreview(exp){
  const el=document.getElementById('diffPrev');if(!el)return;
  const v=parseFloat(document.getElementById('countCash').value)||0;
  const d=Math.round((v-exp)*100)/100;
  el.querySelector('span:last-child').textContent=(d>0?'+':'')+d.toLocaleString('ar-EG')+' '+db.company.currency+(Math.abs(d)<0.01?' ✓ مظبوط':(d<0?' (عجز)':' (زيادة)'));
  el.style.color=Math.abs(d)<0.01?'var(--ok)':(d<0?'var(--danger)':'var(--warn)');
}
function finalizeShift(id){
  const sh=db.shifts.find(s=>s.id===id);if(!sh)return;
  const counted=Math.round((parseFloat(document.getElementById('countCash').value)||0)*100)/100;
  const sales=db.sales.filter(s=>s.shiftId===id);
  const rets=db.returns.filter(r=>r.shiftId===id);
  const rev=sales.reduce((a,s)=>a+s.grand,0);
  const retTot=rets.reduce((a,r)=>a+r.grand,0);
  const net=rev-retTot;
  const tax=sales.reduce((a,s)=>a+s.tax,0)-rets.reduce((a,r)=>a+r.tax,0);
  const qty=sales.reduce((a,s)=>a+s.items.reduce((b,i)=>b+i.qty,0),0);
  const netCash=shiftNet(sales,rets,'cash');
  const expected=Math.round(((sh.openCash||0)+netCash)*100)/100;
  const diff=Math.round((counted-expected)*100)/100;
  sh.status='closed';sh.closeTime=now();sh.totalSales=rev;sh.totalReturns=retTot;sh.netSales=net;sh.countedCash=counted;sh.expectedCash=expected;sh.cashDiff=diff;save();
  const diffTxt=(diff>0?'+':'')+diff.toLocaleString('ar-EG')+(Math.abs(diff)<0.01?' مظبوط':(diff<0?' (عجز)':' (زيادة)'));
  modal(`<h3>ملخص إغلاق الشيفت</h3>
    <div class="receipt" id="rcpt">
      <h3 style="text-align:center">${esc(db.company.name)}</h3>
      <div style="text-align:center;font-size:12px">تقرير إغلاق شيفت #${sh.id}</div><hr>
      <div class="rt"><span>الموظف</span><span>${esc(sh.userName)}</span></div>
      <div class="rt"><span>البداية</span><span>${fdate(sh.openTime)}</span></div>
      <div class="rt"><span>النهاية</span><span>${fdate(sh.closeTime)}</span></div><hr>
      <div class="rt"><span>عدد الفواتير</span><span>${sales.length}</span></div>
      <div class="rt"><span>الأصناف المباعة</span><span>${qty}</span></div>
      <div class="rt"><span>عدد المرتجعات</span><span>${rets.length}</span></div><hr>
      <div class="rt"><span>إجمالي المبيعات</span><span>${rev.toLocaleString('ar-EG')}</span></div>
      <div class="rt"><span>(−) المرتجعات</span><span>${retTot.toLocaleString('ar-EG')}</span></div>
      <div class="rt" style="font-weight:800;font-size:16px"><span>= صافي المبيعات</span><span>${net.toLocaleString('ar-EG')} ${esc(db.company.currency)}</span></div><hr>
      ${PM.map(m=>`<div class="rt"><span>${m[1]}</span><span>${shiftNet(sales,rets,m[0]).toLocaleString('ar-EG')}</span></div>`).join('')}
      <div class="rt"><span>الضريبة (صافي)</span><span>${tax.toLocaleString('ar-EG')}</span></div><hr>
      <div style="text-align:center;font-weight:700">مطابقة الدرج</div>
      <div class="rt"><span>عهدة الدرج</span><span>${(sh.openCash||0).toLocaleString('ar-EG')}</span></div>
      <div class="rt"><span>صافي مبيعات النقد</span><span>${netCash.toLocaleString('ar-EG')}</span></div>
      <div class="rt"><span>النقد المتوقع</span><span>${expected.toLocaleString('ar-EG')}</span></div>
      <div class="rt"><span>النقد الفعلي</span><span>${counted.toLocaleString('ar-EG')}</span></div>
      <div class="rt" style="font-weight:800;font-size:15px"><span>الفرق</span><span>${diffTxt}</span></div>
    </div>
    <div class="row" style="margin-top:16px;flex-wrap:wrap"><button class="btn-ghost btn" data-action-click="closeAndShift">تمام</button><button class="btn-ghost btn" data-action-click="printShiftQty" data-arg0="${sh.id}">📦 تقرير الكميات</button><button class="btn" data-action-click="printReceipt">🖨️ طباعة الإغلاق</button></div>`);
  toast('تم إغلاق الشيفت','ok');
}
/* ===== Products (owner controls prices) ===== */
function vProducts(){
  return `<div class="card glass" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
    <input id="pSearch" placeholder="🔍 بحث" style="flex:1;min-width:150px" data-action-input="drawProdTable">
    <button class="btn" data-action-click="prodForm">➕ إضافة صنف</button>
  </div><div class="card glass"><div id="prodTable"></div></div>`;
}
function drawProdTable(){
  const q=(document.getElementById('pSearch')?.value||'').trim();
  let list=db.products.filter(p=>!q||p.name.includes(q)||(p.category||'').includes(q));
  const el=document.getElementById('prodTable');
  if(!list.length){el.innerHTML='<div class="empty">لا توجد أصناف</div>';return;}
  el.innerHTML=`<table><thead><tr><th>الصنف</th><th>القسم</th><th>التكلفة</th><th>سعر البيع</th><th></th></tr></thead><tbody>${list.map(p=>`<tr><td>${esc(p.name)}</td><td>${esc(p.category||'عام')}</td><td>${money(p.cost||0)}</td><td style="font-weight:700;color:var(--accent)">${money(p.price)}${db.company.taxEnabled?`<div style="font-size:12px;color:var(--muted)">${p.taxIncluded?'شامل الضريبة':'غير شامل الضريبة'}</div>`:''}</td><td style="display:flex;gap:6px"><button class="btn-sm btn-ghost btn" data-action-click="prodForm" data-arg0="${p.id}">✒️</button><button class="btn-sm btn-danger btn" data-action-click="delProd" data-arg0="${p.id}">🗑️</button></td></tr>`).join('')}</tbody></table>`;
}
function prodForm(id){
  const p=id?db.products.find(x=>x.id===id):{name:'',category:'',price:'',cost:''};
  modal(`<h3>${id?'تعديل صنف':'إضافة صنف'}</h3>
    <div class="field"><label>اسم الصنف</label><input id="fpn" value="${esc(p.name)}"></div>
    <div class="field"><label>القسم</label><input id="fpc" value="${esc(p.category||'')}" placeholder="مثال: مشروبات"></div>
    <div class="row">
      <div class="field"><label>سعر البيع</label><input id="fpp" type="number" min="0" step="0.01" value="${p.price}"></div>
      <div class="field"><label>التكلفة (اختياري)</label><input id="fpcost" type="number" value="${p.cost||''}"></div>
    </div>
    ${db.company.taxEnabled?`<div class="field"><label>هل سعر البيع شامل الضريبة (${esc(db.company.taxRate)}%)؟</label><select id="fpTaxIncluded"><option value="false" ${p.taxIncluded?'':'selected'}>غير شامل الضريبة — تضاف عند البيع</option><option value="true" ${p.taxIncluded?'selected':''}>شامل الضريبة — لا تضاف مرة أخرى</option></select><p style="font-size:12px;color:var(--muted);margin-top:8px">الاختيار خاص بهذا الصنف، والضريبة تُحسب تلقائياً في الفاتورة.</p></div>`:''}
    <div class="row" style="margin-top:8px"><button class="btn-ghost btn" data-action-click="closeModal">إلغاء</button><button class="btn btn-ok" data-action-click="saveProd" data-arg0="${id||0}">حفظ</button></div>`);
}
function saveProd(id){
  const name=document.getElementById('fpn').value.trim();
  const price=parseFloat(document.getElementById('fpp').value);
  if(!name){toast('أدخل اسم الصنف','err');return;}
  if(isNaN(price)||price<0){toast('أدخل سعر صحيح','err');return;}
  const cat=document.getElementById('fpc').value.trim()||'عام';
  const cost=parseFloat(document.getElementById('fpcost').value)||0;
  const taxField=document.getElementById('fpTaxIncluded');
  const taxIncluded=taxField?taxField.value==='true':(id?db.products.find(x=>x.id===id)?.taxIncluded===true:false);
  if(id){const p=db.products.find(x=>x.id===id);Object.assign(p,{name,category:cat,price,cost,taxIncluded});}
  else db.products.push({id:nid('prod'),name,category:cat,price,cost,taxIncluded});
  save();closeModal();drawProdTable();toast('تم الحفظ','ok');
}
function delProd(id){confirmBox('حذف الصنف؟',()=>{db.products=db.products.filter(x=>x.id!==id);save();drawProdTable();toast('تم الحذف','ok');});}

/* ===== Users ===== */
function vUsers(){
  return `<div class="card glass" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
    <div style="color:var(--muted);font-size:14px">المستخدم الرئيسي فقط يتحكم في الأسعار والمستخدمين</div>
    <button class="btn" data-action-click="userForm">➕ إضافة مستخدم</button>
  </div><div class="card glass"><table><thead><tr><th>الاسم</th><th>اسم الدخول</th><th>الصلاحية</th><th></th></tr></thead><tbody>${db.users.map(u=>`<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td><span class="badge b-${u.role}">${ROLES[u.role]}</span></td><td style="display:flex;gap:6px"><button class="btn-sm btn-ghost btn" data-action-click="userForm" data-arg0="${u.id}">✒️</button>${u.id===1?'':`<button class="btn-sm btn-danger btn" data-action-click="delUser" data-arg0="${u.id}">🗑️</button>`}</td></tr>`).join('')}</tbody></table></div>`;
}
function userForm(id){
  const u=id?db.users.find(x=>x.id===id):{name:'',username:'',password:'',role:'cashier'};
  const lockRole=id===1;
  modal(`<h3>${id?'تعديل مستخدم':'إضافة مستخدم'}</h3>
    <div class="field"><label>الاسم</label><input id="fun" value="${esc(u.name)}"></div>
    <div class="field"><label>اسم الدخول</label><input id="fuu" value="${esc(u.username)}"></div>
    <div class="field"><label>كلمة المرور</label><input id="fup" type="password" autocomplete="new-password" placeholder="${id?'اتركه فارغًا للإبقاء على كلمة المرور':'8 حروف على الأقل'}" value=""></div>
    <div class="field"><label>الصلاحية</label><select id="fur" ${lockRole?'disabled':''}>
      <option value="owner" ${u.role==='owner'?'selected':''}>المستخدم الرئيسي (تحكم كامل + الأسعار)</option>
      <option value="manager" ${u.role==='manager'?'selected':''}>مدير (تقارير + شيفت + إيصالات)</option>
      <option value="cashier" ${u.role==='cashier'?'selected':''}>كاشير (بيع فقط)</option>
    </select></div>
    <div class="row" style="margin-top:8px"><button class="btn-ghost btn" data-action-click="closeModal">إلغاء</button><button class="btn btn-ok" data-action-click="saveUser" data-arg0="${id||0}">حفظ</button></div>`);
}
function saveUser(id){
  const name=document.getElementById('fun').value.trim();
  const un=document.getElementById('fuu').value.trim();
  const pw=document.getElementById('fup').value;
  const role=document.getElementById('fur').value;
  if(!name||!un||(!id&&!pw)){toast('اكمل كل الحقول','err');return;}if(pw&&pw.length<8){toast('كلمة المرور لازم تكون 8 حروف على الأقل','err');return;}
  if(db.users.some(x=>x.username===un&&x.id!==id)){toast('اسم الدخول مستخدم بالفعل','err');return;}
  if(id){const u=db.users.find(x=>x.id===id);Object.assign(u,{name,username:un,password:pw});if(id!==1)u.role=role;}
  else db.users.push({id:nid('user'),name,username:un,password:pw,role});
  save();closeModal();go('users');toast('تم الحفظ','ok');
}
function delUser(id){if(id===1){toast('لا يمكن حذف المستخدم الرئيسي','err');return;}confirmBox('حذف المستخدم؟',()=>{db.users=db.users.filter(x=>x.id!==id);save();go('users');toast('تم الحذف','ok');});}
/* ===== Settings ===== */
function vSettings(){
  const c=db.company;
  return `<div class="card glass">
    <h3>🏢 بيانات الشركة</h3>
    <div class="field"><label>اسم الشركة / المحل</label><input id="cNm" value="${esc(c.name)}"></div>
    <div class="row">
      <div class="field"><label>رقم التليفون</label><input id="cPh" value="${esc(c.phone)}"></div>
      <div class="field"><label>العملة</label><input id="cCur" value="${esc(c.currency)}"></div>
    </div>
    <div class="field"><label>العنوان</label><input id="cAd" value="${esc(c.address)}"></div>
  </div>
  <div class="card glass">
    <h3>🧾 الضرائب</h3>
    <label style="display:flex;align-items:center;gap:10px;cursor:pointer;margin-bottom:14px">
      <input type="checkbox" id="cTax" ${c.taxEnabled?'checked':''} style="width:auto" data-action-change="toggleTax">
      <span>الشركة خاضعة للضريبة</span>
    </label>
    <div class="row" id="taxFields" style="display:${c.taxEnabled?'flex':'none'}">
      <div class="field"><label>نسبة الضريبة (%)</label><input id="cTaxR" type="number" value="${c.taxRate}"></div>
      <div class="field"><label>الرقم الضريبي</label><input id="cTaxN" value="${esc(c.taxNumber)}"></div>
    </div>
  </div>
  <button class="btn btn-ok" data-action-click="saveSettings">💾 حفظ الإعدادات</button>${cloudSettingsHTML()}`;
}
function saveSettings(){
  const c=db.company;
  c.name=document.getElementById('cNm').value.trim()||'شركتي';
  c.phone=document.getElementById('cPh').value.trim();
  c.currency=document.getElementById('cCur').value.trim()||'ج.م';
  c.address=document.getElementById('cAd').value.trim();
  c.taxEnabled=document.getElementById('cTax').checked;
  c.taxRate=parseFloat(document.getElementById('cTaxR').value)||0;
  c.taxNumber=document.getElementById('cTaxN').value.trim();
  save();applyUser();toast('تم حفظ الإعدادات','ok');
}

/* ===== Returns (المرتجعات) ===== */
function returnedQty(saleId,pid){let n=0;db.returns.forEach(r=>{if(r.saleId===saleId)r.items.forEach(i=>{if(i.productId===pid)n+=i.qty;});});return n;}
function returnForm(saleId){
  const s=db.sales.find(x=>x.id===saleId);if(!s)return;
  const rows=s.items.map(i=>{const left=i.qty-returnedQty(saleId,i.productId);return{...i,left};}).filter(i=>i.left>0);
  if(!rows.length){toast('تم ارجاع كل الأصناف بالفعل','err');return;}
  modal(`<h3>مرتجع فاتورة #${s.no}</h3>
    <p style="color:var(--muted);font-size:13px;margin-bottom:12px">حدد الكمية المراد ارجاعها من كل صنف</p>
    ${rows.map(i=>`<div class="ci"><div class="cin">${esc(i.name)}<div class="cip">${money(i.price)} · المتاح للارجاع: ${i.left}</div></div><input type="number" min="0" max="${i.left}" value="0" data-pid="${i.productId}" data-price="${i.price}" data-name="${esc(i.name)}" style="width:80px" class="retq"></div>`).join('')}
    <div class="row" style="margin-top:16px"><button class="btn-ghost btn" data-action-click="closeModal">إلغاء</button><button class="btn btn-warn" data-action-click="saveReturn" data-arg0="${saleId}">تأكيد المرتجع</button></div>`);
}
function saveReturn(saleId){
  const s=db.sales.find(x=>x.id===saleId);if(!s)return;
  const items=[];
  document.querySelectorAll('.retq').forEach(inp=>{
    const q=parseInt(inp.value)||0;const max=parseInt(inp.max);
    if(q>0)items.push({productId:parseInt(inp.dataset.pid),name:inp.dataset.name,price:parseFloat(inp.dataset.price),qty:Math.min(q,max)});
  });
  if(!items.length){toast('لم تحدد أي كمية','err');return;}
  items.forEach(i=>{
    const original=s.items.find(x=>x.productId===i.productId);
    if(original){i.price=original.price;i.name=original.name;i.taxIncluded=original.taxIncluded===true;}
  });
  const {sub,tax,grand}=taxTotals(items,s.taxRate||0);
  const tot=s.grand||1;const sp=paysOf(s);
  const rpays={};PM.forEach(m=>{rpays[m[0]]=Math.round(grand*((sp[m[0]]||0)/tot)*100)/100;});
  let diff=Math.round((grand-PM.reduce((a,m)=>a+rpays[m[0]],0))*100)/100;
  const lead=PM.map(m=>m[0]).find(k=>rpays[k]>0)||'cash';rpays[lead]=Math.round((rpays[lead]+diff)*100)/100;
  const label=PM.filter(m=>(rpays[m[0]]||0)>0).map(m=>m[0]);
  const sh=ensureShift();
  if(!sh){toast('لازم تفتح شيفت الأول عشان تسجل مرتجع','err');closeModal();openShiftForm();return;}
  const ret={id:nid('ret'),no:'R-'+db.seq.ret.toString(36).toUpperCase(),saleId:saleId,saleNo:s.no,items,sub,tax,grand,pays:rpays,pay:(label.length===1?label[0]:'mixed'),userId:session.userId,userName:session.name,shiftId:sh.id,time:now()};
  db.returns.push(ret);save();closeModal();
  toast('تم تسجيل المرتجع بقيمة '+money(ret.grand),'ok');
  render();
}

/* ===== Modal ===== */
function modal(html){document.getElementById('modalHost').innerHTML=`<div class="modal-bg" data-action-click="modalBackdrop"><div class="modal glass scroll">${html}</div></div>`;}
function closeModal(){document.getElementById('modalHost').innerHTML='';}
function confirmBox(msg,cb){window.__cb=cb;modal(`<h3>تأكيد</h3><p style="color:var(--muted);margin-bottom:18px">${esc(msg)}</p><div class="row"><button class="btn-ghost btn" data-action-click="closeModal">إلغاء</button><button class="btn btn-danger" data-action-click="confirmCallback">تأكيد</button></div>`);}

/* ===== Init ===== */
document.getElementById('lpass').addEventListener('keydown',e=>{if(e.key==='Enter')doLogin();});
document.getElementById('luser').addEventListener('keydown',e=>{if(e.key==='Enter')document.getElementById('lpass').focus();});

const uiActions={doLogin,logout,go,addToCart,chQty,checkout,clearCart,closeModal,closeShift,confirmOpenShift,confirmPay,delProd,delUser,exportQtyExcel,finalizeShift,openShiftForm,payQuick,printReceipt,printShiftQty,prodForm,returnForm,saveProd,saveReturn,saveSettings,saveUser,showReceipt,userForm,cashDiffPreview,drawProdTable,drawProds,drawQty,drawSales,fillShifts,drawReceipts,payCalc,cloudPanel,retryCloud,downloadBackup,discardPending,selectLegacy,downloadLegacy,importLocalLegacy,importLegacyFile,
 toggleTax:()=>{document.getElementById('taxFields').style.display=document.getElementById('cTax').checked?'flex':'none';},
 toggleSidebar:()=>document.getElementById('sidebar').classList.toggle('open'),
 confirmCallback:()=>{if(window.__cb)window.__cb();closeModal();},
 closeAndShift:()=>{closeModal();go('shift');},startShiftView:()=>openShiftForm(()=>go('shift'))};
for(const eventName of ['click','input','change'])document.addEventListener(eventName,e=>{
 const el=e.target.closest('[data-action-'+eventName+'],[data-action]');if(!el)return;
 const name=el.getAttribute('data-action-'+eventName)||(eventName==='click'?el.dataset.action:null);if(!name)return;
 if(name==='modalBackdrop'){if(e.target===el)closeModal();return;}
 const fn=uiActions[name];if(!fn)return;const args=[];for(let i=0;i<2;i++){const v=el.getAttribute('data-arg'+i);if(v===null)break;args.push(/^-?\d+(\.\d+)?$/.test(v)?Number(v):v);}fn(...args);
});
let loginBusy=false;
function loginButtonState(busy){const b=document.getElementById('loginBtn');if(b){b.disabled=busy;b.textContent=busy?'جارٍ تسجيل الدخول…':'دخول';b.style.opacity=busy?'0.7':'1';}}
loginButtonState(false);
setCloudStatus('البرنامج جاهز — أدخل بيانات حسابك السحابي');
window.addEventListener('error',()=>{if(!cloudReady)setCloudStatus('حصل خطأ في تشغيل البرنامج. تأكد إنك استبدلت ملف HTML وملف JS معًا، ثم حدّث الصفحة.');});
window.addEventListener('unhandledrejection',e=>{if(!cloudReady)setCloudStatus(explainCloudError(e.reason||new Error('تعذّر تشغيل البرنامج')));});
resumeCloud().catch(e=>setCloudStatus(explainCloudError(e)));

