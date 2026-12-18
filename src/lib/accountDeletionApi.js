import Session from "supertokens-web-js/recipe/session";
import { ScholarsAuthSession } from "./scholarsAuthSession";

const API_BASE =
  "https://287gaj3pt3.execute-api.us-east-1.amazonaws.com/default";

export async function verifyDeletionSession(account) {
  if (!(await ScholarsAuthSession.doesSessionExist())) {
    throw new Error("Please sign in again before deleting your account.");
  }

  const payload = await Session.getAccessTokenPayloadSecurely();
  const userId = await ScholarsAuthSession.getUserId();

  const role = String(payload.role || "").toLowerCase();

  if (!["student", "lecturer"].includes(role)) {
    throw new Error("Account deletion is unavailable for this account type.");
  }

  const email = String(account?.email || "").trim().toLowerCase();

  if (!email || email === "admin@scholarsknowledge.com") {
    throw new Error("The account identity could not be confirmed.");
  }

  const expectedIds = [
    account.id,
    account.uid,
    account.supertokensUserId,
    account.registeredUserId,
    account.sessionUserId
  ].filter(value => typeof value === "string" && value);

  if (!expectedIds.includes(userId)) {
    throw new Error(
      "Your dashboard identity does not match your active session. " +
      "Please sign out and sign in again, or contact support."
    );
  }

  if (
    account.role &&
    String(account.role).toLowerCase() !== role
  ) {
    throw new Error("Your account role does not match your active session.");
  }

  const provider = payload.authProvider === "supertokens-google"
    ? "google"
    : "emailpassword";

  return {
    userId,
    role,
    provider
  };
}

export async function requestAccountDeletion(account, expectedSession) {
  const session = await verifyDeletionSession(account);

  if (
    session.userId !== expectedSession.userId ||
    session.provider !== expectedSession.provider ||
    session.role !== expectedSession.role
  ) {
    throw new Error(
      "Your session has changed. Cancel and sign in again."
    );
  }

  const token = await ScholarsAuthSession.getAccessToken();

  if (!token ||
      await ScholarsAuthSession.getUserId() !== session.userId) {
    throw new Error("Your session has expired or changed.");
  }

  const path = session.provider === "google"
    ? "/api/auth-st-google-test/account-deletion"
    : "/api/auth-st-prod/account-deletion";

  // Submit once with the selected session's bearer token.
  // Do not automatically retry this irreversible operation.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.open("POST", API_BASE + path);
    xhr.timeout = 30000;
    xhr.withCredentials = true;

    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("Authorization", "Bearer " + token);

    xhr.onload = () => {
      let data;

      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        reject(new Error(
          "The request result could not be confirmed. Please contact support."
        ));
        return;
      }

      if (
        xhr.status === 202 &&
        data.ok === true &&
        data.accepted === true &&
        typeof data.requestId === "string" &&
        data.requestId
      ) {
        resolve(data);
        return;
      }

      if (data.error === "DELETION_REQUEST_ALREADY_EXISTS") {
        reject(new Error(
          "A deletion request already exists for this account. Please contact support."
        ));
        return;
      }

      if (xhr.status === 401 || xhr.status === 403) {
        reject(new Error(
          "Your account could not be authorized. Please sign in again."
        ));
        return;
      }

      if (xhr.status === 503) {
        reject(new Error(
          "Account deletion is temporarily unavailable."
        ));
        return;
      }

      reject(new Error(
        "The deletion request could not be confirmed. Please contact support."
      ));
    };

    const uncertain = () => reject(new Error(
      "The request result could not be confirmed. Do not submit again until you contact support."
    ));

    xhr.onerror = uncertain;
    xhr.ontimeout = uncertain;
    xhr.onabort = uncertain;

    xhr.send(JSON.stringify({
      confirmation: "DELETE_MY_ACCOUNT"
    }));
  });
}
