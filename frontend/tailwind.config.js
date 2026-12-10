/** @type {import('tailwindcss').Config} */
const inkScale = {
  50: 'color-mix(in srgb, rgb(var(--palette-ink-rgb)) 2%, rgb(var(--palette-paper-rgb)))',
  100: 'color-mix(in srgb, rgb(var(--palette-ink-rgb)) 7%, rgb(var(--palette-paper-rgb)))',
  200: 'color-mix(in srgb, rgb(var(--palette-ink-rgb)) 14%, rgb(var(--palette-paper-rgb)))',
  300: 'color-mix(in srgb, rgb(var(--palette-ink-rgb)) 24%, rgb(var(--palette-paper-rgb)))',
  400: 'color-mix(in srgb, rgb(var(--palette-ink-rgb)) 40%, rgb(var(--palette-paper-rgb)))',
  500: 'rgb(var(--palette-ink-rgb) / 0.68)',
  600: 'rgb(var(--palette-ink-rgb) / 0.78)',
  700: 'rgb(var(--palette-ink-rgb) / 0.88)',
  800: 'rgb(var(--palette-ink-rgb) / 0.96)',
  900: 'rgb(var(--palette-ink-rgb) / <alpha-value>)',
  950: 'rgb(var(--palette-ink-rgb) / <alpha-value>)',
};

const neutralScale = {
  50: '#F8FAFC',
  100: '#F1F5F9',
  200: '#E2E8F0',
  300: '#CBD5E1',
  400: '#94A3B8',
  500: '#64748B',
  600: '#475569',
  700: '#334155',
  800: '#1E293B',
  900: '#0F172A',
  950: '#020617',
};

const warningScale = {
  50: '#FFFBEB',
  100: '#FEF3C7',
  200: '#FDE68A',
  300: '#FCD34D',
  400: '#FBBF24',
  500: '#D97706',
  600: '#B45309',
  700: '#92400E',
  800: '#78350F',
  900: '#451A03',
  950: '#451A03',
};

const dangerScale = {
  50: '#FEF2F2',
  100: '#FEE2E2',
  200: '#FECACA',
  300: '#FCA5A5',
  400: '#F87171',
  500: '#EF4444',
  600: '#DC2626',
  700: '#B91C1C',
  800: '#991B1B',
  900: '#7F1D1D',
  950: '#450A0A',
};

const tealScale = {
  50: '#F0FDFA',
  100: '#CCFBF1',
  200: '#99F6E4',
  300: '#5EEAD4',
  400: '#2DD4BF',
  500: '#14B8A6',
  600: '#0D9488',
  700: '#0F766E',
  800: '#115E59',
  900: '#134E4A',
  950: '#042F2E',
};

const cyanScale = {
  50: '#ECFEFF',
  100: '#CFFAFE',
  200: '#A5F3FC',
  300: '#67E8F9',
  400: '#22D3EE',
  500: '#06B6D4',
  600: '#0891B2',
  700: '#0E7490',
  800: '#155E75',
  900: '#164E63',
  950: '#083344',
};

const violetScale = {
  50: '#F5F3FF',
  100: '#EDE9FE',
  200: '#DDD6FE',
  300: '#C4B5FD',
  400: '#A78BFA',
  500: '#8B5CF6',
  600: '#7C3AED',
  700: '#6D28D9',
  800: '#5B21B6',
  900: '#4C1D95',
  950: '#2E1065',
};

const successScale = {
  50: 'color-mix(in srgb, rgb(var(--palette-success-rgb)) 7%, rgb(var(--palette-paper-rgb)))',
  100: 'color-mix(in srgb, rgb(var(--palette-success-rgb)) 14%, rgb(var(--palette-paper-rgb)))',
  200: 'color-mix(in srgb, rgb(var(--palette-success-rgb)) 24%, rgb(var(--palette-paper-rgb)))',
  300: 'color-mix(in srgb, rgb(var(--palette-success-rgb)) 38%, rgb(var(--palette-paper-rgb)))',
  400: 'color-mix(in srgb, rgb(var(--palette-success-rgb)) 58%, rgb(var(--palette-paper-rgb)))',
  500: 'rgb(var(--palette-success-strong-rgb) / <alpha-value>)',
  600: 'rgb(var(--palette-success-strong-rgb) / 0.88)',
  700: 'rgb(var(--palette-success-strong-rgb) / 0.94)',
  800: 'rgb(var(--palette-success-strong-rgb) / 0.98)',
  900: 'rgb(var(--palette-success-strong-rgb) / <alpha-value>)',
  950: 'rgb(var(--palette-success-strong-rgb) / <alpha-value>)',
};

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          ink: 'rgb(var(--palette-ink-rgb) / <alpha-value>)',
          navy: 'rgb(var(--palette-ink-rgb) / <alpha-value>)',
          paper: 'rgb(var(--palette-paper-rgb) / <alpha-value>)',
          mist: 'rgb(var(--palette-paper-rgb) / <alpha-value>)',
          white: 'rgb(var(--palette-paper-rgb) / <alpha-value>)',
          accent: 'rgb(var(--palette-accent-rgb) / <alpha-value>)',
          teal: 'rgb(var(--palette-accent-rgb) / <alpha-value>)',
          sky: 'rgb(var(--palette-ink-rgb) / 0.12)',
        },
        slate: neutralScale,
        gray: neutralScale,
        blue: inkScale,
        indigo: inkScale,
        sky: inkScale,
        teal: tealScale,
        cyan: cyanScale,
        emerald: successScale,
        green: successScale,
        amber: warningScale,
        orange: warningScale,
        yellow: warningScale,
        rose: dangerScale,
        red: dangerScale,
        purple: violetScale,
        violet: violetScale,
        white: 'rgb(var(--palette-paper-rgb) / <alpha-value>)',
        black: 'rgb(15 23 42 / <alpha-value>)',
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        elevated: 'var(--shadow-elevated)',
      },
    },
  },
  plugins: [],
};
