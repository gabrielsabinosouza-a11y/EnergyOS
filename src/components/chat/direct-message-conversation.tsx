"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { ChatComposer, ChatThread } from "@/components/chat";
import { api } from "@/lib/api-client";
import { dmToChatMessage, type DirectMessage, type DirectMessageType, type FriendSummary } from "@/types";
import { useReducedMotion } from "framer-motion";

export function DirectMessageConversation({
  friend,
  currentUserId,
  draft,
  onDraftChange,
  onRead,
}: {
  friend: FriendSummary;
  currentUserId: string;
  draft: string;
  onDraftChange: (value: string) => void;
  onRead: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [replyingTo, setReplyingTo] = useState<DirectMessage | null>(null);
  const [readMessageIds, setReadMessageIds] = useState<Set<number>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [readError, setReadError] = useState(false);
  const [readRetry, setReadRetry] = useState(0);
  const onReadRef = useRef(onRead);
  const lastIdRef = useRef<number | undefined>(undefined);
  const lastReadCheckRef = useRef<number | undefined>(undefined);
  const pendingRef = useRef<DirectMessage[]>([]);
  const tempIdRef = useRef(0);

  useEffect(() => { onReadRef.current = onRead; }, [onRead]);

  const applyServerMessages = useCallback((incoming: DirectMessage[]) => {
    setMessages((previous) => {
      const byId = new Map(previous.map((message) => [message.id, message]));
      for (const message of incoming) byId.set(message.id, message);
      for (const pending of pendingRef.current) {
        if (!byId.has(pending.id)) byId.set(pending.id, pending);
      }
      return [...byId.values()].sort((a, b) => (
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id - b.id
      ));
    });
    const newestServerId = incoming.reduce(
      (max, message) => Math.max(max, message.id),
      lastIdRef.current ?? 0,
    );
    if (newestServerId > 0) lastIdRef.current = newestServerId;
  }, []);

  useEffect(() => {
    let cancelled = false;
    lastIdRef.current = undefined;
    lastReadCheckRef.current = undefined;
    pendingRef.current = [];
    api.getMessages(friend.id)
      .then(({ messages: initial }) => {
        if (cancelled) return;
        applyServerMessages(initial);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError("Não foi possível carregar esta conversa.");
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [applyServerMessages, friend.id, retry]);

  useEffect(() => {
    let cancelled = false;
    api.markDmRead(friend.id).then(() => {
      if (!cancelled) onReadRef.current();
    }).catch(() => {
      if (!cancelled) setReadError(true);
    });
    return () => { cancelled = true; };
  }, [friend.id, readRetry]);

  useEffect(() => {
    let polling = !document.hidden;
    const onVisibilityChange = () => { polling = !document.hidden; };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const interval = window.setInterval(async () => {
      if (!polling) return;
      try {
        const { messages: incoming } = await api.getMessages(friend.id, lastIdRef.current);
        if (incoming.length) applyServerMessages(incoming);
      } catch {
        // Keep the existing incremental polling behavior; the next poll retries.
      }
      // Heartbeat while visible: keeps dm_reads fresh so the server knows
      // this chat is open and skips bell notifications for new messages.
      void api.markDmRead(friend.id).catch(() => {});
    }, 2_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearInterval(interval);
    };
  }, [applyServerMessages, friend.id]);

  useEffect(() => {
    if (document.hidden) return;
    const interval = window.setInterval(async () => {
      const lastId = lastIdRef.current;
      if (!lastId || lastId <= 0 || lastReadCheckRef.current === lastId) return;
      lastReadCheckRef.current = lastId;
      try {
        const { messageIds } = await api.getDmReadMessageIds(friend.id, lastId);
        setReadMessageIds(new Set(messageIds));
      } catch {
        // Read receipts are refreshed on the next interval.
      }
    }, 3_000);
    return () => window.clearInterval(interval);
  }, [friend.id]);

  const addOptimisticMessage = useCallback((message: DirectMessage) => {
    pendingRef.current = [...pendingRef.current, message];
    setMessages((previous) => [...previous, message].sort((a, b) => (
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    )));
  }, []);

  const confirmMessage = useCallback((tempId: number, message: DirectMessage) => {
    pendingRef.current = pendingRef.current.filter((item) => item.id !== tempId);
    setMessages((previous) => {
      const hasTemp = previous.some((item) => item.id === tempId);
      const next = hasTemp
        ? previous.map((item) => item.id === tempId ? message : item)
        : [...previous, message];
      return next.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    });
  }, []);

  const addTextMessage = useCallback(async (body: string, replyToId?: number) => {
    const tempId = -(++tempIdRef.current);
    addOptimisticMessage({
      id: tempId,
      senderId: currentUserId,
      recipientId: friend.id,
      body,
      messageType: "TEXT",
      createdAt: new Date().toISOString(),
      replyToId,
      pending: true,
    });
    try {
      const { message } = await api.sendMessage(friend.id, body, replyToId ? { replyToId } : undefined);
      confirmMessage(tempId, message);
    } catch (sendError) {
      pendingRef.current = pendingRef.current.filter((item) => item.id !== tempId);
      setMessages((previous) => previous.filter((item) => item.id !== tempId));
      throw sendError;
    }
  }, [addOptimisticMessage, confirmMessage, currentUserId, friend.id]);

  const handleSendMedia = useCallback(async (options: {
    messageType: DirectMessageType;
    mediaUrl?: string;
    body?: string;
    mediaDurationSeconds?: number;
    mediaFileName?: string;
    mediaMimeType?: string;
    mediaSizeBytes?: number;
  }) => {
    const tempId = -(++tempIdRef.current);
    addOptimisticMessage({
      id: tempId,
      senderId: currentUserId,
      recipientId: friend.id,
      body: options.body,
      messageType: options.messageType,
      mediaUrl: options.mediaUrl,
      mediaDurationSeconds: options.mediaDurationSeconds,
      mediaFileName: options.mediaFileName,
      mediaMimeType: options.mediaMimeType,
      mediaSizeBytes: options.mediaSizeBytes,
      createdAt: new Date().toISOString(),
      pending: true,
    });
    try {
      const { message } = await api.sendMessage(friend.id, options.body ?? "", options);
      confirmMessage(tempId, message);
    } catch (sendError) {
      pendingRef.current = pendingRef.current.filter((item) => item.id !== tempId);
      setMessages((previous) => previous.filter((item) => item.id !== tempId));
      throw sendError;
    }
  }, [addOptimisticMessage, confirmMessage, currentUserId, friend.id]);

  const handleEdit = useCallback(async (messageId: number, body: string) => {
    const { message } = await api.editDmMessage(messageId, body);
    setMessages((previous) => previous.map((item) => item.id === messageId ? message : item)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
  }, []);

  const handleDelete = useCallback(async (messageId: number) => {
    await api.deleteDmMessage(messageId);
    setMessages((previous) => previous.filter((item) => item.id !== messageId));
  }, []);

  const handleReact = useCallback(async (messageId: number, emoji: string) => {
    const { message } = await api.reactToDmMessage(messageId, emoji);
    setMessages((previous) => previous.map((item) => item.id === messageId ? message : item)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
  }, []);

  const handlePin = useCallback(async (messageId: number) => {
    await api.pinDmMessage(messageId);
    const { messages: refreshed } = await api.getMessages(friend.id);
    applyServerMessages(refreshed);
  }, [applyServerMessages, friend.id]);

  const handleComposerSend = useCallback(async (body: string) => {
    const replyToId = replyingTo?.id;
    if (replyToId) setReplyingTo(null);
    await addTextMessage(body, replyToId);
  }, [addTextMessage, replyingTo]);

  const chatMessages = useMemo(() => messages.map((message) => {
    const converted = dmToChatMessage(message);
    if (message.senderId === friend.id) {
      converted.senderName = friend.displayName;
      converted.senderPhotoUrl = friend.photoUrl;
      converted.senderEquippedDecorationId = friend.equippedDecorationId;
    }
    return converted;
  }), [friend.displayName, friend.equippedDecorationId, friend.id, friend.photoUrl, messages]);

  if (loading) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center" aria-label="Carregando conversa" aria-busy="true">
        <div className="w-full max-w-xl space-y-4 px-6">
          {[0, 1, 2].map((item) => (
            <div key={item} className={`h-12 animate-pulse rounded-2xl bg-[var(--glass-bg)] ${item % 2 ? "ml-auto w-2/3" : "w-3/4"}`} />
          ))}
          <Loader2 className="mx-auto animate-spin text-[var(--accent)]" size={18} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
        <p className="text-sm text-[var(--text-muted)]">{error}</p>
        <button type="button" onClick={() => { setMessages([]); setError(""); setLoading(true); setRetry((value) => value + 1); }} className="rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-2 text-sm text-[var(--text)] hover:border-[var(--accent)]">
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <>
      {readError && (
        <p role="alert" className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-muted)]">
          Não foi possível confirmar a leitura.
          <button type="button" onClick={() => { setReadError(false); setReadRetry((value) => value + 1); }} className="shrink-0 font-semibold text-[var(--accent)]">
            Tentar novamente
          </button>
        </p>
      )}
      <ChatThread
      messages={chatMessages}
      currentUserId={currentUserId}
      reduced={reduced}
      conversationId={`dm:${friend.id}`}
      onSend={(body) => addTextMessage(body)}
      onReply={(body, replyToId) => addTextMessage(body, replyToId)}
      onEdit={handleEdit}
      onDelete={handleDelete}
      onReact={handleReact}
      onTogglePin={handlePin}
      showAvatar={false}
      showSenderName
      linkify
      glassMessages
      quickGreetingLabel="Diga oi 👋"
      readMessageIds={readMessageIds}
      onReplyMessage={(message) => {
        const directMessage = messages.find((item) => item.id === message.id);
        if (directMessage) setReplyingTo(directMessage);
      }}
      replyingTo={replyingTo ? dmToChatMessage(replyingTo) : null}
      onCancelReply={() => setReplyingTo(null)}
      inputSlot={
        <ChatComposer
          replying={Boolean(replyingTo)}
          draftValue={draft}
          onDraftChange={onDraftChange}
          placeholder="Escreva sua mensagem..."
          enableEmoji
          glassSurface
          onSendText={handleComposerSend}
          onSendMedia={handleSendMedia}
        />
      }
      />
    </>
  );
}
