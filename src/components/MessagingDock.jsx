// src/components/MessagingDock.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getConversation,
  listPeople,
  listThreads,
  markRead,
  sendMessage,
  heartbeatPresence,
  getPresence,
  messagingSessionUserId,
  clearMessagingDirectory,
  validMessagingId,
} from "../lib/messagingApi";
import AttachmentUploader from "./upload/AttachmentUploader";


function safeParse(json) {
  try {
    return JSON.parse(json || "");
  } catch {
    return null;
  }
}

/* ---------------- Helpers ---------------- */
function safeStr(x) {
  return String(x || "").trim();
}

function avatarFromPerson(p = {}) {
  return (
    safeStr(p.otherAvatarUrl) ||
    safeStr(p.avatarUrl) ||
    safeStr(p.photoUrl) ||
    safeStr(p.photoURL) ||
    safeStr(p.profilePhotoUrl) ||
    safeStr(p.profilePhoto) ||
    safeStr(p.user?.photoUrl) ||
    safeStr(p.profile?.photoUrl) ||
    ""
  );
}

function normalizeUserId(x) {
  const s=safeStr(x);
  return validMessagingId(s)?s:"";
}

function makeScopeKey(me) {
  return safeStr(me?.scopeKey);
}
// ✅ map a person to their thread row (to show unread dot per person)
function threadForPerson(threads, personUserId) {
  const target = normalizeUserId(personUserId);
  return (threads || []).find((t) => normalizeUserId(t?.otherUserId) === target) || null;
}

