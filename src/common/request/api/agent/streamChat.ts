import Taro from '@tarojs/taro';

import { readResponseHeader } from '@/common/auth/session';

import { refreshToken, tryGetStoredToken } from '../../auth/token';
import { BASE_URL } from '../../constants';
import { AuthError } from '../../errors/AuthError';
import { BusinessError } from '../../errors/BusinessError';
import { ClientError } from '../../errors/ClientError';
import { getErrorMeta } from '../../errors/errorCodeMap';
import { NetworkError } from '../../errors/NetworkError';
import { ServerError } from '../../errors/ServerError';

/** agent 一轮可能调多次工具，给足时间 */
const STREAM_TIMEOUT = 5 * 60 * 1000;

export interface StreamChatParams {
  threadId: string;
  input: string;
}

/** 状态帧 Payload 为 null，拿不到工具名，只能分阶段 */
export type AgentPhase = 'thinking' | 'tool' | 'reading' | 'compacting';

export interface StreamChatHandlers {
  onPhase: (phase: AgentPhase) => void;
  /** 每次 tool_call_started 触发一次 */
  onToolCall: () => void;
  onDelta: (text: string) => void;
  /** last_agent_message，可能为空 */
  onComplete: (fullText: string) => void;
  onAborted: (reason: string) => void;
}

export interface StreamChatTask {
  /** 正常结束或被 abort 都 resolve；出错 reject AppError */
  promise: Promise<void>;
  abort: () => void;
}

/** 小程序没有 TextDecoder；chunk 可能把一个汉字切成两半，残留字节留给下一块 */
function createUtf8Decoder() {
  let rest = new Uint8Array(0);

  return (chunk: ArrayBuffer | Uint8Array): string => {
    const input = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    const bytes = new Uint8Array(rest.length + input.length);
    bytes.set(rest);
    bytes.set(input, rest.length);

    let out = '';
    let i = 0;
    while (i < bytes.length) {
      const b = bytes[i];
      const len = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
      if (i + len > bytes.length) break;

      let cp: number;
      if (len === 1) {
        cp = b;
      } else if (len === 2) {
        cp = ((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f);
      } else if (len === 3) {
        cp = ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
      } else {
        cp =
          ((b & 0x07) << 18) |
          ((bytes[i + 1] & 0x3f) << 12) |
          ((bytes[i + 2] & 0x3f) << 6) |
          (bytes[i + 3] & 0x3f);
      }
      out += String.fromCodePoint(cp);
      i += len;
    }

    rest = bytes.slice(i);
    return out;
  };
}

/** 按空行切帧，回调 (event, data) */
function createSseParser(onFrame: (event: string, data: string) => void) {
  let buf = '';

  const emit = (raw: string) => {
    let event = 'message';
    const data: string[] = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (data.length || event !== 'message') onFrame(event, data.join('\n'));
  };

  return {
    feed(text: string) {
      buf += text.replace(/\r\n/g, '\n');
      let idx = buf.indexOf('\n\n');
      while (idx >= 0) {
        emit(buf.slice(0, idx));
        buf = buf.slice(idx + 2);
        idx = buf.indexOf('\n\n');
      }
    },
    flush() {
      if (buf.trim()) emit(buf);
      buf = '';
    },
  };
}

function parseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * POST /agent/chat。
 * 事件 JSON 顶层 snake_case、Payload 及内部字段 PascalCase；流内错误帧是 {type:'error', error}
 */
export function streamChat(
  params: StreamChatParams,
  handlers: StreamChatHandlers
): StreamChatTask {
  let task: Taro.RequestTask<ArrayBuffer> | null = null;
  let aborted = false;

  const run = async (token: string | null, allowRetry: boolean): Promise<void> => {
    if (aborted) return;
    const decode = createUtf8Decoder();
    let allText = '';
    let gotChunk = false;
    let streamError = '';

    const parser = createSseParser((event, data) => {
      if (event === 'done') return;
      const evt = parseJson(data);
      if (!evt) return;

      switch (evt.type) {
        case 'turn_started':
        case 'model_call_started':
          handlers.onPhase('thinking');
          break;
        case 'tool_call_started':
          handlers.onToolCall();
          handlers.onPhase('tool');
          break;
        case 'tool_call_completed':
          handlers.onPhase('reading');
          break;
        case 'compaction_started':
          handlers.onPhase('compacting');
          break;
        case 'agent_message_delta': {
          const delta = evt.Payload?.TextDelta;
          if (delta) handlers.onDelta(delta);
          break;
        }
        case 'turn_complete':
          handlers.onComplete(evt.Payload?.TurnComplete?.last_agent_message ?? '');
          break;
        case 'turn_aborted': {
          // 线上实际是小写 reason；错误帧后紧跟的 aborted 交给错误分支处理
          if (streamError) break;
          const aborted = evt.Payload?.TurnAborted;
          handlers.onAborted(aborted?.reason ?? aborted?.Reason ?? 'aborted');
          break;
        }
        case 'error':
          streamError = evt.error ?? evt.Payload?.Error ?? 'unknown';
          break;
        default:
          break;
      }
    });

    const consume = (text: string) => {
      allText += text;
      parser.feed(text);
    };

    const header: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    };
    if (token) header.Authorization = `Bearer ${token}`;

    task = Taro.request<ArrayBuffer>({
      url: `${BASE_URL}/agent/chat`,
      method: 'POST',
      header,
      data: { thread_id: params.threadId, input: params.input },
      enableChunked: true,
      responseType: 'arraybuffer',
      timeout: STREAM_TIMEOUT,
    });

    task.onChunkReceived?.(({ data }) => {
      gotChunk = true;
      consume(decode(data));
    });

    let res: Taro.request.SuccessCallbackResult<ArrayBuffer>;
    try {
      res = await task;
    } catch {
      if (aborted) return;
      throw new NetworkError();
    }
    if (aborted) return;

    // 不支持分块的环境：整段响应在 success 里一次给
    if (!gotChunk && res.data) {
      const body = res.data as ArrayBuffer | string;
      consume(typeof body === 'string' ? body : decode(body));
    }

    if (res.statusCode === 401) {
      if (!allowRetry) throw new AuthError(401);
      let newToken: string;
      try {
        newToken = await refreshToken();
      } catch {
        throw new AuthError(401);
      }
      if (aborted) return;
      return run(newToken, false);
    }

    // 建流前失败：application/json + {code,msg}
    const contentType =
      readResponseHeader(res.header as Record<string, unknown>, 'content-type') ?? '';
    if (res.statusCode !== 200 || contentType.includes('application/json')) {
      const body = parseJson(allText);
      if (body && typeof body.code === 'number' && body.code !== 0) {
        throw new BusinessError(body.code, body.msg || getErrorMeta(body.code).msg);
      }
      if (res.statusCode >= 500) throw new ServerError(res.statusCode);
      if (res.statusCode !== 200) throw new ClientError(res.statusCode);
      return;
    }

    parser.flush();
    if (streamError) {
      console.error('[agent] stream error:', streamError);
      throw new ServerError(500, '回复出错了，请稍后重试');
    }
  };

  const promise = tryGetStoredToken().then((token) => run(token, true));

  return {
    promise,
    abort() {
      aborted = true;
      task?.abort();
    },
  };
}
