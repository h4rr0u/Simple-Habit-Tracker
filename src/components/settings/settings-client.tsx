"use client";

import { useEffect, useState } from "react";
import { Bot, Eye, EyeOff, Heart, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  createReminderAction,
  deleteReminderAction,
  deleteTelegramConnectionAction,
  enableTelegramBotAction,
  getTelegramConnectionStatusAction,
  replaceTelegramTokenAction,
  saveChatIdAction,
  saveTelegramTokenAction,
  toggleReminderAction,
} from "@/actions/settings";
import { AppearanceCard } from "@/components/settings/appearance-card";
import { DataCard } from "@/components/settings/data-card";
import { LanguageCard } from "@/components/settings/language-card";
import { SystemCard } from "@/components/settings/system-card";
import { UpdateCard } from "@/components/settings/update-card";
import { useLanguage } from "@/components/language-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { translateActionError } from "@/lib/action-error";
import { restartDesktop } from "@/lib/desktop-bridge";
import { dowLabel } from "@/lib/habit-ui";
import { telegramBotUrl } from "@/lib/telegram-bot-url";
import type { TelegramConnectionStatus } from "@/lib/telegram-connection";
import { cn } from "@/lib/utils";

/**
 * Settings client: Telegram bot binding (chat id with a /start how-to) and
 * the reminder list with add / enable / delete controls.
 */

export interface HabitOption {
  id: number;
  name: string;
  color: string;
}

export interface ReminderRow {
  id: number;
  habitId: number;
  /** Resolved name of the (non-archived) habit this reminder belongs to. */
  habitName: string;
  /** HH:mm (24h). */
  time: string;
  /** Day-of-week numbers (0 = Sunday … 6 = Saturday). */
  daysOfWeek: number[];
  enabled: boolean;
}

/** Monday-first weekday order used by the day chips. */
const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];

interface SettingsClientProps {
  /** Bound chat id, or null when the bot is not linked yet. */
  chatId: number | null;
  habits: HabitOption[];
  reminders: ReminderRow[];
  /** Support link from DONATION_URL; the card is hidden when null. */
  donationUrl: string | null;
  /**
   * Desktop bot enabled state from config.json, or null in a plain browser.
   * Only this boolean crosses the server boundary — never the bot token.
   */
  desktopTelegramBot: boolean | null;
  /** Derived desktop connection state, or null in a plain browser. */
  desktopConnection: TelegramConnectionStatus | null;
  /** config.json autostart value, or null outside the desktop app. */
  desktopAutostart: boolean | null;
}

export function SettingsClient({
  chatId,
  habits,
  reminders,
  donationUrl,
  desktopTelegramBot,
  desktopConnection,
  desktopAutostart,
}: SettingsClientProps) {
  const { t } = useLanguage();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("settings.title")}</h1>
        <p className="text-muted-foreground">{t("settings.subtitle")}</p>
      </div>
      <UpdateCard desktop={desktopAutostart !== null} />
      <LanguageCard />
      <AppearanceCard />
      <DataCard />
      <SystemCard desktopAutostart={desktopAutostart} />
      <TelegramCard chatId={chatId} desktopConnection={desktopConnection} />
      <RemindersCard
        habits={habits}
        reminders={reminders}
        desktopTelegramBot={desktopTelegramBot}
      />
      {donationUrl ? <SupportCard donationUrl={donationUrl} /> : null}
    </div>
  );
}

/* ------------------------------- support ------------------------------ */

