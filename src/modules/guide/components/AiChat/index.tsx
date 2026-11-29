import { Image, ScrollView, Text, Textarea, View } from '@tarojs/components';
import { useDidShow } from '@tarojs/taro';
import { memo, useEffect, useState } from 'react';

import {
  FlowerBottom,
  FlowerTop,
  NewChatIcon,
  SendIcon,
  SendIconActive,
  SidebarIcon,
} from '@/common/assets/img/aiChat';
import { Drawer, Loading } from '@/common/components';
import useKeyboardStatus from '@/common/hooks/useKeyboardStatus';

import { selectActiveMessages, useChatStore } from '../../model/chatStore';
import ChatBubble from './ChatBubble';
import SessionSidebar from './SessionSidebar';
import './index.scss';

const BOTTOM_ANCHOR_ID = 'aiChat-bottom-anchor';
const PLACEHOLDER = '问点想问的吧';

const AiChat: React.FC = memo(() => {
  const { isKeyboardShow, keyboardHeight } = useKeyboardStatus();

  const activeThreadId = useChatStore((s) => s.activeThreadId);
  const messages = useChatStore(selectActiveMessages);
  const historyLoading = useChatStore(
    (s) => !!s.activeThreadId && s.historyLoadingId === s.activeThreadId
  );
  const sending = useChatStore((s) => s.sending);
  const newSession = useChatStore((s) => s.newSession);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const loadThreads = useChatStore((s) => s.loadThreads);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [scrollAnchor, setScrollAnchor] = useState('');

  const isEmpty = !activeThreadId;
  const list = messages ?? [];
  const lastMessage = list.length ? list[list.length - 1] : null;
  const canSend = !!draft.trim() && !sending;

  useDidShow(() => {
    void loadThreads(true);
  });

  // scrollIntoView 同值不会再滚，流式期间在两个锚点间交替
  useEffect(() => {
    if (!lastMessage) return;
    setScrollAnchor((prev) =>
      prev === BOTTOM_ANCHOR_ID ? `${BOTTOM_ANCHOR_ID}-b` : BOTTOM_ANCHOR_ID
    );
  }, [lastMessage, lastMessage?.content, isKeyboardShow]);

  const handleSend = () => {
    if (!canSend) return;
    void sendMessage(draft);
    setDraft('');
  };

  const handleNewSession = () => {
    newSession();
    setDraft('');
  };

  const sendButton = (
    <View className={`aiChat_sendButton ${canSend ? 'active' : ''}`} onClick={handleSend}>
      <Image className="aiChat_sendButton_icon" src={canSend ? SendIconActive : SendIcon} />
    </View>
  );

  return (
    <View className="aiChat_page">
      <View className="aiChat_header">
        <View className="aiChat_header_left">
          <View
            className="aiChat_header_iconButton"
            hoverClass="aiChat_header_iconButton_hover"
            onClick={() => setSidebarOpen(true)}
          >
            <Image className="aiChat_header_icon" src={SidebarIcon} />
          </View>
          <View
            className="aiChat_header_iconButton"
            hoverClass="aiChat_header_iconButton_hover"
            onClick={handleNewSession}
          >
            <Image className="aiChat_header_icon" src={NewChatIcon} />
          </View>
        </View>
        <Text className="aiChat_header_title">选课助手</Text>
      </View>

      {isEmpty ? (
        <View className="aiChat_empty">
          <Image className="aiChat_empty_flowerTop" src={FlowerTop} mode="widthFix" />
          <Image className="aiChat_empty_flowerBottom" src={FlowerBottom} mode="widthFix" />
          <Text className="aiChat_empty_logo">MUXI</Text>
          <View className="aiChat_empty_box">
            <Textarea
              className="aiChat_empty_input"
              value={draft}
              placeholder={PLACEHOLDER}
              placeholderClass="aiChat_inputBox_placeholder"
              maxlength={1000}
              disableDefaultPadding
              showConfirmBar={false}
              confirmType="send"
              cursorSpacing={80}
              onInput={(e) => setDraft(e.detail.value)}
              onConfirm={handleSend}
            />
            {sendButton}
          </View>
        </View>
      ) : (
        <>
          <ScrollView
            className="aiChat_messageList"
            scrollY
            scrollIntoView={scrollAnchor}
            enhanced
            showScrollbar={false}
          >
            {historyLoading && !messages && (
              <View className="aiChat_historyLoading">
                <Loading isCenter={false} />
              </View>
            )}

            {list.map((message) => (
              <ChatBubble key={message.id} message={message} />
            ))}

            {/* scroll-view 的 padding-bottom 在小程序里不生效，用占位块让出输入栏 */}
            <View
              className="aiChat_listSpacer"
              style={
                // 渐隐带 80 + 胶囊 100 + 留白 24，与 scss 里 .aiChat_listSpacer 保持一致
                isKeyboardShow ? { height: `calc(${keyboardHeight}px + 204rpx)` } : undefined
              }
            />
            <View id={BOTTOM_ANCHOR_ID} />
            <View id={`${BOTTOM_ANCHOR_ID}-b`} />
          </ScrollView>

          <View
            className={`aiChat_inputBar ${isKeyboardShow ? 'aiChat_inputBar_keyboard' : ''}`}
            style={isKeyboardShow ? { bottom: `${keyboardHeight}px` } : undefined}
          >
            <View className="aiChat_inputWrap">
              <View className="aiChat_inputArea">
                {/* 原生 placeholder 在真机上不受 CSS 行高控制，自己画一个，由 flex 居中 */}
                {/* 常驻节点，只切换可见性；增删节点会让原生输入框重新排版，出现抖动 */}
                <Text className={`aiChat_inputPlaceholder ${draft ? 'hidden' : ''}`}>
                  {PLACEHOLDER}
                </Text>
                <Textarea
                  className="aiChat_inputBox"
                  value={draft}
                  maxlength={1000}
                  autoHeight
                  fixed
                  adjustPosition={false}
                  disableDefaultPadding
                  showConfirmBar={false}
                  confirmType="send"
                  onInput={(e) => setDraft(e.detail.value)}
                  onConfirm={handleSend}
                />
              </View>
              {sendButton}
            </View>
          </View>
        </>
      )}

      <Drawer
        isOpened={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        mode="side"
        side="left"
        width="72vw"
        title="历史会话"
      >
        <SessionSidebar onSelect={() => setSidebarOpen(false)} />
      </Drawer>
    </View>
  );
});

export default AiChat;
