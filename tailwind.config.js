/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // TOKENS OFICIAIS — LAVANDA SUAVE, ÍNDIGO E ORQUÍDEA (CONFORTO VISUAL)
        tech: {
          bg: '#F5F6FC',            // Fundo lavanda ultra-suave sem brilho excessivo
          card: '#FFFFFF',          // Cards branco puro limpo
          cardHover: '#FAF9FF',     // Hover suave lavanda
          medium: '#8F6BE8',        // Violeta-orquídea suave
          white: '#1E1B3A',         // Texto principal índigo-carvão suave (14.5:1 em branco)
          secondaryText: '#525072', // Texto secundário ardósia-lavanda (7.1:1 em branco, WCAG AA+)
          highlight: '#5B4FE0',     // Destaque índigo profundo legível (5.6:1 em branco)
          mint: '#7266E8',          // Botões principais: Índigo-lavanda
          bright: '#5B4FE0',        // Hover índigo profundo
          btnText: '#FFFFFF',       // Texto dos botões principais: Branco
        },
        // Compatibilidade semântica com o ecossistema existente
        tutu: {
          dark: '#F5F6FC',          // Fundo principal lavanda suave (#F5F6FC)
          secondary: '#ECEEFB',     // Superfície névoa lavanda (#ECEEFB)
          blue: '#8F6BE8',          // Violeta-orquídea (#8F6BE8)
          lime: '#7266E8',          // Acento principal índigo-lavanda (#7266E8)
          bright: '#5B4FE0',        // Índigo profundo hover (#5B4FE0)
          light: '#1E1B3A',         // Texto principal índigo-carvão (#1E1B3A)
          muted: '#525072',         // Texto secundário acessível (#525072 — 7.1:1 em branco)
          highlight: '#5B4FE0',     // Destaque textual (#5B4FE0)
        }
      },
      fontFamily: {
        display: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        sans: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      fontSize: {
        'highlight-36': ['3rem', { lineHeight: '1.15', letterSpacing: '-0.02em' }],
      }
    },
  },
  plugins: [],
};
