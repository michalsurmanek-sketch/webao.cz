#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 try{
  fs.mkdirSync('browser-results',{recursive:true});
  for(const width of [1365,390]){
   const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{
    const url=route.request().url();
    if(url==='https://fixture.test/audit/')return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(__dirname,'../index.html'),'utf8')});
    if(new URL(url).pathname==='/assets/network.css')return route.fulfill({contentType:'text/css',body:fs.readFileSync(path.join(__dirname,'../../assets/network.css'),'utf8')});
    if(url==='https://fixture.test/audit/psi-cache.js')return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(path.join(__dirname,'../psi-cache.js'),'utf8')});
    return route.abort();
   });
   await page.goto('https://fixture.test/audit/');
   const state=await page.evaluate(async()=>{
    const measuredAt=new Date(Date.now()-120000).toISOString();
    const payload={lighthouseResult:{configSettings:{emulatedFormFactor:'desktop'},requestedUrl:'https://example.cz/',finalUrl:'https://example.cz/',fetchTime:measuredAt,audits:{}}};
    WebaoPsiCache.write('https://example.cz/','desktop',payload);
    let requests=0;
    window.fetch=async()=>{requests++;return new Response(JSON.stringify({error:{message:'quota exceeded'}}),{status:429,headers:{'Content-Type':'application/json'}})};
    const results=await queryPageSpeedStrategies(new URL('https://example.cz/'),true);
    const sources=measurementSourceStatuses({pageSpeedResults:results});
    renderReport('example.cz',[],[],{sourceStatuses:sources});
    document.querySelector('#result').style.display='block';
    return{requests,measuredAt,source:sources.find(s=>s.name==='PageSpeed — mobil a desktop'),score:window.currentAuditData.score};
   });
   assert.equal(state.requests,1,'cached desktop does not make a paid retry after mobile quota');
   assert.equal(state.score,null,'source provenance does not invent score');
   assert.match(state.source.detail,/Desktop: uložený výsledek/);assert.match(state.source.detail,/Nejde o nové měření/);assert(state.source.detail.includes(state.measuredAt));
   assert(await page.getByText(state.source.detail,{exact:true}).isVisible());
   await page.screenshot({path:`browser-results/provenance-${width}.png`,fullPage:true});
   await page.emulateMedia({media:'print'});
   assert(await page.getByText(state.source.detail,{exact:true}).isVisible(),'print retains source provenance');
   const printColors=await page.evaluate(()=>({cell:getComputedStyle(document.querySelector('.audit-pages td')).color,heading:getComputedStyle(document.querySelector('.audit-pages th')).color,card:getComputedStyle(document.querySelector('.detektiv-card')).backgroundColor,cardText:getComputedStyle(document.querySelector('.detektiv-card p')).color}));
   assert.equal(printColors.cell,'rgb(36, 60, 44)');assert.equal(printColors.heading,'rgb(37, 76, 50)');assert.equal(printColors.card,'rgb(255, 255, 255)');assert.equal(printColors.cardText,'rgb(36, 60, 44)');
   if(width===1365)await page.pdf({path:'browser-results/provenance-report.pdf',format:'A4',printBackground:true});
   assert.deepEqual(errors,[]);await page.close();
   console.log(`PASS PageSpeed source provenance screen/print: width=${width}`);
  }
  const savedPage=await browser.newPage({viewport:{width:390,height:900}}),errors=[];
  savedPage.on('pageerror',error=>errors.push(error.message));
  const savedAudit={id:'audit-one',created_at:1796630000,score:85,report:{
   host:'example.cz',score:85,coverage:50,ruleVersion:'fixture',comparisonKey:'new-scope',priorityFindingIndexes:[0,1],
   sources:[{name:'PageSpeed',status:'Uložený výsledek',detail:'Čas měření: 2026-12-07T10:00:00Z.'}],
   areas:[{name:'SEO',score:85},{name:'Obsah',score:77},{name:'Bezpečnost',score:null}],
   findings:[
    {name:'Kontrola HTML',severity:'Závažná',detail:'Popis v uloženém reportu.',recommendation:'Ověřte titulek.'},
    {name:'Kontrola nadpisů',recommendation:'Upravte hierarchii nadpisů.'}
   ]
  }};
  const olderAudit={id:'audit-older',created_at:1796620000,score:80,report:{
   host:'example.cz',score:80,coverage:40,ruleVersion:'fixture',comparisonKey:'older-scope',priorityFindingIndexes:[0,1],
   areas:[{name:'SEO',score:80}],
   findings:[
    {name:'Kontrola odkazů',detail:'Nález ve výchozím reportu.',recommendation:'Opravte odkaz z prvního auditu.'},
    {name:'Kontrola nadpisů',recommendation:'Použijte původní postup pro nadpisy.'}
   ]
  }};
  const comparableAudit={...olderAudit,id:'audit-comparable',created_at:1796610000,report:{
   ...olderAudit.report,comparisonKey:'new-scope',coverage:50,
   areas:[{name:'SEO',score:80},{name:'Obsah',score:80},{name:'Bezpečnost',score:null}]
  }};
  await savedPage.addInitScript(()=>{ window.print=()=>{}; });
  await savedPage.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.href==='https://fixture.test/audit/dashboard/')return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(__dirname,'../dashboard/index.html'),'utf8')});
   if(url.href==='https://accounts.google.com/gsi/client')return route.fulfill({contentType:'text/javascript',body:`window.google={accounts:{id:{
    initialize(config){this.callback=config.callback},
    renderButton(node){const button=document.createElement('button');button.textContent='Fixture sign-in';button.onclick=()=>this.callback({credential:'fixture'});node.append(button)},
    disableAutoSelect(){}
   }}};`});
   if(url.hostname==='webao-audit-api.michalsurmanek.workers.dev'){
    const data={
     '/auth/config':{googleClientId:'fixture.apps.googleusercontent.com'},
     '/api/me':{user:{email:'fixture@example.cz'}},
     '/api/projects':{projects:[{id:'one',name:'Projekt pouze na obrazovce',url:'https://example.cz/'}]},
     '/api/projects/one/audits':{audits:[savedAudit,olderAudit,comparableAudit]},
     '/api/projects/one/audits/audit-one':{audit:savedAudit},
     '/api/projects/one/audits/audit-older':{audit:olderAudit},
     '/api/projects/one/audits/audit-comparable':{audit:comparableAudit}
    };
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    return route.fulfill({status:Object.hasOwn(data,url.pathname)?200:404,headers,json:data[url.pathname]??{}});
   }
   return route.abort();
  });
  await savedPage.goto('https://fixture.test/audit/dashboard/');
  await savedPage.getByRole('button',{name:'Fixture sign-in'}).click();
  await savedPage.getByRole('button',{name:'Historie'}).click();
  await savedPage.getByRole('button',{name:'Otevřít report'}).first().click();
  const print=savedPage.getByRole('button',{name:'Uložit jako PDF'});
  const sourceDetail=savedPage.getByText('Čas měření: 2026-12-07T10:00:00Z.');
  const findingDetail=savedPage.getByText('Popis v uloženém reportu.');
  await savedPage.locator('#report summary').filter({hasText:'PageSpeed'}).click();
  assert(await sourceDetail.isVisible());
  assert.equal(await findingDetail.isVisible(),false);
  const title=await savedPage.title();
  await print.click();
  assert(await findingDetail.isVisible(),'printing expands closed findings');
  assert.match(await savedPage.title(),/^WEBAO-Audit-example\.cz-/);
  await savedPage.emulateMedia({media:'print'});
  assert.equal(await savedPage.getByText('Projekt pouze na obrazovce').isVisible(),false);
  assert.equal(await print.isVisible(),false);
  assert(await sourceDetail.isVisible(),'the archived PageSpeed timestamp stays visible in print');
  assert(await findingDetail.isVisible(),'the archived finding stays visible in print');
  await savedPage.pdf({path:'browser-results/saved-audit-report.pdf',format:'A4'});
  // Simulate closing the native print dialog if the headless PDF export did not fire afterprint.
  await savedPage.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await savedPage.emulateMedia({media:'screen'});
  assert.equal(await savedPage.title(),title);
  assert(await sourceDetail.isVisible(),'pre-opened details remain open');
  assert.equal(await findingDetail.isVisible(),false,'previously closed findings are restored');
  const comparePrevious=savedPage.getByRole('button',{name:/^Porovnat s předchozím/});
  const beforeSelect=savedPage.locator('.audit-compare select[name="before"]');
  const afterSelect=savedPage.locator('.audit-compare select[name="after"]');
  assert.equal(await comparePrevious.count(),2,'the oldest audit has no previous report');
  await comparePrevious.nth(1).click();
  await savedPage.getByRole('heading',{name:'Změny prioritních nálezů'}).waitFor();
  assert.equal(await beforeSelect.inputValue(),comparableAudit.id);
  assert.equal(await afterSelect.inputValue(),olderAudit.id);
  await comparePrevious.first().click();
  await savedPage.getByRole('heading',{name:'Změny prioritních nálezů'}).waitFor();
  assert.equal(await beforeSelect.inputValue(),olderAudit.id);
  assert.equal(await afterSelect.inputValue(),savedAudit.id);
  assert(await savedPage.getByText('Audity mají jiný rozsah změřených kontrol nebo vzorek stránek.',{exact:false}).isVisible());
  const areaTable=savedPage.getByRole('table',{name:'Porovnání podle oblastí'});
  const areaRow=name=>areaTable.getByRole('row').filter({has:savedPage.getByRole('rowheader',{name,exact:true})});
  const areaValues=name=>areaRow(name).getByRole('cell').allTextContents();
  assert.equal(await areaTable.getByRole('columnheader',{name:'Změna (body)'}).count(),0);
  assert.deepEqual(await areaValues('SEO'),['80 / 100','85 / 100']);
  assert.deepEqual(await areaValues('Obsah'),['Nezměřeno','77 / 100']);
  await savedPage.getByText('Přibyly (1)',{exact:true}).click();
  assert(await savedPage.getByText('Kontrola HTML',{exact:true}).isVisible());
  assert(await findingDetail.isVisible());
  assert(await savedPage.getByText('Závažná',{exact:true}).isVisible());
  assert(await savedPage.getByText('Ověřte titulek.',{exact:false}).isVisible());
  const retainedAdvice=savedPage.getByText('Upravte hierarchii nadpisů.',{exact:false});
  assert.equal(await retainedAdvice.isVisible(),false);
  assert.equal(await savedPage.getByText('Použijte původní postup pro nadpisy.',{exact:false}).count(),0);
  assert.equal(await savedPage.getByText('Opravte odkaz z prvního auditu.',{exact:false}).count(),0);
  const missingFinding=savedPage.getByText('Kontrola odkazů',{exact:true});
  assert.equal(await missingFinding.isVisible(),false);
  await print.click();
  assert.match(await savedPage.title(),/^WEBAO-Porovnani-example\.cz-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}$/);
  await savedPage.emulateMedia({media:'print'});
  assert.equal(await print.isVisible(),false);
  assert.equal(await savedPage.getByText('Projekt pouze na obrazovce').isVisible(),false);
  assert(await areaRow('SEO').isVisible(),'area comparison is present in PDF');
  assert(await retainedAdvice.isVisible(),'current advice for retained findings is present in PDF');
  for(const label of ['Výchozí audit','Porovnávaný audit','Audity mají jiný rozsah','Vážené pokrytí','Kontrola HTML','Kontrola odkazů','example.cz','nedostupnému měření']){
   assert(await savedPage.locator('#report').getByText(label,{exact:false}).first().isVisible(),label+' remains visible in comparison PDF');
  }
  await savedPage.pdf({path:'browser-results/saved-audit-comparison.pdf',format:'A4'});
  await savedPage.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await savedPage.emulateMedia({media:'screen'});
  assert.equal(await savedPage.title(),title);
  assert(await savedPage.getByText('Kontrola HTML',{exact:true}).isVisible());
  assert.equal(await missingFinding.isVisible(),false);
  assert.equal(await retainedAdvice.isVisible(),false);
  await savedPage.getByText('Přetrvávají (1)',{exact:true}).click();
  assert(await retainedAdvice.isVisible());
  await beforeSelect.selectOption(comparableAudit.id);
  await savedPage.getByRole('button',{name:'Porovnat audity'}).click();
  await areaTable.getByRole('columnheader',{name:'Změna (body)'}).waitFor();
  assert.deepEqual(await areaValues('SEO'),['80 / 100','85 / 100','+5']);
  assert.deepEqual(await areaValues('Obsah'),['80 / 100','77 / 100','-3']);
  assert.deepEqual(await areaValues('Bezpečnost'),['Nezměřeno','Nezměřeno','—']);
  assert(await areaTable.evaluate(table=>table.getBoundingClientRect().right<=document.documentElement.clientWidth),'area comparison fits the mobile viewport');
  assert.deepEqual(errors,[]);
  await savedPage.close();
  console.log('PASS saved audit PDF: provenance, findings, print isolation and restoration');
  console.log('PASS saved audit comparison: finding changes remain visible across different measurement scopes');
  console.log('PASS saved audit comparison PDF: scope, both audits, findings and restoration');
  console.log('PASS saved audit area comparison: matching scopes, missing scores and mobile layout');
  console.log('PASS history shortcuts: compare consecutive audits and sync the manual selection');
  console.log('PASS comparison advice: latest recommendations on screen and in print');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
