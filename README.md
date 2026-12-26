# List Studio for X

X（旧Twitter）のフォロー一覧から、手動チェック＆絞り込みで複数リストへ安全に一括登録できる非公式ユーザースクリプトです。

> **免責事項 / Disclaimer**
> 本ツールは個人利用を目的とした**非公式ツール**であり、X Corp. とは一切関係ありません。X および関連する商標・サービス名は X Corp. の登録商標または商標です。本ツールの利用は自己責任とし、X の利用規約およびレート制限に十分配慮した範囲でご利用ください。
>
> This is an **unofficial**, independent personal utility and is not affiliated with, endorsed by, or sponsored by X Corp. All trademarks belong to their respective owners. Use at your own risk in compliance with applicable terms of service.

## 対応環境
- **Windows / Mac（Chrome・Edge）**: Tampermonkey / Violentmonkey
- **Mac / iPhone（Safari）**: Userscripts（無料・オープンソース）
- **自動レスポンシブUI**: PC（768px以上）では2ペイン管理スタジオ、スマホでは3ステップタブ表示に自動切替

## インストール（自動更新対応）
以下の Raw URL を Tampermonkey または Userscripts から開いてインストールしてください：

`https://raw.githubusercontent.com/m2kx-lab/x-list-studio/main/dist/x-list-studio.user.js`

## 主な機能
- **ユーザープロフィール画面でのクイック追加・削除**：ページ遷移なしでコンパクトなポップアップからリスト検索＆ワンタップで追加／削除
- フォロー一覧の画面取込＆自動スクロール収集
- 名前・`@ID`・プロフィール文でのリアルタイム絞り込み
- 登録済みユーザーの除外（全リスト未登録のみ / 特定リスト別）＆所属リストタグ表示
- 複数リスト同時選択＆手動リストURL/ID追加
- 安全機能：1回あたり上限30件、標準待機間隔5秒（1〜15秒調整可＋ランダム揺らぎ）、`code 104` 連続検知＆HTTP 429 自動一時停止

## 開発・ビルド
```bash
npm install
npm run build
```
ビルド成果物は `dist/x-list-studio.user.js` に出力されます。

## 謝辞・参照（Acknowledgments）
- リストメンバー取得用 GraphQL オペレーション定義のフォールバック参照先として、[fa0311/TwitterInternalAPIDocument](https://github.com/fa0311/TwitterInternalAPIDocument)（MIT License, Copyright (c) 2022 yuki）の公開 JSON を実行時に利用しています（本リポジトリ内に同リポジトリのコードやファイルは複製していません）。

## ライセンス
[MIT License](./LICENSE)
