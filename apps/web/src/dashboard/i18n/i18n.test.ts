import type * as Compiler from "@lingui/message-utils/compileMessage";
import { LOCALE_CODES } from "@portifact/contracts/locales";
import { beforeEach, describe, expect, it, vi } from "vitest";

const compiled = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock("@lingui/message-utils/compileMessage", async (original) => {
  const real = await original<typeof Compiler>();
  return {
    ...real,
    compileMessage: (message: string) => {
      compiled.texts.push(message);
      return real.compileMessage(message);
    },
  };
});

import { setupI18n } from "@lingui/core";
import { compileMessage } from "@lingui/message-utils/compileMessage";
import { en, type MessageId } from "./en.ts";
import { activateLocale, CATALOG_LOADERS, createI18n } from "./i18n.ts";

const ids = Object.keys(en) as MessageId[];
beforeEach(() => {
  compiled.texts = [];
});

/** Every argument any message reads, with a different value for each `round`. */
const valuesOf = (round: number) =>
  new Proxy(
    {},
    {
      has: () => true,
      getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true, value: round }),
      get: () => round,
    },
  );

describe("compiling messages", () => {
  it("compiles each text once, whatever its values", () => {
    const i18n = createI18n();
    for (let round = 0; round < 3; round++) for (const id of ids) i18n._(id, valuesOf(round));
    expect(compiled.texts).toHaveLength(new Set(Object.values(en)).size);
  });

  it("says in every language what compiling on every call says, there and back", async () => {
    const cached = createI18n();
    const plain = setupI18n();
    plain.setMessagesCompiler(compileMessage);
    for (const locale of [...LOCALE_CODES, ...LOCALE_CODES]) {
      await activateLocale(cached, locale);
      plain.loadAndActivate({ locale, messages: await CATALOG_LOADERS[locale]() });
      for (const count of [0, 1, 2, 5, 1234.5]) {
        const values = valuesOf(count);
        const different = ids.filter((id) => cached._(id, values) !== plain._(id, values));
        expect(different, `${locale} ${count}`).toEqual([]);
      }
    }
  });
});