function SupportCard({ donationUrl }: { donationUrl: string }) {
  const { t } = useLanguage();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Heart className="size-5 text-primary-text" />
          {t("settings.support.title")}
        </CardTitle>
        <CardDescription>{t("settings.support.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <a href={donationUrl} target="_blank" rel="noopener noreferrer">
            <Heart data-icon="inline-start" />
            {t("common.support")}
          </a>
        </Button>
      </CardContent>
    </Card>
  );
}

/* ------------------------------ telegram ------------------------------ */

function TelegramCard({
  chatId,
  desktopConnection,
}: {
  chatId: number | null;
  desktopConnection: TelegramConnectionStatus | null;
}) {
  const { t } = useLanguage();
  const [value, setValue] = useState(chatId != null ? String(chatId) : "");
  const [pending, setPending] = useState(false);
  const [connection, setConnection] = useState(desktopConnection);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [tokenPending, setTokenPending] = useState(false);
  const [enablePending, setEnablePending] = useState(false);
  const [replacingToken, setReplacingToken] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePending, setDeletePending] = useState(false);

  // Desktop states refresh while the settings page is open and visible, so
  // /start binding, a completed restart and running-bot failures appear
  // without reloading. Failed polls stay silent and never touch form inputs.
  const desktopManaged = desktopConnection !== null;
  useEffect(() => {
    if (!desktopManaged) return;

    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const poll = async () => {
      try {
        const result = await getTelegramConnectionStatusAction({});
        if (!cancelled && !document.hidden && result.ok) {
          setConnection(result.data);
        }
      } catch {
        // Transient poll failures are silent; the next tick retries.
      }
    };

    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };

    const start = () => {
      if (timer !== null || document.hidden) return;
      timer = setInterval(poll, 5000);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
      } else {
        void poll();
        start();
      }
    };

    start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [desktopManaged]);

  const save = async () => {
    setPending(true);
    try {
      const result = await saveChatIdAction({ chatId: value });
      if (result.ok) {
        toast.success(t("settings.telegram.chatLinked"));
        if (connection !== null) {
          setValue(String(result.data));
          setConnection((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              chatId: result.data,
              state:
                prev.state === "awaitingBinding" ? "connected" : prev.state,
            };
          });
        }
      } else {
        toast.error(translateActionError(t, result.error));
      }
    } catch {
      toast.error(t("settings.telegram.chatSaveFailed"));
    } finally {
      setPending(false);
    }
  };

  const saveToken = async () => {
    setTokenPending(true);
    try {
      const result = await saveTelegramTokenAction({ token });
      if (result.ok) {
        setConnection(result.data);
        setToken("");
        setShowToken(false);
        toast.success(t("settings.telegram.tokenSavedToast"));
      } else {
        toast.error(translateActionError(t, result.error));
      }
    } catch {
      toast.error(t("settings.telegram.tokenSaveFailed"));
    } finally {
      setTokenPending(false);
    }
  };

  const replaceToken = async () => {
    setTokenPending(true);
    try {
      const result = await replaceTelegramTokenAction({ token });
      if (result.ok) {
        setConnection(result.data);
        if (result.data.chatId === null) setValue("");
        setToken("");
        setShowToken(false);
        setReplacingToken(false);
        toast.success(
          t(
            result.data.state === "pendingRestart"
              ? "settings.telegram.tokenReplacedToast"
              : "settings.telegram.connectionUpdatedToast",
          ),
        );
      } else {
        toast.error(translateActionError(t, result.error));
      }
    } catch {
      toast.error(t("settings.telegram.tokenSaveFailed"));
    } finally {
      setTokenPending(false);
    }
  };

  const deleteConnection = async () => {
    setDeletePending(true);
    try {
      const result = await deleteTelegramConnectionAction({});
      if (result.ok) {
        setConnection(result.data);
        setToken("");
        setShowToken(false);
        setReplacingToken(false);
        setValue("");
        setDeleteOpen(false);
        toast.success(t("settings.telegram.connectionDeletedToast"));
      } else {
        toast.error(translateActionError(t, result.error));
      }
    } catch {
      toast.error(t("settings.telegram.deleteFailed"));
    } finally {
      setDeletePending(false);
    }
  };

  const enableBot = async () => {
    setEnablePending(true);
    try {
      const result = await enableTelegramBotAction({});
      if (result.ok) {
        setConnection(result.data);
        toast.success(t("settings.telegram.botEnabledToast"));
      } else {
        toast.error(translateActionError(t, result.error));
      }
    } catch {
      toast.error(t("settings.telegram.enableFailed"));
    } finally {
      setEnablePending(false);
    }
  };

  const startReplace = () => {
    setToken("");
    setShowToken(false);
    setReplacingToken(true);
  };

  const cancelReplace = () => {
    setToken("");
    setShowToken(false);
    setReplacingToken(false);
  };

  const tokenForm = (onSubmit: () => void, onCancel?: () => void) => (
    <TokenField
      token={token}
      onChange={setToken}
      showToken={showToken}
      onToggleShow={() => setShowToken((shown) => !shown)}
      onSubmit={onSubmit}
      onCancel={onCancel}
      pending={tokenPending}
    />
  );

  const connectionActions = (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" onClick={startReplace}>
        {t("settings.telegram.replaceToken")}
      </Button>
      <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
        {t("settings.telegram.deleteConnection")}
      </Button>
    </div>
  );

  const restart = async () => {
    const ok = await restartDesktop();
    if (!ok) toast.error(t("settings.telegram.restartFailed"));
  };

  const renderIdentity = ({ asLink }: { asLink: boolean }) => {
    const username = connection?.botUsername ?? null;
    const url = asLink ? telegramBotUrl(username) : null;
    return (
      <div className="flex items-center gap-2 text-sm">
        {username != null ? (
          url ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary-text underline underline-offset-4"
            >
              @{username}
            </a>
          ) : (
            <span className="font-medium">@{username}</span>
          )
        ) : null}
        <code
          className="rounded bg-muted px-1.5 py-0.5 text-xs"
          aria-label={t("settings.telegram.tokenLabel")}
        >
          ••••••••
        </code>
      </div>
    );
  };

  const chatIdField = (
    <ChatIdField
      value={value}
      onChange={setValue}
      onSave={save}
      pending={pending}
    />
  );

  const manualChatId = (
    <details className="rounded-lg border bg-muted/30">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
        {t("settings.telegram.details")}
      </summary>
      <div className="border-t p-3">{chatIdField}</div>
    </details>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bot className="size-5 text-primary-text" />
          {t("settings.telegram.title")}
        </CardTitle>
        <CardDescription>{t("settings.telegram.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {connection === null ? (
          <>
            <div className="flex items-center gap-2 text-sm">
              {chatId != null ? (
                <>
                  <Badge>{t("settings.telegram.connected")}</Badge>
                  <span className="text-muted-foreground">
                    {t("settings.telegram.chatId", { id: chatId })}
                  </span>
                </>
              ) : (
                <>
                  <Badge variant="outline">{t("settings.telegram.notConnected")}</Badge>
                </>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">{t("settings.telegram.instructions")}</p>
              <ol className="list-decimal space-y-1 rounded-lg border bg-muted/30 p-3 pl-7 text-sm text-muted-foreground">
                <li>
                  {t("settings.telegram.stepCreateBefore")}
                  <code className="rounded bg-muted px-1 py-0.5 text-xs">@BotFather</code>
                  {t("settings.telegram.stepCreateAfter")}
                </li>
                <li>
                  {t("settings.telegram.stepTokenBefore")}
                  <code className="rounded bg-muted px-1 py-0.5 text-xs">.env</code>
                  {t("settings.telegram.stepTokenMid")}
                  <code className="rounded bg-muted px-1 py-0.5 text-xs">
                    TELEGRAM_BOT_TOKEN=…
                  </code>
                  {t("settings.telegram.stepTokenAfter")}
                </li>
                <li>
                  {t("settings.telegram.stepRunBefore")}
                  <code className="rounded bg-muted px-1 py-0.5 text-xs">npm run bot:dev</code>
                  {t("settings.telegram.stepRunAfter")}
                </li>
                <li>
                  {t("settings.telegram.stepStartBefore")}
                  <code className="rounded bg-muted px-1 py-0.5 text-xs">/start</code>
                  {t("settings.telegram.stepStartAfter")}
                </li>
              </ol>
            </div>

            {chatIdField}
          </>
        ) : null}

        {connection?.state === "noToken" ? (
          <>
            <div className="space-y-2">
              <p className="text-sm font-medium">{t("settings.telegram.instructions")}</p>
              <ol className="list-decimal space-y-1 rounded-lg border bg-muted/30 p-3 pl-7 text-sm text-muted-foreground">
                <li>
                  {t("settings.telegram.stepCreateBefore")}
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary-text underline underline-offset-4"
                  >
                    {t("settings.telegram.botFatherLink")}
                  </a>
                  {t("settings.telegram.stepCreateAfter")}
                </li>
                <li>{t("settings.telegram.desktopStepSave")}</li>
                <li>{t("settings.telegram.desktopStepRestart")}</li>
              </ol>
            </div>

            {tokenForm(saveToken)}
          </>
        ) : null}

        {connection?.state === "savedTokenDisabled" ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm">
              <Badge variant="outline">{t("settings.telegram.notConnected")}</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={enableBot} disabled={enablePending}>
                {t("settings.telegram.enableBot")}
              </Button>
              {connectionActions}
            </div>
            {replacingToken ? tokenForm(replaceToken, cancelReplace) : null}
          </div>
        ) : null}

        {connection?.state === "pendingRestart" ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm">
              <Badge variant="secondary">{t("settings.telegram.pendingRestart")}</Badge>
            </div>
            {renderIdentity({ asLink: false })}
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={restart}>{t("settings.telegram.restart")}</Button>
              {connectionActions}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("settings.telegram.restartHint")}
            </p>
            {replacingToken ? tokenForm(replaceToken, cancelReplace) : null}
          </div>
        ) : null}

        {connection?.state === "failedToStart" ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm">
              <Badge variant="destructive">
                {t("settings.telegram.failedToStart")}
              </Badge>
            </div>
            {renderIdentity({ asLink: false })}
            <p className="text-sm text-muted-foreground">
              {t(
                connection.failureKind === "auth"
                  ? "settings.telegram.failedAuthCause"
                  : "settings.telegram.failedOtherCause",
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {connection.failureKind === "auth" ? (
                <>
                  <Button onClick={startReplace}>
                    {t("settings.telegram.replaceToken")}
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => setDeleteOpen(true)}
                  >
                    {t("settings.telegram.deleteConnection")}
                  </Button>
                </>
              ) : (
                <>
                  <Button onClick={restart}>{t("settings.telegram.restart")}</Button>
                  {connectionActions}
                </>
              )}
            </div>
            {connection.failureKind !== "auth" ? (
              <p className="text-xs text-muted-foreground">
                {t("settings.telegram.failedOtherHint")}
              </p>
            ) : null}
            {replacingToken ? tokenForm(replaceToken, cancelReplace) : null}
          </div>
        ) : null}

        {connection?.state === "awaitingBinding" ||
        connection?.state === "connected" ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm">
              {connection.state === "connected" && connection.chatId != null ? (
                <>
                  <Badge>{t("settings.telegram.connected")}</Badge>
                  <span className="text-muted-foreground">
                    {t("settings.telegram.chatId", { id: connection.chatId })}
                  </span>
                </>
              ) : (
                <Badge variant="outline">
                  {t("settings.telegram.awaitingBinding")}
                </Badge>
              )}
            </div>
            {renderIdentity({
              asLink: connection.state === "awaitingBinding",
            })}
            {connection.state === "awaitingBinding" ? (
              <p className="text-sm text-muted-foreground">
                {t("settings.telegram.startHint")}
              </p>
            ) : null}
            {connectionActions}
            {replacingToken ? tokenForm(replaceToken, cancelReplace) : null}
            {manualChatId}
          </div>
        ) : null}
      </CardContent>
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.telegram.deleteConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("settings.telegram.deleteConfirmDescription")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(false)}
              disabled={deletePending}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={deleteConnection}
              disabled={deletePending}
            >
              {t("settings.telegram.deleteConnection")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function TokenField({
  token,
  onChange,
  showToken,
  onToggleShow,
  onSubmit,
  onCancel,
  pending,
}: {
  token: string;
  onChange: (value: string) => void;
  showToken: boolean;
  onToggleShow: () => void;
  onSubmit: () => void;
  onCancel?: () => void;
  pending: boolean;
}) {
  const { t } = useLanguage();

  return (
    <div className="space-y-2">
      <Label htmlFor="telegram-bot-token">{t("settings.telegram.tokenLabel")}</Label>
      <div className="flex max-w-md items-center gap-2">
        <div className="relative flex-1">
          <Input
            id="telegram-bot-token"
            type={showToken ? "text" : "password"}
            placeholder={t("settings.telegram.tokenPlaceholder")}
            value={token}
            onChange={(e) => onChange(e.target.value)}
            className="pr-10"
            autoComplete="off"
            spellCheck={false}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute right-1 top-1/2 size-7 -translate-y-1/2"
            onClick={onToggleShow}
            aria-label={t(
              showToken
                ? "settings.telegram.hideToken"
                : "settings.telegram.showToken",
            )}
            aria-pressed={showToken}
          >
            {showToken ? (
              <EyeOff className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
          </Button>
        </div>
        <Button onClick={onSubmit} disabled={pending || token.trim() === ""}>
          <Send data-icon="inline-start" />
          {t("common.save")}
        </Button>
        {onCancel ? (
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            {t("common.cancel")}
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("settings.telegram.tokenHint")}
      </p>
    </div>
  );
}

function ChatIdField({
  value,
  onChange,
  onSave,
  pending,
}: {
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  pending: boolean;
}) {
  const { t } = useLanguage();

  return (
    <div className="space-y-2">
      <Label htmlFor="chat-id">{t("settings.telegram.chatIdLabel")}</Label>
      <div className="flex max-w-sm items-center gap-2">
        <Input
          id="chat-id"
          placeholder={t("settings.telegram.chatIdPlaceholder")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <Button onClick={onSave} disabled={pending || value.trim() === ""}>
          <Send data-icon="inline-start" />
          {t("common.save")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("settings.telegram.chatIdHint")}
      </p>
    </div>
  );
}

/* ------------------------------ reminders ----------------------------- */

const ALL_DAYS = [...DOW_ORDER];

function RemindersCard({
  habits,
  reminders,
  desktopTelegramBot,
}: {
  habits: HabitOption[];
  reminders: ReminderRow[];
  /** Desktop bot state (null in a browser): reminders need the bot running. */
  desktopTelegramBot: boolean | null;
}) {
  const { t } = useLanguage();

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.reminders.title")}</CardTitle>
        <CardDescription>{t("settings.reminders.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {desktopTelegramBot === false ? (
          <p className="text-xs text-muted-foreground">
            {t("settings.reminders.desktopHint")}
          </p>
        ) : null}
        <AddReminderForm habits={habits} />

        {reminders.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t("settings.reminders.empty")}
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {reminders.map((reminder) => (
              <ReminderRowItem key={reminder.id} reminder={reminder} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function AddReminderForm({ habits }: { habits: HabitOption[] }) {
  const { t } = useLanguage();
  const [habitId, setHabitId] = useState<string>("");
  const [time, setTime] = useState("09:00");
  const [days, setDays] = useState<number[]>(ALL_DAYS);
  const [pending, setPending] = useState(false);

  const toggleDay = (day: number) => {
    setDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const submit = async () => {
    const id = Number(habitId);
    if (!Number.isInteger(id) || id < 1) {
      toast.error(t("settings.reminders.pickHabit"));
      return;
    }
    if (days.length === 0) {
      toast.error(t("settings.reminders.pickDay"));
      return;
    }
    setPending(true);
    try {
      const result = await createReminderAction({ habitId: id, time, daysOfWeek: days });
      if (result.ok) {
        toast.success(t("settings.reminders.created", { time }));
      } else {
        toast.error(translateActionError(t, result.error));
      }
    } catch {
      toast.error(t("settings.reminders.createFailed"));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>{t("settings.reminders.habit")}</Label>
          <Select value={habitId} onValueChange={setHabitId}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder={t("settings.reminders.selectHabit")} />
            </SelectTrigger>
            <SelectContent>
              {habits.map((habit) => (
                <SelectItem key={habit.id} value={String(habit.id)}>
                  {habit.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="reminder-time">{t("settings.reminders.time")}</Label>
          <Input
            id="reminder-time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {DOW_ORDER.map((day) => {
          const active = days.includes(day);
          return (
            <button
              key={day}
              type="button"
              onClick={() => toggleDay(day)}
              className={cn(
                "h-8 min-w-9 rounded-lg border px-2 text-xs font-medium transition-colors",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background hover:bg-muted"
              )}
            >
              {dowLabel(day, t)}
            </button>
          );
        })}
      </div>
      <Button
        onClick={submit}
        disabled={pending || habits.length === 0}
        className="w-full sm:w-auto"
      >
        {t("settings.reminders.add")}
      </Button>
    </div>
  );
}

function ReminderRowItem({ reminder }: { reminder: ReminderRow }) {
  const { t } = useLanguage();
  const [enabled, setEnabled] = useState(reminder.enabled);
  const [pending, setPending] = useState(false);

  const toggle = async (next: boolean) => {
    setPending(true);
    try {
      const result = await toggleReminderAction({ id: reminder.id, enabled: next });
      if (result.ok) {
        setEnabled(next);
      } else {
        toast.error(translateActionError(t, result.error));
      }
    } catch {
      toast.error(t("settings.reminders.updateFailed"));
    } finally {
      setPending(false);
    }
  };

  const remove = async () => {
    setPending(true);
    try {
      const result = await deleteReminderAction({ id: reminder.id });
      if (!result.ok) toast.error(translateActionError(t, result.error));
    } catch {
      toast.error(t("settings.reminders.deleteFailed"));
    } finally {
      setPending(false);
    }
  };

  const days = reminder.daysOfWeek.length === 7
    ? t("settings.reminders.everyDay")
    : [...reminder.daysOfWeek]
        .sort((a, b) => a - b)
        .map((day) => dowLabel(day, t))
        .join(", ");

  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <span className="font-mono text-sm tabular-nums">{reminder.time}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {reminder.habitName}
        </p>
        <p className="truncate text-xs text-muted-foreground">{days}</p>
      </div>
      <Switch checked={enabled} disabled={pending} onCheckedChange={toggle} />
      <Button
        variant="ghost"
        size="icon"
        onClick={remove}
        disabled={pending}
        aria-label={t("common.deleteReminderFor", {
          name: reminder.habitName,
        })}
      >
        <Trash2 className="text-muted-foreground" />
      </Button>
    </li>
  );
}
