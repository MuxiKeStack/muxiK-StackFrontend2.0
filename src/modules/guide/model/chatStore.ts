import Taro from '@tarojs/taro';
import { create } from 'zustand';

import {
  AGENT_ERROR,
  type AgentHistoryItem,
  type AgentPhase,
  type AgentThread,
  createThread,
  getThreadMessages,
  getThreads,
  protoTimeToMs,
  streamChat,
  type StreamChatTask,
} from '@/common/request/api/agent';
import { BusinessError } from '@/common/request/errors/BusinessError';
import { globalErrorHandler } from '@/common/request/handlers/globalErrorHandler';
import { isVisitorMode } from '@/common/utils/isVisitor';
import { registerSessionReset } from '@/common/utils/resetSession';

export type ChatRole = 'assistant' | 'user';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  /** 只有助手消息用：streaming 生成中，error 失败 */
  status?: 'streaming' | 'error';
  /** 以下仅生成中的助手消息有 */
  phase?: AgentPhase;
  toolCalls?: number;
  startedAt?: number;
}

export interface ChatThread {
  id: string;
  title: string;
  updatedAt: number;
}

interface StreamingState {
  threadId: string;
  messageId: string;
}

interface ChatStore {
  threads: ChatThread[];
  nextCursor: string;
  threadsLoading: boolean;
  threadsLoaded: boolean;

  /** 空串 = 新会话草稿态，发第一条消息时才建会话 */
  activeThreadId: string;
  messagesByThread: Record<string, ChatMessage[]>;
  historyLoadingId: string;
  /** 建会话到流结束期间非空，同一时间只允许一路 */
  sending: boolean;
  streaming: StreamingState | null;

  loadThreads: (refresh?: boolean) => Promise<void>;
  newSession: () => void;
  switchSession: (threadId: string) => void;
  sendMessage: (text: string) => Promise<void>;
  reset: () => void;
}

const PAGE_SIZE = 20;
const TITLE_MAX = 60;

let idSeed = 0;
const localId = () => `m-${Date.now()}-${idSeed++}`;

let currentTask: StreamChatTask | null = null;

function toThread(t: AgentThread): ChatThread {
  return { id: t.thread_id, title: t.title || '新会话', updatedAt: protoTimeToMs(t.updated_at) };
}

function toMessages(items: AgentHistoryItem[] | null): ChatMessage[] {
  return (items ?? [])
    .filter((it) => (it.type === 'user_message' || it.type === 'assistant_message') && it.content)
    .map((it): ChatMessage => ({
      id: localId(),
      role: it.type === 'user_message' ? 'user' : 'assistant',
      content: it.content,
    }));
}

function isThreadNotFound(err: unknown): boolean {
  return err instanceof BusinessError && err.code === AGENT_ERROR.THREAD_NOT_FOUND;
}

const initialState = () => ({
  threads: [] as ChatThread[],
  nextCursor: '',
  threadsLoading: false,
  threadsLoaded: false,
  activeThreadId: '',
  messagesByThread: {} as Record<string, ChatMessage[]>,
  historyLoadingId: '',
  sending: false,
  streaming: null as StreamingState | null,
});

