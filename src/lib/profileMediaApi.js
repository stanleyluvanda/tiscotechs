import { ScholarsAuthSession } from "./scholarsAuthSession";
import { previewAccountDeletion } from "./accountDeletionApi";

export const PROFILE_MEDIA_OWNERSHIP_ENABLED =
  import.meta.env.VITE_PROFILE_MEDIA_OWNERSHIP_ENABLED === "true";

const API_BASE =
  "https://287gaj3pt3.execute-api.us-east-1.amazonaws.com/default";

const UPLOAD_ENDPOINT =
  import.meta.env.VITE_UPLOAD_LAMBDA_URL ||
  "https://tepyhcsa6ttzmtbiqvuunj573u0jmuhj.lambda-url.us-east-1.on.aws";

export async function shouldUseOwnedProfileMedia() {
  return PROFILE_MEDIA_OWNERSHIP_ENABLED &&
    await ScholarsAuthSession.doesSessionExist();
}

export async function uploadOwnedProfileImage({
  file,
  folder,
  endpoint = UPLOAD_ENDPOINT,
  contentType = file?.type
}) {
  if (
    !PROFILE_MEDIA_OWNERSHIP_ENABLED ||
    !file ||
    !["profiles", "banners"].includes(folder) ||
    !["image/jpeg", "image/png", "image/webp", "image/gif"]
      .includes(contentType) ||
    file.size <= 0 ||
    file.size > 5 * 1024 * 1024
  ) {
    throw new Error("Invalid profile image. Maximum size is 5 MB.");
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      profileMediaUpload: true,
      folder,
      contentType,
      size: file.size
    })
  });

  const ticket = await response.json();

  if (
    !response.ok ||
    ticket.ok !== true ||
    ticket.profileMediaVersion !== 1 ||
    !/^[a-f0-9]{64}$/.test(ticket.ownershipReceipt || "") ||
    !/^uploads\/profile-media\/[a-f0-9-]{36}\.(jpg|png|webp|gif)$/
      .test(ticket.fileKey || "")
  ) {
    throw new Error("Profile image upload authorization failed.");
  }

  const expectedPublicUrl =
    "https://d3d7m2wzxdf6rh.cloudfront.net/" + ticket.fileKey;

  const url = new URL(ticket.uploadUrl);

  if (
    ticket.publicUrl !== expectedPublicUrl ||
    url.protocol !== "https:" ||
    ![
      "scholarsknowledge-uploads.s3.us-east-1.amazonaws.com",
      "scholarsknowledge-uploads.s3.amazonaws.com"
    ].includes(url.hostname) ||
    url.pathname !== "/" + ticket.fileKey ||
    !url.searchParams.has("X-Amz-Signature") ||
    ticket.uploadHeaders?.["Content-Type"] !== contentType ||
    ticket.uploadHeaders?.["If-None-Match"] !== "*" ||
    !/^[a-f0-9]{64}$/.test(
      ticket.uploadHeaders?.["x-amz-meta-profile-receipt-sha256"] || ""
    )
  ) {
    throw new Error("Invalid profile image upload authorization.");
  }

  const put = await fetch(ticket.uploadUrl, {
    method: "PUT",
    credentials: "omit",
    headers: {
      "Content-Type": contentType,
      "If-None-Match": "*",
      "x-amz-meta-profile-receipt-sha256":
        ticket.uploadHeaders["x-amz-meta-profile-receipt-sha256"]
    },
    body: file
  });

  if (!put.ok) {
    throw new Error("Profile image upload failed.");
  }

  return {
    publicUrl: ticket.publicUrl,
    key: ticket.fileKey,
    receipt: ticket.ownershipReceipt
  };
}

export async function uploadAndClaimProfileMedia({
  file,
  folder,
  displayed,
  contentType
}) {
  // Reuse the established verified dashboard identity.
  const verified = await previewAccountDeletion(displayed);

  const uploaded = await uploadOwnedProfileImage({
    file,
    folder,
    contentType
  });

  const token = await ScholarsAuthSession.getAccessToken();

  if (
    !token ||
    await ScholarsAuthSession.getUserId() !== verified.session.userId
  ) {
    throw new Error("Your session changed. Please sign in again.");
  }

  const path = verified.session.provider === "google"
    ? "/api/auth-st-google-test/profile-media/claim"
    : "/api/auth-st-prod/profile-media/claim";

  const result = await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.open("POST", API_BASE + path);
    xhr.timeout = 30000;
    xhr.withCredentials = true;

    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("Authorization", "Bearer " + token);

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText);

        if (
          xhr.status === 200 &&
          data.ok === true &&
          data.ownershipVerified === true &&
          data.publicUrl === uploaded.publicUrl
        ) {
          resolve(data);
          return;
        }
      } catch {}

      reject(new Error("Profile image ownership could not be verified."));
    };

    xhr.onerror = xhr.ontimeout = xhr.onabort = () => {
      reject(new Error("Unable to confirm profile image ownership."));
    };

    xhr.send(JSON.stringify({
      url: uploaded.publicUrl,
      receipt: uploaded.receipt
    }));
  });

  if (
    await ScholarsAuthSession.getUserId() !== verified.session.userId
  ) {
    throw new Error("Your session changed. Please sign in again.");
  }

  return {
    publicUrl: result.publicUrl,
    key: uploaded.key
  };
}
