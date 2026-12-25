#!/usr/bin/env python3
"""Team Web セキュリティ強化のお知らせを全8言語 (ja, en, de, fr, es, it, zh, ko) に反映・更新する。"""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SLUG = "team-web-security-update.html"

DATA = {
    "": dict(
        lang="ja",
        title="Team Web ログイン認証のセキュリティ強化について",
        desc="ブラウザ版ダッシュボード Team Web が発行するQR・リンクからの6桁コード除外、パス限定の同一オリジン HttpOnly Cookie 化、およびセッション即時失効対応についてご案内します。",
        badge="Security Update",
        h1="Team Web ログイン認証のセキュリティ強化について",
        lead="ブラウザ版ダッシュボード「Team Web」において、不正なログイン承認誘導やセッション悪用に対する保護を強化するため、ログイン認証およびセッション管理の仕様を更新しました。",
        pub="公開日: 2026年12月24日",
        c1="対応状況とご利用中のアプリへの影響",
        m1_l="Team Web・認証サーバー",
        m1_v="2026年12月24日 適用",
        m2_l="iOS版 RowPilot アプリ",
        m2_v="現在配信中のバージョンのまま利用可能",
        c1p="今回の変更は Team Web および認証サーバー側で適用されており、現在 App Store で配信中の iOS 版アプリをそのままお使いいただけます。なお、セッション管理方式の刷新に伴い、すでにブラウザでログイン中の方は一度再ログインが必要になります。",
        c2="主なセキュリティ強化の内容",
        c2p="ログイン手順の快適さを維持しつつ、段階的な承認保護とセッション管理の厳格化を導入しています。",
        i1h="Team Web 発行QR・リンクからのコード除外と地域検証",
        i1p="Team Web が表示するQRコードおよびアプリ起動リンクから6桁の認証コードを除外し、ブラウザ画面の番号を入力する方式へ変更しました。あわせて、承認端末と異なる国からのログイン要求の遮断や誤入力回数の制限を導入しています。",
        i2h="パス限定 HttpOnly Cookie によるセッション保護",
        i2p="Team Web のAPI通信を同一オリジンの専用パスへ移行し、ブラウザストレージへのトークン保存を廃止しました。スクリプトから読み取れないホスト・パス限定の HttpOnly Cookie のみでセッションを維持します。",
        i3h="ログアウト・認証リセット時の即時失効",
        i3p="サーバー側でのWebセッション管理を導入しました。Webでのログアウト時、アプリでの端末認証ロック解除時、およびWebコーチのパスワード再設定時に既存セッションが即座に失効します。",
        c3="移行期間中のご注意と今後のiOSアップデート予定",
        c3p1='現在配信中の iOS 版アプリでは、後方互換のため6桁コード単独での承認および旧形式リンクの受け付けが移行期間中のみ残っています。<a href="/teams/" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web ポータル</a> へログインする際は、必ずご自身が操作しているブラウザ画面に表示された6桁の番号のみを入力してください。心当たりのない外部リンクやQRコードから承認画面が開いた場合や、第三者からコードの入力を求められた場合は絶対に承認せず画面を閉じてください。',
        c3p2='今後配信予定の iOS 版アプリアップデートにて、旧形式自動入力の廃止、アプリ内QRスキャナ、および手入力時を含む要求元ネットワーク・地域の事前確認画面を追加し、順次6桁コード単独での承認を終了する予定です。ログイン手順の詳細は <a href="../support/#faq-team-web" style="color: var(--accent); text-decoration: none; font-weight: 600;">サポートのFAQ</a> もあわせてご覧ください。',
        contact="お問い合わせ",
        contactp='本件に関するご質問やご不明な点は、サポート窓口 <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a> までお問い合わせください。',
        n_date="2026年12月24日公開",
        n_b1="セキュリティ",
        n_b2="Team Web",
        n_title="Team Web ログイン認証のセキュリティ強化について",
        n_sum="Team Web が発行するQR・リンクからの6桁コード除外と地域検証、パス限定の同一オリジン HttpOnly Cookie への移行、およびログアウト・認証リセット時のサーバー側セッション即時失効を適用しました。現在配信中の iOS 版アプリのままご利用いただけます。",
        n_more="詳細を見る →",
    ),
    "en": dict(
        lang="en",
        title="Security Enhancements to Team Web Login Authentication",
        desc="Details on Team Web security updates: removing 6-digit codes from Team Web QR codes and links, path-scoped same-origin HttpOnly cookies, and immediate server-side session revocation.",
        badge="Security Update",
        h1="Security Enhancements to Team Web Login Authentication",
        lead="We have updated login authentication and session management on Team Web to strengthen protection against unauthorized login prompts and session misuse.",
        pub="Published: December 24, 2026",
        c1="Rollout Status and App Compatibility",
        m1_l="Team Web & Auth Server",
        m1_v="Applied on December 24, 2026",
        m2_l="RowPilot for iOS",
        m2_v="Works with the current App Store version",
        c1p="These updates are active on Team Web and our authentication servers and remain compatible with the current iOS app on the App Store. Because session cookies have been upgraded, users currently signed in on a browser will need to sign in once again.",
        c2="Key Security Improvements",
        c2p="We have tightened session storage and approval checks while keeping sign-in straightforward.",
        i1h="Code Removal from Team Web QR Links & Geo Checks",
        i1p="QR codes and launch links issued by Team Web no longer embed the 6-digit code, requiring you to enter the code shown on your browser. We have also added cross-country request blocking and stricter failed-attempt limits.",
        i2h="Host- & Path-Scoped HttpOnly Cookies",
        i2p="Team Web now communicates through a dedicated same-origin API path and no longer stores tokens in browser storage. Sessions use host-only, path-scoped HttpOnly cookies inaccessible to scripts.",
        i3h="Immediate Server-Side Revocation",
        i3p="Web sessions are tracked server-side and invalidated immediately upon signing out, resetting device authentication in the app, or changing a Web Coach password.",
        c3="Important Notice During Transition and Upcoming iOS Update",
        c3p1='For backward compatibility with the currently distributed iOS app, code-only approval and legacy link handling remain enabled during the transition period. When signing in to the <a href="/teams/?lang=en" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web Portal</a>, only enter a 6-digit code displayed on a browser you are operating yourself. Never approve an unexpected link or QR code or enter a code sent by someone else.',
        c3p2='An upcoming iOS app update will remove legacy auto-fill, add an in-app QR scanner and a pre-approval network and region check for manual entry, after which code-only approval will be phased out. See the <a href="../support/#faq-team-web" style="color: var(--accent); text-decoration: none; font-weight: 600;">Support FAQ</a> for login steps.',
        contact="Contact",
        contactp='If you have any questions regarding this security update, please contact our support desk at <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        n_date="Published: December 24, 2026",
        n_b1="Security",
        n_b2="Team Web",
        n_title="Security Enhancements to Team Web Login Authentication",
        n_sum="We have removed 6-digit codes from Team Web QR codes and links, added cross-country checks, migrated to path-scoped same-origin HttpOnly cookies, and enabled immediate server-side session revocation. Compatible with the current iOS app.",
        n_more="View Details →",
    ),
    "de": dict(
        lang="de",
        title="Sicherheitsverbesserungen bei der Team-Web-Anmeldung",
        desc="Sicherheitsupdate für Team Web: Entfernung des 6-stelligen Codes aus Team-Web-QR-Codes, pfadgebundene HttpOnly-Cookies und sofortiger Sitzungswiderruf.",
        badge="Security Update",
        h1="Sicherheitsverbesserungen bei der Team-Web-Anmeldung",
        lead="Wir haben die Authentifizierung und Sitzungsverwaltung in Team Web aktualisiert, um den Schutz vor unbefugten Freigaben und Sitzungsmissbrauch zu erhöhen.",
        pub="Veröffentlicht am: 24. Dezember 2026",
        c1="Status und Kompatibilität mit der App",
        m1_l="Team Web & Auth-Server",
        m1_v="Angewendet am 24. Dezember 2026",
        m2_l="RowPilot für iOS",
        m2_v="Mit der aktuellen App-Store-Version nutzbar",
        c1p="Die Änderungen sind auf Team Web und den Servern aktiv und funktionieren ohne App-Update mit der aktuellen iOS-Version. Durch die erneuerte Sitzungsverwaltung ist im Browser eine einmalige Neuanmeldung erforderlich.",
        c2="Wichtige Sicherheitsneuerungen",
        c2p="Strengere Sitzungs- und Freigabeprüfungen schützen Ihr Team bei gewohnt einfachem Login.",
        i1h="Code-Entfernung aus Team-Web-QR-Links & Regionenprüfung",
        i1p="Von Team Web erzeugte QR-Codes und App-Links enthalten keinen 6-stelligen Code mehr. Zusätzlich blockiert der Server Anfragen aus abweichenden Ländern und begrenzt Fehlversuche strikt.",
        i2h="Pfadgebundene Host-Only-HttpOnly-Cookies",
        i2p="Team Web nutzt einen dedizierten Same-Origin-API-Pfad mit Host-Only-HttpOnly-Cookies und speichert keine Tokens mehr im Browser-Speicher.",
        i3h="Sofortiger serverseitiger Widerruf",
        i3p="Web-Sitzungen werden beim Abmelden, beim Zurücksetzen der Geräteauthentifizierung sowie bei Passwortänderungen sofort serverseitig ungültig.",
        c3="Hinweise während der Übergangsphase und kommendes iOS-Update",
        c3p1='Aus Kompatibilitätsgründen unterstützt die aktuelle iOS-App übergangsweise weiterhin die reine Code-Freigabe. Geben Sie beim Login im <a href="/teams/?lang=de" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team-Web-Portal</a> ausschließlich Codes ein, die in Ihrem eigenen Browser angezeigt werden, und lehnen Sie unerwartete Links oder fremde Codes stets ab.',
        c3p2='Ein kommendes iOS-Update entfernt das alte Auto-Ausfüllen, ergänzt einen integrierten QR-Scanner sowie eine Netzwerk- und Regionenprüfung vor der Freigabe; anschließend wird die reine Code-Freigabe schrittweise abgeschaltet. Details finden Sie in den <a href="../support/#faq-team-web" style="color: var(--accent); text-decoration: none; font-weight: 600;">Support-FAQ</a>.',
        contact="Kontakt",
        contactp='Bei Fragen zu diesem Update erreichen Sie unseren Support unter <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        n_date="Veröffentlicht am: 24. Dezember 2026",
        n_b1="Sicherheit",
        n_b2="Team Web",
        n_title="Sicherheitsverbesserungen bei der Team-Web-Anmeldung",
        n_sum="Entfernung des 6-stelligen Codes aus Team-Web-QR-Codes, Länderprüfung, pfadgebundene Same-Origin-HttpOnly-Cookies und sofortiger serverseitiger Sitzungswiderruf. Mit der aktuellen iOS-App nutzbar.",
        n_more="Details ansehen →",
    ),
    "fr": dict(
        lang="fr",
        title="Renforcement de la sécurité de connexion à Team Web",
        desc="Mise à jour de sécurité Team Web : retrait du code à 6 chiffres des QR codes émis par Team Web, cookies HttpOnly restreints et révocation immédiate des sessions.",
        badge="Security Update",
        h1="Renforcement de la sécurité de connexion à Team Web",
        lead="Nous avons mis à jour l’authentification et la gestion des sessions de Team Web afin de renforcer la protection contre les approbations non sollicitées et l’usage abusif de sessions.",
        pub="Publié le : 24 décembre 2026",
        c1="Déploiement et compatibilité avec l’application",
        m1_l="Team Web et serveur",
        m1_v="Appliqué le 24 décembre 2026",
        m2_l="RowPilot pour iOS",
        m2_v="Compatible avec la version actuelle sur l’App Store",
        c1p="Ces changements sont actifs sur Team Web et nos serveurs et fonctionnent avec la version iOS actuellement disponible. En raison du renouvellement des cookies de session, une reconnexion unique sur votre navigateur sera nécessaire.",
        c2="Principales améliorations de sécurité",
        c2p="Nous renforçons le contrôle des sessions et des approbations tout en conservant une connexion fluide.",
        i1h="Retrait du code des QR Team Web et contrôle géographique",
        i1p="Les QR codes et liens émis par Team Web n’intègrent plus le code à 6 chiffres. Nous avons également ajouté le blocage des demandes provenant d’un autre pays et une limite stricte d’erreurs.",
        i2h="Cookies HttpOnly limités à l’hôte et au chemin API",
        i2p="Team Web passe par un chemin API de même origine avec des cookies HttpOnly sans attribut Domain et ne stocke plus aucun jeton dans le navigateur.",
        i3h="Révocation immédiate côté serveur",
        i3p="Les sessions Web sont invalidées immédiatement lors de la déconnexion, de la réinitialisation d’authentification d’un appareil ou du changement de mot de passe d’un coach Web.",
        c3="Précautions durant la transition et prochaine mise à jour iOS",
        c3p1='Par rétrocompatibilité avec l’application iOS actuelle, la validation par code seul reste temporairement active. Pour vous connecter au <a href="/teams/?lang=fr" style="color: var(--accent); text-decoration: none; font-weight: 600;">portail Team Web</a>, saisissez uniquement le code affiché sur le navigateur que vous utilisez vous-même et refusez tout lien inattendu ou code transmis par un tiers.',
        c3p2='Une prochaine mise à jour iOS supprimera l’ancien pré-remplissage, ajoutera un lecteur QR intégré ainsi qu’une vérification préalable du réseau et de la région avant la fin progressive de l’approbation par code seul. Consultez la <a href="../support/#faq-team-web" style="color: var(--accent); text-decoration: none; font-weight: 600;">FAQ du support</a>.',
        contact="Contact",
        contactp='Pour toute question, contactez notre support à l’adresse <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        n_date="Publié le : 24 décembre 2026",
        n_b1="Sécurité",
        n_b2="Team Web",
        n_title="Renforcement de la sécurité de connexion à Team Web",
        n_sum="Retrait du code à 6 chiffres des QR codes émis par Team Web, vérification géographique, cookies HttpOnly restreints au chemin API et révocation immédiate des sessions côté serveur. Compatible avec l’application iOS actuelle.",
        n_more="Voir les détails →",
    ),
    "es": dict(
        lang="es",
        title="Mejoras de seguridad en el inicio de sesión de Team Web",
        desc="Actualización de seguridad de Team Web: exclusión del código de 6 dígitos en los QR emitidos por Team Web, cookies HttpOnly de alcance restringido y revocación inmediata.",
        badge="Security Update",
        h1="Mejoras de seguridad en el inicio de sesión de Team Web",
        lead="Hemos actualizado la autenticación y la gestión de sesiones en Team Web para reforzar la protección frente a solicitudes no autorizadas y uso indebido de sesiones.",
        pub="Publicado el 24 de diciembre de 2026",
        c1="Estado de aplicación y compatibilidad",
        m1_l="Team Web y servidor",
        m1_v="Aplicado el 24 de diciembre de 2026",
        m2_l="RowPilot para iOS",
        m2_v="Compatible con la versión actual de App Store",
        c1p="Estos cambios están activos en Team Web y en nuestros servidores, y funcionan con la versión actual de la app para iOS. Debido a la renovación de las cookies de sesión, será necesario volver a iniciar sesión una vez en el navegador.",
        c2="Principales mejoras de seguridad",
        c2p="Reforzamos la validación de solicitudes y el aislamiento de sesiones manteniendo un acceso sencillo.",
        i1h="Exclusión del código en QR de Team Web y control regional",
        i1p="Los códigos QR y enlaces emitidos por Team Web ya no incluyen el código de 6 dígitos. Además, se bloquean solicitudes desde países distintos al del dispositivo y se limitan estrictamente los intentos fallidos.",
        i2h="Cookies HttpOnly restringidas por host y ruta",
        i2p="Team Web utiliza una ruta API del mismo origen mediante cookies HttpOnly sin atributo Domain y elimina cualquier token del almacenamiento del navegador.",
        i3h="Revocación inmediata en el servidor",
        i3p="Las sesiones Web se invalidan al instante al cerrar sesión, restablecer la autenticación del dispositivo en la app o cambiar la contraseña de entrenador Web.",
        c3="Precauciones durante la transición y próxima actualización de iOS",
        c3p1='Por compatibilidad con la app de iOS actual, la aprobación solo con código permanece habilitada temporalmente. Al entrar en el <a href="/teams/?lang=es" style="color: var(--accent); text-decoration: none; font-weight: 600;">portal Team Web</a>, introduce únicamente códigos mostrados en un navegador que estés utilizando tú mismo y nunca apruebes enlaces inesperados ni códigos enviados por terceros.',
        c3p2='Una próxima actualización de iOS eliminará el autocompletado heredado, añadirá escáner QR integrado y verificación previa de red y región antes de retirar gradualmente la aprobación solo con código. Consulta las <a href="../support/#faq-team-web" style="color: var(--accent); text-decoration: none; font-weight: 600;">preguntas frecuentes de soporte</a>.',
        contact="Contacto",
        contactp='Si tienes alguna consulta, escríbenos a <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        n_date="Publicado el 24 de diciembre de 2026",
        n_b1="Seguridad",
        n_b2="Team Web",
        n_title="Mejoras de seguridad en el inicio de sesión de Team Web",
        n_sum="Exclusión del código de 6 dígitos en los QR emitidos por Team Web, control regional, cookies HttpOnly restringidas por ruta y revocación inmediata de sesiones en el servidor. Compatible con la app actual de iOS.",
        n_more="Ver detalles →",
    ),
    "it": dict(
        lang="it",
        title="Potenziamento della sicurezza di accesso a Team Web",
        desc="Aggiornamento di sicurezza per Team Web: rimozione del codice a 6 cifre dai QR emessi da Team Web, cookie HttpOnly limitati per percorso e revoca immediata delle sessioni.",
        badge="Security Update",
        h1="Potenziamento della sicurezza di accesso a Team Web",
        lead="Abbiamo aggiornato l’autenticazione e la gestione delle sessioni di Team Web per rafforzare la protezione contro richieste non autorizzate e abusi di sessione.",
        pub="Pubblicato il 24 dicembre 2026",
        c1="Stato del rilascio e compatibilità con l’app",
        m1_l="Team Web e server",
        m1_v="Applicato il 24 dicembre 2026",
        m2_l="RowPilot per iOS",
        m2_v="Compatibile con la versione attuale su App Store",
        c1p="Le modifiche sono attive su Team Web e sui server e funzionano con la versione iOS attualmente su App Store. Con il rinnovo dei cookie di sessione sarà necessario effettuare nuovamente l’accesso una volta sul browser.",
        c2="Principali miglioramenti alla sicurezza",
        c2p="Controlli più rigorosi su sessioni e approvazioni mantenendo invariata la semplicità di login.",
        i1h="Rimozione del codice dai QR Team Web e verifica geografica",
        i1p="I QR code e i link generati da Team Web non contengono più il codice a 6 cifre. Inoltre vengono bloccate le richieste provenienti da Paesi diversi e limitati i tentativi errati.",
        i2h="Cookie HttpOnly limitati a host e percorso API",
        i2p="Team Web comunica tramite un percorso API same-origin dedicato con cookie HttpOnly host-only ed elimina il salvataggio dei token nello storage del browser.",
        i3h="Revoca immediata lato server",
        i3p="Le sessioni Web vengono invalidate subito al logout, al reset dell’autenticazione dispositivo nell’app o al cambio password di un coach Web.",
        c3="Avvertenze durante la transizione e prossimo aggiornamento iOS",
        c3p1='Per retrocompatibilità con l’attuale app iOS, l’approvazione tramite solo codice resta attiva temporaneamente. Quando accedi al <a href="/teams/?lang=it" style="color: var(--accent); text-decoration: none; font-weight: 600;">portale Team Web</a>, inserisci solo il codice visibile sul browser che stai usando personalmente e chiudi sempre eventuali richieste inattese o codici ricevuti da terzi.',
        c3p2='Un prossimo aggiornamento iOS rimuoverà la vecchia precompilazione, aggiungerà uno scanner QR integrato e una verifica preventiva di rete e regione prima della dismissione graduale dell’approvazione con solo codice. Dettagli nelle <a href="../support/#faq-team-web" style="color: var(--accent); text-decoration: none; font-weight: 600;">FAQ del supporto</a>.',
        contact="Contatti",
        contactp='Per domande su questo aggiornamento contatta il supporto a <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        n_date="Pubblicato il 24 dicembre 2026",
        n_b1="Sicurezza",
        n_b2="Team Web",
        n_title="Potenziamento della sicurezza di accesso a Team Web",
        n_sum="Rimozione del codice a 6 cifre dai QR emessi da Team Web, controllo geografico, cookie HttpOnly limitati per percorso e revoca immediata delle sessioni lato server. Compatibile con l’attuale app iOS.",
        n_more="Vedi dettagli →",
    ),
    "zh": dict(
        lang="zh",
        title="Team Web 登录认证安全增强公告",
        desc="介绍 Team Web 登录安全升级：从 Team Web 生成的二维码与链接中移除 6 位验证码、切换至路径限定的同源 HttpOnly Cookie，以及登出与重置时的服务端即时失效机制。",
        badge="Security Update",
        h1="Team Web 登录认证安全增强公告",
        lead="为增强对异常授权请求及会话滥用的防护，我们更新了网页版数据面板 Team Web 的登录认证与会话管理机制。",
        pub="发布日期：2026年12月24日",
        c1="适用状态与现有应用兼容性",
        m1_l="Team Web 与认证服务端",
        m1_v="2026年12月24日 适用",
        m2_l="iOS 版 RowPilot 应用",
        m2_v="可直接使用当前 App Store 版本",
        c1p="本次变更已在 Team Web 与认证服务端生效，当前 App Store 分发的 iOS 版应用无需更新即可继续使用。由于会话 Cookie 机制升级，已在浏览器登录的用户需要重新登录一次。",
        c2="主要安全增强内容",
        c2p="在保持便捷登录流程的同时，加强了授权校验与会话隔离。",
        i1h="Team Web 二维码移除验证码与跨国请求拦截",
        i1p="Team Web 页面生成的二维码与启动链接不再包含 6 位验证码，需手动输入浏览器画面上的数字。同时服务端新增了跨国异地请求拦截与更严格的输错次数限制。",
        i2h="主机与路径限定的 HttpOnly Cookie 保护",
        i2p="Team Web 现通过同源专用接口路径通信，废除了浏览器本地存储中的令牌保存，仅使用脚本无法读取且限定主机与路径的 HttpOnly Cookie 管理会话。",
        i3h="登出与认证重置时服务端即时失效",
        i3p="新增服务端 Web 会话管理，网页端退出登录、应用端解除设备认证锁定或 Web 教练重置密码时，原有网页会话将立即失效。",
        c3="过渡期注意事项与后续 iOS 更新计划",
        c3p1='为兼容当前已发布的 iOS 应用，过渡期内仍保留纯 6 位验证码授权及旧链接兼容处理。登录 <a href="/teams/?lang=zh" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web 门户</a> 时，请仅输入您本人正在操作的浏览器画面上显示的 6 位验证码；若遇到不明外部链接、二维码弹出的确认画面或他人发来的验证码，请勿输入并直接关闭。',
        c3p2='后续发布的 iOS 应用更新将彻底移除旧链接自动填充、新增应用内二维码扫描器以及手动输入时的请求网络与地区预确认步骤，并逐步关闭纯验证码授权通道。详细步骤请参阅 <a href="../support/#faq-team-web" style="color: var(--accent); text-decoration: none; font-weight: 600;">支持页面的常见问题</a>。',
        contact="联系我们",
        contactp='如对本次安全升级有任何疑问，请发送邮件至支持邮箱 <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>。',
        n_date="发布日期：2026年12月24日",
        n_b1="安全更新",
        n_b2="Team Web",
        n_title="Team Web 登录认证安全增强公告",
        n_sum="Team Web 生成的二维码与链接已移除 6 位验证码并新增地域校验，会话切换至路径限定的同源 HttpOnly Cookie，且支持登出及重置时服务端即时失效。当前 iOS 版应用可直接使用。",
        n_more="查看详情 →",
    ),
    "ko": dict(
        lang="ko",
        title="Team Web 로그인 인증 보안 강화 안내",
        desc="Team Web이 발급하는 QR·링크의 6자리 코드 제외, 경로 제한 동일 출처 HttpOnly 쿠키 전환 및 서버 측 세션 즉시 만료 적용에 대해 안내합니다.",
        badge="Security Update",
        h1="Team Web 로그인 인증 보안 강화 안내",
        lead="비정상적인 로그인 승인 요청과 세션 악용에 대한 보호를 강화하기 위해 브라우저용 대시보드 Team Web의 로그인 인증 및 세션 관리 사양을 업데이트했습니다.",
        pub="게시일: 2026년 12월 24일",
        c1="적용 현황 및 현재 앱 호환성",
        m1_l="Team Web · 인증 서버",
        m1_v="2026년 12월 24일 적용",
        m2_l="iOS용 RowPilot 앱",
        m2_v="현재 App Store 배포 버전 그대로 이용 가능",
        c1p="이번 변경 사항은 Team Web과 인증 서버에 적용되었으며, 현재 App Store에서 배포 중인 iOS 앱을 별도 업데이트 없이 그대로 이용하실 수 있습니다. 세션 쿠키 방식 개편에 따라 이미 브라우저에 로그인된 경우 한 번 다시 로그인해야 합니다.",
        c2="주요 보안 강화 내용",
        c2p="간편한 로그인 흐름은 유지하면서 승인 검증과 세션 격리를 한층 강화했습니다.",
        i1h="Team Web 발급 QR 내 코드 제외 및 국가 검증",
        i1p="Team Web 화면의 QR 코드와 앱 실행 링크에서 6자리 인증 코드를 제외하여 브라우저 화면의 번호를 입력하도록 변경했으며, 승인 기기와 다른 국가에서의 요청 차단 및 오입력 횟수 제한을 도입했습니다。",
        i2h="호스트·경로 제한 HttpOnly 쿠키 기반 세션 보호",
        i2p="Team Web API 통신을 동일 출처 전용 경로로 전환하고 브라우저 스토리지의 토큰 저장을 폐지했습니다. 스크립트에서 읽을 수 없는 호스트·경로 제한 HttpOnly 쿠키만으로 세션을 유지합니다.",
        i3h="로그아웃 및 인증 초기화 시 즉시 만료",
        i3p="서버 측 Web 세션 관리를 도입하여 웹 로그아웃, 앱의 기기 인증 잠금 해제, Web 코치 비밀번호 재설정 시 기존 세션이 즉시 무효화됩니다.",
        c3="전환 기간 중 유의사항 및 향후 iOS 업데이트 예정",
        c3p1='현재 배포 중인 iOS 앱과의 하위 호환을 위해 전환 기간 동안에는 6자리 코드 단독 승인 및 구형 링크 처리가 유지됩니다. <a href="/teams/?lang=ko" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web 포털</a>에 로그인할 때는 반드시 본인이 직접 조작 중인 브라우저 화면에 표시된 6자리 번호만 입력하시고, 출처가 불분명한 링크·QR 코드나 타인이 전달한 코드는 절대 승인하지 말고 닫아 주세요.',
        c3p2='향후 배포될 iOS 앱 업데이트에서 구형 자동 입력 폐지, 앱 내 QR 스캐너, 수동 입력 시 요청 네트워크·지역 사전 확인 화면을 추가한 뒤 코드 단독 승인을 순차적으로 종료할 예정입니다. 자세한 로그인 방법은 <a href="../support/#faq-team-web" style="color: var(--accent); text-decoration: none; font-weight: 600;">지원 페이지 FAQ</a>를 참고해 주세요.',
        contact="문의",
        contactp='이번 보안 업데이트에 관한 문의는 지원 이메일 <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>으로 연락해 주세요.',
        n_date="게시일: 2026년 12월 24일",
        n_b1="보안",
        n_b2="Team Web",
        n_title="Team Web 로그인 인증 보안 강화 안내",
        n_sum="Team Web이 발급하는 QR·링크에서 6자리 코드를 제외하고 국가 검증, 경로 제한 동일 출처 HttpOnly 쿠키 전환 및 로그아웃·인증 초기화 시 서버 세션 즉시 만료를 적용했습니다. 현재 배포 중인 iOS 앱에서 바로 이용하실 수 있습니다.",
        n_more="자세히 보기 →",
    ),
}

