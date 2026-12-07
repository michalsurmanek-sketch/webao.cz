#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const source=html.slice(html.indexOf('async function queryPageSpeed('),html.indexOf('async function queryPageSpeedStrategies('));
assert(source.startsWith('async function queryPageSpeed('),'PageSpeed function must be found');
async function check(status,expectedCalls,unreadable=false,nullPayload=false){
 let calls=0;
 const context={
  URL,Error,Promise,
  readCachedPageSpeed:()=>null,
  fetchTimed:async()=>{calls++;return{ok:false,status}},
  readTimedResponse:async()=>{if(unreadable)throw Error('Invalid JSON');return nullPayload?null:{error:{message:'HTTP '+status}}},
  isPageSpeedQuotaError:()=>false,
  setTimeout:(fn)=>{fn();return 1},
  withPageSpeedProvenance:()=>{throw Error('Unexpected success')},
  assertPageSpeedResult:()=>{throw Error('Unexpected success')},
  window:{WebaoPsiCache:{write:()=>{throw Error('Unexpected cache write')}}}
 };
 vm.createContext(context);
 vm.runInContext(source,context);
 await assert.rejects(context.queryPageSpeed(new URL('https://example.cz/'),'mobile',2),new RegExp(unreadable&&status!==429?'Odpověď PageSpeed se nepodařilo přečíst':nullPayload&&status!==429?'nevrátil měření':'HTTP '+status));
 assert.equal(calls,expectedCalls,'HTTP '+status+' request count');
 if(status===429){
  const quotaSource=html.slice(html.indexOf('function isPageSpeedQuotaError('),html.indexOf('function withPageSpeedProvenance('));
  const quotaContext={};vm.createContext(quotaContext);vm.runInContext(quotaSource,quotaContext);
  assert.equal(quotaContext.isPageSpeedQuotaError(new Error('PageSpeed mobile: HTTP 429 — Too Many Requests')),true);
  assert.equal(quotaContext.isPageSpeedQuotaError(new Error('Too Many Requests')),true);
  assert.equal(quotaContext.isPageSpeedQuotaError(new Error('RESOURCE_EXHAUSTED')),true);
  assert.equal(quotaContext.isPageSpeedQuotaError(new Error('Internal server error')),false);
  assert.match(quotaContext.pageSpeedErrorMessage(new Error('HTTP 429')),/omezil počet požadavků/);
 }
}
(async()=>{
 for(const [proxyStatus,expectedCalls] of [[200,1],[404,2],[501,2],[429,1]]){
  const calls=[];
  const context={URL,TypeError,location:{origin:'https://webao.cz'},readCachedPageSpeed:()=>null,
   timedResponseControllers:new WeakMap(),
   fetchTimed:async address=>{
    const url=new URL(address);
    calls.push(url);
    const status=calls.length===1?proxyStatus:200;
    return{status,ok:status===200};
   },
   readTimedResponse:async response=>response.ok?{lighthouseResult:{}}:{error:{message:'Limit'}},
   assertPageSpeedResult:value=>value,withPageSpeedProvenance:value=>value,window:{}};
  vm.createContext(context);vm.runInContext(source,context);
  const promise=context.queryPageSpeed(new URL('https://webao.cz/'),'desktop',1);
  if(proxyStatus===429)await assert.rejects(promise,/429/);
  else assert.ok((await promise).lighthouseResult);
  assert.equal(calls.length,expectedCalls);
  assert.equal(calls[0].pathname,'/pagespeed');
  assert.equal(calls[0].searchParams.get('strategy'),'desktop');
  if(expectedCalls===2)assert.equal(calls[1].hostname,'www.googleapis.com');
 }
 await check(400,1);
 await check(403,1);
 await check(404,1);
 await check(429,1);
 await check(500,2);
 await check(400,1,false,true);
 await check(500,2,false,true);
 await check(400,1,true);
 await check(429,1,true);
 await check(500,2,true);
 const strategySource=html.slice(html.indexOf('async function queryPageSpeedStrategies('),html.indexOf('async function queryDns('));
 const quotaSource=html.slice(html.indexOf('function isPageSpeedQuotaError('),html.indexOf('function withPageSpeedProvenance('));
 let networkCalls=0;
 const strategyContext={URL,Promise,Error,readCachedPageSpeed:()=>null,trackPageSpeed:promise=>promise,queryPageSpeed:async()=>{networkCalls++;throw Error('HTTP 429 — Too Many Requests')}};
 vm.createContext(strategyContext);vm.runInContext(quotaSource+'\n'+strategySource,strategyContext);
 const outcomes=await strategyContext.queryPageSpeedStrategies(new URL('https://example.cz/'),true);
 assert.equal(networkCalls,1,'HTTP 429 must suppress the second device network request');
 assert.equal(outcomes.length,2);
 assert.equal(outcomes[0].status,'rejected');
 assert.equal(outcomes[1].status,'rejected');
 assert.match(outcomes[1].reason.message,/omezení počtu požadavků nebo kvóty/);
 assert.doesNotMatch(outcomes[1].reason.message,/vyčerpanou denní kvótu/);
 // A non-quota failure must still attempt the desktop measurement.
 networkCalls=0;
 strategyContext.queryPageSpeed=async()=>{networkCalls++;throw Error('HTTP 500 — Server error')};
 const transient=await strategyContext.queryPageSpeedStrategies(new URL('https://example.cz/'),true);
 assert.equal(networkCalls,2,'Non-quota errors must not suppress the other device');
 assert.equal(transient.length,2);
 const requests=[];
 const cached={webaoMeasurement:{source:'cache'}};
 const refreshContext={URL,window:{},trackPageSpeed:promise=>promise,readCachedPageSpeed:()=>cached,
  assertPageSpeedResult:value=>value,withPageSpeedProvenance:value=>({...value,webaoMeasurement:{source:'network'}}),
  readTimedResponse:async response=>response.payload,
  fetchTimed:async (address,options)=>{
   requests.push([new URL(address).searchParams.get('strategy'),options.cache]);
   return {ok:true,status:200,payload:{lighthouseResult:{}}};
  }};
 vm.createContext(refreshContext);vm.runInContext(quotaSource+source+strategySource,refreshContext);
 const url=new URL('https://example.cz/');
 assert.equal((await refreshContext.queryPageSpeedStrategies(url,true))[0].value,cached);
 assert.equal(requests.length,0);
 const refreshed=await refreshContext.queryPageSpeedStrategies(url,true,undefined,true);
 assert.deepEqual(requests,[['mobile','no-store'],['desktop','no-store']]);
 assert(refreshed.every(result=>result.value.webaoMeasurement.source==='network'));
 requests.length=0;
 refreshContext.fetchTimed=async address=>{
  requests.push(new URL(address).searchParams.get('strategy'));
  return {ok:false,status:429,payload:{error:{message:'Too Many Requests'}}};
 };
 const fallback=await refreshContext.queryPageSpeedStrategies(url,true,undefined,true);
 assert.deepEqual(requests,['mobile'],'a cached fallback must preserve the rate-limit signal');
 assert(fallback.every(result=>result.value===cached&&result.refreshError.message.includes('HTTP 429')));
 requests.length=0;
 refreshContext.readCachedPageSpeed=()=>{throw Error('robots exclusion must not consult the cache')};
 const blocked=await refreshContext.queryPageSpeedStrategies(url,false,undefined,true);
 assert(blocked.every(result=>result.status==='rejected'));
 assert.equal(requests.length,0);
 // A successful response stays successful even when the optional cache adapter throws.
 for(const storageFailure of ['quota','disabled','missing']){
  let requests=0,writes=0;
  const payload={lighthouseResult:{configSettings:{emulatedFormFactor:'mobile'},audits:{}}};
  const context={URL,Error,Promise,readCachedPageSpeed:()=>null,
   fetchTimed:async()=>{requests++;return{ok:true,status:200}},
   readTimedResponse:async()=>payload,
   assertPageSpeedResult:value=>value,
   withPageSpeedProvenance:(value,source)=>({...value,webaoMeasurement:{source}}),
   isPageSpeedQuotaError:()=>false,setTimeout:fn=>{fn();return 1},
   window:storageFailure==='missing'?{}:{WebaoPsiCache:{write(){writes++;throw Error(storageFailure)}}}};
  vm.createContext(context);vm.runInContext(source,context);
  const result=await context.queryPageSpeed(new URL('https://example.cz/'),'mobile');
  assert.equal(result.lighthouseResult,payload.lighthouseResult);
  assert.equal(result.webaoMeasurement.source,'network');
  assert.equal(requests,1,'cache failure must not consume another API request');
  assert.equal(writes,storageFailure==='missing'?0:1);
 }
 console.log('PASS: PageSpeed HTTP errors, rate limit classification and device skip');
})().catch(error=>{console.error(error);process.exitCode=1});