function isImageAttachment(a) {
  const ct = String(a?.contentType || a?.mime || "").toLowerCase();
  const url = String(a?.url || "").toLowerCase();
  const name = String(a?.name || a?.fileName || "").toLowerCase();

  if (ct.startsWith("image/")) return true;
  return (
    url.match(/\.(png|jpe?g|gif|webp|bmp|svg)(\?|#|$)/) ||
    name.match(/\.(png|jpe?g|gif|webp|bmp|svg)$/)
  );
}

function messageKey(m) {
  return safeStr(m?.messageId || m?.sk || "");
}

function sortPeopleWithUnreadFirst(arr, threads) {
  const list = Array.isArray(arr) ? arr.slice() : [];

  return list.sort((a, b) => {
    const ta = threadForPerson(threads, a?.userId || a?.email);
    const tb = threadForPerson(threads, b?.userId || b?.email);

    const ua = Number(ta?.unreadCount || 0);
    const ub = Number(tb?.unreadCount || 0);

    if (ua > 0 && ub <= 0) return -1;
    if (ub > 0 && ua <= 0) return 1;

    const la = Number(ta?.lastAt || ta?.updatedAt || 0);
    const lb = Number(tb?.lastAt || tb?.updatedAt || 0);
    if (lb !== la) return lb - la;

    return safeStr(a?.fullName).localeCompare(safeStr(b?.fullName));
  });
}

function resolveDisplayRole({ mine, myRole, me, active, roleByUserId }) {
  if (mine) {
    if (myRole === "lecturer") return "Lecturer";
    return "Student";
  }

  const activeRole = safeStr(active?.otherRole).toLowerCase();
  if (activeRole === "lecturer") return "Lecturer";
  if (activeRole === "student") return "Student";

  const otherId = normalizeUserId(active?.otherUserId);
  const mapped = safeStr(roleByUserId?.get(otherId)).toLowerCase();
  if (mapped === "lecturer") return "Lecturer";
  if (mapped === "student") return "Student";

  if (myRole === "lecturer") return "Student";
  return "Lecturer";
}

function resolveHeaderSubtitle({ myRole, active, roleByUserId }) {
  const activeRole = safeStr(active?.otherRole).toLowerCase();
  const otherId = normalizeUserId(active?.otherUserId);
  const mapped = safeStr(roleByUserId?.get(otherId)).toLowerCase();
  const role = activeRole || mapped;

  if (role === "student") return safeStr(active?.otherProgram) || "Student";
  if (role === "lecturer") return "Lecturer";

  return myRole === "lecturer"
    ? safeStr(active?.otherProgram) || "Student"
    : "Lecturer";
}



// Messaging badges use only the latest authorized directory response. The
// visual styling matches the existing feed badges without changing their store.
function MessagingLecturerBadges({record}) {
  if(record?.role!=="lecturer"||!validMessagingId(record.userId)||record.authorId!==record.userId.slice(3))return null;
  return (
    <>
      {record.authorVerifiedLecturer===true&&(
        <span role="img" aria-label="Administrator verified lecturer" title="Administrator verified lecturer"
          className="ml-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 align-middle text-[10px] font-bold leading-none text-white">✓</span>
      )}
      {record.authorCommunityVerifiedLecturer===true&&(
        <span role="img" aria-label="Community verified lecturer" title="Community verified lecturer — 10 student confirmations"
          className="ml-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-green-600 align-middle text-[10px] font-bold leading-none text-white">✓</span>
      )}
    </>
  );
}

export default function MessagingDock({me, workspace}) {
  const accountKey=JSON.stringify([safeStr(me?.email),safeStr(me?.role),makeScopeKey(me),safeStr(me?.userId)]);
  const [auth,setAuth]=useState({key:"",id:""});
  const boundAccount=useRef({key:"",id:"",invalid:false});
  useEffect(()=>{
    let live=true,sequence=0;
    clearMessagingDirectory();
    const check=async()=>{
      const n=++sequence;
      let id="";
      try{id=await messagingSessionUserId();}catch{}
      if(!live||n!==sequence)return;
      let stored;
      try{
        stored=[safeParse(sessionStorage.getItem("currentUser")),safeParse(localStorage.getItem("currentUser"))]
          .find(u=>safeStr(u?.email).toLowerCase()===safeStr(me?.email).toLowerCase()&&
            (safeStr(u?.supertokensUserId)||safeStr(u?.profile?.supertokensUserId)));
      }catch{}
      const subject=safeStr(stored?.supertokensUserId||stored?.profile?.supertokensUserId||me?.userId);
      const expected=subject.startsWith("st:")?subject:"st:"+subject;
      if(boundAccount.current.key!==accountKey)boundAccount.current={key:accountKey,id:"",invalid:false};
      const bound=boundAccount.current;
      if((id&&(!validMessagingId(expected)||expected!==id))||(bound.id&&bound.id!==id))bound.invalid=true;
      if(id&&!bound.id)bound.id=id;
      if(bound.invalid)id="";
      setAuth(prev=>prev.key===accountKey&&prev.id===id?prev:{key:accountKey,id});
    };
    void check();
    const visible=()=>{if(document.visibilityState==="visible")void check();};
    window.addEventListener("focus",visible);
    document.addEventListener("visibilitychange",visible);
    return ()=>{
      live=false;
      window.removeEventListener("focus",visible);
      document.removeEventListener("visibilitychange",visible);
      clearMessagingDirectory();
    };
  },[accountKey]);
  if(auth.key!==accountKey||!validMessagingId(auth.id))return null;
  return <MessagingDockSession key={accountKey+"|"+auth.id} me={me} userId={auth.id} workspace={workspace}
    onInvalidSession={()=>{boundAccount.current.invalid=true;clearMessagingDirectory();setAuth({key:accountKey,id:""});}} />;
}

function MessagingDockSession({me,userId,onInvalidSession,workspace}) {
  const myRole=safeStr(me?.role);
  const scopeKey=makeScopeKey(me);
  const [localOpen,setOpen]=useState(false);
  const open=workspace ? workspace.active : localOpen;
  const [tab,setTab]=useState("focused");
  const [q,setQ]=useState("");
  const [people,setPeople]=useState([]);
  const [roleByUserId,setRoleByUserId]=useState(()=>new Map());
  const [badgeById,setBadgeById]=useState(()=>new Map());
  const [presenceByUserId,setPresenceByUserId]=useState({});
  const [threads,setThreads]=useState([]);
  const [active,setActive]=useState(null);
  const [msgs,setMsgs]=useState([]);
  const [chatRequested,setChatOpen]=useState(false);
  const chatOpen=workspace ? workspace.active && chatRequested : chatRequested;
  const [attachOpen,setAttachOpen]=useState(false);
  const [msgText,setMsgText]=useState("");
  const [composerExpanded,setComposerExpanded]=useState(false);
  const [composerAttachments,setComposerAttachments]=useState([]);
  const [attUrl,setAttUrl]=useState("");
  const [attName,setAttName]=useState("");
  const [sending,setSending]=useState(false);
  const [directoryError,setDirectoryError]=useState("");
  const [chatError,setChatError]=useState("");
  const messagesScrollRef=useRef(null);
  const messageRefs=useRef(new Map());
  const pendingScrollMessageIdRef=useRef("");
  const alive=useRef(true);
  const activeRef=useRef(null);
  const threadsRef=useRef([]);
  const peopleRef=useRef([]);
  const selection=useRef(0);
  const threadSequence=useRef(0);
  const directorySequence=useRef(new Map());
  const conversationSequence=useRef(0);
  const threadsPending=useRef(null);
  const presenceBusy=useRef(false);
  const sendBusy=useRef(false);
  const listRole=myRole==="lecturer"?"student":tab==="other"?"student":"lecturer";
  const viewRef=useRef({open,chatOpen,listRole});
  viewRef.current={open,chatOpen,listRole};
  function normalizeProgramSearch(value) {
    return safeStr(value)
      .toLowerCase()
      .replace(/\bb\.?a\.?\b/g, "bachelor arts")
      .replace(/\bb\.?sc\.?\b/g, "bachelor science")
      .replace(/\bb\.?com\.?\b/g, "bachelor commerce")
      .replace(/\bm\.?a\.?\b/g, "master arts")
      .replace(/\bm\.?sc\.?\b/g, "master science")
      .replace(/\bph\.?d\.?\b/g, "phd")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\b(in|of|the|and)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function matchesMessagingSearch(person, query) {
    const term = safeStr(query).toLowerCase().trim();

    if (!term) return true;

    if (safeStr(person.fullName).toLowerCase().includes(term)) {
      return true;
    }

    if (person.role !== "student") return false;

    const program = normalizeProgramSearch(person.program);
    const search = normalizeProgramSearch(term);

    if (!program || !search) return false;

    const words = program.split(" ");

    return search.split(" ").every(word =>
      words.some(programWord => programWord.startsWith(word))
    );
  }

  const visiblePeople=useMemo(()=>sortPeopleWithUnreadFirst(
    people.filter(p=>p.role===listRole&&matchesMessagingSearch(p,q)),threads
  ),[people,listRole,q,threads]);
  useEffect(()=>{
    alive.current=true;
    return ()=>{
      alive.current=false;
      selection.current++;
      threadSequence.current++;
      conversationSequence.current++;
      for(const [role,n] of directorySequence.current)directorySequence.current.set(role,n+1);
      threadsPending.current=null;
    };
  },[]);
  function failure(err){
    if(err?.status===401&&alive.current){
      activeRef.current=null;threadsRef.current=[];peopleRef.current=[];
      selection.current++;conversationSequence.current++;threadSequence.current++;
      setMsgs([]);setThreads([]);setPeople([]);setActive(null);setChatOpen(false);
      setMsgText("");setComposerAttachments([]);setAttName("");setAttUrl("");
      onInvalidSession();
      return true;
    }
    return false;
  }
  function replaceActive(value){
    activeRef.current=value;
    setActive(value);
  }
  function current(n,peer){
    return alive.current&&selection.current===n&&activeRef.current?.otherUserId===peer;
  }
  function clearDraft(){
    setMsgText("");setAttUrl("");setAttName("");setComposerAttachments([]);setAttachOpen(false);
  }
  function closeChat(){
    selection.current++;
    conversationSequence.current++;
    replaceActive(null);
    setChatOpen(false);setMsgs([]);setChatError("");
    messageRefs.current=new Map();pendingScrollMessageIdRef.current="";
    clearDraft();
  }
  async function refreshThreads(force=false){
    if(!alive.current||!validMessagingId(userId)||!scopeKey)return [];
    if(threadsPending.current&&!force)return threadsPending.current;
    const n=++threadSequence.current;
    const task=(async()=>{
      try{
        const data=await listThreads({userId});
        const rows=data.threads||[];
        if(alive.current&&threadSequence.current===n){
          threadsRef.current=rows;setThreads(rows);
        }
        return rows;
      }catch(err){if(alive.current&&threadSequence.current===n)failure(err);throw err;}
    })();
    threadsPending.current=task;
    try{return await task;}finally{if(threadsPending.current===task)threadsPending.current=null;}
  }
  async function refreshPeople(role=viewRef.current.listRole){
    if(!alive.current||!scopeKey||!role)return;
    const n=(directorySequence.current.get(role)||0)+1;
    directorySequence.current.set(role,n);
    try{
      const data=await listPeople({userId,scopeKey,role});
      if(!alive.current||directorySequence.current.get(role)!==n)return;
      const rows=(data.people||[]).filter(p=>p.userId!==userId);
      setRoleByUserId(old=>{
        const next=new Map(old);
        for(const p of rows)next.set(p.userId,p.role);
        return next;
      });
      if(role==="lecturer")setBadgeById(new Map(rows.map(p=>[p.userId,p])));
      if(viewRef.current.open&&viewRef.current.listRole===role){
        peopleRef.current=rows;setPeople(rows);setDirectoryError("");
      }
    }catch(err){
      if(alive.current&&directorySequence.current.get(role)===n&&!failure(err)){
        if(role==="lecturer")setBadgeById(new Map());
        if(viewRef.current.open&&viewRef.current.listRole===role){
          peopleRef.current=[];setPeople([]);setDirectoryError("Messaging directory is temporarily unavailable.");
        }
      }
    }
  }
  async function refreshPresence(){
    if(!alive.current||presenceBusy.current||document.visibilityState==="hidden")return;
    presenceBusy.current=true;
    try{
      const ids=[userId,activeRef.current?.otherUserId,
        ...peopleRef.current.map(p=>p.userId),...threadsRef.current.map(t=>t.otherUserId)].filter(validMessagingId);
      const data=await getPresence({userId,userIds:[...new Set(ids)].slice(0,100)});
      if(alive.current)setPresenceByUserId(data.presence||{});
    }catch(err){failure(err);}finally{presenceBusy.current=false;}
  }
  async function loadMessages(threadId,n,peer,unreadCount=0){
    const req=++conversationSequence.current;
    try{
      const data=await getConversation({userId,threadId,limit:50});
      if(!current(n,peer)||conversationSequence.current!==req)return false;
      const incoming=data.messages||[];
      if(unreadCount>0&&incoming.length){
        const ordered=incoming.slice().reverse();
        pendingScrollMessageIdRef.current=messageKey(ordered.slice(-unreadCount).at(-1));
      }
      setMsgs(incoming);setChatError("");
      return true;
    }catch(err){
      if(current(n,peer)&&conversationSequence.current===req&&!failure(err)){
        if(err?.status===404){replaceActive({...activeRef.current,threadId:""});setMsgs([]);}
        else setChatError("Conversation could not be loaded. Please try again.");
      }
      return false;
    }
  }
  async function openChat(person){
    const peer=normalizeUserId(person?.userId);
    if(!peer||peer===userId)return;
    const n=++selection.current;
    conversationSequence.current++;
    if(activeRef.current?.otherUserId!==peer)clearDraft();
    setChatOpen(true);setChatError("");setAttachOpen(false);setMsgs([]);
    messageRefs.current=new Map();pendingScrollMessageIdRef.current="";
    const chosen={threadId:"",otherUserId:peer,otherName:safeStr(person.fullName),
      otherAvatarUrl:avatarFromPerson(person),otherProgram:safeStr(person.program),
      otherRole:safeStr(person.role),selection:n};
    replaceActive(chosen);
    let rows;
    try{rows=await refreshThreads();}catch{rows=threadsRef.current;}
    if(!current(n,peer))return;
    const existing=rows.find(t=>t.otherUserId===peer);
    if(!existing?.threadId||activeRef.current?.threadId)return;
    replaceActive({...existing,...chosen,threadId:existing.threadId});
    const loaded=await loadMessages(existing.threadId,n,peer,Number(existing.unreadCount||0));
    if(loaded&&current(n,peer)){
      try{await markRead({userId,threadId:existing.threadId});await refreshThreads(true);}catch(err){failure(err);}
    }
  }
  async function handleSend(){
    const selected=activeRef.current;
    if(!selected||sendBusy.current)return;
    const n=selection.current,peer=selected.otherUserId,text=safeStr(msgText);
    const files=Array.isArray(composerAttachments)?composerAttachments.slice():[];
    const url=safeStr(attUrl);
    if(url)files.push({url,name:safeStr(attName)||"attachment"});
    if(!text&&!files.length)return;
    if(files.length>5){setChatError("Please attach no more than five files or links.");return;}
    sendBusy.current=true;setSending(true);setChatError("");
    try{
      const result=await sendMessage({fromUserId:userId,toUserId:peer,scopeKey,text,attachments:files});
      if(current(n,peer)){
        clearDraft();
        replaceActive({...activeRef.current,threadId:result.threadId});
        await loadMessages(result.threadId,n,peer);
      }
      if(alive.current)await refreshThreads(true).catch(()=>{});
    }catch(err){
      if(!failure(err)&&current(n,peer))setChatError(err?.message||"Message not sent. Please try again.");
    }finally{
      sendBusy.current=false;
      if(alive.current)setSending(false);
    }
  }
  // A first incoming message may create a thread while an empty chat is open.
  useEffect(()=>{
    if(!chatOpen||!active||active.threadId)return;
    const match=threads.find(t=>t.otherUserId===active.otherUserId);
    if(!match?.threadId)return;
    const n=selection.current,peer=active.otherUserId;
    replaceActive({...active,threadId:match.threadId});
    void (async()=>{
      if(await loadMessages(match.threadId,n,peer,Number(match.unreadCount||0))&&current(n,peer)&&Number(match.unreadCount||0)>0){
        try{await markRead({userId,threadId:match.threadId});await refreshThreads(true);}catch(err){if(current(n,peer))failure(err);}
      }
    })();
  },[chatOpen,active?.otherUserId,active?.threadId,threads]);
  // Unread counts use the server's participant roles on thread rows. No
  // directory requests occur on the 6-/12-second thread polling cycle.
  useEffect(()=>{
    let stopped=false;
    const tick=()=>{if(!stopped&&document.visibilityState!=="hidden")void refreshThreads().catch(()=>{});};
    tick();
    const timer=setInterval(tick,open?6000:12000);
    document.addEventListener("visibilitychange",tick);
    return ()=>{stopped=true;clearInterval(timer);document.removeEventListener("visibilitychange",tick);};
  },[userId,open]);

  // The private directory is fetched only while useful, with 30-second
  // in-memory cache/deduplication and local name search.
  useEffect(()=>{
    if(!open&&!chatOpen)return;
    let stopped=false;
    const tick=()=>{
      if(stopped||document.visibilityState==="hidden")return;
      if(open)void refreshPeople(listRole);
      if(chatOpen&&activeRef.current?.otherRole==="lecturer"&&(!open||listRole!=="lecturer"))void refreshPeople("lecturer");
    };
    tick();
    const timer=setInterval(tick,30000);
    document.addEventListener("visibilitychange",tick);
    return ()=>{stopped=true;clearInterval(timer);document.removeEventListener("visibilitychange",tick);};
  },[open,chatOpen,listRole,active?.otherUserId]);
  useEffect(()=>{
    const threadId=active?.threadId,peer=active?.otherUserId,n=selection.current;
    if(!chatOpen||!threadId)return;
    let stopped=false,busy=false;
    const tick=async()=>{
      if(stopped||busy||!current(n,peer)||document.visibilityState==="hidden")return;
      busy=true;
      try{await loadMessages(threadId,n,peer);}finally{busy=false;}
    };
    const timer=setInterval(tick,4000);
    return ()=>{stopped=true;clearInterval(timer);};
  },[chatOpen,active?.threadId,active?.otherUserId]);
  useEffect(()=>{
    if(open||chatOpen)void refreshPresence();
  },[open,chatOpen,people,active?.otherUserId]);
  useEffect(()=>{
    let stopped=false,busy=false;
    const run=async()=>{
      if(stopped||busy||!scopeKey||document.visibilityState==="hidden")return;
      busy=true;
      try{
        const result=await heartbeatPresence({userId,scopeKey});
        if(stopped||!alive.current)return;
        setPresenceByUserId(prev=>({...prev,[userId]:{isOnline:true,lastSeenAt:result.lastSeenAt}}));
        if(viewRef.current.open||viewRef.current.chatOpen)await refreshPresence();
      }catch(err){failure(err);}finally{busy=false;}
    };
    void run();
    const timer=setInterval(run,60000);
    document.addEventListener("visibilitychange",run);
    return ()=>{stopped=true;clearInterval(timer);document.removeEventListener("visibilitychange",run);};
  },[userId,scopeKey]);


  /* ✅ ADD THIS EFFECT RIGHT HERE (auto-scroll to newest unread message) */
useEffect(() => {
  const targetId = pendingScrollMessageIdRef.current;
  if (!targetId) return;

  const el = messageRefs.current.get(targetId);
  if (el && typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    pendingScrollMessageIdRef.current = "";
  }
}, [msgs]);

  const unseen = useMemo(() => {
    return (threads || []).reduce((acc, t) => acc + (t.unreadCount || 0), 0);
  }, [threads]);

  const unreadByOtherId = useMemo(() => {
  const map = new Map();

  for (const t of threads || []) {
    const otherId = normalizeUserId(t?.otherUserId);
    const c = Number(t?.unreadCount || 0);
    if (!otherId || c <= 0) continue;
    map.set(otherId, c);
  }

  return map;
}, [threads]);

const unreadCountsByRole = useMemo(() => {
  let lecturers = 0;
  let students = 0;

  for (const t of threads || []) {
    const c = Number(t?.unreadCount || 0);
    if (c <= 0) continue;

    const otherId = normalizeUserId(t?.otherUserId);
    if (!otherId) continue;

    const r = t.otherRole || roleByUserId.get(otherId);

    if (r === "student") students += c;
    else if (r === "lecturer") lecturers += c;
    else {
      // fallback: if role not found, keep it under lecturers
      lecturers += c;
    }
  }

  return { lecturers, students };
}, [threads, roleByUserId]);

// ✅ ADD THESE TWO HELPERS RIGHT HERE
function isOnlineNow(id) {
  const row = presenceByUserId?.[normalizeUserId(id)];
  return Boolean(row?.isOnline);
}

function myOnlineNow() {
  return isOnlineNow(userId);
}


  if (!userId || !myRole || !scopeKey) return null;

  return (
      /*<div className="fixed bottom-4 right-[160px] z-50">*/
     
      <div className={workspace?.active ? "mx-auto flex w-full max-w-[1040px] min-w-0 flex-col gap-3 px-3 pb-8 pt-4 sm:px-5 lg:flex-row-reverse lg:items-start" : "fixed bottom-4 right-3 sm:right-[160px] z-50"}>
      {/* collapsed pill */}
      {!open && (
        <button
          onClick={() => workspace ? workspace.open() : setOpen(true)}
          /*className="flex items-center gap-2 rounded-full bg-white shadow-lg border border-slate-200 px-3 py-2"*/
          className="flex items-center gap-2 rounded-full bg-white shadow-lg border border-slate-200 px-3 py-2 max-sm:mr-[64px]"
        >
          {/*<div className="w-7 h-7 rounded-full bg-slate-200 overflow-hidden">
            {me?.avatarUrl ? (
              <img src={me.avatarUrl} alt="" className="w-full h-full object-cover" />
            ) : null}
          </div>*/}
          <div className="relative w-7 h-7 rounded-full bg-slate-200 overflow-hidden">
  {me?.avatarUrl ? (
    <img src={me.avatarUrl} alt="" className="w-full h-full object-cover" />
  ) : null}
  <span
    className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
      /*isOnline(userId) ? "bg-green-500" : "bg-slate-300"*/
      myOnlineNow() ? "bg-emerald-500" : "bg-slate-300"
    }`}
  />
</div>
          <span className="font-semibold">Messaging</span>
          {/*{unseen > 0 && <span className="ml-1 w-2 h-2 rounded-full bg-emerald-600" />}*/}
          {unseen > 0 ? (
  <span className="ml-2 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[11px] font-semibold">
    {unseen}
  </span>
) : null}

          <span className="ml-2 text-slate-500">▲</span>
        </button>
      )}

      {/* expanded tray: list-only dock */}
      {open && (
        /*<div className="w-[320px] h-[540px] bg-white shadow-2xl border border-slate-200 rounded-xl overflow-hidden flex flex-col">*/
        /*<div className="w-[320px] max-w-[calc(100vw-24px)] h-[min(540px,calc(100vh-110px))] bg-white shadow-2xl border border-slate-200 rounded-xl overflow-hidden flex flex-col">*/
        <div className={workspace?.active ? ("w-full lg:w-[320px] lg:shrink-0 h-[min(540px,calc(100dvh-150px))] bg-white shadow-2xl border border-slate-200 rounded-xl overflow-hidden flex-col " + (chatOpen && active ? "hidden lg:flex" : "flex")) : "w-[calc(100vw-24px)] sm:w-[320px] h-[min(540px,calc(100vh-110px))] bg-white shadow-2xl border border-slate-200 rounded-xl overflow-hidden flex flex-col"}>
          {/* header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200">
            <div className="flex items-center gap-2">
              {/*<div className="w-7 h-7 rounded-full bg-slate-200 overflow-hidden">
                {me?.avatarUrl ? (
                  <img src={me.avatarUrl} alt="" className="w-full h-full object-cover" />
                ) : null}
              </div>*/}
              <div className="relative w-7 h-7 rounded-full bg-slate-200 overflow-hidden">
  {me?.avatarUrl ? (
    <img src={me.avatarUrl} alt="" className="w-full h-full object-cover" />
  ) : null}
  <span
    className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
      myOnlineNow() ? "bg-emerald-500" : "bg-slate-300"
    }`}
  />
</div>
              <div className="font-semibold">Messaging</div>
              {unseen > 0 && <span className="w-2 h-2 rounded-full bg-emerald-600" />}
            </div>

            <button
              onClick={() => workspace ? workspace.close() : setOpen(false)}
              className="text-slate-600 hover:text-slate-900"
              title="Close"
            >
              ▼
            </button>
          </div>

          {/* search */}
          <div className="p-3 border-b border-slate-100">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              /*placeholder={`Search ${otherRole} by name`}*/
              placeholder={listRole === "student" ? "Search student by name or program" : `Search ${listRole} by name`}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none"
            />
          </div>

          
<div className="flex border-b border-slate-100">
  <button
    onClick={() => setTab("focused")}
    className={`flex-1 py-2 text-sm flex items-center justify-center gap-2 ${
      tab === "focused"
        ? "font-semibold border-b-2 border-emerald-600"
        : "text-slate-500"
    }`}
  >
    {myRole === "student" ? "Lecturers" : "Students"}

    {myRole === "student" && unreadCountsByRole.lecturers > 0 ? (
      <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[11px] font-semibold">
        {unreadCountsByRole.lecturers}
      </span>
    ) : null}
  </button>

  <button
    onClick={() => setTab("other")}
    className={`flex-1 py-2 text-sm flex items-center justify-center gap-2 ${
      tab === "other"
        ? "font-semibold border-b-2 border-emerald-600"
        : "text-slate-500"
    }`}
  >
    {myRole === "student" ? "Students" : "Other"}

    {myRole === "student" && unreadCountsByRole.students > 0 ? (
      <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[11px] font-semibold">
        {unreadCountsByRole.students}
      </span>
    ) : null}
  </button>
</div>

          {/* list area */}
          <div className="flex-1 min-h-0 overflow-auto">
            

            <div className="px-3 pt-4 pb-2 text-xs font-semibold text-slate-500">
              {/*{otherRole === "lecturer" ? "Lecturers" : "Students"}*/}
              {listRole === "lecturer" ? "Lecturers" : "Students"}
            </div>

            {directoryError && <div role="alert" className="px-3 py-2 text-sm text-slate-500">{directoryError}</div>}
            {visiblePeople.map((p) => {
              const t = threadForPerson(threads, p.userId || p.email);
              const hasUnread = (t?.unreadCount || 0) > 0;

              return (
                <button
                  key={p.userId || p.email}
                  onClick={() => openChat(p)}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 border-b border-slate-100"
                >
                  <div className="flex items-center gap-2">
                    {/*<div className="relative w-9 h-9 rounded-full bg-slate-200 overflow-hidden shrink-0">
                      {p.avatarUrl ? (
                        <img
                          src={p.avatarUrl}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      ) : null}

                      {/* ✅ unread dot */}
                      {/*{hasUnread ? (
                        <span className="absolute -right-0.5 -top-0.5 w-3 h-3 rounded-full bg-emerald-600 border-2 border-white" />
                      ) : null}
                    </div>*/}
                    <div className="relative w-9 h-9 rounded-full bg-slate-200 overflow-hidden shrink-0">
  {/*{p.avatarUrl ? (
    <img
      src={p.avatarUrl}*/}
      {avatarFromPerson(p) ? (
  <img
    src={avatarFromPerson(p)}
      alt=""
      className="w-full h-full object-cover"
    />
  ) : null}

  {hasUnread ? (
    <span className="absolute -right-0.5 -top-0.5 w-3 h-3 rounded-full bg-emerald-600 border-2 border-white" />
  ) : null}

  <span
    className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
      /*isOnline(p.userId || p.email) ? "bg-green-500" : "bg-slate-300"*/
      isOnlineNow(p.userId || p.email) ? "bg-emerald-500" : "bg-slate-300"
    }`}
  />
</div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        {/*<div className="font-semibold truncate">{p.fullName}</div>*/}
                        {(() => {
  const pid = normalizeUserId(p.userId || p.email);
  const c = unreadByOtherId.get(pid) || 0;

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center font-semibold"><span className="truncate">{p.fullName}</span><MessagingLecturerBadges record={p} /></div>

      {c > 0 ? (
        <span className="shrink-0 inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-emerald-600" />
          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[11px] font-semibold flex items-center justify-center">
            {c}
          </span>
        </span>
      ) : null}
    </div>
  );
})()}
  </div>

                      {/* Optional: show last message preview if exists, otherwise program */}
                      <div className="text-xs text-slate-500 truncate">
                        {t?.lastText ? t.lastText : (p.program || "")}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}

            {visiblePeople.length === 0 && !directoryError && (
              <div className="px-3 py-2 text-sm text-slate-500">No results.</div>
            )}
          </div>
        </div>
      )}

      {/* separate chat window next to dock (LinkedIn-style) */}
      {chatOpen && active && (
        /*<div className="fixed bottom-4 right-[485px] z-50 w-[650px] h-[540px] bg-white shadow-2xl border border-slate-200 rounded-xl overflow-hidden flex flex-col">*/
        <div className={workspace?.active ? "w-full min-w-0 lg:flex-1 h-[min(540px,calc(100dvh-150px))] bg-white shadow-2xl border border-slate-200 rounded-xl overflow-hidden flex flex-col" : "fixed bottom-3 left-3 right-3 sm:bottom-4 sm:left-auto sm:right-[485px] z-50 w-auto sm:w-[650px] h-[calc(100vh-205px)] sm:h-[540px] bg-white shadow-2xl border border-slate-200 rounded-xl overflow-hidden flex flex-col"}>
        
          {/* chat header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200">
            <div className="flex items-center gap-2 min-w-0">
              {/*<div className="w-9 h-9 rounded-full bg-slate-200 overflow-hidden shrink-0">
                {active.otherAvatarUrl || active.avatarUrl ? (
                  <img
                    src={active.otherAvatarUrl || active.avatarUrl}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full" />
                )}
              </div>*/}
              <div className="relative w-9 h-9 rounded-full bg-slate-200 overflow-hidden shrink-0">
  {/*{active.otherAvatarUrl || active.avatarUrl ? (
    <img
      src={active.otherAvatarUrl || active.avatarUrl}
      alt=""
      className="w-full h-full object-cover"
    />
  ) : (
    <div className="w-full h-full" />
  )}*/}
  {active.otherAvatarUrl || active.avatarUrl ? (
  <img
    src={avatarFromPerson(active)}
    alt=""
    className="w-full h-full object-cover"
  />
) : (
  <div className="w-full h-full" />
)}

  <span
    className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
      /*isOnline(active.otherUserId) ? "bg-green-500" : "bg-slate-300"*/
      isOnlineNow(active?.otherUserId) ? "bg-emerald-500" : "bg-slate-300"
    }`}
  />
</div>



              <div className="min-w-0">
                <div className="flex min-w-0 items-center font-semibold"><span className="truncate">{active.otherName || "Conversation"}</span><MessagingLecturerBadges record={badgeById.get(active.otherUserId)} /></div>
                
                  <div className="text-xs text-slate-500 truncate">
                  {resolveHeaderSubtitle({ myRole, active, roleByUserId })}
                </div>

              </div>
            </div>

            <button
              onClick={closeChat}
              className="text-slate-600 hover:text-slate-900"
              title="Close chat"
            >
              ✕
            </button>
          </div>

          {/* messages (LinkedIn rows, not bubbles) */}
            <div
            ref={messagesScrollRef}
            /*className="flex-1 min-h-0 overflow-auto px-2 py-3 space-y-4">*/
           className="flex-1 min-h-0 overflow-auto px-2 py-3 pb-4 sm:pb-3 space-y-4">
            {msgs.length === 0 ? (
              <div className="text-sm text-slate-500">
                No messages yet. Send the first message to start this conversation.
              </div>
            ) : (
              msgs
                .slice()
                .reverse()
                .map((m) => {
                  const mine = normalizeUserId(m?.fromUserId) === userId;

                  return (
                    
                     <div
                      key={m.messageId || m.sk || `${m.createdAt || ""}`}
                      ref={(el) => {
                        const k = messageKey(m);
                        if (!k) return;
                        if (el) messageRefs.current.set(k, el);
                        else messageRefs.current.delete(k);
                      }}
                      className={`flex ${mine ? "justify-end" : "justify-start"}`}
                    >
                      <div className="w-full">
                        <div className="flex items-start gap-2">
                          {/* avatar */}
                          {/*<div className="w-8 h-8 rounded-full bg-slate-200 overflow-hidden shrink-0">
                            {mine ? (
                              me?.avatarUrl ? (
                                <img src={me.avatarUrl} alt="" className="w-full h-full object-cover" />
                              ) : null
                            ) : active?.otherAvatarUrl ? (
                              <img
                                src={active.otherAvatarUrl}
                                alt=""
                                className="w-full h-full object-cover"
                              />
                            ) : null}
                          </div>*/}

                          <div className="relative w-8 h-8 rounded-full bg-slate-200 overflow-hidden shrink-0">
  {mine ? (
    me?.avatarUrl ? (
      <img src={me.avatarUrl} alt="" className="w-full h-full object-cover" />
    ) : null
  /*) : active?.otherAvatarUrl ? (
    <img
      src={active.otherAvatarUrl}
      alt=""
      className="w-full h-full object-cover"
    />
  ) : null}*/
  ) : avatarFromPerson(active) ? (
  <img
    src={avatarFromPerson(active)}
    alt=""
    className="w-full h-full object-cover"
  />
) : null}

  <span
    className={`absolute bottom-0 right-0 h-2 w-2 rounded-full ring-2 ring-white ${
      mine
        ? isOnlineNow(userId)
          ? "bg-green-500"
          : "bg-slate-300"
        : isOnlineNow(active?.otherUserId)
        ? "bg-green-500"
        : "bg-slate-300"
    }`}
  />
</div>

                          <div className="min-w-0 text-left">
                            {/* name + role + date (single line) */}
                            <div className="text-xs text-slate-600 flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-slate-900">
                                {mine
                                  ? safeStr(me?.fullName || me?.name) || "You"
                                  : active?.otherName || "User"}
                              </span>

                              <span className="text-slate-400">•</span>
                               <span>
                                {resolveDisplayRole({
                                  mine,
                                  myRole,
                                  me,
                                  active,
                                  roleByUserId,
                                })}
                              </span>

                              <span className="text-slate-400">•</span>

                              <span className="text-[11px] text-slate-400">
                                {new Date(m.createdAt || 0).toLocaleString()}
                              </span>
                            </div>

                            {/* text */}
                            {m.text ? (
                              <div className="mt-1 text-sm text-slate-900 whitespace-pre-wrap">
                                {m.text}
                              </div>
                            ) : null}

                            
                            {/* attachments */}
{(m.attachments || []).length > 0 ? (
  <div className="mt-2 space-y-2">
    {(m.attachments || []).map((a, idx) => {
      const ct = String(a?.contentType || a?.mime || "").toLowerCase();
      const url = String(a?.url || "").toLowerCase();
      const name = String(a?.name || a?.fileName || "attachment");

      const isImage =
        ct.startsWith("image/") ||
        /\.(png|jpe?g|gif|webp|bmp|svg)(\?|#|$)/.test(url) ||
        /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(name);

      return isImage ? (
        <a
          key={idx}
          href={a.url}
          target="_blank"
          rel="noreferrer"
          className="block"
        >
          <img
            src={a.url}
            alt={name}
            className="max-w-[500px] w-full rounded-lg border border-slate-200 object-cover"
            loading="lazy"
          />
          <div className="mt-1 text-xs text-slate-500 truncate">
            {name}
          </div>
        </a>
      ) : (
        <a
          key={idx}
          href={a.url}
          target="_blank"
          rel="noreferrer"
          className="block text-sm text-blue-600 hover:underline break-all"
        >
          {name}
        </a>
      );
    })}
  </div>
) : null}

                        </div>
                        </div>
                      </div>
                    </div>
                  );
                })
            )}
          </div>

          {/* composer (LinkedIn-like) */}
          {/*<div className="border-t border-slate-200 p-3">*/}
          {/*<div className="border-t border-slate-200 px-3 pt-4 pb-6 sm:p-3">*/}
          {/*<div className="border-t border-slate-200 px-3 pt-3 pb-4 sm:p-3">*/}
          {/*<div className="border-t border-slate-200 px-3 pt-3 pb-3 sm:p-3 min-h-[185px] sm:min-h-0 flex flex-col">*/}
          {/*<div className="border-t border-slate-200 px-3 pt-2 pb-3 sm:p-3 min-h-[185px] sm:min-h-0 flex flex-col">*/}
          <div className="border-t border-slate-200 px-3 pt-3 pb-3 sm:p-3 min-h-[150px] sm:min-h-0 flex flex-col justify-end">
            {chatError && <p role="alert" className="mb-2 text-xs text-red-600">{chatError}</p>}
{/*<div className="relative">*/}
{/*<div className="relative mt-1">*/}
<div className="relative mb-3">
  <textarea
    disabled={sending}
    value={msgText}
    onChange={(e) => setMsgText(e.target.value)}
    placeholder="Write a message..."
    className={`w-full resize-none rounded-lg border border-slate-200 px-3 py-2 pr-10 text-sm outline-none ${
    /*className={`w-full resize-none rounded-lg border border-slate-200 px-3 py-3 pr-10 text-sm outline-none ${*/
      composerExpanded ? "h-46" : "h-14"
    }`}
  />

  {/* ✅ Attachment preview shown in the editor area (does not push Send) */}
{(composerAttachments || []).length > 0 ? (
  <div className="mt-2 flex flex-wrap gap-2">
    {composerAttachments.map((a, idx) => {
      const isImg =
        /^image\//i.test(String(a.contentType || "")) ||
        /\.(png|jpe?g|gif|webp)$/i.test(String(a.url || ""));

      return (
        <div
          key={idx}
          className="relative border border-slate-200 rounded-md bg-slate-50 p-1"
        >
          {isImg ? (
            <img
              src={a.url}
              alt={a.name || "image"}
              className="h-16 w-24 object-cover rounded"
            />
          ) : (
            <a
              href={a.url}
              target="_blank"
              rel="noreferrer"
              className="block max-w-[180px] text-xs text-blue-600 underline truncate px-2 py-2"
              title={a.name || "attachment"}
            >
              {a.name || "attachment"}
            </a>
          )}

          <button
            type="button"
            onClick={() =>
              setComposerAttachments((prev) => prev.filter((_, i) => i !== idx))
            }
            className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-white border border-slate-200 text-xs flex items-center justify-center text-slate-600 hover:text-slate-900"
            title="Remove"
          >
            ✕
          </button>
        </div>
      );
    })}
  </div>
) : null}

  {/* LinkedIn-style expand/collapse arrow */}
  <button
    type="button"
    onClick={() => setComposerExpanded((v) => !v)}
    className="absolute right-2 bottom-2 w-9 h-9 rounded-full border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center"
    title={composerExpanded ? "Collapse" : "Expand"}
  >
    <span className="text-slate-600 text-lg leading-none">
      {composerExpanded ? "▾" : "▴"}
    </span>
  </button>
</div>

            {/* queued attachments preview (put ABOVE the bottom row, so it doesn't push Send) */}
{(composerAttachments || []).length > 0 ? (
  <div className="mt-2 text-xs text-slate-600 space-y-1">
    {composerAttachments.map((a, idx) => (
      <div key={idx} className="flex items-center justify-between gap-2">
        <span className="truncate">{a.name || "attachment"}</span>
        <button
          type="button"
          className="text-slate-500 hover:text-slate-900"
          onClick={() =>
            setComposerAttachments((prev) => prev.filter((_, i) => i !== idx))
          }
          title="Remove"
        >
          ✕
        </button>
      </div>
    ))}
  </div>
) : null}

{/* bottom row: 📎 + attach inputs + Send */}
{/*<div className="mt-2 flex items-center justify-between gap-2">*/}
{/*<div className="mt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-10 sm:pb-0">*/}
{/*<div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-2 sm:pb-0">*/}
  <div className="mt-auto flex flex-row items-center justify-between gap-3 pb-0">
  {/*<div className="flex items-center gap-2 min-w-0">*/}
  {/*<div className="w-full sm:w-auto flex items-center gap-2 min-w-0">*/}
  {/*<div className="w-full sm:w-auto flex items-center gap-2 min-w-0 mt-2 sm:mt-0">*/}
    <div className="w-auto flex items-center gap-2 min-w-0">
    <button
      type="button"
      onClick={() => setAttachOpen((v) => !v)}
      className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center shrink-0"
      title="Add attachment"
    >
      <span className="text-slate-600 text-lg">📎</span>
    </button>

    {attachOpen && (
      <div className="min-w-0">
        {/*<div className="flex items-center gap-2 min-w-0">*/}
          <div className="w-full flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
          <input
            disabled={sending}
            value={attUrl}
            onChange={(e) => setAttUrl(e.target.value)}
            placeholder="Paste attachment URL"
            /*className="w-[220px] rounded-md border border-slate-200 px-2 py-1 text-xs outline-none"*/
            className="w-full sm:w-[220px] rounded-md border border-slate-200 px-2 py-1 text-xs outline-none"
          />

          <input
            disabled={sending}
            value={attName}
            onChange={(e) => setAttName(e.target.value)}
            placeholder="Attachment Name"
            /*className="w-[130px] rounded-md border border-slate-200 px-2 py-1 text-xs outline-none"*/
            className="w-full sm:w-[130px] rounded-md border border-slate-200 px-2 py-1 text-xs outline-none"
          />

          <div className="shrink-0 scale-90 origin-left">
            <AttachmentUploader
              key={active.selection}
              value={composerAttachments}
              onChange={(arr) => {
                if(activeRef.current?.selection!==active.selection||sendBusy.current)return;
                const mapped = (arr || []).map((a) => ({
                  url: a.url,
                  name: a.fileName || "attachment",
                  contentType: a.mime || "",
                  key: a.key || "",
                }));
                setComposerAttachments(mapped);
              }}
              role={myRole === "lecturer" ? "lecturer" : "student"}
              folder="messaging-attachments"
              maxFiles={5}
              showList={false}
            />
          </div>
        </div>
      </div>
    )}
  </div>

  <button
    disabled={sending}
    onClick={handleSend}
    /*className="rounded-full bg-emerald-600 text-white px-4 py-2 text-sm font-semibold shrink-0"*/
    /*className="self-end sm:self-auto rounded-full bg-emerald-600 text-white px-5 py-2 text-sm font-semibold shrink-0 mr-10 sm:mr-0"*/
    /*className="self-end sm:self-auto rounded-full bg-emerald-600 text-white px-5 py-2 text-sm font-semibold shrink-0 mb-2 mr-12 sm:mb-0 sm:mr-0"*/
    className="rounded-full bg-emerald-600 text-white px-5 py-2 text-sm font-semibold shrink-0 mr-12 sm:mr-0"
  >
    {sending?"Sending…":"Send"}
  </button>

</div>
          </div>
        </div>
      )}
    </div>
  );
}