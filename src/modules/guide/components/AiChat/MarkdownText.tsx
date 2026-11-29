import { View } from '@tarojs/components';
import MarkdownIt from 'markdown-it';
import { memo, useEffect, useMemo, useRef, useState } from 'react';

const md = new MarkdownIt({ html: false, linkify: false, breaks: true });
md.disable(['image']);
// plugin-html 会把带 href 的 <a> 转成 navigator，点了会乱跳；只保留样式
md.renderer.rules.link_open = () => '<a class="aiMd_link">';

/** 流式期间每次增量都整段重渲染太重，限频 */
const STREAM_RENDER_INTERVAL = 200;

function useThrottledValue<T>(value: T, wait: number, enabled: boolean): T {
  const [current, setCurrent] = useState(value);
  const lastRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (!enabled) {
      setCurrent(value);
      return;
    }
    const remain = wait - (Date.now() - lastRef.current);
    if (remain <= 0) {
      lastRef.current = Date.now();
      setCurrent(value);
      return;
    }
    timerRef.current = setTimeout(() => {
      lastRef.current = Date.now();
      setCurrent(value);
    }, remain);
    return () => clearTimeout(timerRef.current);
  }, [value, wait, enabled]);

  return current;
}

interface MarkdownTextProps {
  content: string;
  streaming?: boolean;
}

const MarkdownText: React.FC<MarkdownTextProps> = memo(({ content, streaming = false }) => {
  const source = useThrottledValue(content, STREAM_RENDER_INTERVAL, streaming);
  const html = useMemo(() => md.render(source), [source]);

  return <View className="aiMd" dangerouslySetInnerHTML={{ __html: html }} />;
});

MarkdownText.displayName = 'MarkdownText';

export default MarkdownText;