FAQ_LINKS = {
    "": "Team Web ログイン認証のセキュリティ強化について →",
    "en": "Security Enhancements to Team Web Login Authentication →",
    "de": "Sicherheitsverbesserungen bei der Team-Web-Anmeldung →",
    "fr": "Renforcement de la sécurité de connexion à Team Web →",
    "es": "Mejoras de seguridad en el inicio de sesión de Team Web →",
    "it": "Potenziamento della sicurezza di accesso a Team Web →",
    "zh": "Team Web 登录认证安全增强公告 →",
    "ko": "Team Web 로그인 인증 보안 강화 안내 →",
}


def read(p):
    with open(p, encoding="utf-8", newline="") as f:
        return f.read()


def write(p, s):
    with open(p, "w", encoding="utf-8", newline="") as f:
        f.write(s)


def build_article(prefix, t):
    base_dir = os.path.join(ROOT, prefix) if prefix else ROOT
    src = read(os.path.join(base_dir, "news", "android-coming-soon.html"))
    s = src.replace("android-coming-soon.html", SLUG)
    s = re.sub(r"<title>.*?</title>", f"<title>{t['title']} — RowPilot</title>", s, count=1, flags=re.S)
    s = re.sub(
        r'(<meta name="description"\s+content=")[^"]*(")',
        lambda m: m.group(1) + t["desc"] + m.group(2),
        s,
        count=1,
        flags=re.S,
    )
    a = s.index('<div class="policy-wrap"')
    b = s.index("<footer>")
    body = f'''<div class="policy-wrap" style="animation: fadeUp 0.7s both;">
        <div class="policy-hero">
            <div class="policy-badge">{t["badge"]}</div>
            <h1>{t["h1"]}</h1>
            <p class="policy-lead">
                {t["lead"]}
            </p>
            <p class="policy-updated">{t["pub"]}</p>
        </div>

        <div class="policy-content">
            <div class="flow-card">
                <h2><span>{t["c1"]}</span></h2>
                <div class="roadmap-meta-grid">
                    <div class="roadmap-meta-item">
                        <span class="roadmap-meta-label">{t["m1_l"]}</span>
                        <span class="roadmap-meta-value">{t["m1_v"]}</span>
                    </div>
                    <div class="roadmap-meta-item">
                        <span class="roadmap-meta-label">{t["m2_l"]}</span>
                        <span class="roadmap-meta-value">{t["m2_v"]}</span>
                    </div>
                </div>
                <p>{t["c1p"]}</p>
            </div>

            <div class="flow-card">
                <h2><span>{t["c2"]}</span></h2>
                <p>{t["c2p"]}</p>
                <div class="feat-highlight-grid">
                    <div class="feat-highlight-item">
                        <h3>{t["i1h"]}</h3>
                        <p>{t["i1p"]}</p>
                    </div>
                    <div class="feat-highlight-item">
                        <h3>{t["i2h"]}</h3>
                        <p>{t["i2p"]}</p>
                    </div>
                    <div class="feat-highlight-item">
                        <h3>{t["i3h"]}</h3>
                        <p>{t["i3p"]}</p>
                    </div>
                </div>
            </div>

            <div class="flow-card">
                <h2><span>{t["c3"]}</span></h2>
                <p>{t["c3p1"]}</p>
                <p>{t["c3p2"]}</p>
            </div>

            <h2 style="margin-top: 3rem;">{t["contact"]}</h2>
            <p>{t["contactp"]}</p>
        </div>
    </div>

    '''
    s = s[:a] + body + s[b:]
    write(os.path.join(base_dir, "news", SLUG), s)
    return "article:ok"


