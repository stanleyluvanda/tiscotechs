import { createContext,useCallback,useContext,useEffect,useRef,useState } from "react";
import VerifiedLecturerBadge from "./VerifiedLecturerBadge.jsx";
import { lecturerBadgeSubject,hasCommunityVerifiedLecturerBadge } from "../../lib/lecturerBadgeStore.js";
import { requestStudentCommunityVerification,validCommunitySubject } from "../../lib/studentCommunityVerificationApi.js";

const VisibilityContext=createContext(null);
const DAY=86400000;

export function StudentLecturerVerificationAnchor({record}) {
  const register=useContext(VisibilityContext);
  const anchor=useRef(null);
  const lecturerId=lecturerBadgeSubject(record);
  const postId=String(record?.id || record?.postId || "");
  const scope=record?.scope;
  const audience=record?.audience;
  const role=String(record?.authorRole || record?.role || record?.authorType || record?.author?.role || "").trim().toLowerCase();
  const createdAt=Number(record?.createdAt);
  useEffect(()=>{
    // Observe the existing author-name element, not a second rendered card.
    // All hints are revalidated against DynamoDB on the server.
    if (!register || !anchor.current?.parentElement || !lecturerId || !postId ||
        role!=="lecturer" || scope!=="student-dashboard" ||
        typeof audience!=="string" || audience.split("__").length!==4 ||
        !Number.isFinite(createdAt) || Date.now()-createdAt>=90*DAY) return;
    return register(anchor.current.parentElement,{lecturerId,postId,audience});
  },[register,lecturerId,postId,scope,audience,role,createdAt]);
  return <span ref={anchor} className="contents"><VerifiedLecturerBadge record={record}/></span>;
}

