"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAppState } from "@/lib/store";
import { updateThread, useInbox, useMessages } from "@/lib/inbox";
import {
  CHANNEL_NAMES,
  FILTERS,
  clientDraft,
  filterThreads,
  fmtWhen,
  followUpDraft,
  isWaiting,
  replyLink,
  threadName,
  type Message,
  type Thread,
  type ThreadFilter,
} from "@/lib/inboxView";
import { fmtDay, ymd } from "@/lib/dates";
import { cloudEnabled } from "@/lib/sync";
import { previewOf } from "@/server/meta/webhook";
import { ClientEditor } from "./Clients";
import { Icon } from "./Icon";
import { ghostButton, outlineButton, primaryButton } from "./Sheet";
import type { Place } from "./Sidebar";
import { useNow, useUI } from "./ui";

/** The Messages screen: every conversation, one filter of them, or one conversation. */
export type MsgPlace = "messages" | `messages:${Exclude<ThreadFilter, "all">}` | `dm:${string}`;

export const isMsg = (p: string): p is MsgPlace => p === "messages" || p.startsWith("messages:") || p.startsWith("dm:");

export const filterOf = (p: MsgPlace): ThreadFilter => (p === "messages" || p.startsWith("dm:") ? "all" : (p.slice(9) as ThreadFilter));
const placeOf = (f: ThreadFilter): MsgPlace => (f === "all" ? "messages" : `messages:${f}`);

/** How many people are waiting on a reply, for the badge on the Messages button. */
export function useWaitingCount(): number {
  const { threads } = useInbox();
  return threads.filter(isWaiting).length;
}

/** The side panel: the filters, with how many are in each. */
export function MessagesNav({ current, onPick }: { current: Place; onPick: (p: Place) => void }) {
  const { threads } = useInbox();
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, filterThreads(threads, f.id).length])), [threads]);
  const icons: Record<ThreadFilter, Parameters<typeof Icon>[0]["name"]> = { all: "chat", waiting: "clock", leads: "flag", archived: "archive" };
  const active = isMsg(current) && !current.startsWith("dm:") ? filterOf(current) : null;

  return (
    <nav className="thin-scroll flex h-full flex-col overflow-y-auto px-3 pb-3">
      <div className="space-y-px">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => onPick(placeOf(f.id))}
            className={`flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-[7px] text-left text-[13.5px] transition-colors duration-150 ${
              active === f.id ? "bg-hover font-medium text-ink" : "text-ink-2 hover:bg-hover hover:text-ink"
            }`}
          >
            <span className={`flex w-[18px] justify-center ${active === f.id ? "text-accent" : "text-muted"}`}>
              <Icon name={icons[f.id]} size={16} />
            </span>
            <span className="min-w-0 flex-1 truncate">{f.label}</span>
            {!!counts[f.id] && f.id !== "archived" && <span className="text-[12px] tabular-nums text-muted">{counts[f.id]}</span>}
          </button>
        ))}
      </div>
      <div className="flex-1" />
      <p className="mt-6 px-2.5 text-[12px] leading-relaxed text-muted">
        Instagram and Facebook messages to Travinyx land here. Reply in the app they came from; your reply shows up here too.
      </p>
    </nav>
  );
}

function Header({ title, onMenu, back, children }: { title: React.ReactNode; onMenu: () => void; back?: () => void; children?: React.ReactNode }) {
  return (
    <header className="mx-auto flex w-full max-w-[840px] items-center gap-2.5 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-10 md:pb-4 md:pt-7">
      {back && (
        <button onClick={back} className="-ml-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Back to messages">
          <Icon name="left" />
        </button>
      )}
      <button onClick={onMenu} className="order-last -mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Messages">
        <Icon name="menu" />
      </button>
      <div className="min-w-0 flex-1">{title}</div>
      {children}
    </header>
  );
}

function ChannelTag({ channel }: { channel: Thread["channel"] }) {
  return <span className="rounded-[5px] bg-sunken px-1.5 py-[1px] text-[11px] font-medium text-ink-2">{CHANNEL_NAMES[channel]}</span>;
}

const EMPTY_TEXT: Record<ThreadFilter, [string, string]> = {
  all: ["No messages yet", "When someone DMs Travinyx on Instagram or Facebook, it shows up here and on your phone."],
  waiting: ["Nobody's waiting", "Everyone who messaged has had a reply."],
  leads: ["No leads yet", "Open a conversation and tap Mark as lead."],
  archived: ["Nothing archived", "Archived conversations come back if they message again."],
};

