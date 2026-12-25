/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Azul da logo (#006AFD) no lugar do azul padrão do Tailwind.
      colors: {
        blue: {
          50: '#EEF5FF', 100: '#DCEAFF', 200: '#B9D5FF', 300: '#85B7FF', 400: '#4A93FF',
          500: '#1F7CFF', 600: '#006AFD', 700: '#0054CC', 800: '#00429F', 900: '#06327A', 950: '#071B3A'
        }
      }
    },
  },
  plugins: [],
}
