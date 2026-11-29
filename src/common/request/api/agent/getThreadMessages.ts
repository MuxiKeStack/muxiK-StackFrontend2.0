import { request } from '../..';
import type { AgentHistoryItem } from './types';

const getThreadMessages = async (
  threadId: string
): Promise<{ messages: AgentHistoryItem[] | null }> => {
  return await request.get('/agent/threads/:threadId/messages', {
    params: { threadId },
  });
};

export default getThreadMessages;
