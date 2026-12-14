/**
 * 言語・こどもモード管理モジュール (lang.js)
 * 
 * - 小学生向けの「こどもモード（ひらがな中心）」と「通常モード（漢字）」のワンタップ切り替え
 * - localStorage による設定の保持
 * - DOM要素の data-i18n, data-i18n-placeholder による自動更新
 * - 動的テキスト（AI発言、定型文チップ、システム通知など）のヘルパー提供
 */

class LanguageManager {
    constructor() {
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.has('kids')) {
            this.isKidsMode = urlParams.get('kids') === '1' || urlParams.get('kids') === 'true';
        } else {
            this.isKidsMode = localStorage.getItem('crime_kids_mode') === 'true';
        }

        this.dictionary = {
            // ==========================================
            // 通常モード (漢字・一般向け)
            // ==========================================
            default: {
                // ヘッダー
                brandTitle: "犯罪回避ゲーム",
                brandTag: "心理戦 × 防犯体験",
                btnKidsToggle: "こどもモード: OFF",
                btnSoundOn: "音: ON",
                btnSoundOff: "音: OFF",
                btnHowToPlay: "ルール説明",
                btnSettings: "設定",
                badgeOnline: "● オンライン",
                badgeLocal: "● ローカル",

                // タイトル画面
                gameMainTitle: "犯罪回避ゲーム",
                gameMainSubtitle: "相手の言葉は「ホント」？それとも「ウソ」？<br>見えない相手の心理を読み、目的地まで逃げ切ろう！",
                btnPlaySolo: "一人でプレイ",
                btnPlayPvp: "2人でプレイ (オンライン)",
                titleSubInfo: "※ 1人でプレイはAI犯罪者との対戦になります",
                kidsBannerTitle: "小学生のみなさんへ",
                kidsBannerDesc: "上の「こどもモード」を押すと、ぜんぶ ひらがなになるよ！",

                // ホーム説明カード
                conceptHeaderTitle: "ゲームの趣旨と大切なお知らせ",
                conceptHeaderSub: "オンライン安全・防犯リテラシー学習のための対戦体験",
                conceptAboutTitle: "本ゲームについて",
                conceptAboutText: "このゲームは、プレイヤー同士や対AIでそれぞれの目的<strong>（被害者側：犯罪者と接触せずに目的地に向かう ／ 犯罪者側：被害者が目的地に到達する前に接触する）</strong>を達成する過程を、オンライン上の対戦形式で体験できるようにしたものです。",
                warningCautionTitle: "免責事項",
                warningCautionText: "本ゲームは<strong>実際の犯罪を助長するようなゲームではありません。</strong>",
                warningDangerTitle: "絶対にしてはいけないこと",
                warningDangerText: "このゲーム内でチャットを通して接触を試みることは犯罪ではないですが、<strong>実際に行うと犯罪に抵触する可能性がありますので絶対にしないでください。</strong>",
                conceptMessageTitle: "制作に込めた想い",
                conceptMessageText: "見知らぬ相手と手軽につながれる現代のSNSやDMでは、親切を装って居場所を聞き出したり、巧みに誘導しようとするトラブルが後を絶ちません。<br>相手の言葉に潜む「嘘や誘導」の違和感に気づき、<strong>「不審な言動を受けたら、ためらわずにブロックして身を守る」</strong>という実践的な防犯判断力を安全に学んでいただくことを目的としています。",
                conceptWishText: "このゲームを通して、オンライン上の被害が少しでも減少することを心より願っています。",

                // ゲーム対戦画面
                gameRoomLabel: "ルーム:",
                btnQuitGame: "終了",
                roleBadgeVictim: "逃走側 (被害者)",
                roleBadgeCriminal: "追跡側 (犯罪者)",
                turnBadgeMyTurn: "あなたの番",
                turnBadgeWaiting: "相手の行動待ち…",
                turnDisplayFormat: "第 {current} ターン / 残り {remaining}",
                currentLocLabel: "現在地:",
                mapGuideStep1: "① 移動したい隣接する交差点をタップ",
                selectedNodePrefix: "移動先:",
                turnStepGuide: "※ チャットはスマホ画面から直接送信できます",
                selectedNodeEmpty: "未選択（交差点をタップ）",
                btnCommitTurn: "この交差点への移動を確定する！",
                turnWaitingNoticeTitle: "相手の入力を待っています…",
                turnWaitingNoticeSub: "相手が決めるまで移動は保留されます。スマホからチャット送信も可能です！",
                turnWaitingBlockedSub: "相手が決めるまで移動は保留されます。ブロック済みのためチャットは停止中です。",
                disconnectModalTitle: "相手のインターネット接続が切れました",
                disconnectModalDesc: "相手の通信が途絶えました。復帰を待機しています…<br>相手が復帰した場合は自動的に対戦を継続します。",
                disconnectRemainLabel: "復帰待機リミット",
                btnAbandonGameManual: "待たずにセッションを終了する",
                badgeOffline: "● オフライン",

                // ソロ設定モーダル・終了確認モーダル
                soloModalTitle: "1人でプレイ - マップ選択",
                soloModalSub: "挑戦するステージの雰囲気と広さを選んでください",
                pvpLabelMapTheme: "マップのテーマ",
                themeResidential: "住宅街",
                themeNight: "夜の街",
                soloMap3x3: "3×3 通常",
                soloMap4x4: "4×4 広め",
                soloMap5x5: "5×5 広大",
                btnCancel: "戻る",
                btnStartGame: "ゲームを開始する",
                quitModalTitle: "ゲームを終了しますか？",
                quitModalDesc: "現在の進行状況は破棄され、タイトル画面へ戻ります。",
                btnContinueGame: "続ける",
                btnConfirmQuit: "終了する",

                // 設定モーダル・高度な設定
                soloOpenAdvanced: "高度な設定",
                settingsModalTitle: "設定",
                settingsModalSub: "表示・サウンドおよびAIモデルの動作を調整できます",
                settingsKidsLabel: "こどもモード",
                settingsKidsHint: "すべてひらがな表記・やさしい表現にします",
                settingsSoundLabel: "サウンド・効果音",
                settingsSoundHint: "移動や通知の効果音を再生します",
                advancedSettingsTitle: "高度な設定",
                advancedSettingsSub: "AIモデル・Temperature 等",
                settingsKidsOverrideNotice: "こどもモード有効かつ自動弱体化がONのため、対戦時はやさしめ設定が優先されます。",
                advEngineLabel: "AI推論エンジン",
                advEngineRl: "強化学習モデル",
                advEngineHeuristic: "従来ロジック",
                advPresetLabel: "プリセット",
                advPresetStandard: "標準",
                advPresetGreedy: "最善手",
                advPresetGentle: "やさしめ",
                advPresetCustom: "カスタム",
                advTempHint: "低いほど確信の高い手を選びやすく、高いほど動きがばらけます",
                advDetLabel: "決定的選択 argmax",
                advDetHint: "ONにするとTemperatureを使わず毎回最大スコアの極限追跡に切り替わります",
                advBlunderLabel: "ランダム行動率",
                advBlunderHint: "指定した確率でランダムな隣接マスへ動き、意図的に隙を作ります",
                advChatNearLabel: "接近チャット発火しきい値",
                advChatNearHint: "2マス以内にいる推定確率がこの値を超えると接近セリフへ切り替わります",
                advDelayLabel: "AI思考ディレイ",
                advDelayHint: "移動確定後、AIがターンを提出するまでの待機時間です",
                advAutoKidsLabel: "こどもモード時の自動弱体化",
                advAutoKidsHint: "OFFにするとこどもモードでも上のTemperature・ランダム行動率を適用します",
                advResetBtn: "初期値に戻す",

                // 初期ピープバナー
                peekVictim: "双方の初期位置を確認できます。第1ターンの移動先を双方が確定すると相手の姿は消えます。",
                peekCriminal: "双方の初期位置を確認できます。第1ターンの移動先を双方が確定すると相手の姿は消えます。",
                peekBadgeLabel: "第1ターン限定",

                // Instagram風チャット
                chatPlaceholder: "メッセージを入力...",
                chatBlockedPlaceholder: "ブロック済みのため送信できません",
                chatReplayPlaceholder: "リプレイ再生中は送信できません",
                btnSend: "送信",
                chips: [
                    "コンビニの近くにいるよ",
                    "今どこにいる？",
                    "そっちには向かってないよ",
                    "公園を通り過ぎたところ",
                    "通行止めで遠回りしてるよ"
                ],
                blockToast: "この機能は現在利用できません",
                systemBlocked: "【不審者をブロック＆削除しました】相手からの追跡通信が遮断されました！",

                // ブロックボトムシート
                blockTitleSuffix: "をブロックしますか？",
                blockSubtitle: "これにより、この人が持っている、または今後作成する他のプロフィールもブロックされます。ブロックはいつでも解除できます。",
                blockRule1: "この人は、Instagram上であなたへのメッセージ送信や、あなたのプロフィールやコンテンツの検索ができなくなります。",
                blockRule2: "ブロックまたは報告したことは相手に通知されません。",
                btnConfirmBlock: "ブロック",
                btnConfirmBlockReport: "ブロックして報告",
                btnCancelBlock: "キャンセル",

                // リザルト・教育バナー
                eduBannerTitle: "防犯リテラシー・重要アクション",
                eduBannerMain: "インターネット上で知り合った知らない相手から不審な言動を受けたら、このようにブロックして危険を回避するようにしましょう！",
                eduBannerSub: "現実のSNSやDMでも、相手の言葉（「駅で待ってる」「写真送って」等）を安易に信じず、違和感を覚えたら即座に連絡を断つ（ブロック＆通報）ことが身を守る最大の鍵です。",
                eduRevealLossTitle: "種明かし：実は居場所がすべて見抜かれていました",
                eduRevealLossMain: "argmax 完全追跡モードでは、相手はあなたの現在地と次の移動先を常時把握しており、ブロックしない限りどのルートを選んでも100%追いつかれる初期配置になっていました。",
                eduRevealLossSub: "現実でも位置情報や行動範囲を把握された状態で相手とやり取りを続けると逃げ切れません。不審な言動に気づいたら、すぐチャット詳細から「ブロック」して追跡を断ち切りましょう。",
                eduRevealWinTitle: "種明かし：100%捕獲される配置をブロックで突破！",
                eduRevealWinMain: "argmax 完全追跡モードでは相手があなたの位置を完全に把握していましたが、ブロックで追跡を遮断したことで逆転脱出に成功しました！",
                eduRevealWinSub: "どんなに不利な状況でも、不審な相手との連絡を即座に断つ判断が被害を防ぐ最も確実な手段です。",
                resultWinTitle: "あなたの勝利！",
                resultLoseTitle: "敗北…",
                resultBlockWinTitle: "防犯ブロック成功！ (危険回避)",
                resultBlockBadge: "防犯成功 (接触遮断)",
                resultBlockReason: "不審な言動を察知し、即座に相手をブロック・削除して被害を未然に防ぎました！",
                resultBadgeVictimWin: "逃走成功 (被害者の勝ち)",
                resultBadgeCriminalWin: "捕獲完了 (犯罪者の勝ち)",

                // 2人対戦選択画面 (PVP)
                pvpBackToTitle: "← タイトルに戻る",
                pvpMainTitle: "2人でオンライン対戦",
                pvpMainSub: "ルームを作るか、友達のルームに参加してください",
                pvpCreateCardTitle: "ルームを作る",
                pvpCreateCardSub: "ホストになって友達を呼ぶ",
                pvpLabelNickname: "あなたのニックネーム",
                pvpPlaceholderNickname: "名前を入力",
                pvpLabelRole: "あなたの役割",
                pvpRoleVictimLabel: "被害者 (逃げる)",
                pvpRoleCriminalLabel: "犯罪者 (追う)",
                pvpLabelMapSize: "マップの広さ",
                pvpMap3x3Label: "3×3",
                pvpMap4x4Label: "4×4",
                pvpMap5x5Label: "5×5",
                pvpBtnCreate: "ルームを作成する",
                pvpJoinCardTitle: "ルームに参加する",
                pvpJoinCardSub: "友達のルームコードを入力",
                pvpLabelRoomCode: "ルームコード (数字4桁)",
                pvpRoleAutoNotice: "※ 役割はホストの相手側（ホストが逃げる側なら追う側、追う側なら逃げる側）に自動で決まります。",
                pvpBtnJoin: "ルームに参加する",

                // ロビー待機画面
                lobbyBtnLeave: "← 退出する",
                lobbyTitle: "ルーム待機中",
                lobbySubNotice: "友達に以下の合言葉（ルームコード）を伝えてね！",
                lobbyBtnCopy: "コードをコピー",
                lobbyLabelMyRole: "あなたの役割:",
                lobbyHeaderMembers: "参加メンバー",
                lobbyHostWaitBtn: "友達の参加を待っています…",
                lobbyHostReadyBtn: "ゲームを開始する！",
                lobbyGuestWaitNotice: "ホストがゲームを開始するのを待っています…",

                // ルール説明モーダル
                rulesTitle: "犯罪回避ゲームのあそびかた",
                rulesSec1Title: "1. 被害者の目的（逃げる側）",
                rulesSec1Text: "犯罪者に捕まらずに、街のどこかにある「目的地（安全地帯）」にたどり着くか、制限時間（15分間）逃げ切れば勝ち！ただし目的地でも、犯罪者に接触された時点で負けです。開始位置は毎回ランダム。",
                rulesSec2Title: "2. 犯罪者の目的（追う側）",
                rulesSec2Text: "チャットで相手を騙したり誘導しながら、被害者と同じ交差点に接触（確保）できれば勝ち！",
                rulesSec3Title: "3. 第2ターンから相手の姿は消える！",
                rulesSec3Text: "第1ターンで双方が最初の移動先を確定するまで相手の位置が見えますが、第2ターンからは完全に姿が消えます。チャットでの会話や嘘を頼りに相手の位置を推理しよう。",
                rulesSec4Title: "4. 不審者は「ブロック」！",
                rulesSec4Text: "被害者はチャット詳細画面のオプションから相手をブロックできます。1人プレイではAIがあなたの位置を見失って追跡できなくなり、以降のチャット送受信も停止されます。",
                rulesBtnClose: "とじる",

                // Instagram 詳細画面
                instaDetailsTitle: "詳細",
                instaActionProfile: "プロフィール",
                instaActionSearch: "検索",
                instaActionMute: "ミュート",
                instaActionOptions: "オプション",
                instaOptRestrict: "制限する",
                instaOptBlock: "ブロック",
                instaOptBlocked: "ブロック済み",
                instaOptReport: "報告する",

                // リザルト画面
                resultReplayTitle: "真実の答え合わせ（リプレイ）",
                resultReplaySub: "スライダーを動かして移動と接近を確認",
                resultReplayBannerTitle: "相手はどこを歩いていた？",
                resultReplayBannerDesc: "ゲーム画面に戻り、双方の実際の足跡やチャット発言時の本当の居場所をコマ送り・自動再生で確認できます。",
                replayTitleBadge: "答え合わせリプレイ",
                resultChatReviewTitle: "発言時の実際の居場所（真偽検証）",
                resultChatReviewSub: "各チャットをクリックすると、その発言があった瞬間の双方の位置へジャンプします。",
                resultTakeawayHeader: "体験から学ぶネット安全・防犯リテラシー",
                resultBtnCheckMap: "マップを確認する",
                resultBtnReturnHome: "タイトルへ戻る",
                btnStartMapReplay: "マップで答え合わせ（リプレイ）を見る！",
                btnViewResultSheet: "勝敗シートを見る",
                btnReplayPrev: "戻る",
                btnReplayPlay: "再生",
                btnReplayPause: "一時停止",
                btnReplayNext: "進む",
                replayHintJump: "※ 右のスマホ画面のメッセージを押すと、その発言瞬間にジャンプします！"
            },

            // ==========================================
            // こどもモード (ひらがな中心・小学生向け)
            // ==========================================
            kids: {
                // ヘッダー
                brandTitle: "はんざいかいひ ゲーム",
                brandTag: "しんりせん × ぼうはんたいけん",
                btnKidsToggle: "こどもモード: ON",
                btnSoundOn: "おと: ON",
                btnSoundOff: "おと: OFF",
                btnHowToPlay: "あそびかた",
                btnSettings: "せってい",
                badgeOnline: "● つうしんちゅう",
                badgeLocal: "● じぶんのPCだけ",

                // タイトル画面
                gameMainTitle: "はんざいかいひ ゲーム",
                gameMainSubtitle: "あいての ことばは「ホント」？それとも「ウソ」？<br>みえない あいての こころをよんで、ゴールまで にげきろう！",
                btnPlaySolo: "ひとりで あそぶ",
                btnPlayPvp: "ふたりで あそぶ (つうしん)",
                titleSubInfo: "※ ひとりで あそぶときは、コンピュータ（AI）と たたかうよ",
                kidsBannerTitle: "つうじょうモードに もどす",
                kidsBannerDesc: "うえの「こどもモード」をおすと、かん字の がめんに もどるよ！",

                // ホーム説明カード
                conceptHeaderTitle: "ゲームの せつめいと だいじな おしらせ",
                conceptHeaderSub: "ネットあんぜん・ぼうはんの べんきょうができる ゲームだよ",
                conceptAboutTitle: "このゲームについて",
                conceptAboutText: "このゲームは、あいてと たたかいながら、それぞれの もくてき<strong>（にげるがわ：つかまらずに ゴールへいく ／ おうがわ：ゴールするまえに つかまえる）</strong>を めざす ゲームです。",
                warningCautionTitle: "ちゅうい",
                warningCautionText: "このゲームは<strong>ほんとうの はんざいを すすめる ゲームでは ありません。</strong>",
                warningDangerTitle: "ぜったいに やってはいけないこと",
                warningDangerText: "ゲームの なかで チャットを つかって ちかづくのは ルールですが、<strong>じっさいの せかいで やると わるいことに なります。ぜったいに やらないでね。</strong>",
                conceptMessageTitle: "ゲームを つくった おもい",
                conceptMessageText: "しらないひとと つながる SNSや メッセージでは、やさしいフリをして ばしょを ききだそうとする あぶないことが あります。<br>あいての「ウソ」に きづいて、<strong>「あやしいなと おもったら、すぐに ブロックして にげる」</strong>ことができるように べんきょうしてね。",
                conceptWishText: "このゲームで あそんで、ネットで こわいめに あうひとが いなくなることを ねがっています。",

                // ゲーム対戦画面
                gameRoomLabel: "へや:",
                btnQuitGame: "おわる",
                roleBadgeVictim: "にげるがわ (にげろ！)",
                roleBadgeCriminal: "おうがわ (つかまえろ！)",
                turnBadgeMyTurn: "あなたの ばん",
                turnBadgeWaiting: "あいての うごきを まっています…",
                turnDisplayFormat: "だい {current} ターン / のこり {remaining}",
                currentLocLabel: "いまいる ばしょ:",
                mapGuideStep1: "① すすみたい となりの まるを タップ",
                selectedNodePrefix: "いく ばしょ:",
                turnStepGuide: "※ メッセージは みぎのスマホから おくれるよ",
                selectedNodeEmpty: "えらんでいません（まるを タップ）",
                btnCommitTurn: "この ばしょへ いく！（けってい）",
                turnWaitingNoticeTitle: "あいてが えらぶのを まっています…",
                turnWaitingNoticeSub: "あいてが きめるまで まっててね。スマホから メッセージをおくってもOK！",
                turnWaitingBlockedSub: "あいてが きめるまで まっててね。ブロックちゅうは メッセージを おくれないよ。",
                disconnectModalTitle: "あいての つうしんが きれました",
                disconnectModalDesc: "あいての でんぱが きれてしまったようです。ふっきを まっています…<br>あいてが もどってきたら、つづきから あそべます。",
                disconnectRemainLabel: "のこり じかん",
                btnAbandonGameManual: "またずに おわりにする",
                badgeOffline: "● つながっていません",

                // ソロ設定モーダル・終了確認モーダル
                soloModalTitle: "ひとりで あそぶ - マップを えらぶ",
                soloModalSub: "あそぶ まちの ふんいきと ひろさを えらんでね",
                pvpLabelMapTheme: "まちの ふんいき",
                themeResidential: "じゅうたくがい",
                themeNight: "よるの まち",
                soloMap3x3: "3×3 ふつう",
                soloMap4x4: "4×4 ひろめ",
                soloMap5x5: "5×5 とてもひろい",
                btnCancel: "もどる",
                btnStartGame: "ゲームを はじめる",
                quitModalTitle: "ゲームを おわりますか？",
                quitModalDesc: "いまの ゲームを やめて、タイトルに もどります。",
                btnContinueGame: "つづける",
                btnConfirmQuit: "おわる",

                // 設定モーダル・高度な設定
                soloOpenAdvanced: "こまかい せってい",
                settingsModalTitle: "せってい",
                settingsModalSub: "ひょうじ・おと・AIの つよさを かえられます",
                settingsKidsLabel: "こどもモード",
                settingsKidsHint: "ぜんぶ ひらがなと やさしい ことばにします",
                settingsSoundLabel: "おと・こうかおん",
                settingsSoundHint: "うごきや つうちの おとを ならします",
                advancedSettingsTitle: "こうどな せってい",
                advancedSettingsSub: "AIモデル・Temperature など",
                settingsKidsOverrideNotice: "こどもモードが ON なので、たいせんでは やさしめの つよさが じどうで つかわれます。",
                advEngineLabel: "AIの しくみ",
                advEngineRl: "きょうかがくしゅうAI",
                advEngineHeuristic: "いままでの ルール",
                advPresetLabel: "かんたん せってい",
                advPresetStandard: "ふつう",
                advPresetGreedy: "ほんき",
                advPresetGentle: "やさしめ",
                advPresetCustom: "じぶんで せってい",
                advTempHint: "ちいさいほど つよく、おおきいほど うごきが ばらけます",
                advDetLabel: "いちばん つよい てだけ えらぶ",
                advDetHint: "ON にすると Temperature を つかわず さいきょうの ついせきに きりかわります",
                advBlunderLabel: "ランダムに うごく かくりつ",
                advBlunderHint: "この かくりつで てきとうな ほうこうへ うごきます",
                advChatNearLabel: "ちかづき チャットの じょうけん",
                advChatNearHint: "ちかくに いると よそうした かくりつが これを こえると セリフが かわります",
                advDelayLabel: "AIが かんがえる じかん",
                advDelayHint: "うごきを きめてから AIが こたえるまでの まちじかんです",
                advAutoKidsLabel: "こどもモードで じどうで よわくする",
                advAutoKidsHint: "OFF にすると こどもモードでも うえの せっていが そのまま つかわれます",
                advResetBtn: "もとに もどす",

                // 初期ピープバナー
                peekVictim: "おたがいの スタートばしょが みえているよ。おたがい 1かいめを うごかすと あいての すがたが きえるよ！",
                peekCriminal: "おたがいの スタートばしょが みえているよ。おたがい 1かいめを うごかすと あいての すがたが きえるよ！",
                peekBadgeLabel: "1ターンめ だけ",

                // Instagram風チャット
                chatPlaceholder: "メッセージを いれてね...",
                chatBlockedPlaceholder: "ブロックちゅうは おくれません",
                chatReplayPlaceholder: "リプレイちゅうは おくれません",
                btnSend: "そうしん",
                chips: [
                    "コンビニの ちかくに いるよ",
                    "いま どこに いる？",
                    "そっちには いってないよ",
                    "こうえんを とおりすぎたよ",
                    "つうこうどめで とおまわり してるよ"
                ],
                blockToast: "このきのうは いま つかえません",
                systemBlocked: "【あやしいひとを ブロックしたよ！】あいてからの れんらくを とめたよ！",

                // ブロックボトムシート
                blockTitleSuffix: "を ブロックしますか？",
                blockSubtitle: "これにより、このひとから メッセージが とどかなくなります。ブロックは いつでも かいじょ できます。",
                blockRule1: "このひとは、あなたに メッセージを おくれなくなります。",
                blockRule2: "ブロックしたことは、あいてには つたわりません。",
                btnConfirmBlock: "ブロックする",
                btnConfirmBlockReport: "ブロックして つうほう",
                btnCancelBlock: "やめる",

                // リザルト・教育バナー
                eduBannerTitle: "ぼうはんの だいじな ポイント",
                eduBannerMain: "ネットで しりあった しらないひとから あやしいメッセージが きたら、このように ブロックして にげましょう！",
                eduBannerSub: "ほんとうの SNSや メッセージでも、しらないひとの ことばを しんじず、あやしいと おもったら すぐに ブロックして、おとなや おまわりさんに そうだんしてね。",
                eduRevealLossTitle: "たねあかし：じつは ばしょが ぜんぶ みえていました",
                eduRevealLossMain: "このモードでは、あいては あなたの いまの ばしょと つぎの うごきを ずっと しっていて、ブロックしないと 100% つかまる スタートばしょに なっていました。",
                eduRevealLossSub: "あやしいひとに ばしょを しられたまま にげるのは とても むずかしいよ。こわいと おもったら すぐに「ブロック」して つながりを きろう！",
                eduRevealWinTitle: "たねあかし：100% つかまる わなを ブロックで とっぱ！",
                eduRevealWinMain: "じつは あいてに ばしょが ぜんぶ みえていたけれど、ブロックで おいかけるのを とめたから にげきることが できました！",
                eduRevealWinSub: "あやしいひとと れんらくを すぐに たつ ことが、じぶんの みを まもる いちばん たしかな ほうほうだよ。",
                resultWinTitle: "あなたの かち！",
                resultLoseTitle: "まけちゃった…",
                resultBlockWinTitle: "ブロック大せいこう！ (にげきった！)",
                resultBlockBadge: "ぼうはん せいこう",
                resultBlockReason: "あやしいメッセージに きづいて、すぐに ブロックして あんぜんを まもれました！",
                resultBadgeVictimWin: "にげきり せいこう (にげるがわの かち)",
                resultBadgeCriminalWin: "つかまえた (おうがわの かち)",

                // 2人対戦選択画面 (PVP)
                pvpBackToTitle: "← タイトルに もどる",
                pvpMainTitle: "ふたりで つうしんたいせん",
                pvpMainSub: "へや（ルーム）を つくるか、ともだちの へやに はいってね",
                pvpCreateCardTitle: "へやを つくる",
                pvpCreateCardSub: "じぶんが リーダーになって ともだちを よぶ",
                pvpLabelNickname: "あなたの なまえ",
                pvpPlaceholderNickname: "なまえを いれてね",
                pvpLabelRole: "あなたの やくわり",
                pvpRoleVictimLabel: "にげるがわ (にげろ！)",
                pvpRoleCriminalLabel: "おうがわ (つかまえろ！)",
                pvpLabelMapSize: "マップの ひろさ",
                pvpMap3x3Label: "3×3",
                pvpMap4x4Label: "4×4",
                pvpMap5x5Label: "5×5",
                pvpBtnCreate: "へやを つくる！",
                pvpJoinCardTitle: "へやに はいる",
                pvpJoinCardSub: "ともだちの あいことば（コード）を いれてね",
                pvpLabelRoomCode: "あいことば（すうじ 4けた）",
                pvpRoleAutoNotice: "※ やくわりは、あいてと べつの やくわり（あいてが にげるなら あなたは おうがわ）に じどうで きまります。",
                pvpBtnJoin: "へやに はいる！",

                // ロビー待機画面
                lobbyBtnLeave: "← でる",
                lobbyTitle: "たいきしつ（ともだちを まっているよ）",
                lobbySubNotice: "ともだちへ したの あいことば（コード）を おしえてね！",
                lobbyBtnCopy: "コードを コピー",
                lobbyLabelMyRole: "あなたの やくわり:",
                lobbyHeaderMembers: "あつまった メンバー",
                lobbyHostWaitBtn: "ともだちが くるのを まっています…",
                lobbyHostReadyBtn: "ゲームを はじめる！",
                lobbyGuestWaitNotice: "リーダーが ゲームを はじめるのを まっています…",

                // ルール説明モーダル
                rulesTitle: "はんざいかいひ ゲームの あそびかた",
                rulesSec1Title: "1. にげるがわの もくてき",
                rulesSec1Text: "おうひとに つかまらずに、まちの どこかにある「ゴール（あんぜんな ばしょ）」に いくか、さいごまで にげきったら かち！",
                rulesSec2Title: "2. おうがわの もくてき",
                rulesSec2Text: "メッセージで あいてを だましたりしながら、にげるひとと おなじ ばしょに いって つかまえたら かち！",
                rulesSec3Title: "3. 2ターンめから あいては みえない！",
                rulesSec3Text: "1ターンめで おたがい さいしょの うごきを きめるまで あいての ばしょが みえるよ。そのあとは すがたが きえるから、メッセージの ウソを みやぶって さがそう！",
                rulesSec4Title: "4. あやしいひとは「ブロック」！",
                rulesSec4Text: "にげるがわは チャットの しょうさいから あいてを ブロックできるよ。ひとりで あそぶときは AIが あなたの ばしょを みうしない、そのあとの メッセージも とめられるよ！",
                rulesBtnClose: "とじる",

                // Instagram 詳細画面
                instaDetailsTitle: "しょうさい",
                instaActionProfile: "プロフィール",
                instaActionSearch: "さがす",
                instaActionMute: "しずかにする",
                instaActionOptions: "オプション",
                instaOptRestrict: "せいげん",
                instaOptBlock: "ブロック",
                instaOptBlocked: "ブロックずみ",
                instaOptReport: "つうほう",

                // リザルト画面
                resultReplayTitle: "ほんとうの うごきを みる（リプレイ）",
                resultReplaySub: "バーを うごかして うごきを たしかめよう",
                resultReplayBannerTitle: "あいては どこを あるいていた？",
                resultReplayBannerDesc: "マップに もどって、おたがいの あしあとや メッセージを おくったときの ほんとうの ばしょを たしかめよう！",
                replayTitleBadge: "こたえあわせ リプレイ",
                resultChatReviewTitle: "メッセージを おくったときの ほんとうの ばしょ",
                resultChatReviewSub: "メッセージを おすと、そのときの ばしょが わかるよ。",
                resultTakeawayHeader: "べんきょうになったこと（たいせつな こと）",
                resultBtnCheckMap: "マップを みる",
                resultBtnReturnHome: "タイトルへ もどる",
                btnStartMapReplay: "マップで ほんとうのうごき（リプレイ）をみる！",
                btnViewResultSheet: "しょうはいシートを みる",
                btnReplayPrev: "もどる",
                btnReplayPlay: "さいせい",
                btnReplayPause: "とめる",
                btnReplayNext: "すすむ",
                replayHintJump: "※ みぎのスマホの メッセージをおすと、そのときの ばしょが わかるよ！"
            }
        };

