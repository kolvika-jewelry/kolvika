// VM browser adapter: no network, real lead, external cookie or CRM call.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const root = path.join(__dirname, '..');
const analytics = fs.readFileSync(path.join(root, 'landings/custom-jewelry/dist/assets/lead-analytics.js'), 'utf8');
const propagation = fs.readFileSync(path.join(root, 'landings/custom-jewelry/dist/assets/utm-propagation.js'), 'utf8');
const flush = async () => { for (let n = 0; n < 20; n++) await Promise.resolve(); };

function page({url='https://custom.kolvika.jewelry/?utm_source=yandex&yclid=12345678901234567890',cookie='',ym='ready',fetchMode='ok',links=[],storageThrows=false,loadPropagation=true,clientId='12345678901234567890',goalThrows=false}={}) {
  let now=1800000000000, timerId=0, sequence=0, mode=fetchMode, cid=clientId, cookieValue=cookie;
  const pendingYM=[], timers=new Map(), sent=[], goals=[], elements=[], callbacks={}, formFields=[];
  const linkNodes=links.map(href=>({href,getAttribute(){return this.href},setAttribute(_,v){this.href=v}}));
  const button={textContent:'Send',disabled:false};
  const form={value:'KEEP INPUT', querySelector(s){
    if(s==='[type="submit"]')return button;
    if(s==='.lead-send-status')return formFields.find(f=>f.className==='lead-send-status')||null;
    const m=/input\[name="([^"]+)"\]/.exec(s);return m?formFields.find(f=>f.name===m[1])||null:null;
  },appendChild(e){formFields.push(e)}};
  const location=new URL(url);
  const document={readyState:'complete',baseURI:url,body:{dataset:{landing:'LOCAL SYNTHETIC'}},title:'LOCAL',referrer:'',documentElement:{},
    querySelectorAll(s){return s==='form'?[form]:s==='a[href]'?linkNodes:[]},
    createElement(){const e={style:{},setAttribute(){}};elements.push(e);return e},
    addEventListener(name,fn){(callbacks[name]||=[]).push(fn)}
  };
  Object.defineProperty(document,'cookie',{get(){if(storageThrows)throw Error('blocked');return cookieValue},set(v){if(storageThrows)throw Error('blocked');cookieValue=v.split(';')[0]}});
  const window={location,crypto:{randomUUID:()=>`11111111-2222-4333-8444-${String(++sequence).padStart(12,'0')}`},
    setTimeout(fn,ms){const id=++timerId;timers.set(id,{fn,at:now+ms});return id},clearTimeout(id){timers.delete(id)},
    AbortController: class {constructor(){this.signal={}}abort(){this.signal.aborted=true}}
  };
  function metrica(_,method,arg){if(method==='getClientID'){if(ym==='ready')arg(cid);else if(ym==='delayed')window.setTimeout(()=>arg(cid),100);else pendingYM.push(arg)}else if(method==='reachGoal'){if(goalThrows)throw Error('Metrica blocked');goals.push(arg)}}
  if(ym!=='off')window.ym=metrica;
  const context={window,document,URL,URLSearchParams,Date:{now:()=>now},MutationObserver:class{observe(){}},
    fetch(endpoint,options){const data=JSON.parse(options.body);sent.push({endpoint,options,data});
      if(mode==='network')return Promise.reject(Error('offline'));
      if(mode==='pending')return new Promise(()=>{});
      return Promise.resolve({ok:mode!=='server',type:mode==='opaque'?'opaque':'cors',json(){
        if(mode==='malformed')return Promise.reject(Error('not json'));
        return Promise.resolve(mode==='null'?null:{ok:true,saved:mode!=='unsaved',request_id:mode==='wrong-id'?'other':data.request_id});
      }});
    }};
  if(loadPropagation)vm.runInNewContext(propagation,context);
  vm.runInNewContext(analytics,context);
  return {window,document,form,button,formFields,sent,goals,links:linkNodes,context,
    getCookie:()=>cookieValue,setCookie(v){cookieValue=v},setMode(v){mode=v},
    setClientId(v){cid=v;ym='ready';window.ym=metrica;pendingYM.splice(0).forEach(fn=>fn(cid))},
    tick(ms){const end=now+ms;while(true){const entry=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!entry)break;timers.delete(entry[0]);now=entry[1].at;entry[1].fn()}now=end}
  };
}
const submit=p=>p.window.KolvikaLead.submit({name:'LOCAL',phone:'+70000000000'},p.form);
const stored=(tags,yclid='',updatedAt=1800000000000)=>'kolvika_utm='+encodeURIComponent(JSON.stringify({tags,yclid,updatedAt}));

