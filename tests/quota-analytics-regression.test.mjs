import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const worker=fs.readFileSync(path.join(root,"cloudflare/worker/worker.js"),"utf8");
const page=fs.readFileSync(path.join(root,"public/admin/usuarios/index.html"),"utf8");
const a=worker.indexOf("const QUOTA_ACCOUNT_MAIN");
const b=worker.indexOf("async function compat(request, env, user, body)");
assert.ok(a>=0&&b>a);
const helperSource=worker.slice(a,b);

test("R2 analytics classifies Class A and Class B operations",()=>{
  const context={};
  vm.runInNewContext(helperSource+"\nglobalThis.classify=classifyR2Operations;",context);
  const totals=context.classify([
    {dimensions:{actionType:"PutObject"},sum:{requests:4}},
    {dimensions:{actionType:"ListObjects"},sum:{requests:3}},
    {dimensions:{actionType:"GetObject"},sum:{requests:8}},
    {dimensions:{actionType:"HeadBucket"},sum:{requests:2}},
    {dimensions:{actionType:"DeleteObject"},sum:{requests:5}}
  ]);
  assert.equal(totals.classA,7);
  assert.equal(totals.classB,10);
  assert.equal(totals.other,5);
});

test("chat analytics uses the dedicated account, Worker, bucket and DO namespace",async()=>{
  const requests=[];
  const fixture={
    d1:[{dimensions:{databaseId:"fec3829d-f8e3-4a32-a6b5-f50087de91aa"},sum:{rowsRead:1703,rowsWritten:802}}],
    d1Storage:[{dimensions:{datetime:"2026-12-22T19:19:36Z"},max:{databaseSizeBytes:307200}}],
    workers:[{dimensions:{datetime:"2026-12-22T19:00:52Z"},sum:{requests:11,errors:0,subrequests:0}}],
    doInvocations:[],doPeriodic:[],doStorage:[],kvOps:[],kvStorage:[]
  };
  const r2Fixture={
    operations:[
      {dimensions:{actionType:"PutObject"},sum:{requests:27}},
      {dimensions:{actionType:"ListObjects"},sum:{requests:8}},
      {dimensions:{actionType:"DeleteObject"},sum:{requests:2}}
    ],
    storage:[{dimensions:{datetime:"2026-12-22T18:30:00Z"},max:{objectCount:25,payloadSize:3166243,metadataSize:973}}]
  };
  const context={
    nowIso:()=>"2026-12-22T19:30:00.000Z",
    fetch:async(_url,init)=>{
      const body=JSON.parse(init.body);requests.push(body);
      const data=body.query.includes("R2Quota")?r2Fixture:fixture;
      return {ok:true,json:async()=>({data:{viewer:{accounts:[data]}},errors:null})};
    }
  };
  vm.runInNewContext(helperSource+"\nglobalThis.collect=collectChatAccountQuotaAnalytics;",context);
  const result=await context.collect("test-token",new Date("2026-12-22T19:30:00.000Z"));
  const chatQuery=requests.find(x=>x.query.includes("ChatQuota"));
  const r2Query=requests.find(x=>x.query.includes("R2Quota"));
  assert.equal(chatQuery.variables.accountTag,"2bd297c0d85af079d1e0f04eb3040086");
  assert.equal(chatQuery.variables.namespaceId,"91b238d13f9f4cbebac52706787e1b87");
  assert.equal(r2Query.variables.bucketName,"painel-termo-chat-media");
  assert.equal(result.d1.rowsRead,1703);
  assert.equal(result.d1.rowsWritten,802);
  assert.equal(result.workers.requests,11);
  assert.equal(result.r2.classA,35);
  assert.equal(result.r2.storageBytes,3167216);
  assert.equal(result.r2.objectCount,25);
  assert.equal(result.kv.available,false);
});

test("quota UI separates both accounts and offers encrypted chat-token setup",()=>{
  for(const id of ["chatQuotaSection","chatQuotaTokenBox","chatQuotaAnalyticsToken","chatD1ReadValue","chatWorkerValue","chatDORequestsValue","chatR2AValue","chatR2BValue","chatKVReadValue","quotaR2AValue"])
    assert.match(page,new RegExp('id="'+id+'"'));
  assert.match(page,/\.saveChatAnalyticsToken\(token\)/);
  assert.match(worker,/setting_key='chat_analytics_token'/);
  assert.match(worker,/collectChatAccountQuotaAnalytics\(chatCredentials\.token,now\)/);
});
