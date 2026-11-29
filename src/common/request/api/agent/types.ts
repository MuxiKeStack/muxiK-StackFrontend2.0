/** proto Timestamp 直接序列化的结果，不是时间字符串 */
export interface ProtoTimestamp {
  seconds: number;
  nanos: number;
}

export interface AgentThread {
  thread_id: string;
  title: string;
  created_at: ProtoTimestamp;
  updated_at: ProtoTimestamp;
  item_count: number;
}

export interface AgentThreadList {
  threads: AgentThread[] | null;
  /** 空串表示没有下一页 */
  next_cursor: string;
}

export type AgentHistoryType =
  | 'user_message'
  | 'assistant_message'
  | 'validation_feedback'
  | 'tool_call'
  | 'tool_result';

export interface AgentHistoryItem {
  type: AgentHistoryType;
  content: string;
}

export const AGENT_ERROR = {
  INVALID_INPUT: 412001,
  THREAD_NOT_FOUND: 412002,
} as const;

export function protoTimeToMs(ts: ProtoTimestamp | null | undefined): number {
  if (!ts) return 0;
  return ts.seconds * 1000 + Math.floor((ts.nanos ?? 0) / 1e6);
}
