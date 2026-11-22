import { request } from '../..';

const createThread = async (): Promise<{ thread_id: string }> => {
  return await request.post('/agent/threads', {});
};

export default createThread;
