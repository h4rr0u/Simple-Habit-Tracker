/** Builds the public t.me link that opens a bot in Telegram. */
export function telegramBotUrl(username: string | null): string | null {
  if (!username) return null;
  const clean = username.trim().replace(/^@/, "");
  if (!clean) return null;
  return `https://t.me/${encodeURIComponent(clean)}`;
}
