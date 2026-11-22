import { request } from '../..';
import type { AgentThreadList } from './types';

export interface GetThreadsQuery {
  limit?: number;
  /** 上一页的 next_cursor，首页不传 */
  cursor?: string;
}

const getThreads = async (query: GetThreadsQuery = {}): Promise<AgentThreadList> => {
  return await request.get('/agent/threads', { query });
};

export default getThreads;
