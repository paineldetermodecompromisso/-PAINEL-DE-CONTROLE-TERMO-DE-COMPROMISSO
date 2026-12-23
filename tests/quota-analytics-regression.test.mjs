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

test("chat analytics returns synchronized current, previous, seven-day and thirty-day periods",async()=>{
  const requests=[];
  const sevenDates=["2026-12-16","2026-12-17","2026-12-18","2026-12-19","2026-12-20","2026-12-21","2026-12-22"];
  const chatFixture={
    d1Current:[{dimensions:{databaseId:"fec3829d-f8e3-4a32-a6b5-f50087de91aa"},sum:{rowsRead:1703,rowsWritten:802}}],
    d1Previous:[{dimensions:{databaseId:"fec3829d-f8e3-4a32-a6b5-f50087de91aa"},sum:{rowsRead:800,rowsWritten:200}}],
    d1Seven:sevenDates.map((date,index)=>({dimensions:{date,databaseId:"fec3829d-f8e3-4a32-a6b5-f50087de91aa"},sum:{rowsRead:(index+1)*100,rowsWritten:(index+1)*10}})),
    d1Thirty:[{dimensions:{date:"2026-12-01",databaseId:"fec3829d-f8e3-4a32-a6b5-f50087de91aa"},sum:{rowsRead:3000,rowsWritten:300}}],
    d1Storage:[{dimensions:{datetime:"2026-12-22T19:19:36Z"},max:{databaseSizeBytes:307200}}],
    workers:[
      {dimensions:{datetime:"2026-12-22T19:00:00Z"},sum:{requests:11,errors:1,subrequests:2}},
      {dimensions:{datetime:"2026-12-21T10:00:00Z"},sum:{requests:22,errors:2,subrequests:3}},
      {dimensions:{datetime:"2026-12-16T10:00:00Z"},sum:{requests:33,errors:3,subrequests:4}}
    ],
    doInvocations:[
      {dimensions:{date:"2026-12-22"},sum:{requests:5,errors:1}},
      {dimensions:{date:"2026-12-21"},sum:{requests:6,errors:2}},
      {dimensions:{date:"2026-12-16"},sum:{requests:3,errors:0}}
    ],
    doPeriodic:[
      {dimensions:{date:"2026-12-22"},sum:{duration:20,cpuTime:2000,rowsRead:30,rowsWritten:4,inboundWebsocketMsgCount:7,outboundWebsocketMsgCount:8}},
      {dimensions:{date:"2026-12-21"},sum:{duration:10,cpuTime:1000,rowsRead:20,rowsWritten:3,inboundWebsocketMsgCount:5,outboundWebsocketMsgCount:6}},
      {dimensions:{date:"2026-12-16"},sum:{duration:30,cpuTime:3000,rowsRead:40,rowsWritten:5,inboundWebsocketMsgCount:9,outboundWebsocketMsgCount:10}}
    ],
    doStorage:[{dimensions:{date:"2026-12-22"},max:{storedBytes:123456}}]
  };
  const r2Fixture={
    operations:[
      {dimensions:{actionType:"PutObject"},sum:{requests:27}},
      {dimensions:{actionType:"ListObjects"},sum:{requests:8}},
      {dimensions:{actionType:"DeleteObject"},sum:{requests:2}}
    ],
    storage:[{dimensions:{datetime:"2026-12-22T18:30:00Z"},max:{objectCount:25,payloadSize:3166243,metadataSize:973}}]
  };
  const mockFetch=async(_url,init)=>{
    const body=JSON.parse(init.body);requests.push(body);
    const data=body.query.includes("R2Quota")?r2Fixture:chatFixture;
    return {ok:true,json:async()=>({data:{viewer:{accounts:[data]}},errors:null})};
  };
  const context={nowIso:()=>"2026-12-22T19:30:00.000Z"};
  const collect=new Function("fetch","Date","nowIso",helperSource+"\nreturn collectChatAccountQuotaAnalytics;")(mockFetch,Date,context.nowIso);
  const result=await collect("test-token",new Date("2026-12-22T19:30:00.000Z"));
  const chatQuery=requests.find(item=>item.query.includes("ChatQuota"));
  const r2Query=requests.find(item=>item.query.includes("R2Quota"));
  assert.equal(chatQuery.variables.accountTag,"2bd297c0d85af079d1e0f04eb3040086");
  assert.equal(chatQuery.variables.namespaceId,"91b238d13f9f4cbebac52706787e1b87");
  assert.equal(chatQuery.variables.today,"2026-12-22");
  assert.equal(chatQuery.variables.yesterday,"2026-12-21");
  assert.equal(chatQuery.variables.sevenStart,"2026-12-16");
  assert.equal(chatQuery.variables.thirtyStart,"2026-11-23");
  assert.equal(chatQuery.variables.start,"2026-11-23T00:00:00.000Z");
  assert.match(chatQuery.query,/d1Previous:d1AnalyticsAdaptiveGroups/);
  assert.match(chatQuery.query,/d1Seven:d1AnalyticsAdaptiveGroups/);
  assert.match(chatQuery.query,/d1Thirty:d1AnalyticsAdaptiveGroups/);
  assert.equal(r2Query.variables.bucketName,"painel-termo-chat-media");
  assert.equal(result.d1.current.rowsRead,1703);
  assert.equal(result.d1.previous.rowsRead,800);
  assert.equal(result.d1.sevenDays.rowsRead,2800);
  assert.equal(result.d1.sevenDays.averageReadPerDay,400);
  assert.equal(result.d1.sevenDays.peakRead.rowsRead,700);
  assert.equal(result.d1.thirtyDays.averageReadPerDay,100);
  assert.equal(result.workers.current.requests,11);
  assert.equal(result.workers.previous.requests,22);
  assert.equal(result.workers.sevenDays.requests,66);
  assert.equal(result.workers.sevenDays.peak.requests,33);
  assert.equal(result.durableObjects.current.requests,5);
  assert.equal(result.durableObjects.previous.requests,6);
  assert.equal(result.durableObjects.sevenDays.requests,14);
  assert.equal(result.durableObjects.sevenDays.peak.rowsRead,40);
  assert.equal(result.durableObjects.storageBytes,123456);
  assert.equal(result.workers.requests,11);
  assert.equal(result.d1.rowsRead,1703);
  assert.equal(result.r2.classA,35);
  assert.equal(result.r2.storageBytes,3167216);
  assert.equal(result.r2.objectCount,25);
});

