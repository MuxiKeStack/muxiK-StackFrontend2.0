import { Text, View } from '@tarojs/components';
import { memo, useEffect, useState } from 'react';

import type { AgentPhase } from '@/common/request/api/agent';

const PHASE_TEXT: Record<AgentPhase, string> = {
  thinking: '正在思考',
  tool: '正在查询课程数据',
  reading: '正在整理查到的信息',
  compacting: '正在回顾之前的对话',
};

interface AgentStatusProps {
  phase: AgentPhase;
  toolCalls: number;
  startedAt: number;
  afterText?: boolean;
}

const AgentStatus: React.FC<AgentStatusProps> = memo(
  ({ phase, toolCalls, startedAt, afterText = false }) => {
    const [now, setNow] = useState(Date.now());

    useEffect(() => {
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
    }, []);

    const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));

    return (
      <View className={`agentStatus ${afterText ? 'agentStatus_afterText' : ''}`}>
        <View className={`agentStatus_icon agentStatus_icon_${phase}`} />
        <Text className="agentStatus_text">{PHASE_TEXT[phase]}</Text>
        <Text className="agentStatus_meta">
          {toolCalls > 0 ? `已查询 ${toolCalls} 次 · ` : ''}
          {seconds}s
        </Text>
      </View>
    );
  }
);

AgentStatus.displayName = 'AgentStatus';

export default AgentStatus;
