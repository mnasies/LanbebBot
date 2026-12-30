import { createBot } from '../src/bot/index';
import { botInfo } from './fixtures/telegram';
import assert from 'node:assert/strict';
import type { Api } from 'grammy';
import { createChallenge } from '../src/core/services/challenge';
import { insertInitialCommitments } from '../src/core/models/commitment';
import { findByChallengeAndUser } from '../src/core/models/membership';
import { connectGroup } from '../src/core/services/group-reports';
import { deliverGroupReports } from '../src/bot/group-reports';
import { reportSettings } from '../src/http/group-reports';
import { createReader, readingApi, testReadingDatabases } from './fixtures/mini-app-phase-5';

testReadingDatabases('Group reports require the owner, respect privacy, and claim each scheduled day once',async(t,db)=>{
  const now = new Date('2026-12-01T17:00:00Z');
  t.mock.timers.enable({apis:['Date'],now});
  const owner = await createReader(db,501,'A&B');
  const visitor = await createReader(db,502,'Guest');
  const {id} = await createChallenge(db,{ownerId:owner.id,name:'<Club>',startDate:'2026-12-01',penaltyBirr:10});
  const member = await findByChallengeAndUser(db,id,owner.id);
  await insertInitialCommitments(db,member!.id,[{bookTitle:'Private',totalPages:100,pagesPerDay:10}]);
  const path = '/api/challenges/'+id+'/reports';
  assert.equal((await readingApi(db,visitor,path)).status,404);
  const settings = (body:Record<string,unknown>)=>reportSettings(db,id,owner.id,body,'samplebot');
  const result = await settings({action:'connect'});
  const token = (result.data as {link:string}).link.split('lanbeb_')[1]!;
  assert.equal(await connectGroup(db,token,502,-1,'Fake'),false);
  assert.equal(await connectGroup(db,token,501,-2,'Group'),true);
  assert.equal(await connectGroup(db,token,501,-3,'Replay'),false);
  const save = {action:'save',mode:'encouraging',enabled:true,chat:-2,time:'20:00',timezone:'Africa/Addis_Ababa'};
  assert.equal((await settings({...save,chat:-1})).status,400);
  assert.equal((await settings({...save,timezone:'Bogus/Time'})).status,400);
  assert.equal((await settings(save)).status,200);
  const messages:string[]=[];
  const api = {getMe:async()=>({username:'samplebot'}),sendMessage:async(chat:number,text:string)=>{
    assert.equal(chat,-2);
    messages.push(text);
  }} as unknown as Api;
  assert.equal(await deliverGroupReports(db,api,new Date(+now-60000)),0);
  await Promise.all([deliverGroupReports(db,api,now),deliverGroupReports(db,api,now)]);
  assert.equal(messages.length,1);
  assert.match(messages[0]!,/A&amp;B/);
  assert.match(messages[0]!,/0\/10 pages/);
  assert.doesNotMatch(messages[0]!,/Private/);
  await settings({...save,mode:'summary'});
  assert.equal(await deliverGroupReports(db,api,now,-2),1);
  assert.doesNotMatch(messages[1]!,/A&amp;B|profile_/);
  assert.equal(await deliverGroupReports(db,api,now,-2),0);
  await settings({...save,enabled:false});
  assert.equal(await deliverGroupReports(db,api,new Date(+now+86400000)),0);
  await settings(save);
  await db.run("UPDATE challenges SET status='ended' WHERE id=?",[id]);
  assert.equal(await deliverGroupReports(db,api,new Date(+now+86400000)),0);
});

testReadingDatabases('Group commands check admin status before linking and route reports to the connected chat',async(_t,db)=>{
  const owner = await createReader(db,601,'Reader');
  const {id} = await createChallenge(db,{ownerId:owner.id,name:'Club',startDate:'2026-01-01',penaltyBirr:0});
  const result = await reportSettings(db,id,owner.id,{action:'connect'},botInfo.username);
  const token = new URL((result.data as {link:string}).link).searchParams.get('startgroup');
  const bot = createBot('fixture',db,{botInfo,miniAppUrl:'https://example.com/app/'});
  const from = {id:601,is_bot:false,first_name:'Reader'};
  const replies:string[]=[];
  let admin=false;
  bot.api.config.use(async(_prev,method,payload)=>{
    if (method==='getMe') return {ok:true,result:botInfo};
    if (method==='getChatAdministrators') return {ok:true,result:admin?[{user:from,status:'creator'}]:[]};
    assert.equal(method,'sendMessage');
    replies.push((payload as {text:string}).text);
    return {ok:true,result:true};
  });
  let serial=0;
  async function command(text:string) {
    await bot.handleUpdate({update_id:++serial,message:{message_id:serial,from,date:Math.floor(Date.now()/1000),
      chat:{type:'supergroup',id:-444,title:'Reading'},text,
      entities:[{type:'bot_command',offset:0,length:text.split(' ')[0]!.length}]}});
  }
  await command('/start@'+botInfo.username+' '+token);
  assert.match(replies.at(-1)!,/administrator/);
  admin=true;
  await command('/connect@'+botInfo.username+' '+token);
  assert.match(replies.at(-1)!,/connected/);
  await db.run('UPDATE group_reports SET enabled=1 WHERE challenge_id=?',[id]);
  await command('/report');
  assert.match(replies.at(-1)!,/Club/);
});
