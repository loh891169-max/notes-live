import type { SceneObject } from '../db/types';

/** The colour an object is drawn with, if it is a pen line or a shape. */
export function strokeColor(o: SceneObject): string | undefined {
  return o.type === 'stroke' ? o.color : o.type === 'shape' ? o.stroke : undefined;
}

/** The pen lines and shapes that changing `from` (or every colour) to `to` would alter. */
export function strokesToRecolor(objects: SceneObject[], from: string | 'all', to: string): SceneObject[] {
  return objects.filter((o) => {
    const color = strokeColor(o);
    return color !== undefined && color !== to && (from === 'all' || color === from);
  });
}

export function recolorStrokes(objects: SceneObject[], from: string | 'all', to: string): SceneObject[] {
  const changed = new Set(strokesToRecolor(objects, from, to));
  return objects.map((o) => {
    if (!changed.has(o)) return o;
    return o.type === 'shape' ? { ...o, stroke: to } : ({ ...o, color: to } as SceneObject);
  });
}
