import { Image, Text, View } from '@tarojs/components';
import { memo } from 'react';

import { KstackAvatar } from '@/common/assets/img/aiChat';

import type { ChatMessage } from '../../model/chatStore';
import AgentStatus from './AgentStatus';
import MarkdownText from './MarkdownText';

interface ChatBubbleProps {
  message: ChatMessage;
}

const ChatBubble: React.FC<ChatBubbleProps> = memo(({ message }) => {
  const isUser = message.role === 'user';
  const showStatus = message.status === 'streaming' && !!message.phase;
  const status = showStatus && (
    <AgentStatus
      phase={message.phase!}
      toolCalls={message.toolCalls ?? 0}
      startedAt={message.startedAt ?? Date.now()}
      afterText={!!message.content}
    />
  );

  return (
    <View
      id={`bubble-${message.id}`}
      className={`aiChat_bubble_row ${isUser ? 'aiChat_bubble_row_user' : 'aiChat_bubble_row_assistant'}`}
    >
      {isUser ? (
        <View className="aiChat_bubble_content aiChat_bubble_content_user">
          <Text className="aiChat_bubble_text_user" userSelect>
            {message.content}
          </Text>
        </View>
      ) : (
        <>
          <View className="aiChat_avatar">
            <Image className="aiChat_avatar_img" src={KstackAvatar} mode="aspectFill" />
          </View>
          <View className="aiChat_bubble_content aiChat_bubble_content_assistant">
            {message.content &&
              (message.status === 'error' ? (
                <Text className="aiChat_bubble_text_assistant error">{message.content}</Text>
              ) : (
                <MarkdownText
                  content={message.content}
                  streaming={message.status === 'streaming'}
                />
              ))}
            {status}
          </View>
        </>
      )}
    </View>
  );
});

ChatBubble.displayName = 'ChatBubble';

export default ChatBubble;
