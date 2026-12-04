import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  future: { hoverOnlyWhenSupported: true }, // no hover style stuck on after a tap
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'rgb(var(--bg-rgb) / <alpha-value>)',
        fg: 'rgb(var(--fg-rgb) / <alpha-value>)',
        muted: 'rgb(var(--muted-rgb) / <alpha-value>)',
        hair: 'var(--hair)',
        glass: 'var(--glass)',
        'glass-strong': 'var(--glass-strong)',
        // Classic palette: ink / paper / one brass accent; status via tone, not rainbow.
        sel: 'rgb(var(--accent-rgb) / <alpha-value>)',
        warn: 'var(--st-busy)',
        bad: 'var(--st-off)',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      borderColor: { DEFAULT: 'var(--hair)' },
      keyframes: {
        'sheet-up': { from: { transform: 'translateY(100%)' }, to: { transform: 'translateY(0)' } },
        'slide-in': { from: { transform: 'translateX(24px)', opacity: '0' }, to: { transform: 'translateX(0)', opacity: '1' } },
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
      },
      animation: {
        'sheet-up': 'sheet-up .28s cubic-bezier(.2,.8,.2,1)',
        'slide-in': 'slide-in .24s cubic-bezier(.2,.8,.2,1)',
        'fade-in': 'fade-in .2s ease-out',
      },
    },
  },
  plugins: [],
};

export default config;
