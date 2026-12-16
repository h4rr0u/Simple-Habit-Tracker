import { describe, expect, it } from "vitest";

import { telegramBotUrl } from "./telegram-bot-url";

describe("telegramBotUrl", () => {
  it("builds the t.me link from the bot username", () => {
    expect(telegramBotUrl("my_bot")).toBe("https://t.me/my_bot");
  });

  it("normalizes whitespace and a leading @", () => {
    expect(telegramBotUrl(" @my_bot ")).toBe("https://t.me/my_bot");
  });

  it("returns null when there is no username", () => {
    expect(telegramBotUrl(null)).toBeNull();
    expect(telegramBotUrl("   ")).toBeNull();
  });
});
