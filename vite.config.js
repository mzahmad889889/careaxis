import { defineConfig } from 'vite';
export default defineConfig({root:'apps/web',server:{proxy:{'/api':'http://127.0.0.1:4000'}},build:{outDir:'../../dist/web',emptyOutDir:true}});