def patch_news_index(prefix, t):
    base_dir = os.path.join(ROOT, prefix) if prefix else ROOT
    p = os.path.join(base_dir, "news", "index.html")
    s = read(p)
    # 既存の Team Web Security Update ブロックがあれば一旦除去して最新文言で再挿入する
    s = re.sub(
        r"[ \t]*<!-- News Item: Team Web Security Update -->.*?<!-- /News Item: Team Web Security Update -->\s*\n\s*\n?",
        "",
        s,
        flags=re.S,
    )
    marker = "<!-- News Item: Android Coming Soon -->"
    i = s.index(marker)
    indent = re.search(r"([ \t]*)$", s[:i]).group(1)
    card = f'''<!-- News Item: Team Web Security Update -->
{indent}<div class="policy-permission-item" style="cursor: pointer;"
{indent}    onclick="location.href='{SLUG}'">
{indent}    <div class="policy-permission-header"
{indent}        style="justify-content: space-between; align-items: center; width: 100%;">
{indent}        <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
{indent}            <span class="policy-updated" style="margin-right: 0.5rem; font-weight: 600;">{t["n_date"]}</span>
{indent}            <span class="policy-perm-badge policy-perm-badge-cloud"
{indent}                style="background: rgba(61, 230, 164, 0.12); color: var(--green); border: 1px solid rgba(61, 230, 164, 0.25);">{t["n_b1"]}</span>
{indent}            <span class="policy-perm-badge policy-perm-badge-cloud"
{indent}                style="background: rgba(77, 203, 255, 0.12); color: var(--accent); border: 1px solid rgba(77, 203, 255, 0.25);">{t["n_b2"]}</span>
{indent}        </div>
{indent}    </div>
{indent}    <strong
{indent}        style="display: block; font-size: 1.15rem; margin-top: 0.5rem; margin-bottom: 0.5rem; color: var(--text);">{t["n_title"]}</strong>
{indent}    <p style="margin-bottom: 0;">
{indent}        {t["n_sum"]}</p>
{indent}    <div style="margin-top: 1rem; text-align: right;">
{indent}        <span style="color: var(--accent); font-weight: 600; font-size: 0.9rem;">{t["n_more"]}</span>
{indent}    </div>
{indent}</div>
{indent}<!-- /News Item: Team Web Security Update -->

{indent}'''
    s = s[:i] + card + s[i:]
    write(p, s)
    return "index:ok"


def patch_support(prefix):
    base_dir = os.path.join(ROOT, prefix) if prefix else ROOT
    p = os.path.join(base_dir, "support", "index.html")
    s = read(p)
    if SLUG in s:
        return "support:skip"
    i = s.index('id="faq-team-web"')
    a_start = s.index('class="faq-a"', i)
    a_end = s.index("</div>", a_start)
    indent_m = re.search(r"([ \t]*)<p>", s[a_start:a_end])
    indent = indent_m.group(1) if indent_m else "                    "
    link_html = (
        f'{indent}<p><a href="../news/{SLUG}" '
        f'style="color: var(--accent); text-decoration: none; font-weight: 600;">{FAQ_LINKS[prefix]}</a></p>\n'
    )
    line_start = s.rfind("\n", 0, a_end) + 1
    s = s[:line_start] + link_html + s[line_start:]
    write(p, s)
    return "support:ok"


if __name__ == "__main__":
    for prefix, t in DATA.items():
        label = prefix or "ja"
        print(label, build_article(prefix, t), patch_news_index(prefix, t), patch_support(prefix))