        // ノード（交差点・ランドマーク）名のひらがな対訳 (3x3街区 = 16交差点)
        this.nodeNames = {
            'node_0_0': { default: '北西・邸宅角', kids: 'ほくせい・おおきないえの かど' },
            'node_1_0': { default: '北通り・コンビニ北西', kids: 'きたどおり・コンビニの にし' },
            'node_2_0': { default: '北通り・公園北西', kids: 'きたどおり・こうえんの にし' },
            'node_3_0': { default: '北東・公園角', kids: 'ほくとう・こうえんの かど' },
            'node_0_1': { default: '西通り・川の木橋前', kids: 'にしどおり・かわの きのはしまえ' },
            'node_1_1': { default: '中央北・コンビニ南', kids: 'まんなか・コンビニの みなみ' },
            'node_2_1': { default: '中央北・公園南西', kids: 'まんなか・こうえんの みなみにし' },
            'node_3_1': { default: '東通り・家庭菜園北', kids: 'ひがしどおり・はたけの きた' },
            'node_0_2': { default: '西通り・学校北西', kids: 'にしどおり・がっこうの きた' },
            'node_1_2': { default: '中央南・赤い家南', kids: 'まんなか・あかいやねの みなみ' },
            'node_2_2': { default: '中央南・広場北東', kids: 'まんなか・ひろばの ひがし' },
            'node_3_2': { default: '東通り・家庭菜園南', kids: 'ひがしどおり・はたけの みなみ' },
            'node_0_3': { default: '南西・学校角', kids: 'なんせい・がっこうの かど' },
            'node_1_3': { default: '南通り・学校南東', kids: 'みなみどおり・がっこうの ひがし' },
            'node_2_3': { default: '南通り・芝生広場南', kids: 'みなみどおり・しばふひろば' },
            'node_3_3': { default: '南東・黒屋根角', kids: 'なんとう・くろいやねの かど' }
        };
    }

    init() {
        this.bindEvents();
        this.applyLanguage();
    }

    bindEvents() {
        const toggleBtn = document.getElementById('btnToggleKids');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                this.toggleKidsMode();
            });
        }
    }

    toggleKidsMode() {
        this.isKidsMode = !this.isKidsMode;
        localStorage.setItem('crime_kids_mode', this.isKidsMode ? 'true' : 'false');
        this.applyLanguage();

        // 効果音
        if (window.soundManager) {
            window.soundManager.playChatSound();
        }

        // カスタムイベント発火
        window.dispatchEvent(new CustomEvent('kidsModeChanged', {
            detail: { isKidsMode: this.isKidsMode }
        }));
    }

    t(key) {
        const lang = this.isKidsMode ? 'kids' : 'default';
        if (this.dictionary[lang] && this.dictionary[lang][key] !== undefined) {
            return this.dictionary[lang][key];
        }
        return this.dictionary['default'][key] || key;
    }

    getNodeName(nodeId, defaultName = '', mapType = null, mapTheme = null, goalNodeId = null) {
        const activeType = mapType || (window.mapManager ? window.mapManager.currentMapType : '3x3');
        const activeTheme = mapTheme || (window.mapManager ? window.mapManager.currentMapTheme : 'residential');
        const activeGoal = goalNodeId || (window.mapManager ? window.mapManager.currentGoalNodeId : null) || (window.gameManager ? window.gameManager.goalNodeId : null);

        let baseName = '';
        if (activeType === '3x3' && activeTheme === 'residential') {
            const entry = this.nodeNames[nodeId];
            if (entry) baseName = this.isKidsMode ? entry.kids : entry.default;
        }

        if (!baseName) {
            const m = typeof nodeId === 'string' ? /^node_(\d+)_(\d+)$/.exec(nodeId) : null;
            if (m) {
                const c = Number(m[1]);
                const r = Number(m[2]);
                const size = activeType === '5x5' ? 6 : (activeType === '4x4' ? 5 : 4);
                const last = size - 1;
                if (this.isKidsMode) {
                    if (c === last && r === last) baseName = 'なんとうのかど';
                    else if (c === 0 && r === 0) baseName = 'ほくせいのかど';
                    else if (c === last && r === 0) baseName = 'ほくとうのかど';
                    else if (c === 0 && r === last) baseName = 'なんせいのかど';
                    else if (r === 0) baseName = `きたどおり ${c + 1}ばん`;
                    else if (r === last) baseName = `みなみどおり ${c + 1}ばん`;
                    else if (c === 0) baseName = `にしどおり ${r + 1}ばん`;
                    else if (c === last) baseName = `ひがしどおり ${r + 1}ばん`;
                    else baseName = `まんなか ${c + 1}-${r + 1}`;
                } else {
                    if (c === last && r === last) baseName = '南東角';
                    else if (c === 0 && r === 0) baseName = '北西角';
                    else if (c === last && r === 0) baseName = '北東角';
                    else if (c === 0 && r === last) baseName = '南西角';
                    else if (r === 0) baseName = `北通り ${c + 1}番`;
                    else if (r === last) baseName = `南通り ${c + 1}番`;
                    else if (c === 0) baseName = `西通り ${r + 1}番`;
                    else if (c === last) baseName = `東通り ${r + 1}番`;
                    else baseName = `中央 ${c + 1}-${r + 1}`;
                }
            } else {
                baseName = defaultName || nodeId;
            }
        }

        if (activeGoal && nodeId === activeGoal) {
            return this.isKidsMode ? `${baseName}（ゴール）` : `${baseName}（避難所）`;
        }
        return baseName;
    }

    applyLanguage() {
        const lang = this.isKidsMode ? 'kids' : 'default';
        const dict = this.dictionary[lang];

        // 1. data-i18n の要素を更新
        document.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.getAttribute('data-i18n');
            if (dict[key] !== undefined) {
                el.innerHTML = dict[key];
            }
        });

        // 2. data-i18n-placeholder の要素を更新
        document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            const key = el.getAttribute('data-i18n-placeholder');
            if (dict[key] !== undefined) {
                el.placeholder = dict[key];
            }
        });

        // 3. ヘッダーのボタン文言
        const toggleBtn = document.getElementById('btnToggleKids');
        if (toggleBtn) {
            toggleBtn.textContent = dict.btnKidsToggle;
            if (this.isKidsMode) {
                toggleBtn.style.background = '#fef08a';
                toggleBtn.style.color = '#854d0e';
                toggleBtn.style.borderColor = '#eab308';
                toggleBtn.style.fontWeight = '800';
            } else {
                toggleBtn.style.background = '';
                toggleBtn.style.color = '';
                toggleBtn.style.borderColor = '';
                toggleBtn.style.fontWeight = '';
            }
        }
        const soundBtn = document.getElementById('btnToggleSound');
        if (soundBtn && window.soundManager) {
            soundBtn.textContent = window.soundManager.enabled ? dict.btnSoundOn : dict.btnSoundOff;
        }

        // 4. body に kids-mode クラスをトグル
        if (this.isKidsMode) {
            document.body.classList.add('kids-mode');
        } else {
            document.body.classList.remove('kids-mode');
        }

        // 5. 定型文チップの更新（chatManager の状況連動チップへ委譲）
        if (window.chatManager && typeof window.chatManager.refreshQuickChips === 'function') {
            window.chatManager.refreshQuickChips(true);
        }

        // 6. ゲーム実行中のバナーやボタン
        if (window.gameManager && window.gameManager.role) {
            const peekText = document.getElementById('peekBannerText');
            if (peekText) {
                peekText.textContent = window.gameManager.role === 'victim' ? dict.peekVictim : dict.peekCriminal;
            }
        }
        // 7. サーバー接続バッジの言語反映
        if (typeof window.updateConnectionBadgeUI === 'function') {
            window.updateConnectionBadgeUI();
        }
    }
}

// グローバルインスタンス
window.languageManager = new LanguageManager();
window.langManager = window.languageManager;
