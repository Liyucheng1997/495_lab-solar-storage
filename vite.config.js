import { defineConfig } from 'vite';

// 相对路径：部署在 GitHub Pages 的子目录下也能找到资源，仓库改名不用再改。
export default defineConfig({
  base: './',
});
