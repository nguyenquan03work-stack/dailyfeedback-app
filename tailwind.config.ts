import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Tông màu xanh dương K-Maths, lấy theo bảng màu dùng trong
        // Mau_GiaoAn_Template.docx (Curriculum) để đồng bộ nhận diện thương hiệu.
        brand: {
          50: "#F3F8FD",
          100: "#DDEBF7",
          200: "#BBD8EF",
          300: "#8FBEE2",
          400: "#5C9BCB",
          500: "#2E74B5",
          600: "#2E5395",
          700: "#1F4D78",
          800: "#1F3864",
          900: "#152640",
        },
      },
    },
  },
  plugins: [],
};
export default config;
