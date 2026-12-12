const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const code = fs.readFileSync(__dirname + '/../landings/custom-jewelry/dist/assets/dynamic-title.js','utf8');
const tests = [
 ['repair new resize','repair.kolvika.jewelry','/','?h=resize&utm_term='+encodeURIComponent('уменьшить размер кольца'),'repair:resize','Изменим'],
 ['repair fallback','repair.kolvika.jewelry','/','?h=resize','repair:resize','Изменим'],
 ['repair chain','repair.kolvika.jewelry','/','?h=chain-repair&utm_term='+encodeURIComponent('ремонт золотой цепочки'),'repair:chain-repair','Ремонт'],
 ['repair solder','repair.kolvika.jewelry','/','?h=solder&utm_term='+encodeURIComponent('пайка золота'),'repair:solder','Пайка'],
 ['repair polish','repair.kolvika.jewelry','/','?h=polish','repair:polish','Чистка'],
 ['repair stones','repair.kolvika.jewelry','/','?h=stones','repair:stones','Замена'],
 ['repair remake','repair.kolvika.jewelry','/','?h=remake','repair:remake','Переделка'],
 ['old repair','kolvika-jewelry.github.io','/kolvika/repair/','?h=resize','repair:resize','Изменим'],
 ['old root repair','example.test','/repair/','?h=resize','repair:resize','Изменим'],
 ['new quiz','quiz.kolvika.jewelry','/','?h=ring','quiz:ring','Кольцо'],
 ['old quiz','kolvika-jewelry.github.io','/kolvika/quiz/','?h=ring','quiz:ring','Кольцо'],
 ['new custom','custom.kolvika.jewelry','/','?h=ring','main:ring','Кольцо'],
 ['old custom','kolvika-jewelry.github.io','/kolvika/','?h=earrings','main:earrings','Серьги'],
 ['unknown no params','repair.kolvika.jewelry','/','',null,'ORIGINAL'],
 ['unknown term','repair.kolvika.jewelry','/','?utm_term=unknown',null,'ORIGINAL'],
 ['unknown h','repair.kolvika.jewelry','/','?h=unknown',null,'ORIGINAL'],
 ['auto h fallback','repair.kolvika.jewelry','/','?utm_term=---autotargeting&h=resize','repair:resize','Изменим'],
 ['malicious term','repair.kolvika.jewelry','/','?utm_term='+encodeURIComponent('<img src=x onerror=alert(1)>'),null,'ORIGINAL'],
 ['uppercase host','REPAIR.KOLVIKA.JEWELRY','/','?h=resize','repair:resize','Изменим'],
 ['host trailing dot','repair.kolvika.jewelry.','/','?h=resize','repair:resize','Изменим'],
 ['hostname exact','notrepair.kolvika.jewelry','/','?h=resize',null,'ORIGINAL'],
 ['path segment exact','example.test','/repairing/','?h=resize',null,'ORIGINAL'],
 ['custom hostname wins','custom.kolvika.jewelry','/repair/','?h=ring','main:ring','Кольцо'],
 ['repair hostname wins','repair.kolvika.jewelry','/quiz/','?h=resize','repair:resize','Изменим'],
 ['kw alias','repair.kolvika.jewelry','/','?kw='+encodeURIComponent('уменьшить кольцо'),'repair:resize','Изменим'],
 ['keyword wins h','repair.kolvika.jewelry','/','?h=polish&utm_term='+encodeURIComponent('уменьшить кольцо'),'repair:resize','Изменим'],
];
let rows=[];
for (const [name,hostname,pathname,search,wantRule,wantH1] of tests) {
 const h1={innerHTML:'ORIGINAL'}, sub={textContent:'ORIGINAL SUB'}, calls=[];
 const run = (loading=false, noHero=false, noYm=false) => {
  let cb;
  const document={readyState:loading?'loading':'complete',querySelector:s=>s==='.hero h1'?(noHero?null:h1):sub,addEventListener:(event,fn)=>{assert.equal(event,'DOMContentLoaded');cb=fn;}};
  const window=noYm?{}:{ym:(...args)=>calls.push(args)};
  vm.runInNewContext(code,{location:{hostname,pathname,search},document,window,URLSearchParams});
  if(loading)cb();
 };
 run();
 assert.ok(h1.innerHTML.startsWith(wantH1),name+': '+h1.innerHTML);
 assert.equal(calls[0]?.[2]?.dynamic_title??null,wantRule,name);
 if(wantRule?.startsWith('quiz:')) assert.equal(sub.textContent,'Ответьте на 5 вопросов — пришлём варианты и стоимость изготовления в течение дня.');
 if(!wantRule){assert.equal(sub.textContent,'ORIGINAL SUB');assert.equal(calls.length,0);}
 else {assert.equal(calls[0][0],112938684);assert.equal(calls[0][1],'params');}
 calls.length=0;run(true); assert.equal(calls[0]?.[2]?.dynamic_title??null,wantRule,name+' loading');
 calls.length=0;run(false,true);assert.equal(calls.length,0,name+' no hero');
 run(false,false,true);
 rows.push({name,passed:true});
}
console.log(JSON.stringify({passed:tests.length,executionModes:4,realNetworkCalls:0,realGoalCalls:0,rows},null,2));
