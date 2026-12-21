export function formerMemberFields(record) {
  if (record?.authorAnonymized !== true) return {};

  const color = record.formerMemberAvatarColor;

  return {
    authorAnonymized: true,
    formerMemberAvatarColor:
      Number.isInteger(color) && color >= 0 && color < 6
        ? color : 0,

    author: "Former Member",
    authorName: "Former Member",
    authorId: "",
    authorUserId: "",
    author_id: "",
    authorEmail: "",
    authorTitle: "",
    authorPhoto: "",
    authorPhotoUrl: "",
    authorAvatarUrl: "",
    authorAvatar: "",
    avatarUrl: ""
  };
}

export function formerMemberAuthorFields(record) {
  if (record?.authorAnonymized !== true) return {};

  return {
    id: "",
    name: "Former Member",
    title: "",
    photoUrl: "",
    avatarUrl: ""
  };
}

export function applyFormerMemberPresentation(record, normalized) {
  if (
    record?.authorAnonymized !== true ||
    !normalized ||
    typeof normalized !== "object"
  ) {
    return normalized;
  }

  const result = {
    ...normalized,
    ...formerMemberFields(record)
  };

  if (
    normalized.author &&
    typeof normalized.author === "object"
  ) {
    result.author = {
      ...normalized.author,
      ...formerMemberAuthorFields(record)
    };
  }

  return result;
}
