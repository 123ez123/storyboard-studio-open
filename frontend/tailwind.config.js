/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{vue,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // 背景层级
        bg: {
          base:    '#0c0c0c',
          panel:   '#141414',
          card:    '#1a1a1a',
          elevated:'#222222',
          overlay: '#2a2a2a',
        },
        // 描边
        line: {
          DEFAULT: 'rgba(255,255,255,0.08)',
          hover:   'rgba(255,255,255,0.14)',
          focus:   'rgba(180,79,255,0.6)',
        },
        // 文字
        ink: {
          primary:   '#f0f0f0',
          secondary: 'rgba(240,240,240,0.55)',
          muted:     'rgba(240,240,240,0.28)',
          disabled:  'rgba(240,240,240,0.18)',
        },
        // 品牌紫色
        brand: {
          50:  'rgba(180,79,255,0.12)',
          100: 'rgba(180,79,255,0.20)',
          400: '#c866ff',
          500: '#b44fff',
          600: '#9933e8',
          700: '#7b2fff',
        },
        success: { DEFAULT: '#34d399', bg: 'rgba(52,211,153,0.12)' },
        warning: { DEFAULT: '#fbbf24', bg: 'rgba(251,191,36,0.12)' },
        danger:  { DEFAULT: '#f87171', bg: 'rgba(248,113,113,0.12)' },
      },
      borderRadius: {
        card:   '12px',
        button: '8px',
        pill:   '999px',
      },
      boxShadow: {
        card:        '0 1px 3px rgba(0,0,0,0.4), 0 4px 16px rgba(0,0,0,0.3)',
        'card-hover':'0 4px 20px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.10)',
        'glow-brand':'0 0 20px rgba(180,79,255,0.35)',
        'glow-sm':   '0 0 8px rgba(180,79,255,0.25)',
      },
      fontFamily: {
        sans: ['-apple-system','BlinkMacSystemFont','"PingFang SC"','"Microsoft YaHei"','sans-serif'],
        mono: ['"JetBrains Mono"','"Fira Code"','monospace'],
      },
      backgroundImage: {
        'brand-gradient':       'linear-gradient(135deg, #b44fff 0%, #7b2fff 100%)',
        'brand-gradient-hover': 'linear-gradient(135deg, #c866ff 0%, #9933e8 100%)',
      },
    },
  },
  plugins: [],
}