for(const [url,endpoint] of [
 ['https://custom.kolvika.jewelry/','/api/leads'],['https://repair.kolvika.jewelry/','/api/leads'],['https://quiz.kolvika.jewelry/','/api/leads'],
 ['https://kolvika-jewelry.github.io/kolvika/','https://custom.kolvika.jewelry/api/leads'],
 ['https://kolvika-jewelry.github.io/kolvika/repair/','https://repair.kolvika.jewelry/api/leads'],
 ['https://kolvika-jewelry.github.io/kolvika/quiz/index.html','https://quiz.kolvika.jewelry/api/leads']
])test('routes and tracks '+url,async()=>{
 const p=page({url:url+'?utm_source=yandex&yclid=900719925474099312345'});
 assert.equal((await submit(p)).ok,true);assert.equal(p.sent[0].endpoint,endpoint);
 assert.equal(p.sent[0].data.ym_client_id,'12345678901234567890');assert.equal(p.sent[0].data.yclid,'900719925474099312345');
 assert.equal(p.sent[0].data.ym_counter,'112938684');assert.equal(p.sent[0].options.credentials,'omit');assert.deepEqual(p.goals,['lead_submit']);
 for(const name of ['ym_client_id','yclid','ym_counter'])assert.equal(p.formFields.find(f=>f.name===name).value,p.sent[0].data[name]);
});

