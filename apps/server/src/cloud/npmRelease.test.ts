import { expect, it } from "@effect/vitest";
import { ServerNpmReleaseError } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as Result from "effect/Result";

import * as NpmRelease from "./npmRelease.ts";

const nightly = "0.1.5-nightly.20261030.1";
const releases = [
  { tag_name: "v0.1.6", draft: true },
  { tag_name: `v${nightly}` },
  { tag_name: "v0.1.4" },
];

const makeService = (respond: (url: string) => Response, urls: string[] = []) =>
  NpmRelease.make().pipe(
    Effect.provideService(
      HttpClient.HttpClient,
      HttpClient.make((request) => {
        urls.push(request.url);
        return Effect.succeed(HttpClientResponse.fromWeb(request, respond(request.url)));
      }),
    ),
  );
const index = (url: string) => Response.json(url.endsWith("page=1") ? releases : []);

it.effect.each([
  ["latest", { version: "0.1.4" }],
  ["nightly", { version: nightly }],
  ["0.1.4", { version: "0.1.4" }],
  ["0.1.6", null],
  ["9.9.9", null],
] as const)("finds %s in this fork's GitHub releases", ([spec, expected]) =>
  Effect.gen(function* () {
    const urls: string[] = [];
    const service = yield* makeService(index, urls);
    expect(yield* service.get({ spec })).toEqual(expected);
    expect(urls.every((url) => url.startsWith("https://api.github.com/repos/Pevora/p3code/"))).toBe(
      true,
    );
  }),
);

it.effect("reports a failed lookup rather than an unpublished release", () =>
  Effect.gen(function* () {
    const service = yield* makeService(() => new Response("rate limited", { status: 403 }));
    const found = yield* service.get({ spec: "latest" }).pipe(Effect.result);
    expect(Result.isFailure(found) && found.failure).toBeInstanceOf(ServerNpmReleaseError);
  }),
);
