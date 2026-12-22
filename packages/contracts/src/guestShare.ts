import * as Schema from "effect/Schema";

import { ChatAttachment } from "./chatAttachment.ts";
import { GuestMessageId, GuestShareId, IsoDateTime, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const GUEST_MESSAGE_MAX_LENGTH = 4_000;
export const GUEST_NAME_MAX_LENGTH = 40;

const ThreadGuestMessage = Schema.Struct({
  id: GuestMessageId,
  text: Schema.String,
  status: Schema.Literals(["pending", "sent", "dismissed"]),
  submittedAt: IsoDateTime,
  attachments: Schema.optional(Schema.Array(ChatAttachment)),
});

/** Guest links were removed; stored threads and events can still hold one. */
export const ThreadGuestShare = Schema.Struct({
  id: GuestShareId,
  host: TrimmedNonEmptyString,
  createdAt: IsoDateTime,
  expiresAt: IsoDateTime,
  guestName: Schema.NullOr(TrimmedNonEmptyString),
  messages: Schema.Array(ThreadGuestMessage),
});
export type ThreadGuestShare = typeof ThreadGuestShare.Type;