test('keeps the bundle after navigation without URL parameters',async()=>{
 const a=page(),b=page({url:'https://repair.kolvika.jewelry/',cookie:a.getCookie()});await submit(b);
 assert.equal(b.sent[0].data.yclid,'12345678901234567890');assert.equal(b.sent[0].data.utm.utm_source,'yandex');
});
test('new non-Yandex UTM entry clears the earlier Yandex click',async()=>{
 const p=page({url:'https://custom.kolvika.jewelry/?utm_source=google',cookie:stored({utm_source:'yandex'},'OLD')});await submit(p);
 assert.equal(p.sent[0].data.yclid,'');assert.equal(p.sent[0].data.utm.utm_source,'google');
});
test('a new bare yclid never borrows old campaign UTMs',async()=>{
 const p=page({url:'https://custom.kolvika.jewelry/?yclid=NEW',cookie:stored({utm_campaign:'OLD'},'OLD')});await submit(p);
 assert.deepEqual(p.sent[0].data.utm,{});assert.equal(p.sent[0].data.yclid,'NEW');
});
test('decorates only our sites and keeps target-specific marketing intact',()=>{
 const p=page({links:['https://repair.kolvika.jewelry/','https://kolvika-jewelry.github.io/kolvika/quiz/','https://example.com/','https://kolvika-jewelry.github.io/another/','tel:+70000000000','https://quiz.kolvika.jewelry/?utm_source=vk']});
 assert.equal(new URL(p.links[0].href).searchParams.get('yclid'),'12345678901234567890');assert.equal(new URL(p.links[1].href).searchParams.get('utm_source'),'yandex');
 assert.equal(p.links[2].href,'https://example.com/');assert.equal(p.links[3].href,'https://kolvika-jewelry.github.io/another/');assert.equal(p.links[4].href,'tel:+70000000000');assert.equal(p.links[5].href,'https://quiz.kolvika.jewelry/?utm_source=vk');
 assert.ok(!p.links[0].href.includes('ym_client_id'));
 p.setCookie(stored({utm_source:'vk'},'',1800000000001));p.window.KolvikaUtm.refreshLinks();
 assert.equal(new URL(p.links[0].href).searchParams.get('utm_source'),'vk');assert.equal(new URL(p.links[0].href).searchParams.has('yclid'),false);
});
test('old-to-new navigation carries click IDs in the link, not a shared cross-domain cookie',async()=>{
 const old=page({url:'https://kolvika-jewelry.github.io/kolvika/?utm_source=yandex&yclid=REALCLICK',links:['https://repair.kolvika.jewelry/']});
 const next=page({url:old.links[0].href,clientId:'77777777777777777777'});await submit(next);
 assert.equal(next.sent[0].data.yclid,'REALCLICK');assert.equal(next.sent[0].data.ym_client_id,'77777777777777777777');
});
for(const config of [{storageThrows:true},{cookie:'kolvika_utm=%BAD',url:'https://custom.kolvika.jewelry/'},{cookie:stored({utm_source:'yandex'},'OLD',1),url:'https://custom.kolvika.jewelry/'}])test('storage errors/expired values do not stop a lead '+JSON.stringify(config),async()=>{
 const p=page(config);assert.equal((await submit(p)).ok,true);if(config.cookie)assert.equal(p.sent[0].data.yclid,'');
});
for(const value of ['bad%20value','one&yclid=two','%3Cscript%3E'])test('invalid or ambiguous yclid is omitted: '+value,async()=>{
 const p=page({url:'https://custom.kolvika.jewelry/?yclid='+value});await submit(p);assert.equal(p.sent[0].data.yclid,'');
});
test('without Metrica, keep yclid and deliver without invented ClientID',async()=>{
 const p=page({ym:'off'});assert.equal((await submit(p)).ok,true);assert.equal(p.sent[0].data.ym_client_id,'');assert.ok(p.sent[0].data.yclid);
});
test('allows a bounded wait for a delayed real ClientID',async()=>{
 const p=page({ym:'delayed'}),result=submit(p);assert.equal(p.sent.length,0);p.tick(100);await flush();assert.equal((await result).ok,true);assert.equal(p.sent[0].data.ym_client_id,'12345678901234567890');
});
test('a blocked Metrica callback does not hang the form',async()=>{
 const p=page({ym:'never'}),result=submit(p);p.tick(400);await flush();assert.equal((await result).ok,true);assert.equal(p.sent[0].data.ym_client_id,'');
});
test('still captures URL click ID if propagation script failed to load',async()=>{
 const p=page({loadPropagation:false});await submit(p);assert.equal(p.sent[0].data.yclid,'12345678901234567890');
});
for(const mode of ['server','network','malformed','null','opaque','unsaved','wrong-id'])test('no conversion or cleared input on '+mode,async()=>{
 const p=page({fetchMode:mode});assert.equal((await submit(p)).ok,false);assert.deepEqual(p.goals,[]);assert.equal(p.form.value,'KEEP INPUT');assert.equal(p.button.disabled,false);
});
test('timeout, late ClientID and changed source cannot alter a retry payload or duplicate the goal',async()=>{
 const p=page({ym:'never',fetchMode:'pending'}),first=submit(p),second=submit(p);assert.equal(first,second);p.tick(400);await flush();p.tick(30000);await flush();assert.equal((await first).ok,false);
 const original=p.sent[0].options.body;p.setClientId('77777777777777777777');p.setCookie(stored({utm_source:'google'},'',1800000030001));p.setMode('ok');
 assert.equal((await submit(p)).ok,true);assert.equal(p.sent[1].options.body,original);assert.equal((await submit(p)).ok,true);assert.equal(p.sent.length,2);assert.deepEqual(p.goals,['lead_submit']);
});
test('does not route an unrelated GitHub project to Kolvika',async()=>{
 const p=page({url:'https://kolvika-jewelry.github.io/unrelated/'});assert.equal((await submit(p)).reason,'unsupported_origin');assert.equal(p.sent.length,0);
});

test('a goal error does not reverse confirmed form success',async()=>{const p=page({goalThrows:true});assert.equal((await submit(p)).ok,true);assert.equal(p.button.disabled,true);assert.deepEqual(p.goals,[])});