export function MessagesView({ place, onMenu, onPick }: { place: MsgPlace; onMenu: () => void; onPick: (p: Place) => void }) {
  const { status, threads } = useInbox();
  const state = useAppState();
  const now = new Date(useNow());
  const filter = filterOf(place);
  const shown = useMemo(() => filterThreads(threads, filter), [threads, filter]);
  const title = FILTERS.find((f) => f.id === filter)!.label.replace("All messages", "Messages");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header
        onMenu={onMenu}
        title={
          <h1 className="font-display truncate text-[22px] font-semibold leading-none md:text-[26px]">
            {title}
            {shown.length > 0 && filter !== "archived" && <span className="ml-2.5 text-[15px] font-normal tabular-nums text-muted">{shown.length}</span>}
          </h1>
        }
      />
      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:px-10 md:pb-10">
        <div className="mx-auto max-w-[760px]">
          {!cloudEnabled ? (
            <Empty title="Messages need the online planner" text="Sign in on davids-planner.vercel.app to see Instagram and Facebook messages." />
          ) : status === "loading" ? (
            <p className="mt-20 text-center text-[13px] text-muted">Loading messages…</p>
          ) : status === "error" ? (
            <Empty title="Couldn't load messages" text="Check the connection and open this screen again." />
          ) : shown.length === 0 ? (
            <Empty title={EMPTY_TEXT[filter][0]} text={EMPTY_TEXT[filter][1]} />
          ) : (
            <ul className="-mx-2">
              {shown.map((t) => {
                const waiting = isWaiting(t);
                return (
                  <li key={t.id}>
                    <button
                      onClick={() => onPick(`dm:${t.id}`)}
                      className="flex w-full items-start gap-3 rounded-[var(--radius-md)] px-2 py-2.5 text-left transition-colors duration-150 hover:bg-hover"
                    >
                      <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${waiting ? "bg-accent" : "bg-transparent"}`} aria-label={waiting ? "Waiting for you" : undefined} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className={`min-w-0 truncate text-[14.5px] ${waiting ? "font-semibold text-ink" : "font-medium text-ink-2"}`}>{threadName(t, state.clients)}</span>
                          <ChannelTag channel={t.channel} />
                          {t.status === "lead" && <span className="text-[11.5px] font-medium text-warn">Lead</span>}
                          <span className="ml-auto shrink-0 pl-2 text-[12px] tabular-nums text-muted">{fmtWhen(t.last_message_at, now)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[13px] text-muted">
                          {t.last_direction === "out" && "You: "}
                          {t.last_text}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-20 text-center">
      <p className="font-display text-[15px] font-medium text-ink-2">{title}</p>
      <p className="mx-auto mt-1 max-w-[360px] text-[13px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

export function ThreadView({ threadId, onMenu, onPick, back }: { threadId: string; onMenu: () => void; onPick: (p: Place) => void; back: () => void }) {
  const inbox = useInbox();
  const state = useAppState();
  const ui = useUI();
  const thread = inbox.threads.find((t) => t.id === threadId);
  const { status, messages } = useMessages(threadId);
  const [makingClient, setMakingClient] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const client = thread?.client_id ? (state.clients ?? []).find((c) => c.id === thread.client_id) : undefined;

  // Start at the newest message, and follow new ones in.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  if (!thread) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <Header onMenu={onMenu} back={back} title={<h1 className="font-display text-[22px] font-semibold leading-none md:text-[26px]">Messages</h1>} />
        {inbox.status === "loading" ? (
          <p className="mt-20 text-center text-[13px] text-muted">Loading…</p>
        ) : (
          <Empty title="This conversation isn't here" text="It may have been removed. Go back to see the others." />
        )}
      </div>
    );
  }

  const name = threadName(thread, state.clients);
  const save = async (patch: Parameters<typeof updateThread>[1]) => setProblem(await updateThread(thread.id, patch));
  // Out of Leads or Archived: back to waiting if they wrote last, otherwise replied.
  const settled = thread.last_direction === "in" ? "new" : "replied";
  const first = messages.find((m) => m.direction === "in");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header
        onMenu={onMenu}
        back={back}
        title={
          <>
            <h1 className="font-display truncate text-[20px] font-semibold leading-tight md:text-[24px]">{name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted">
              <ChannelTag channel={thread.channel} />
              {thread.username && <span>@{thread.username}</span>}
              {client && thread.name && thread.name !== name && <span>{thread.name}</span>}
              {thread.status === "lead" && <span className="font-medium text-warn">Lead</span>}
              {thread.status === "archived" && <span>Archived</span>}
            </p>
          </>
        }
      />

      <div className="mx-auto w-full max-w-[840px] pb-3 md:px-10">
        {/* One row that scrolls sideways on a phone, so the conversation keeps the screen. */}
        <div className="flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] md:flex-wrap md:px-0 [&>*]:shrink-0">
          <a href={replyLink(thread)} target="_blank" rel="noopener noreferrer" className={primaryButton}>
            <Icon name="external" size={15} /> Open in {CHANNEL_NAMES[thread.channel]}
          </a>
          {client ? (
            <button className={outlineButton} onClick={() => onPick(`client:${client.id}`)}>
              <Icon name="user" size={15} /> See client
            </button>
          ) : (
            <button className={outlineButton} onClick={() => setMakingClient(true)}>
              <Icon name="user" size={15} /> Make client
            </button>
          )}
          <button className={outlineButton} onClick={() => ui.openNew(followUpDraft(thread, name, state.lists, window.location.origin))}>
            <Icon name="plus" size={15} /> Add follow-up
          </button>
          <button className={ghostButton} onClick={() => save({ status: thread.status === "lead" ? settled : "lead" })}>
            <Icon name="flag" size={15} /> {thread.status === "lead" ? "Not a lead" : "Mark as lead"}
          </button>
          <button
            className={ghostButton}
            onClick={async () => {
              const archiving = thread.status !== "archived";
              await save({ status: archiving ? "archived" : settled });
              if (archiving) back();
            }}
          >
            <Icon name="archive" size={15} /> {thread.status === "archived" ? "Move back" : "Archive"}
          </button>
        </div>
        {problem && <p className="mt-2 px-4 text-[12.5px] text-danger md:px-0">Couldn&apos;t save that: {problem}</p>}
      </div>

      <div className="thin-scroll flex-1 overflow-y-auto border-t border-line px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] pt-4 md:px-10 md:pb-10">
        <div className="mx-auto max-w-[760px]">
          {status === "loading" && <p className="mt-10 text-center text-[13px] text-muted">Loading…</p>}
          {status === "error" && <p className="mt-10 text-center text-[13px] text-muted">Couldn&apos;t load these messages. Check the connection.</p>}
          <Conversation messages={messages} channel={thread.channel} />
          <p className="mt-6 text-center text-[12px] text-muted">
            Reply in {CHANNEL_NAMES[thread.channel]}. What you send there shows up here too.
          </p>
          <div ref={bottom} />
        </div>
      </div>

      {makingClient && (
        <ClientEditor
          draft={clientDraft(thread, first?.text ?? null, first?.sent_at ?? null)}
          onClose={() => setMakingClient(false)}
          onSaved={(c) => void save({ client_id: c.id, ...(c.stage === "lead" && thread.status !== "archived" ? { status: "lead" as const } : {}) })}
        />
      )}
    </div>
  );
}

function Conversation({ messages, channel }: { messages: Message[]; channel: Thread["channel"] }) {
  const now = new Date();
  return (
    <ol className="space-y-1.5">
      {messages.map((m, i) => {
        const at = new Date(m.sent_at);
        const day = ymd(at);
        const showDay = i === 0 || ymd(new Date(messages[i - 1].sent_at)) !== day;
        const out = m.direction === "out";
        return (
          <li key={m.id}>
            {showDay && <p className="pb-2 pt-3 text-center text-[11.5px] font-medium text-muted">{fmtDay(day, now)}</p>}
            <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[80%] rounded-[var(--radius-lg)] px-3.5 py-2 text-[14px] leading-relaxed ${out ? "rounded-br-[6px] bg-accent-soft text-ink" : "rounded-bl-[6px] bg-sunken text-ink"}`}
              >
                {m.attachments.map((a, i) => (
                  <Attachment key={i} type={a.type} url={a.url} channel={channel} />
                ))}
                {m.text && <p className="whitespace-pre-line break-words">{m.text}</p>}
                <p className="mt-0.5 text-right text-[11px] tabular-nums text-muted">
                  {String(at.getHours()).padStart(2, "0")}:{String(at.getMinutes()).padStart(2, "0")}
                </p>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Attachment({ type, url, channel }: { type: string; url: string | null; channel: Thread["channel"] }) {
  const label = previewOf({ text: null, attachments: [{ type, url }] }).replace(/^Sent /, "");
  if (type === "image" && url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="mb-1 block">
        {/* eslint-disable-next-line @next/next/no-img-element -- Meta's links expire, so there's nothing to optimise */}
        <img src={url} alt="Photo they sent" loading="lazy" className="max-h-64 rounded-[var(--radius-md)] object-cover" />
      </a>
    );
  }
  if (!url) return <p className="mb-1 italic text-ink-2">{type === "unsupported" ? `Something only ${CHANNEL_NAMES[channel]} can show` : `A ${label.replace(/^an? /, "")}`}</p>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="mb-1 flex items-center gap-1.5 font-medium text-accent">
      <Icon name="link" size={13} /> Open {label}
    </a>
  );
}
