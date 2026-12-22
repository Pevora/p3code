import {
  ServerNpmReleaseError,
  ServerNpmReleaseInput,
  type ServerNpmRelease,
} from "@t3tools/contracts";
import { cliReleaseIndexPageUrl, newestCliReleaseVersion } from "@t3tools/shared/cliRelease";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

const decodeReleaseIndex = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({ tag_name: Schema.String, draft: Schema.optionalKey(Schema.Boolean) }),
    ),
  ),
);
const decodeInput = Schema.decodeUnknownEffect(ServerNpmReleaseInput);
const MAX_INDEX_PAGES = 5;

/**
 * Answers `server.getNpmRelease` from this fork's GitHub releases. The npm package `t3` belongs to
 * T3 Tools, so asking npm would offer their builds as updates.
 */
export class NpmRelease extends Context.Service<
  NpmRelease,
  {
    readonly get: (
      input: ServerNpmReleaseInput,
    ) => Effect.Effect<ServerNpmRelease | null, ServerNpmReleaseError>;
  }
>()("t3/cloud/npmRelease") {}

export const make = Effect.fn("NpmRelease.make")(function* () {
  const http = yield* HttpClient.HttpClient;
  const readPage = (page: number) =>
    http
      .execute(
        HttpClientRequest.get(cliReleaseIndexPageUrl(page)).pipe(
          HttpClientRequest.setHeader("Accept", "application/vnd.github+json"),
        ),
      )
      .pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap((response) => response.text),
        Effect.flatMap(decodeReleaseIndex),
        Effect.timeout(Duration.seconds(15)),
        Effect.tapError((error) => Effect.logInfo("release lookup failed", { tag: error._tag })),
        Effect.mapError(
          () => new ServerNpmReleaseError({ reason: "GitHub releases could not be read." }),
        ),
      );
  const cache = yield* Cache.makeWith(
    Effect.fn("NpmRelease.lookup")(function* (spec: string) {
      for (let page = 1; page <= MAX_INDEX_PAGES; page += 1) {
        const releases = yield* readPage(page);
        if (releases.length === 0) return null;
        const version =
          spec === "latest" || spec === "nightly"
            ? newestCliReleaseVersion(releases, spec === "nightly" ? "nightly" : "stable")
            : releases.some((release) => !release.draft && release.tag_name === `v${spec}`)
              ? spec
              : undefined;
        if (version !== undefined) return { version };
      }
      return null;
    }),
    {
      capacity: 32,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.minutes(1) : Duration.zero),
    },
  );
  return NpmRelease.of({
    get: Effect.fn("NpmRelease.get")(function* (input) {
      const { spec } = yield* decodeInput(input).pipe(
        Effect.mapError(
          // oxlint-disable-next-line t3code/require-error-cause -- RPC wire error with no cause field; the reason already names the invalid input
          () => new ServerNpmReleaseError({ reason: "Invalid release version or track." }),
        ),
      );
      return yield* Cache.get(cache, spec);
    }),
  });
});

export const layer = Layer.effect(NpmRelease, make());
