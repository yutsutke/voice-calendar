// tests/ios.test.js — iOS プロジェクトの設定を縛る（v99・node tests/ios.test.js）
//
// なぜ要るか: iOS の設定の間違いは、Mac の無いこの開発では **Codemagic のビルド（15〜20分）と実機でしか**分からない。
//   兄弟アプリ tsubuyaki の v6 は、iOS 27 の実機で開いた瞬間に落ちた（xcode: latest＝iOS 27 の SDK は UIScene の
//   作法を強制する＝ Info.plist と SceneDelegate が無いと UIKit が落とす）。このアプリも次に最新の Xcode で
//   ビルドすれば同じく落ちる。設定は「文字」なので、ここで読んで縛れる（考え方は tsubuyaki の tests/ios.test.js と同じ）。
//
// 守る不変条件:
//   1. UIScene の3点（Info.plist の UIApplicationSceneManifest・SceneDelegate.swift が Xcode のビルドに入っている・
//      AppDelegate が SceneDelegate を返す）
//   2. 🚨 Quick Action（v64・ホーム長押し → リスト）が SceneDelegate 側にある。UIScene では AppDelegate の
//      launchOptions[.shortcutItem] / performActionFor / applicationDidBecomeActive は**黙って呼ばれない**＝
//      AppDelegate に残っていたら「ビルドは通るのに長押しが効かない」になる（v16 と同じ形の沈黙）
//   3. Info.plist の自分の項目（Siri の別名・Quick Action・権限の説明5つ・輸出コンプライアンス・表示名）
//      ＝ `npx cap add ios` で作り直すと雛形で消える。消えても気づけるように
//   4. 識別子が3か所（capacitor.config.json・Xcode プロジェクト・codemagic.yaml）で同じ
//   5. Capacitor の版が core / cli / ios / android と package-lock.json と CapApp-SPM の Package.swift で同じ
//      ＝ cap sync を流し忘れていない・UIScene に対応した 8.5 以上・ローカルプラグインの前提（8 系）とぶつからない
//   6. package.json にあるローカルプラグインが、全部 CapApp-SPM に入っている
'use strict';
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const plist = read('ios/App/App/Info.plist');
const pbx = read('ios/App/App.xcodeproj/project.pbxproj');
const spm = read('ios/App/CapApp-SPM/Package.swift');
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const cap = JSON.parse(read('capacitor.config.json'));
const cm = read('codemagic.yaml');
const html = read('index.html');
const sdPath = 'ios/App/App/SceneDelegate.swift';
const sd = existsSync(join(root, sdPath)) ? read(sdPath) : '';
const ad = read('ios/App/App/AppDelegate.swift');

