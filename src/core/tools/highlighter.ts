// Highlighter tool: factory for highlighter strokes. Style lives in
// strokes.ts (HIGHLIGHTER_STYLE: wide, constant, translucent, multiply).

import type { Point, Stroke } from '../page-model';

export function createHighlighterStroke(color: string, first: Point): Stroke {
  return { tool: 'highlighter', color, points: [first] };
}