import { ScholarsAuthSession } from "./scholarsAuthSession.js";

const ENDPOINT = "https://287gaj3pt3.execute-api.us-east-1.amazonaws.com/default/api/auth-st-prod/student/lecturer-verification";
export function validCommunitySubject(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
function validPost(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 256 &&
    value === value.trim() && !/[\x00-\x1f\x7f]/.test(value);
}
function error(message,status=0) {
  return Object.assign(new Error(message),{status});
}

export async function requestStudentCommunityVerification(action,{
  subjectId,postIds,postId,answer,signal
}={}) {
  if (!validCommunitySubject(subjectId) || !await ScholarsAuthSession.doesSessionExist()) {
    throw error("Please sign in again.",401);
  }
  const currentId=await ScholarsAuthSession.getUserId();
  if (currentId !== subjectId) throw error("Your session changed. Reopen the dashboard.",401);
  const token=await ScholarsAuthSession.getAccessToken();
  if (!token || await ScholarsAuthSession.getUserId() !== subjectId) {
    throw error("Your session changed. Reopen the dashboard.",401);
  }
  let body;
  if (action==="candidate" && Array.isArray(postIds) && postIds.length>0 &&
      postIds.length<=4 && postIds.every(validPost)) {
    body={action,postIds:[...new Set(postIds)]};
  } else if (action==="respond" && validPost(postId) && ["yes","no"].includes(answer)) {
    body={action,postId,answer};
  } else throw error("Invalid verification request.",400);

  const response=await fetch(ENDPOINT,{
    method:"POST",
    headers:{Accept:"application/json","Content-Type":"application/json",Authorization:"Bearer "+token},
    credentials:"omit",redirect:"error",cache:"no-store",body:JSON.stringify(body),signal
  });
  const result=await response.json().catch(()=>null);
  if (await ScholarsAuthSession.getUserId() !== subjectId) {
    throw error("Your session changed. Reopen the dashboard.",401);
  }
  if (!response.ok || result?.ok !== true) {
    throw error(response.status===401?"Please sign in again.":
      "Verification is temporarily unavailable. Please try again later.",response.status);
  }
  if (action==="candidate") {
    const c=result.candidate;
    if (c!==null && (!c || !validPost(c.postId) || !postIds.includes(c.postId) ||
        !validCommunitySubject(c.lecturerId) || typeof c.lecturerName !== "string")) {
      throw error("Unexpected verification response.");
    }
  } else if (!["answered","already-answered","closed"].includes(result.state) ||
      !validCommunitySubject(result.lecturerId) || typeof result.lecturerName !== "string" ||
      (result.state!=="closed" && !["yes","no"].includes(result.answer))) {
    throw error("Unexpected verification response.");
  }
  return result;
}