export const useChatStore = create<ChatStore>()((set, get) => {
  const patchMessage = (
    threadId: string,
    messageId: string,
    patch: (m: ChatMessage) => Partial<ChatMessage>
  ) => {
    set((state) => {
      const list = state.messagesByThread[threadId];
      if (!list) return state;
      return {
        messagesByThread: {
          ...state.messagesByThread,
          [threadId]: list.map((m) => (m.id === messageId ? { ...m, ...patch(m) } : m)),
        },
      };
    });
  };

  const touchThread = (threadId: string, fallbackTitle: string) => {
    set((state) => {
      const existing = state.threads.find((t) => t.id === threadId);
      const thread: ChatThread = existing
        ? { ...existing, updatedAt: Date.now() }
        : { id: threadId, title: fallbackTitle, updatedAt: Date.now() };
      return { threads: [thread, ...state.threads.filter((t) => t.id !== threadId)] };
    });
  };

  const dropThread = (threadId: string) => {
    set((state) => {
      const rest = { ...state.messagesByThread };
      delete rest[threadId];
      return {
        threads: state.threads.filter((t) => t.id !== threadId),
        messagesByThread: rest,
        activeThreadId: state.activeThreadId === threadId ? '' : state.activeThreadId,
      };
    });
  };

  const loadHistory = async (threadId: string) => {
    set({ historyLoadingId: threadId });
    try {
      const res = await getThreadMessages(threadId);
      set((state) => ({
        messagesByThread: { ...state.messagesByThread, [threadId]: toMessages(res?.messages) },
      }));
    } catch (err) {
      // 全局 toast 已经弹过，这里只收拾本地状态
      if (isThreadNotFound(err)) dropThread(threadId);
    } finally {
      if (get().historyLoadingId === threadId) set({ historyLoadingId: '' });
    }
  };

  return {
    ...initialState(),

    async loadThreads(refresh = false) {
      const { threadsLoading, nextCursor, threadsLoaded } = get();
      if (threadsLoading || isVisitorMode()) return;
      if (!refresh && threadsLoaded && !nextCursor) return;

      set({ threadsLoading: true });
      try {
        const res = await getThreads({
          limit: PAGE_SIZE,
          cursor: refresh ? undefined : nextCursor || undefined,
        });
        const page = (res?.threads ?? []).map(toThread);
        set((state) => {
          const base = refresh ? [] : state.threads;
          const seen = new Set(base.map((t) => t.id));
          return {
            threads: [...base, ...page.filter((t) => !seen.has(t.id))],
            nextCursor: res?.next_cursor ?? '',
            threadsLoaded: true,
          };
        });
      } catch {
        // 错误提示由请求层统一处理
      } finally {
        set({ threadsLoading: false });
      }
    },

    newSession() {
      set({ activeThreadId: '' });
    },

    switchSession(threadId) {
      set({ activeThreadId: threadId });
      const { messagesByThread, streaming } = get();
      // 正在流式写入的会话以本地为准，不拉历史覆盖
      if (!messagesByThread[threadId] && streaming?.threadId !== threadId) {
        void loadHistory(threadId);
      }
    },

    async sendMessage(text) {
      const input = text.trim();
      if (!input || get().sending) return;
      if (isVisitorMode()) {
        void Taro.showToast({ title: '请先登录', icon: 'none' });
        return;
      }
      set({ sending: true });

      let threadId = get().activeThreadId;
      if (!threadId) {
        try {
          threadId = (await createThread()).thread_id;
        } catch {
          set({ sending: false });
          return;
        }
        set((state) => ({
          activeThreadId: state.activeThreadId === '' ? threadId : state.activeThreadId,
          messagesByThread: { ...state.messagesByThread, [threadId]: [] },
        }));
      }

      const assistantId = localId();
      set((state) => ({
        streaming: { threadId, messageId: assistantId },
        messagesByThread: {
          ...state.messagesByThread,
          [threadId]: [
            ...(state.messagesByThread[threadId] ?? []),
            { id: localId(), role: 'user', content: input },
            {
              id: assistantId,
              role: 'assistant',
              content: '',
              status: 'streaming',
              phase: 'thinking',
              toolCalls: 0,
              startedAt: Date.now(),
            },
          ],
        },
      }));
      touchThread(threadId, input.slice(0, TITLE_MAX));

      const task = streamChat(
        { threadId, input },
        {
          onPhase: (phase) => patchMessage(threadId, assistantId, () => ({ phase })),
          onToolCall: () =>
            patchMessage(threadId, assistantId, (m) => ({ toolCalls: (m.toolCalls ?? 0) + 1 })),
          // 出字后清掉阶段；之后若再调工具，状态行会出现在已写文字下方
          onDelta: (delta) =>
            patchMessage(threadId, assistantId, (m) => ({
              content: m.content + delta,
              phase: undefined,
            })),
          onComplete: (full) =>
            patchMessage(threadId, assistantId, (m) => ({
              content: m.content || full,
              status: undefined,
            })),
          onAborted: () =>
            patchMessage(threadId, assistantId, (m) => ({
              content: m.content || '本次回答被中断了',
              status: m.content ? undefined : 'error',
            })),
        }
      );
      currentTask = task;

      try {
        await task.promise;
        patchMessage(threadId, assistantId, (m) =>
          m.status === 'streaming'
            ? m.content
              ? { status: undefined }
              : { content: '没有收到回复，请重试', status: 'error' }
            : {}
        );
      } catch (err) {
        patchMessage(threadId, assistantId, (m) => ({
          content: m.content || '回复失败，请重试',
          status: 'error',
        }));
        void globalErrorHandler.handle(err);
        if (isThreadNotFound(err)) dropThread(threadId);
      } finally {
        if (currentTask === task) currentTask = null;
        set({ sending: false, streaming: null });
      }
    },

    reset() {
      currentTask?.abort();
      currentTask = null;
      set(initialState());
    },
  };
});

registerSessionReset(() => useChatStore.getState().reset());

export const selectActiveMessages = (state: ChatStore): ChatMessage[] | null =>
  state.activeThreadId ? (state.messagesByThread[state.activeThreadId] ?? null) : null;
