import type { SVGProps } from 'react';

export type IconName =
  | 'cursor'
  | 'hand'
  | 'pen'
  | 'touch'
  | 'touch-off'
  | 'text'
  | 'shapes'
  | 'image'
  | 'eraser'
  | 'undo'
  | 'redo'
  | 'plus'
  | 'back'
  | 'minus'
  | 'fit'
  | 'more'
  | 'trash'
  | 'close'
  | 'check'
  | 'edit'
  | 'download'
  | 'upload'
  | 'palette'
  | 'sun'
  | 'moon';

const finger = 'M10 14.5V9a1.6 1.6 0 013.2 0v4l3.6.8a2 2 0 011.5 2.3l-.6 2.9a2 2 0 01-2 1.5h-3.3a2 2 0 01-1.6-.8L7.6 16a1.4 1.4 0 012.1-1.8M6.8 10.5a5 5 0 119.6 0';

const paths: Record<IconName, React.ReactNode> = {
  cursor: <path d="M5 3l14 8-6.2 1.6L10.5 19z" />,
  hand: (
    <path d="M8 12.5V6.5a1.5 1.5 0 013 0V11m0-2.5a1.5 1.5 0 013 0V11m0-1a1.5 1.5 0 013 0v5.5a6 6 0 01-6 6h-1.2a5 5 0 01-4-2.1l-2.6-3.6a1.6 1.6 0 012.4-2.1L8 16" />
  ),
  pen: (
    <>
      <path d="M4 20l3.6-1 10.8-10.8a2.1 2.1 0 00-3-3L4.6 16z" />
      <path d="M13.5 6.5l3 3" />
    </>
  ),
  touch: <path d={finger} />,
  'touch-off': <path d={`${finger}M4 4l16 16`} />,
  text: <path d="M5 6.5V5h14v1.5M12 5v14M9 19h6" />,
  shapes: (
    <>
      <rect x="4" y="4" width="9" height="9" rx="1.2" />
      <circle cx="16" cy="16" r="4.6" />
    </>
  ),
  image: (
    <>
      <rect x="4" y="4.5" width="16" height="15" rx="2" />
      <circle cx="9" cy="9.5" r="1.4" />
      <path d="M4.5 17l4.5-4.8 3.6 3.7 2.6-2.6L19.5 18" />
    </>
  ),
  eraser: (
    <>
      <path d="M8.5 19.5H20" />
      <path d="M4.8 15.2l6.8-8.7a2 2 0 013 0l2.8 2.8a2 2 0 010 3l-5.7 5.7H8z" />
      <path d="M9.5 7.5l6 6" />
    </>
  ),
  undo: <path d="M9 14L4 9l5-5M4 9h9.5A5.5 5.5 0 0119 14.5v0A5.5 5.5 0 0113.5 20H8" />,
  redo: <path d="M15 14l5-5-5-5M20 9h-9.5A5.5 5.5 0 005 14.5v0A5.5 5.5 0 0010.5 20H16" />,
  plus: <path d="M12 5v14M5 12h14" />,
  back: <path d="M19 12H5m6-6l-6 6 6 6" />,
  minus: <path d="M5 12h14" />,
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  trash: <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  edit: <path d="M4 20l4-1L20 7a2.1 2.1 0 00-3-3L5 16zM14 6l3 3" />,
  download: <path d="M12 4v11m-5-5l5 5 5-5M5 20h14" />,
  upload: <path d="M7 18h-.5a4 4 0 01-.6-7.95 6 6 0 0111.7-1.2A4.5 4.5 0 0117.5 18H17M12 20v-8m-3 3l3-3 3 3" />,
  palette: (
    <>
      <path d="M12 3.5a8.5 8.5 0 000 17c1.3 0 2-.9 2-1.9 0-1.5-1.1-1.7-1.1-2.8 0-.9.7-1.5 1.7-1.5h2a3.9 3.9 0 003.9-3.9c0-3.9-3.8-6.9-8.5-6.9z" />
      <path d="M7.6 12.2h.01M9.6 8h.01M14.4 8h.01" strokeWidth={2.6} />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />,
};

interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 18, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {paths[name]}
    </svg>
  );
}
