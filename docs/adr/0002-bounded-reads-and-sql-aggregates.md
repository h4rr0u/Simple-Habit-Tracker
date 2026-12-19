# Bound raw history reads and aggregate lifetime metrics

Profile and analytics pages will load raw check-ins only for visible date windows and, where exact current streaks require it, back through the streak walk; lifetime metrics such as XP and longest streak remain exact through SQL-side aggregation. This avoids processing unbounded history in page renders without changing established metric semantics; Server Actions invalidate the page cache, with a 60-second expiry to cover writes from external processes such as the Telegram bot.
