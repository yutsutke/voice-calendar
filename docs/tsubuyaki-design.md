# あの時、あの場所で、つぶやいた — 設計はこちらへ移した

次のアプリ「あの時、あの場所で、つぶやいた」（仮称・Siri の名前は「つぶやき」）の設計は、新しいリポジトリ **`yutsutke/tsubuyaki` の `SPEC.md`** が正。ここには置かない（二重に持たない）。

- 設計: https://github.com/yutsutke/tsubuyaki/blob/main/SPEC.md
- 2026-12-01 にここで起こし、ゆうの決定（公開前提・地名を付ける・新しいリポジトリ・ボイスカレンダーは残す・費用はまず運営側が持つ・Siri は「つぶやき」）を入れてから移した。起こした時の全文はこのファイルの git 履歴にある。

## ボイスカレンダー側で気をつけること

- 向こうは、このリポジトリの engine（parser・schema・rewrite・ai・dictionary・geomap・period・contract・batch）・転写層・adapters（calendar・location）・プラグイン3本を**コミット `bec159f` の時点でコピー**して使っている（向こうの `ORIGIN.md` に一覧と blob）。
- **こちらの engine やプラグインを直したら、向こうにも同じ直しを当てる**（逆も）。コピーしたテストは向こうでも全部通る状態を保つ。
