// Stroke factories for the two ink tools.

import type { Stroke, Point } from '../page-model';

export function createStroke(tool: 'pen' | 'highlighter', color: string, first: Point): Stroke {
  return { tool, color, points: [first] };
}