let pass = 0;
const failures = [];
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { failures.push(`✗ ${name}\n    ${e.message}`); }
}
function ok(cond, label) { if (!cond) throw new Error(label || 'false だった'); }
function eq(a, b, label) { if (a !== b) throw new Error(`${label || ''} 期待 ${JSON.stringify(b)} / 実際 ${JSON.stringify(a)}`); }
// Swift のコメント行（// …）を除いた本文。コメントに書いた説明でテストが通ってしまわないように
const code = (src) => src.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
// Info.plist の <key>K</key> の直後の <string> を取る（コメントは飛ばす）
function plistString(key) {
  const m = plist.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`));
  return m ? m[1] : null;
}

// ── 1. UIScene の3点 ──────────────────────────────────────────────
t('🚨 UIScene: Info.plist に UIApplicationSceneManifest と SceneDelegate（無いと iOS 27 の SDK で起動時に落ちる）', () => {
  ok(plist.includes('<key>UIApplicationSceneManifest</key>'), 'UIApplicationSceneManifest が無い');
  ok(/<key>UISceneDelegateClassName<\/key>\s*<string>\$\(PRODUCT_MODULE_NAME\)\.SceneDelegate<\/string>/.test(plist), 'SceneDelegate の指定が無い');
  ok(/<key>UISceneConfigurationName<\/key>\s*<string>Default Configuration<\/string>/.test(plist), 'シーンの構成名が AppDelegate の "Default Configuration" と揃っていない');
});
t('🚨 UIScene: SceneDelegate.swift が在り、Xcode のビルド（Sources）に入っている', () => {
  ok(sd, 'SceneDelegate.swift が無い');
  // pbxproj は3か所がつながって初めてビルドに入る: ファイル参照 ← ビルド項目 ← Sources の段（＋App グループに見える）。
  // 「in Sources」という文字はビルド項目の行にもある＝文字の有無だけ見ると、段から外れても通ってしまう（v99 でわざと壊して発見）。
  const bf = pbx.match(/(\w{24}) \/\* SceneDelegate\.swift in Sources \*\/ = \{isa = PBXBuildFile; fileRef = (\w{24}) \/\* SceneDelegate\.swift \*\/; \};/);
  ok(bf, 'SceneDelegate.swift のビルド項目（PBXBuildFile）が無い');
  const [, buildId, fileId] = bf;
  ok(new RegExp(`${fileId} /\\* SceneDelegate\\.swift \\*/ = \\{isa = PBXFileReference;[^}]*path = SceneDelegate\\.swift;`).test(pbx), 'SceneDelegate.swift のファイル参照（PBXFileReference）が無い');
  const sources = pbx.match(/\/\* Begin PBXSourcesBuildPhase section \*\/([\s\S]*?)\/\* End PBXSourcesBuildPhase section \*\//);
  ok(sources && sources[1].includes(`${buildId} /* SceneDelegate.swift in Sources */`), 'SceneDelegate.swift が Sources の段に入っていない（ファイルが在ってもビルドされない）');
  const group = pbx.match(/\/\* App \*\/ = \{\s*isa = PBXGroup;\s*children = \(([\s\S]*?)\);\s*path = App;/);
  ok(group && group[1].includes(fileId), 'SceneDelegate.swift が App グループに入っていない');
  ok(/class SceneDelegate: UIResponder, UIWindowSceneDelegate/.test(sd), 'SceneDelegate の宣言が違う');
  ok(/window\?\.rootViewController = CAPBridgeViewController\(\)/.test(code(sd)), 'SceneDelegate が Capacitor の画面を出していない');
  ok(/SceneDelegateProxy\.shared\.scene\(scene, willConnectTo: session, options: connectionOptions\)/.test(code(sd)), 'willConnectTo を Capacitor（SceneDelegateProxy）へ渡していない');
});
t('🚨 UIScene: AppDelegate が SceneDelegate を返す', () => {
  ok(/configurationForConnecting/.test(code(ad)) && /delegateClass = SceneDelegate\.self/.test(code(ad)), 'AppDelegate が SceneDelegate を返していない');
  ok(/UISceneConfiguration\(name: "Default Configuration"/.test(code(ad)), 'AppDelegate の構成名が Info.plist と揃っていない');
});
t('URL・ユニバーサルリンクの受け口は SceneDelegate から Capacitor へ（雛形どおり）', () => {
  ok(/SceneDelegateProxy\.shared\.scene\(scene, openURLContexts: URLContexts\)/.test(code(sd)), 'openURLContexts を SceneDelegateProxy へ渡していない');
  ok(/SceneDelegateProxy\.shared\.scene\(scene, continue: userActivity\)/.test(code(sd)), 'continue userActivity を SceneDelegateProxy へ渡していない');
});

// ── 2. Quick Action（v64）は SceneDelegate 側 ─────────────────────
t('🚨 Quick Action: cold start は connectionOptions.shortcutItem で受ける', () => {
  ok(/connectionOptions\.shortcutItem/.test(code(sd)), 'SceneDelegate が connectionOptions.shortcutItem を見ていない（長押しからの起動でリストが開かない）');
});
t('🚨 Quick Action: 起動中の長押しは windowScene(_:performActionFor:) で受け、completionHandler を必ず呼ぶ', () => {
  const m = code(sd).match(/func windowScene\(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping \(Bool\) -> Void\) \{([\s\S]*?)\n    \}/);
  ok(m, 'windowScene(_:performActionFor:completionHandler:) が無い（起動中の長押しでリストが開かない）');
  ok(/deliverPendingShortcut\(attempt: 0\)/.test(m[1]), 'performActionFor で届けていない');
  ok(/completionHandler\(true\)/.test(m[1]), 'completionHandler を呼んでいない');
});
t('🚨 Quick Action: 前面に来た時（sceneDidBecomeActive）に保留分を届ける', () => {
  const m = code(sd).match(/func sceneDidBecomeActive\(_ scene: UIScene\) \{([\s\S]*?)\n    \}/);
  ok(m, 'sceneDidBecomeActive が無い（cold start の長押しが届かない）');
  ok(/deliverPendingShortcut\(attempt: 0\)/.test(m[1]), 'sceneDidBecomeActive で届けていない');
});
t('Quick Action: 届け先は SceneDelegate 自身の window の Capacitor 画面・JS の入口名は index.html と同じ', () => {
  ok(/private func deliverPendingShortcut\(attempt: Int\)/.test(code(sd)), 'deliverPendingShortcut が SceneDelegate に無い');
  ok(/window\?\.rootViewController as\? CAPBridgeViewController/.test(code(sd)), 'SceneDelegate の window から Capacitor の画面を取っていない');
  ok(/window\.__vcQuickAction\('list'\)/.test(code(sd)), 'SceneDelegate が window.__vcQuickAction(\'list\') を呼んでいない');
  ok(/window\.__vcQuickAction\s*=\s*function/.test(html), 'index.html に window.__vcQuickAction が無い（native が呼ぶ先が消えた）');
  ok(/import WebKit/.test(sd), 'evaluateJavaScript を使うのに import WebKit が無い');
});
t('Quick Action: Info.plist の type 末尾 .list と SceneDelegate の判定が揃っている', () => {
  ok(/<key>UIApplicationShortcutItemType<\/key>\s*<string>io\.github\.yutsutke\.voicecalendar\.list<\/string>/.test(plist), 'Info.plist の Quick Action（type …voicecalendar.list）が無い');
  ok(/type\.hasSuffix\("\.list"\)/.test(code(sd)), 'SceneDelegate が type 末尾 .list を見ていない');
});
t('🚨 AppDelegate に Quick Action・前面の処理が残っていない（UIScene では黙って呼ばれない）', () => {
  const c = code(ad);
  ok(!/shortcutItem/.test(c), 'AppDelegate に shortcutItem の処理が残っている（UIScene では launchOptions に来ない・performActionFor も呼ばれない）');
  ok(!/performActionFor/.test(c), 'AppDelegate に performActionFor が残っている（UIScene では呼ばれない）');
  ok(!/deliverPendingShortcut|evaluateJavaScript/.test(c), 'AppDelegate に WebView へ届ける処理が残っている（UIScene では AppDelegate の window は nil）');
  const m = c.match(/func applicationDidBecomeActive\(_ application: UIApplication\) \{([\s\S]*?)\n    \}/);
  ok(!m || m[1].trim() === '', 'applicationDidBecomeActive に処理がある（UIScene では呼ばれない＝sceneDidBecomeActive へ）');
});

// ── 3. Info.plist の自分の項目 ─────────────────────────────────────
t('Info.plist が壊れていない（dict / array の開き閉じが揃う・コメントに -- が無い）', () => {
  const count = (re) => (plist.match(re) || []).length;
  eq(count(/<dict>/g), count(/<\/dict>/g), 'dict の開き閉じ');
  eq(count(/<array>/g), count(/<\/array>/g), 'array の開き閉じ');
  for (const [, body] of plist.matchAll(/<!--([\s\S]*?)-->/g)) {
    ok(!body.includes('--'), 'XML のコメントの中に -- がある（plist として読めなくなる）: ' + body.slice(0, 40));
  }
});
t('権限の説明（マイク・音声認識・カレンダー2つ・位置）が空でない＝無いと触れた瞬間に iOS が落とす', () => {
  for (const k of ['NSMicrophoneUsageDescription', 'NSSpeechRecognitionUsageDescription',
    'NSCalendarsWriteOnlyAccessUsageDescription', 'NSCalendarsUsageDescription', 'NSLocationWhenInUseUsageDescription']) {
    const v = plistString(k);
    ok(v && v.trim().length >= 10, `${k} が無い・短すぎる`);
  }
});
t('Siri の別名（v29: ボイスカレンダー／ボイカレ・読みのひらがな）', () => {
  ok(plist.includes('<key>INAlternativeAppNames</key>'), 'INAlternativeAppNames が無い（「ボイカレ開いて」が効かなくなる）');
  for (const [name, hint] of [['ボイスカレンダー', 'ぼいすかれんだー'], ['ボイカレ', 'ぼいかれ']]) {
    ok(new RegExp(`<key>INAlternativeAppName</key>\\s*<string>${name}</string>\\s*<key>INAlternativeAppNamePronunciationHint</key>\\s*<string>${hint}</string>`).test(plist), `Siri の別名「${name}」（${hint}）が無い`);
  }
});
t('表示名・輸出コンプライアンス', () => {
  eq(plistString('CFBundleDisplayName'), 'VoiceCalendar', '表示名');
  ok(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/.test(plist), '輸出コンプライアンスが無い（毎ビルドで質問される）');
});

// ── 4. 識別子 ─────────────────────────────────────────────────────
t('識別子が3か所で同じ（capacitor.config.json・Xcode・codemagic.yaml）', () => {
  const id = cap.appId;
  eq(id, 'io.github.yutsutke.voicecalendar', 'capacitor.config.json');
  const ids = [...pbx.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((m) => m[1]);
  ok(ids.length >= 2 && ids.every((x) => x === id), 'Xcode プロジェクトの識別子が違う: ' + ids.join(','));
  ok(cm.includes(`BUNDLE_ID: "${id}"`), 'codemagic.yaml の BUNDLE_ID が違う');
});

// ── 5. Capacitor の版 ─────────────────────────────────────────────
t('Capacitor の版が core / cli / ios / android と package-lock.json と CapApp-SPM で同じ', () => {
  const v = pkg.dependencies['@capacitor/ios'];
  ok(/^\d+\.\d+\.\d+$/.test(v), '@capacitor/ios を完全一致の版にしていない: ' + v);
  for (const name of ['@capacitor/core', '@capacitor/cli', '@capacitor/android']) {
    eq(pkg.dependencies[name], v, name);
  }
  for (const name of ['@capacitor/core', '@capacitor/cli', '@capacitor/ios', '@capacitor/android']) {
    const entry = lock.packages && lock.packages[`node_modules/${name}`];
    ok(entry, `package-lock.json に ${name} が無い`);
    eq(entry.version, v, `package-lock.json の ${name}`);
  }
  ok(spm.includes(`capacitor-swift-pm.git", exact: "${v}"`), `CapApp-SPM の capacitor-swift-pm が ${v} でない（cap sync を流し忘れた）`);
});
t('Capacitor は 8 系の 8.5 以上（UIScene の雛形は 8.5 から・ローカルプラグインは 8 系前提）', () => {
  const [major, minor] = pkg.dependencies['@capacitor/ios'].split('.').map(Number);
  eq(major, 8, 'Capacitor の大きい版（9 にするとローカルプラグインの capacitor-swift-pm 8 系前提とぶつかる）');
  ok(minor >= 5, 'Capacitor 8.5 未満は UIScene に対応していない: 8.' + minor);
  for (const name of ['calendar-events', 'device-location', 'speech-recognition']) {
    const p = read(`local-plugins/${name}/Package.swift`);
    ok(/capacitor-swift-pm\.git", from: "8\.\d+\.\d+"/.test(p), `${name} の Package.swift が capacitor-swift-pm 8 系（from: "8.x"）でない`);
  }
});

// ── 6. ローカルプラグイン ─────────────────────────────────────────
t('package.json のローカルプラグインが全部 CapApp-SPM に入っている', () => {
  const pascal = (n) => n.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  for (const [name, ref] of Object.entries(pkg.dependencies)) {
    if (!String(ref).startsWith('file:./local-plugins/')) continue;
    ok(spm.includes(`.package(name: "${pascal(name)}", path: "../../../local-plugins/${name}")`), `${name} が CapApp-SPM に無い（またはパスがバックスラッシュ＝Windows で cap sync した）`);
  }
});

console.log(`\nios.test: ${pass} passed, ${failures.length} failed`);
if (failures.length) { console.log('\n' + failures.join('\n')); process.exit(1); }
