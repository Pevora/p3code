import { msg } from "gt-i18n";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as HttpMethod from "effect/http/HttpMethod";

import { type MarkedText, markedTextEnglish } from "../errors/translatable.ts";

export interface DpopProofInput {
  readonly method: HttpMethod.HttpMethod;
  readonly url: string;
  readonly accessToken?: string;
}

export class DpopKeyLoadError extends Schema.TaggedError<DpopKeyLoadError>()("DpopKeyLoadError", {
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [msg("Could not load this device's DPoP proof key.")];
  }
}

export class DpopProofCreationError extends Schema.TaggedError<DpopProofCreationError>()(
  "DpopProofCreationError",
  {
    method: Schema.String,
    url: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Could not create the DPoP proof for ${this.method} ${this.url}.`;
  }
}

/** Signs requests with this device's key, so a paired session works only from this device. */
export class DpopSigner extends Context.Service<
  DpopSigner,
  {
    readonly thumbprint: Effect.Effect<string, DpopKeyLoadError>;
    readonly createProof: (input: DpopProofInput) => Effect.Effect<string, DpopProofCreationError>;
  }
>()("@t3tools/client-runtime/authorization/dpopSigner") {}
