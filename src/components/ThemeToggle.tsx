import { useTheme } from '../state/theme';
import { Icon } from './Icon';

export function ThemeToggle() {
  const dark = useTheme((s) => s.dark);
  const toggle = useTheme((s) => s.toggle);
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button className="icon-btn theme-toggle" onClick={toggle} aria-label={label} title={label}>
      <Icon name={dark ? 'sun' : 'moon'} size={17} />
    </button>
  );
}