test("chat quota panel follows the shared period selector and identifies the independent account",()=>{
  for(const id of ["chatQuotaSection","chatQuotaPeriodCaption","chatQuotaTokenBox","chatQuotaAnalyticsToken","chatD1ReadValue","chatWorkerValue","chatDORequestsValue","chatR2AValue","chatR2BValue","chatKVReadValue","quotaR2AValue"])
    assert.match(page,new RegExp('id="'+id+'"'));
  assert.match(page,/renderChatQuota\(result\.chat/);
  assert.match(page,/quotaActivePeriod==="sevenDays"/);
  assert.match(page,/Ciclo anterior · encerrado em "\+data\.cycle\.startLocal\+/);
  assert.match(page,/quotaActivePeriod=button\.dataset\.quotaPeriod;\s*renderQuotaPeriod\(\);\s*if\(quotaAnalyticsData\)renderChatQuota\(quotaAnalyticsData\.chat\|\|\{\}\)/);
  assert.match(page,/MESMA SELEÇÃO DA CONTA PRINCIPAL/);
  assert.match(page,/COTA SEPARADA/);
  assert.match(page,/chat-quota-section/);
  assert.match(page,/\.saveChatAnalyticsToken\(token\)/);
  assert.match(worker,/setting_key='chat_analytics_token'/);
  assert.match(worker,/collectChatAccountQuotaAnalytics\\(chatCredentials\\.token,now\\)/);
});

test("quota periods keep R2 monthly and storage as latest measurement",()=>{
  assert.match(worker,/collectR2QuotaAnalytics\(token,accountTag,"painel-termo-chat-media",now\)/);
  assert.match(page,/R2 permanece mensal/);
  assert.match(page,/medição/);
});