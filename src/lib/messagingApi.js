// Existing MessagingAPI routes, now bound to the active SuperTokens session.
// The private directory intentionally bypasses the former shared CloudFront cache.
import { ScholarsAuthSession } from "./scholarsAuthSession.js";

const ID=/^st:[A-Za-z0-9_-]{1,128}$/;
const API_HOST="gp4uwe25gd.execute-api.us-east-1.amazonaws.com";
const TTL=30000;
const str=value=>typeof value==="string"?value.trim():"";
export const validMessagingId=value=>typeof value==="string"&&ID.test(value);
const error=(message,status=0)=>Object.assign(new Error(message),{status});
function baseUrl(value){
  let url;
  try{url=new URL(str(value));}catch{throw error("Messaging API is not configured.",503);}
  if(url.protocol!=="https:"||url.hostname!==API_HOST||url.username||url.password||url.search||url.hash||url.port||
    !/^\/(?:[A-Za-z0-9_$-]+\/?)?$/.test(url.pathname)){
    throw error("Messaging API configuration requires review.",503);
  }
  return url.toString().replace(/\/+$/,"");
}
export function createMessagingClient({session,base,fetchImpl=globalThis.fetch,now=Date.now}){
  let owner="",generation=0,readyOwner="",readyPending=null;
  const directory=new Map(),inflight=new Map();
  function clearMessagingDirectory(){
    owner="";generation++;readyOwner="";readyPending=null;directory.clear();inflight.clear();
  }
  async function messagingSessionUserId(){
    if(!await session.doesSessionExist()){clearMessagingDirectory();return "";}
    const subject=await session.getUserId();
    const id=typeof subject==="string"?"st:"+subject:"";
    if(!validMessagingId(id)){clearMessagingDirectory();return "";}
    if(owner!==id){clearMessagingDirectory();owner=id;}
    return id;
  }
  async function same(expected){
    if(!validMessagingId(expected)||await messagingSessionUserId()!==expected){
      throw error("Your session changed. Please reopen the dashboard.",401);
    }
  }
  async function http(method,path,body,userId){
    await same(userId);
    if(method==="POST"&&readyOwner!==userId)await requireSecureBackend(userId);
    const token=await session.getAccessToken();
    await same(userId);
    if(typeof token!=="string"||!token)throw error("Your session expired. Please sign in again.",401);
    const root=baseUrl(base);
    const headers={Accept:"application/json",Authorization:"Bearer "+token};
    if(method==="POST")headers["Content-Type"]="application/json";
    const res=await fetchImpl(root+path,{
      method,headers,body:method==="POST"?JSON.stringify(body):undefined,
      credentials:"omit",redirect:"error",cache:"no-store"
    });
    const data=await res.json().catch(()=>null);
    await same(userId);
    if(res.status===401){clearMessagingDirectory();throw error("Your session expired. Please sign in again.",401);}
    if(!res.ok||data?.ok!==true){
      throw error(res.status===403?"This conversation or academic directory is not available to your account.":
        res.status===409?"Message not confirmed. Please try again.":"Messaging is temporarily unavailable. Please try again.",res.status);
    }
    // The legacy Lambda never returned no-store. Refuse its successful reads
    // instead of feeding email-keyed history to the new dock.
    if(!/\bno-store\b/i.test(res.headers?.get("cache-control")||""))throw error("Messaging security update is not yet active.",503);
    return data;
  }
  async function listPeople({userId,scopeKey,role,q=""}){
    await same(userId);
    const scope=str(scopeKey),r=str(role).toLowerCase();
    if(!scope||!["lecturer","student"].includes(r))throw error("Invalid academic directory.",400);
    const key=JSON.stringify([userId,scope,r]);
    const epoch=generation;
    let list=directory.get(key);
    if(!list||list.expires<=now()){
      let job=inflight.get(key);
      if(!job){
        job=(async()=>{
          const data=await http("GET","/api/messaging/people?"+new URLSearchParams({scopeKey:scope,role:r}),undefined,userId);
          if(!Array.isArray(data.people)||data.people.some(p=>!p||!validMessagingId(p.userId)||p.role!==r))throw error("Unexpected directory response.",503);
          if(epoch!==generation||owner!==userId)throw error("Directory refresh interrupted.",503);
          const value={people:data.people,expires:now()+TTL};
          directory.set(key,value);
          return value;
        })();
        inflight.set(key,job);
      }
      try{list=await job;}finally{if(inflight.get(key)===job)inflight.delete(key);}
    }
    await same(userId);
    const term=str(q).toLowerCase();
    return {ok:true,people:list.people.filter(p=>!term||str(p.fullName).toLowerCase().includes(term))};
  }
  async function listThreads({userId}){
    const data=await http("GET","/api/messaging/threads?"+new URLSearchParams({userId}),undefined,userId);
    if(!Array.isArray(data.threads)||data.threads.some(t=>!t||!validMessagingId(t.otherUserId)||t.schemaVersion!==2||!validThread(t.threadId,userId)||t.threadId!=="dm2#"+[userId,t.otherUserId].sort().join("#")))throw error("Unexpected conversation list.",503);
    if(owner===userId)readyOwner=userId;
    return data;
  }
  async function requireSecureBackend(userId){
    await same(userId);
    if(readyOwner===userId)return;
    if(!readyPending){
      const job=listThreads({userId});
      readyPending=job;
      try{await job;}finally{if(readyPending===job)readyPending=null;}
    }else await readyPending;
    await same(userId);
    if(readyOwner!==userId)throw error("Messaging security update is not yet active.",503);
  }
  function validThread(threadId,userId){
    const parts=str(threadId).split("#");
    return parts.length===3&&parts[0]==="dm2"&&validMessagingId(parts[1])&&validMessagingId(parts[2])&&parts[1]<parts[2]&&parts.slice(1).includes(userId);
  }
  async function getConversation({userId,threadId,limit=50,cursor=""}){
    if(!validThread(threadId,userId))throw error("Invalid conversation.",403);
    const params=new URLSearchParams({threadId,limit:String(limit)});
    if(cursor)params.set("cursor",cursor);
    const data=await http("GET","/api/messaging/conversation?"+params,undefined,userId);
    if(!Array.isArray(data.messages)||data.messages.some(m=>!m||m.schemaVersion!==2||m.threadId!==threadId||
      !validMessagingId(m.fromUserId)||!validMessagingId(m.toUserId)||![m.fromUserId,m.toUserId].includes(userId)||
      "dm2#"+[m.fromUserId,m.toUserId].sort().join("#")!==threadId))throw error("Unexpected conversation response.",503);
    return data;
  }
  async function sendMessage(payload){
    const {fromUserId,toUserId,scopeKey,text,attachments}=payload||{};
    if(!validMessagingId(fromUserId)||!validMessagingId(toUserId)||fromUserId===toUserId)throw error("Invalid message recipient.",400);
    const data=await http("POST","/api/messaging/message",{fromUserId,toUserId,scopeKey,text,attachments},fromUserId);
    if(data.threadId!=="dm2#"+[fromUserId,toUserId].sort().join("#")||!str(data.messageId))throw error("Message not confirmed.",503);
    return data;
  }
  async function markRead({userId,threadId}){
    if(!validThread(threadId,userId))throw error("Invalid conversation.",403);
    return http("POST","/api/messaging/markRead",{userId,threadId},userId);
  }
  async function heartbeatPresence({userId,scopeKey}){
    return http("POST","/api/messaging/presence/heartbeat",{userId,scopeKey},userId);
  }
  async function getPresence({userId,userIds=[]}){
    await same(userId);
    const ids=[...new Set(Array.isArray(userIds)?userIds.filter(validMessagingId):[])].slice(0,100);
    if(!ids.length)return {ok:true,presence:{}};
    return http("GET","/api/messaging/presence?"+new URLSearchParams({userIds:ids.join(",")}),undefined,userId);
  }
  return {messagingSessionUserId,clearMessagingDirectory,listPeople,listThreads,getConversation,sendMessage,markRead,heartbeatPresence,getPresence};
}
const client=createMessagingClient({session:ScholarsAuthSession,base:import.meta.env?.VITE_MESSAGING_API_BASE});
export const {messagingSessionUserId,clearMessagingDirectory,listPeople,listThreads,getConversation,sendMessage,markRead,heartbeatPresence,getPresence}=client;
