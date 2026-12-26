import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';

const REPO_RAW_BASE = 'https://raw.githubusercontent.com/m2kx-lab/x-list-studio/main/dist/x-list-studio.user.js';

export default defineConfig({
  plugins: [
    monkey({
      entry: 'src/main.ts',
      userscript: {
        name: 'List Studio for X - フォローからリスト一括登録 (PC/スマホ対応)',
        namespace: 'https://github.com/m2kx-lab/x-list-studio',
        version: '2.0.1',
        description:
          'Xのフォロー一覧から手動チェック＆絞り込みで複数リストへ安全に一括登録できる非公式管理ツール（Mac/Windows Chrome・Safari & iPhone Safari対応）',
        author: 'm2kx-lab',
        license: 'MIT',
        match: [
          'https://x.com/*',
          'https://twitter.com/*',
          'https://mobile.x.com/*',
          'https://mobile.twitter.com/*'
        ],
        grant: ['GM.xmlHttpRequest', 'GM_xmlhttpRequest'],
        connect: ['abs.twimg.com', 'x.com', 'raw.githubusercontent.com'],
        'run-at': 'document-idle',
        updateURL: REPO_RAW_BASE,
        downloadURL: REPO_RAW_BASE
      },
      build: {
        fileName: 'x-list-studio.user.js',
        autoGrant: false
      }
    })
  ]
});
