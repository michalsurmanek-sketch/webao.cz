import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('./worker.js',import.meta.url),'utf8');
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const call=(path,env={},options={})=>worker.fetch(new Request('https://example.test'+path,options),env);
test('health success and failure',async()=>{assert.equal((await call('/health',{DB:{prepare:()=>({first:async()=>({ok:1})})}})).status,200);assert.equal((await call('/health')).status,503)});
test('configuration and fail closed',async()=>{assert.deepEqual(await (await call('/auth/config')).json(),{googleClientId:null});assert.equal((await call('/api/projects')).status,503);assert.equal((await call('/api/projects',{GOOGLE_CLIENT_ID:'test'})).status,401);assert.equal((await call('/api/projects',{GOOGLE_CLIENT_ID:'test'},{headers:{Authorization:'Bearer invalid.token.value'}})).status,401)});
test('CORS restrictions',async()=>{const r=await call('/api/projects',{}, {method:'OPTIONS',headers:{Origin:'https://webao.cz'}});assert.equal(r.status,204);assert.equal(r.headers.get('Access-Control-Allow-Origin'),'https://webao.cz');assert.equal((await call('/auth/config',{}, {headers:{Origin:'https://evil.example'}})).status,403)});
test('unknown route',async()=>assert.equal((await call('/unknown')).status,404));
test('public PageSpeed requires allowed origin, server settings and valid input',async()=>{
 const origin={headers:{Origin:'https://webao.cz','CF-Connecting-IP':'192.0.2.1'}};
 const env={PAGESPEED_API_KEY:'test-key',PAGESPEED_LIMIT:{limit:async()=>({success:false})}};
 const path='/pagespeed?url=https%3A%2F%2Fwebao.cz%2F&strategy=mobile';
 assert.equal((await call(path,env)).status,403);
 assert.equal((await call(path,{},origin)).status,501);
 assert.equal((await call(path,env,origin)).status,429);
 assert.equal((await call('/pagespeed?url=https%3A%2F%2Fwebao.cz%2F&strategy=other',env,origin)).status,400);
 assert.equal((await call(path,env,{...origin,method:'POST'})).status,405);
});
test('PageSpeed forwards both device types without returning the key',async t=>{
 const headers={Origin:'https://webao.cz','CF-Connecting-IP':'192.0.2.1'};
 const env={PAGESPEED_API_KEY:'test-key',PAGESPEED_LIMIT:{limit:async({key})=>({success:key===headers['CF-Connecting-IP']})}};
 let status=200;
 const google=t.mock.method(globalThis,'fetch',async(address,options)=>{
  const url=new URL(address);
  assert.equal(url.origin,'https://pagespeedonline.googleapis.com');
  assert.equal(url.searchParams.get('url'),'https://webao.cz/');
  assert.equal(url.searchParams.has('key'),false);
  assert.equal(options.headers['x-goog-api-key'],'test-key');
  assert.equal(options.redirect,'manual');
  return new Response(status===200?JSON.stringify({strategy:url.searchParams.get('strategy')}):'test-key',{status,headers:status===302?{Location:'https://example.test/'}:{}});
 });
 for(const strategy of ['mobile','desktop']){
  const result=await call('/pagespeed?url=https%3A%2F%2Fwebao.cz%2F&strategy='+strategy,env,{headers});
  assert.equal(result.status,200);
  assert.equal(result.headers.get('Access-Control-Allow-Origin'),'https://webao.cz');
  assert.deepEqual(await result.json(),{strategy});
 }
 status=403;
 const failed=await call('/pagespeed?url=https%3A%2F%2Fwebao.cz%2F&strategy=mobile',env,{headers});
 assert.equal(failed.status,503);
 assert.doesNotMatch(await failed.text(),/test-key/);
 status=302;
 const redirect=await call('/pagespeed?url=https%3A%2F%2Fwebao.cz%2F&strategy=mobile',env,{headers});
 assert.equal(redirect.status,502);
 assert.equal(redirect.headers.has('Location'),false);
 assert.equal(google.mock.callCount(),4);
});
