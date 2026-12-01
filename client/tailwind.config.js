/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#08090f',
        panel: '#121422',
        panel2: '#1b1f33',
      },
    },
  },
  plugins: [],
};
