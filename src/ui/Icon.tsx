import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName = 'today' | 'calendar' | 'sparkle' | 'team' | 'more' | 'report' | 'mic' | 'plus' | 'up' | 'check' | 'folder' | 'chevron';

export function Icon({ name, size = 22, color = '#17171A', strokeWidth = 1.8 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const p = { stroke: color, strokeWidth, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'today' && <Path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" {...p} />}
      {name === 'calendar' && (
        <>
          <Rect x={4} y={5} width={16} height={15} rx={2} {...p} />
          <Path d="M4 10h16M9 3v4M15 3v4" {...p} />
        </>
      )}
      {name === 'sparkle' && <Path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" {...p} />}
      {name === 'team' && (
        <>
          <Circle cx={9} cy={9} r={3} {...p} />
          <Circle cx={17} cy={10} r={2.5} {...p} />
          <Path d="M3 19c0-3 3-5 6-5s6 2 6 5M15 19c0-2 1.5-3.5 4-3.5" {...p} />
        </>
      )}
      {name === 'report' && (
        <>
          <Rect x={5} y={4} width={14} height={17} rx={2} {...p} />
          <Path d="M9 4V3h6v1M9 11l2 2 4-4M9 17h6" {...p} />
        </>
      )}
      {name === 'more' && (
        <>
          <Circle cx={6} cy={12} r={1.3} {...p} />
          <Circle cx={12} cy={12} r={1.3} {...p} />
          <Circle cx={18} cy={12} r={1.3} {...p} />
        </>
      )}
      {name === 'mic' && (
        <>
          <Rect x={9} y={3} width={6} height={11} rx={3} {...p} />
          <Path d="M5 11a7 7 0 0 0 14 0M12 18v3" {...p} />
        </>
      )}
      {name === 'plus' && <Path d="M12 5v14M5 12h14" {...p} />}
      {name === 'up' && <Path d="M12 19V5M6 11l6-6 6 6" {...p} />}
      {name === 'check' && <Path d="M5 12.5l4.5 4.5L19 7" {...p} />}
      {name === 'folder' && <Path d="M3 7h7l2 2h9v10H3z" {...p} />}
      {name === 'chevron' && <Path d="M9 6l6 6-6 6" {...p} />}
    </Svg>
  );
}
