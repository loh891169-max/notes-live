/** Enter, except the one that picks a word while typing Japanese, Chinese or Korean: browsers send that with keyCode 229. */
export const isEnter = (e: { key: string; keyCode: number }) => e.key === 'Enter' && e.keyCode !== 229;