export default function StudentCommunityVerificationProvider({member,children}) {
  const email=String(member?.email || "").trim().toLowerCase();
  const subjectId=[member?.supertokensUserId,member?.profile?.supertokensUserId,member?.userId,member?.uid,member?.id].find(validCommunitySubject) || "";
  const profile=member?.profile && typeof member.profile==="object" ? {...member.profile,...member} : member;
  const fields=[profile?.university,profile?.faculty,profile?.program,profile?.year];
  const audience=fields.every(v=>typeof v==="string" && v.trim())?fields.join("__"):"";
  const enabled=!!email && validCommunitySubject(subjectId) && String(member?.role || profile?.role || "").toLowerCase()==="student";
  const entries=useRef(new Map());
  const engine=useRef(null);
  const [prompt,setPrompt]=useState(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");

  const register=useCallback((element,meta)=>{
    if (!enabled || (audience && meta.audience!==audience)) return ()=>{};
    const entry={...meta,visible:false};
    entries.current.set(element,entry);
    engine.current?.observer.observe(element);
    return ()=>{
      if (entries.current.get(element)===entry) {
        engine.current?.observer.unobserve(element);
        entries.current.delete(element);
      }
    };
  },[enabled,audience]);

  useEffect(()=>{
    setPrompt(null);setBusy(false);setMessage("");
    if (!enabled || typeof IntersectionObserver==="undefined") return;
    const run={active:true,checked:new Set(),open:false,paused:false,request:null,submission:null,timer:null};
    engine.current=run;

    function visible(meta) {
      return [...entries.current.values()].some(e=>e.visible && e.postId===meta.postId && e.lecturerId===meta.lecturerId);
    }

    async function findCandidate() {
      if (!run.active || run.paused || run.open || run.request || document.visibilityState!=="visible") return;
      const distinct=new Map();
      for (const entry of entries.current.values()) {
        if (!entry.visible || entry.lecturerId===subjectId || run.checked.has(entry.lecturerId) ||
            hasCommunityVerifiedLecturerBadge({id:entry.postId,authorId:entry.lecturerId})) continue;
        if (!distinct.has(entry.lecturerId)) distinct.set(entry.lecturerId,entry);
        if (distinct.size>=4) break;
      }
      const batch=[...distinct.values()];
      if (!batch.length) return;
      const controller=new AbortController();
      run.request=controller;
      try {
        const result=await requestStudentCommunityVerification("candidate",{
          subjectId,postIds:batch.map(p=>p.postId),signal:controller.signal
        });
        if (!run.active || controller.signal.aborted) return;
        const candidate=result.candidate;
        if (!candidate) {
          for (const item of batch) run.checked.add(item.lecturerId);
          return;
        }
        if (!batch.some(p=>p.postId===candidate.postId && p.lecturerId===candidate.lecturerId)) {
          run.paused=true;
          return;
        }
        if (!visible(candidate) || document.visibilityState!=="visible") return;
        // Only one prompt at a time, and never the same lecturer twice during
        // this visit. A submitted Yes/No is permanently deduplicated on the server.
        run.checked.add(candidate.lecturerId);
        run.open=true;
        setMessage("");
        setPrompt({...candidate,studentId:subjectId,email,phase:"question"});
      } catch (err) {
        if (!controller.signal.aborted) run.paused=true; // No polling/retrying an unavailable endpoint.
      } finally {
        if (run.request===controller) run.request=null;
        if (run.active && !run.open && !run.paused) run.schedule();
      }
    }

    run.schedule=(delay=650)=>{
      if (!run.active || run.paused || run.open || run.request || run.timer!==null) return;
      run.timer=setTimeout(()=>{
        run.timer=null;
        void findCandidate();
      },delay);
    };

    run.observer=new IntersectionObserver(changes=>{
      for (const change of changes) {
        const entry=entries.current.get(change.target);
        if (entry) entry.visible=change.isIntersecting;
      }
      run.schedule();
    },{root:null,threshold:0.15});
    for (const [element,entry] of entries.current) {
      entry.visible=false;
      run.observer.observe(element);
    }
    const onVisible=()=>{if(document.visibilityState==="visible")run.schedule();};
    document.addEventListener("visibilitychange",onVisible);
    return ()=>{
      run.active=false;
      clearTimeout(run.timer);
      run.observer.disconnect();
      run.request?.abort();
      run.submission?.abort();
      document.removeEventListener("visibilitychange",onVisible);
      if(engine.current===run)engine.current=null;
    };
  },[enabled,email,subjectId,audience]);

  function dismiss() {
    const run=engine.current;
    if (!run?.active || run.submission) return;
    run.open=false;
    setPrompt(null);setMessage("");
    // Wait briefly before offering an entirely different visible lecturer.
    run.schedule(1500);
  }

  async function answer(value) {
    const run=engine.current;
    if (!run?.active || run.submission || !prompt || prompt.phase!=="question" ||
        prompt.studentId!==subjectId || prompt.email!==email) return;
    const controller=new AbortController();
    run.submission=controller;
    setBusy(true);setMessage("");
    try {
      const result=await requestStudentCommunityVerification("respond",{
        subjectId,postId:prompt.postId,answer:value,signal:controller.signal
      });
      if (!run.active || controller.signal.aborted) return;
      if(result.lecturerId!==prompt.lecturerId)throw new Error("Verification did not match the lecturer.");
      setPrompt(old=>old?{...old,phase:"done",answer:result.answer,state:result.state}:null);
    } catch(error) {
      if(run.active && !controller.signal.aborted) {
        setMessage(error.message || "Please try again later.");
      }
    } finally {
      if(run.submission===controller) {
        run.submission=null;
        if(run.active && !controller.signal.aborted)setBusy(false);
      }
    }
  }

  const show=enabled && prompt?.email===email && prompt?.studentId===subjectId;
  const name=prompt?.lecturerName || "this lecturer";
  return (
    <VisibilityContext.Provider value={register}>
      {children}
      {show && (
        <section role="dialog" aria-modal="false" aria-labelledby="student-community-title"
          className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[70] w-[calc(100%-2rem)] max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl border border-blue-100 bg-white p-5 shadow-2xl">
          {prompt.phase==="question" ? (
            <>
              <div className="relative">
                <h2 id="student-community-title" className="px-5 text-center text-lg font-semibold text-slate-900">
                  Do you know this lecturer?
                </h2>
                <button type="button" onClick={dismiss} disabled={busy} aria-label="Close verification reminder"
                  className="absolute right-0 top-0 rounded-full px-1 text-xl leading-none text-slate-500 hover:bg-slate-100 disabled:opacity-50">×</button>
              </div>
              <p className="mt-3 text-center font-medium text-slate-900">{name}</p>
              <p className="mt-2 text-center text-sm text-slate-700">
                Can you confirm that this person is a genuine lecturer at your university?
              </p>
              <p className="mt-2 text-center text-xs text-slate-500">Your response is private and optional.</p>
              {message && <p role="alert" className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700">{message}</p>}
              <div className="mt-4 flex items-center justify-center gap-2">
                <button type="button" disabled={busy} onClick={()=>answer("no")}
                  className="rounded-lg border border-slate-300 px-5 py-1.5 text-sm text-slate-700 disabled:opacity-50">No</button>
                <button type="button" disabled={busy} onClick={()=>answer("yes")}
                  className="rounded-lg bg-green-700 px-5 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
                  {busy?"Submitting…":"Yes"}
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 id="student-community-title" className="text-center text-lg font-semibold text-slate-900">
                {prompt.state==="closed"?"Verification complete":
                  prompt.answer==="yes"?"Thank you for verifying "+name:"Thank you for your response."}
              </h2>
              <p className="mt-3 text-center text-sm text-slate-600">
                {prompt.state==="closed"?"This lecturer no longer needs additional confirmations at this time.":
                  prompt.answer==="yes"?"Your confirmation helps build a trusted academic community.":
                  "You can continue using ScholarsKnowledge normally."}
              </p>
              <div className="mt-4 flex justify-center">
                <button type="button" onClick={dismiss}
                  className="rounded-lg bg-blue-700 px-4 py-1.5 text-sm font-semibold text-white">Close</button>
              </div>
            </>
          )}
        </section>
      )}
    </VisibilityContext.Provider>
  );
}
