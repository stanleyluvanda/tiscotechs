import Session from "supertokens-web-js/recipe/session";
import { ScholarsAuthSession } from "./scholarsAuthSession";

const API_BASE =
  "https://287gaj3pt3.execute-api.us-east-1.amazonaws.com/default";

async function currentSession() {
  if (!(await ScholarsAuthSession.doesSessionExist())) {
    throw new Error("Please sign in again.");
  }

  const payload = await Session.getAccessTokenPayloadSecurely();
  const userId = await ScholarsAuthSession.getUserId();
  const role = String(payload.role || "").toLowerCase();

  if (!["student", "lecturer"].includes(role)) {
    throw new Error("Account deletion is unavailable for this account type.");
  }

  return {
    userId,
    role,
    provider: payload.authProvider === "supertokens-google"
      ? "google"
      : "emailpassword"
  };
}

async function sendRequest(session, body, expectedStatus) {
  const token = await ScholarsAuthSession.getAccessToken();

  if (
    !token ||
    await ScholarsAuthSession.getUserId() !== session.userId
  ) {
    throw new Error("Your session has expired or changed.");
  }

  const path = session.provider === "google"
    ? "/api/auth-st-google-test/account-deletion"
    : "/api/auth-st-prod/account-deletion";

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
        reject(new Error("The request result could not be confirmed."));
        return;
      }

      if (xhr.status === expectedStatus && data.ok === true) {
        resolve(data);
        return;
      }

      const messages = {
        ACCOUNT_DELETION_NOT_ENABLED:
          "Account deletion is temporarily unavailable.",
        ACCOUNT_DELETION_NOT_AVAILABLE:
          "Account deletion is not currently available for this account.",
        ACCOUNT_IDENTITY_CHANGED:
          "Your account identity changed. Please sign in again.",
        ACCOUNT_DELETION_PENDING:
          "An account deletion operation is already pending.",
        DELETION_REQUEST_ALREADY_EXISTS:
          "Your deletion request has already been recorded. Processing or media review may still be pending.",
        SESSION_EXPIRED:
          "Your session expired. Please sign in again."
      };

      reject(new Error(
        messages[data.error] ||
        (
          xhr.status === 401 || xhr.status === 403
            ? "Your account could not be authorized."
            : "The request could not be confirmed. Please contact support."
        )
      ));
    };

    const uncertain = () => reject(new Error(
      "The request result could not be confirmed. Please contact support before trying again."
    ));

    xhr.onerror = uncertain;
    xhr.ontimeout = uncertain;
    xhr.onabort = uncertain;

    xhr.send(JSON.stringify(body));
  });
}

export async function previewAccountDeletion(displayed) {
  const session = await currentSession();

  const result = await sendRequest(session, {
    confirmation: "PREVIEW_MY_ACCOUNT"
  }, 200);

  const account = result.account;

  const displayedEmail =
    String(displayed?.email || "").trim().toLowerCase();

  const displayedIds = [
    displayed?.id,
    displayed?.uid,
    displayed?.supertokensUserId,
    displayed?.registeredUserId,
    displayed?.sessionUserId
  ].filter(value => typeof value === "string" && value);

  if (
    !account ||
    typeof account.registeredId !== "string" ||
    !account.registeredId ||
    account.sessionUserId !== session.userId ||
    account.email !== displayedEmail ||
    account.role !== session.role ||
    account.provider !== session.provider ||
    !displayedIds.some(
      id => id === account.registeredId ||
            id === account.sessionUserId
    )
  ) {
    throw new Error(
      "Your dashboard does not match the verified account. Please sign in again."
    );
  }

  return { account, session };
}

export async function requestAccountDeletion(account, expectedSession) {
  const session = await currentSession();

  if (
    session.userId !== expectedSession.userId ||
    session.role !== expectedSession.role ||
    session.provider !== expectedSession.provider ||
    account.sessionUserId !== session.userId
  ) {
    throw new Error("Your session has changed. Please sign in again.");
  }

  const result = await sendRequest(session, {
    confirmation: "DELETE_MY_ACCOUNT",
    expectedRegisteredId: account.registeredId,
    expectedSessionUserId: account.sessionUserId
  }, 202);

  if (
    result.accepted !== true ||
    typeof result.requestId !== "string" ||
    !result.requestId
  ) {
    throw new Error(
      "The request result could not be confirmed. Please contact support."
    );
  }

  return result;
}
