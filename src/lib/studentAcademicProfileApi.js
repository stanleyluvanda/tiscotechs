import { ScholarsAuthSession } from "./scholarsAuthSession.js";
import { YEARS } from "../data/eduConstants.js";

const ENDPOINT = "https://287gaj3pt3.execute-api.us-east-1.amazonaws.com/default/api/auth-st-prod/student/academic-profile";
const validId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
export function studentAcademicProfileSubject(member) {
  return [member?.supertokensUserId, member?.profile?.supertokensUserId,
    member?.userId, member?.uid, member?.id].find(validId) || "";
}
function text(value, max) {
  return typeof value === "string" && value === value.trim() && value.length > 0 &&
    value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
}

export async function saveStudentAcademicProfile({subjectId,name,program,year,signal}) {
  if (!validId(subjectId) || !await ScholarsAuthSession.doesSessionExist() ||
      await ScholarsAuthSession.getUserId() !== subjectId) {
    throw new Error("Your session changed. Please sign in again.");
  }
  if (!text(name,200) || !text(program,300) || program.includes("__") ||
      program.includes("#") || !YEARS.includes(year)) {
    throw new Error("Please choose a valid academic program and year of study.");
  }
  const token=await ScholarsAuthSession.getAccessToken();
  if (!token || await ScholarsAuthSession.getUserId()!==subjectId) {
    throw new Error("Your session changed. Please sign in again.");
  }
  const response=await fetch(ENDPOINT,{
    method:"POST",
    headers:{Accept:"application/json","Content-Type":"application/json",Authorization:"Bearer "+token},
    credentials:"omit",redirect:"error",cache:"no-store",signal,
    body:JSON.stringify({name,program,year})
  });
  const result=await response.json().catch(()=>null);
  if (!await ScholarsAuthSession.doesSessionExist() ||
      await ScholarsAuthSession.getUserId()!==subjectId) {
    throw new Error("Your session changed. Please sign in again.");
  }
  if (!response.ok || result?.ok!==true) {
    if (response.status===401) throw new Error("Your session expired. Please sign in again.");
    if (response.status===409) throw new Error("Your profile changed. Refresh and try again.");
    throw new Error("Could not save your profile. Please try again.");
  }
  const p=result.profile;
  if (!p || p.name!==name || p.fullName!==name || p.studentName!==name ||
      p.program!==program || p.year!==year) {
    throw new Error("The server did not confirm the requested profile changes.");
  }
  // Return ONLY the five expected display fields; never accept identity fields
  // or account flags from this response into the local session profile.
  return {name:p.name,fullName:p.fullName,studentName:p.studentName,program:p.program,year:p.year};
}
