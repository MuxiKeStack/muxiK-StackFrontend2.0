import { ScrollView, Text, View } from '@tarojs/components';
import { memo } from 'react';

import { useChatStore } from '../../model/chatStore';
import './SessionSidebar.scss';

interface SessionSidebarProps {
  /** 点击某个会话后由父级负责关闭抽屉 */
  onSelect: () => void;
}

function formatSessionTime(timestamp: number): string {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/** 新建会话入口在顶栏左上角，侧边栏只负责历史会话列表 */
const SessionSidebar: React.FC<SessionSidebarProps> = memo(({ onSelect }) => {
  const threads = useChatStore((s) => s.threads);
  const activeThreadId = useChatStore((s) => s.activeThreadId);
  const loading = useChatStore((s) => s.threadsLoading);
  const loaded = useChatStore((s) => s.threadsLoaded);
  const hasMore = useChatStore((s) => !!s.nextCursor);
  const switchSession = useChatStore((s) => s.switchSession);
  const loadThreads = useChatStore((s) => s.loadThreads);

  const handleSwitch = (threadId: string) => {
    if (threadId !== activeThreadId) switchSession(threadId);
    onSelect();
  };

  let footer = '';
  if (loading) footer = '加载中…';
  else if (loaded && !threads.length) footer = '还没有会话';
  else if (hasMore) footer = '上滑加载更多';

  return (
    <ScrollView
      className="sessionSidebar"
      scrollY
      lowerThreshold={80}
      onScrollToLower={() => void loadThreads()}
    >
      <View className="sessionSidebar_list">
        {threads.map((thread) => (
          <View
            key={thread.id}
            className={`sessionSidebar_item ${thread.id === activeThreadId ? 'active' : ''}`}
            hoverClass="sessionSidebar_item_hover"
            onClick={() => handleSwitch(thread.id)}
          >
            <Text className="sessionSidebar_itemTitle">{thread.title}</Text>
            <Text className="sessionSidebar_itemMeta">{formatSessionTime(thread.updatedAt)}</Text>
          </View>
        ))}
      </View>
      {footer && <Text className="sessionSidebar_footer">{footer}</Text>}
    </ScrollView>
  );
});

SessionSidebar.displayName = 'SessionSidebar';

export default SessionSidebar;
