#!/usr/bin/env python3
"""Android版告知を日本語以外の7言語ページに反映する。"""
import re
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

EXTRA_CSS = """
        .flow-card>p:last-child { margin-bottom: 0; }

        .roadmap-meta-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 0.85rem;
            margin: 1rem 0 1.25rem;
        }

        .roadmap-meta-item {
            background: rgba(77, 203, 255, 0.05);
            border: 1px solid rgba(77, 203, 255, 0.2);
            border-radius: 12px;
            padding: 1rem 1.15rem;
        }

        .roadmap-meta-label {
            display: block;
            font-size: 0.78rem;
            font-weight: 700;
            letter-spacing: 0.04em;
            color: var(--accent);
            margin-bottom: 0.3rem;
        }

        .roadmap-meta-value {
            display: block;
            font-size: 0.98rem;
            font-weight: 700;
            color: var(--text);
            line-height: 1.5;
        }

        @media (max-width: 768px) {
            .roadmap-meta-grid { grid-template-columns: 1fr; }
        }
"""

T = {
    "en": dict(
        title="Android Version: Development and Release Plans",
        desc="RowPilot for Android is planned for early 2027. Learn about data migration between iPhone and Android, team features, and what you can already use on Android today.",
        h1="Android Version: Development and Release Plans",
        lead="RowPilot, which until now has only been available on iPhone and iPad, is planned to come to Android in early 2027.",
        pub="Published: December 6, 2026",
        c1="Availability and Release Plan",
        now="Now", now_v="Available on iOS only",
        and_="Android version", and_v="Planned for early 2027",
        c1p="The timing may change depending on development and store review. We will announce the official date on this page and on our website as soon as it is decided.",
        c2="Planned Android Support",
        c2p="We aim to make RowPilot work the same way for teams that use both iPhone and Android.",
        i1h="Data migration with iPhone", i1p="Data migration between iPhone and Android, which has not been supported until now, will be available.",
        i2h="Shared team features", i2p="You will be able to join the same team as iOS users to share workout records and manage the team.",
        i3h="Phased feature rollout", i3p="Some features may not be available at the initial release. We will announce the supported features at launch.",
        c3="Available on Android before release",
        c3p1='If you belong to a team on the Team or MAX plan, you can already view workout records by opening the <a href="/teams/?lang=en" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web Portal</a> in your Android browser.',
        c3p2='See also the <a href="../support/#faq-android" style="color: var(--accent); text-decoration: none; font-weight: 600;">Support FAQ</a> for details.',
        contact="Contact",
        contactp='For questions or feature requests about the Android version, please contact our support desk at <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        # home
        hero_badge="Coming soon", hero_text="Android version planned for early 2027",
        plans_note="* Currently available on iOS only. The Android version is in development for release in early 2027.",
        # news card
        n_date="Published: December 6, 2026", n_b1="Planned", n_title="Android Version: Development and Release Plans",
        n_sum="RowPilot is in development for Android with release planned for early 2027. Learn about data migration support and what you can already use on Android through Team Web.",
        n_more="View Details →",
        # support
        f_cat="Supported Devices &amp; OS", f_q="Is there an Android app?",
        f_p1="Currently, RowPilot is available on iOS (iPhone) only. <strong>The Android version is in development for release in early 2027.</strong>",
        f_p2="The release date may change depending on development and store review. Along with the Android release, we also plan to support data migration between iPhone and Android.",
        f_p3='If you belong to a team on the Team or MAX plan, you can already view and aggregate your team\'s workout records by opening the <a href="/teams/?lang=en" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web Portal</a> in your Android browser.',
        f_link="Android Version: Development and Release Plans (details) →",
        f_restore="We plan to release a version with cross-platform transfer support alongside the Android release, planned for early 2027.",
        lang="en",
    ),
    "de": dict(
        title="Android-Version: Entwicklung und geplante Veröffentlichung",
        desc="RowPilot für Android ist für Anfang 2027 geplant. Informationen zur Datenübertragung zwischen iPhone und Android, zu Teamfunktionen und zu dem, was schon heute auf Android nutzbar ist.",
        h1="Android-Version: Entwicklung und geplante Veröffentlichung",
        lead="RowPilot, bisher nur auf iPhone und iPad nutzbar, soll Anfang 2027 auch für Android erscheinen.",
        pub="Veröffentlicht am: 6. Dezember 2026",
        c1="Verfügbarkeit und Zeitplan",
        now="Aktuell", now_v="Nur für iOS verfügbar",
        and_="Android-Version", and_v="Geplant für Anfang 2027",
        c1p="Der Zeitpunkt kann sich je nach Entwicklungsstand und App-Store-Prüfung verschieben. Sobald ein verbindliches Datum feststeht, informieren wir auf dieser Seite und auf unserer Website.",
        c2="Geplante Unterstützung für Android",
        c2p="Unser Ziel ist, dass RowPilot auch in Teams mit iPhone- und Android-Geräten gleich funktioniert.",
        i1h="Datenübertragung vom iPhone", i1p="Die bisher nicht unterstützte Datenübertragung zwischen iPhone und Android wird möglich sein.",
        i2h="Gemeinsame Teamfunktionen", i2p="Sie können demselben Team wie iOS-Nutzer beitreten, Trainingsdaten teilen und das Team verwalten.",
        i3h="Schrittweise Funktionsabdeckung", i3p="Zum Start sind eventuell noch nicht alle Funktionen verfügbar. Den Funktionsumfang geben wir zur Veröffentlichung bekannt.",
        c3="Schon vor der Veröffentlichung auf Android nutzbar",
        c3p1='Wenn Sie zu einem Team im Team- oder MAX-Tarif gehören, können Sie Trainingsdaten bereits heute im Android-Browser über das <a href="/teams/?lang=de" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team-Web-Portal</a> einsehen.',
        c3p2='Weitere Details finden Sie in den <a href="../support/#faq-android" style="color: var(--accent); text-decoration: none; font-weight: 600;">FAQ im Support</a>.',
        contact="Kontakt",
        contactp='Bei Fragen oder Funktionswünschen zur Android-Version wenden Sie sich bitte an unseren Support unter <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        hero_badge="Demnächst", hero_text="Android-Version für Anfang 2027 geplant",
        plans_note="* Derzeit nur für iOS verfügbar. Die Android-Version befindet sich in Entwicklung und soll Anfang 2027 erscheinen.",
        n_date="Veröffentlicht am: 6. Dezember 2026", n_b1="Geplant", n_title="Android-Version: Entwicklung und geplante Veröffentlichung",
        n_sum="RowPilot wird für Android entwickelt und soll Anfang 2027 erscheinen. Informationen zur Datenübertragung und zu dem, was schon jetzt über Team Web auf Android nutzbar ist.",
        n_more="Details ansehen →",
        f_cat="Unterstützte Geräte &amp; Betriebssysteme", f_q="Gibt es eine Android-App?",
        f_p1="Derzeit gibt es RowPilot nur für iOS (iPhone). <strong>Die Android-Version befindet sich in Entwicklung und soll Anfang 2027 erscheinen.</strong>",
        f_p2="Der Veröffentlichungstermin kann sich je nach Entwicklungsstand und App-Store-Prüfung verschieben. Mit der Android-Version planen wir auch die Datenübertragung zwischen iPhone und Android.",
        f_p3='Wenn Sie zu einem Team im Team- oder MAX-Tarif gehören, können Sie die Trainingsdaten Ihres Teams schon heute im Android-Browser über das <a href="/teams/?lang=de" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team-Web-Portal</a> einsehen und auswerten.',
        f_link="Android-Version: Entwicklung und geplante Veröffentlichung (Details) →",
        f_restore="Eine Version mit dieser Funktion erscheint zusammen mit der Android-Version, die für Anfang 2027 geplant ist.",
        lang="de",
    ),
    "fr": dict(
        title="Version Android : développement et calendrier de sortie",
        desc="RowPilot pour Android est prévu début 2027. Transfert de données entre iPhone et Android, fonctions d'équipe et ce que vous pouvez déjà utiliser sur Android.",
        h1="Version Android : développement et calendrier de sortie",
        lead="RowPilot, jusqu'ici disponible uniquement sur iPhone et iPad, devrait arriver sur Android début 2027.",
        pub="Publié le : 6 décembre 2026",
        c1="Disponibilité et calendrier",
        now="Actuellement", now_v="Disponible uniquement sur iOS",
        and_="Version Android", and_v="Prévue début 2027",
        c1p="Le calendrier peut évoluer selon l'avancement du développement et la validation par les stores. Nous annoncerons la date officielle sur cette page et sur notre site dès qu'elle sera fixée.",
        c2="Prise en charge d'Android prévue",
        c2p="Notre objectif est que RowPilot fonctionne de la même manière dans les équipes qui utilisent à la fois des iPhone et des appareils Android.",
        i1h="Transfert de données avec iPhone", i1p="Le transfert de données entre iPhone et Android, jusqu'ici non pris en charge, sera disponible.",
        i2h="Fonctions d'équipe partagées", i2p="Vous pourrez rejoindre la même équipe que les utilisateurs iOS, partager les enregistrements d'entraînement et gérer l'équipe.",
        i3h="Disponibilité progressive des fonctions", i3p="Certaines fonctions pourraient ne pas être disponibles lors de la première version. Nous indiquerons les fonctions prises en charge à la sortie.",
        c3="Déjà utilisable sur Android avant la sortie",
        c3p1='Si vous appartenez à une équipe avec le plan Team ou MAX, vous pouvez déjà consulter les enregistrements d\'entraînement en ouvrant le <a href="/teams/?lang=fr" style="color: var(--accent); text-decoration: none; font-weight: 600;">portail Team Web</a> dans le navigateur de votre appareil Android.',
        c3p2='Pour plus de détails, consultez la <a href="../support/#faq-android" style="color: var(--accent); text-decoration: none; font-weight: 600;">FAQ du support</a>.',
        contact="Contact",
        contactp='Pour toute question ou demande de fonctionnalité concernant la version Android, contactez notre support à l\'adresse <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        hero_badge="Bientôt", hero_text="Version Android prévue début 2027",
        plans_note="* Actuellement disponible uniquement sur iOS. La version Android est en développement, pour une sortie début 2027.",
        n_date="Publié le : 6 décembre 2026", n_b1="Prévu", n_title="Version Android : développement et calendrier de sortie",
        n_sum="RowPilot est en développement pour Android, avec une sortie prévue début 2027. Transfert de données et ce que vous pouvez déjà utiliser sur Android via Team Web.",
        n_more="Voir les détails →",
        f_cat="Appareils et systèmes pris en charge", f_q="Existe-t-il une application Android ?",
        f_p1="Pour le moment, RowPilot n'est disponible que sur iOS (iPhone). <strong>La version Android est en développement, pour une sortie début 2027.</strong>",
        f_p2="La date de sortie peut évoluer selon l'avancement du développement et la validation par les stores. Avec la version Android, nous prévoyons aussi le transfert de données entre iPhone et Android.",
        f_p3='Si vous appartenez à une équipe avec le plan Team ou MAX, vous pouvez déjà consulter et agréger les enregistrements de votre équipe via le <a href="/teams/?lang=fr" style="color: var(--accent); text-decoration: none; font-weight: 600;">portail Team Web</a> depuis le navigateur d\'un appareil Android.',
        f_link="Version Android : développement et calendrier de sortie (détails) →",
        f_restore="Une version intégrant cette fonction sera proposée avec la sortie de la version Android, prévue début 2027.",
        lang="fr",
    ),
    "es": dict(
        title="Versión para Android: desarrollo y plan de lanzamiento",
        desc="RowPilot para Android está previsto para principios de 2027. Información sobre la migración de datos entre iPhone y Android, las funciones de equipo y lo que ya puedes usar en Android.",
        h1="Versión para Android: desarrollo y plan de lanzamiento",
        lead="RowPilot, que hasta ahora solo estaba disponible en iPhone y iPad, llegará a Android a principios de 2027.",
        pub="Publicado el 6 de diciembre de 2026",
        c1="Disponibilidad y plan de lanzamiento",
        now="Actualmente", now_v="Solo disponible en iOS",
        and_="Versión para Android", and_v="Prevista para principios de 2027",
        c1p="Las fechas pueden cambiar según el avance del desarrollo y la revisión de las tiendas. Anunciaremos la fecha oficial en esta página y en nuestro sitio web en cuanto se confirme.",
        c2="Compatibilidad prevista con Android",
        c2p="Queremos que RowPilot funcione igual en equipos que usan tanto iPhone como Android.",
        i1h="Migración de datos con iPhone", i1p="Se habilitará la migración de datos entre iPhone y Android, que hasta ahora no era compatible.",
        i2h="Funciones de equipo compartidas", i2p="Podrás unirte al mismo equipo que los usuarios de iOS, compartir registros de entrenamiento y gestionar el equipo.",
        i3h="Compatibilidad progresiva de funciones", i3p="Es posible que algunas funciones no estén disponibles en el lanzamiento inicial. Informaremos de las funciones compatibles al publicar la app.",
        c3="Lo que ya puedes usar en Android antes del lanzamiento",
        c3p1='Si perteneces a un equipo con el plan Team o MAX, ya puedes consultar los registros de entrenamiento abriendo el <a href="/teams/?lang=es" style="color: var(--accent); text-decoration: none; font-weight: 600;">portal Team Web</a> en el navegador de tu dispositivo Android.',
        c3p2='Para más información, consulta las <a href="../support/#faq-android" style="color: var(--accent); text-decoration: none; font-weight: 600;">preguntas frecuentes de soporte</a>.',
        contact="Contacto",
        contactp='Si tienes preguntas o solicitudes sobre la versión para Android, escríbenos a <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        hero_badge="Próximamente", hero_text="Versión para Android prevista para principios de 2027",
        plans_note="* Actualmente solo disponible en iOS. La versión para Android está en desarrollo y se prevé lanzarla a principios de 2027.",
        n_date="Publicado el 6 de diciembre de 2026", n_b1="Previsto", n_title="Versión para Android: desarrollo y plan de lanzamiento",
        n_sum="RowPilot está en desarrollo para Android, con lanzamiento previsto para principios de 2027. Información sobre la migración de datos y lo que ya puedes usar en Android mediante Team Web.",
        n_more="Ver detalles →",
        f_cat="Dispositivos y sistemas compatibles", f_q="¿Existe una app para Android?",
        f_p1="Por ahora, RowPilot solo está disponible en iOS (iPhone). <strong>La versión para Android está en desarrollo y se prevé lanzarla a principios de 2027.</strong>",
        f_p2="La fecha de lanzamiento puede cambiar según el avance del desarrollo y la revisión de las tiendas. Junto con la versión para Android, también prevemos admitir la migración de datos entre iPhone y Android.",
        f_p3='Si perteneces a un equipo con el plan Team o MAX, ya puedes consultar y agregar los registros de tu equipo desde el navegador de un dispositivo Android a través del <a href="/teams/?lang=es" style="color: var(--accent); text-decoration: none; font-weight: 600;">portal Team Web</a>.',
        f_link="Versión para Android: desarrollo y plan de lanzamiento (detalles) →",
        f_restore="Publicaremos una versión con esta función junto con el lanzamiento de la versión para Android, previsto para principios de 2027.",
        lang="es",
    ),
    "it": dict(
        title="Versione Android: sviluppo e piano di rilascio",
        desc="RowPilot per Android è previsto per l'inizio del 2027. Informazioni sul trasferimento dei dati tra iPhone e Android, sulle funzioni di squadra e su ciò che puoi già usare su Android.",
        h1="Versione Android: sviluppo e piano di rilascio",
        lead="RowPilot, finora disponibile solo su iPhone e iPad, arriverà su Android all'inizio del 2027.",
        pub="Pubblicato il 6 dicembre 2026",
        c1="Disponibilità e piano di rilascio",
        now="Attualmente", now_v="Disponibile solo su iOS",
        and_="Versione Android", and_v="Prevista per l'inizio del 2027",
        c1p="I tempi possono cambiare in base all'avanzamento dello sviluppo e alla revisione degli store. Comunicheremo la data ufficiale su questa pagina e sul sito non appena sarà definita.",
        c2="Supporto Android previsto",
        c2p="Il nostro obiettivo è che RowPilot funzioni allo stesso modo nelle squadre che usano sia iPhone sia Android.",
        i1h="Trasferimento dei dati da iPhone", i1p="Sarà disponibile il trasferimento dei dati tra iPhone e Android, finora non supportato.",
        i2h="Funzioni di squadra condivise", i2p="Potrai unirti alla stessa squadra degli utenti iOS, condividere gli allenamenti e gestire la squadra.",
        i3h="Supporto graduale delle funzioni", i3p="Alcune funzioni potrebbero non essere disponibili al primo rilascio. Comunicheremo le funzioni supportate al lancio.",
        c3="Già utilizzabile su Android prima del rilascio",
        c3p1='Se fai parte di una squadra con piano Team o MAX, puoi già consultare gli allenamenti aprendo il <a href="/teams/?lang=it" style="color: var(--accent); text-decoration: none; font-weight: 600;">portale Team Web</a> nel browser del tuo dispositivo Android.',
        c3p2='Per maggiori dettagli consulta le <a href="../support/#faq-android" style="color: var(--accent); text-decoration: none; font-weight: 600;">FAQ del supporto</a>.',
        contact="Contatti",
        contactp='Per domande o richieste di funzionalità sulla versione Android, scrivi al nostro supporto: <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>.',
        hero_badge="In arrivo", hero_text="Versione Android prevista per l'inizio del 2027",
        plans_note="* Attualmente disponibile solo su iOS. La versione Android è in sviluppo e il rilascio è previsto per l'inizio del 2027.",
        n_date="Pubblicato il 6 dicembre 2026", n_b1="Pianificato", n_title="Versione Android: sviluppo e piano di rilascio",
        n_sum="RowPilot è in sviluppo per Android, con rilascio previsto per l'inizio del 2027. Informazioni sul trasferimento dei dati e su ciò che puoi già usare su Android tramite Team Web.",
        n_more="Vedi dettagli →",
        f_cat="Dispositivi e sistemi supportati", f_q="Esiste un'app per Android?",
        f_p1="Al momento RowPilot è disponibile solo su iOS (iPhone). <strong>La versione Android è in sviluppo e il rilascio è previsto per l'inizio del 2027.</strong>",
        f_p2="La data di rilascio può cambiare in base all'avanzamento dello sviluppo e alla revisione degli store. Insieme alla versione Android prevediamo anche il trasferimento dei dati tra iPhone e Android.",
        f_p3='Se fai parte di una squadra con piano Team o MAX, puoi già consultare e aggregare gli allenamenti della squadra dal browser di un dispositivo Android tramite il <a href="/teams/?lang=it" style="color: var(--accent); text-decoration: none; font-weight: 600;">portale Team Web</a>.',
        f_link="Versione Android: sviluppo e piano di rilascio (dettagli) →",
        f_restore="Pubblicheremo una versione con questa funzione insieme al rilascio della versione Android, previsto per l'inizio del 2027.",
        lang="it",
    ),
    "zh": dict(
        title="Android 版的开发与发布计划",
        desc="RowPilot Android 版计划于 2027 年初推出。介绍 iPhone 与 Android 之间的数据迁移、团队功能，以及目前已可在 Android 上使用的功能。",
        h1="Android 版的开发与发布计划",
        lead="此前仅支持 iPhone 和 iPad 的 RowPilot，计划于 2027 年初支持 Android。",
        pub="发布日期：2026年12月6日",
        c1="提供情况与发布计划",
        now="目前", now_v="仅提供 iOS 版",
        and_="Android 版", and_v="计划于 2027 年初发布",
        c1p="发布时间可能因开发进度和应用商店审核情况而有所变动。正式日期确定后，我们将在本页面和官方网站上公布。",
        c2="Android 版的支持计划",
        c2p="我们希望让同时使用 iPhone 和 Android 的团队也能以相同方式使用 RowPilot。",
        i1h="与 iPhone 之间的数据迁移", i1p="将支持此前尚不支持的 iPhone 与 Android 之间的数据迁移。",
        i2h="团队功能互通", i2p="可以加入与 iOS 版相同的团队，共享训练记录并进行团队管理。",
        i3h="分阶段支持功能", i3p="首次发布时部分功能可能暂不支持。支持情况将在发布时公布。",
        c3="发布前即可在 Android 上使用的功能",
        c3p1='如果您所在的团队使用 Team 或 MAX 方案，可以在 Android 浏览器中打开 <a href="/teams/?lang=zh" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web 门户</a> 查看训练记录。',
        c3p2='详情请参阅 <a href="../support/#faq-android" style="color: var(--accent); text-decoration: none; font-weight: 600;">支持页面的常见问题</a>。',
        contact="联系我们",
        contactp='如对 Android 版有任何疑问或功能建议，请通过支持邮箱 <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a> 与我们联系。',
        hero_badge="即将推出", hero_text="Android 版计划于 2027 年初推出",
        plans_note="* 目前仅支持 iOS。Android 版正在开发中，计划于 2027 年初发布。",
        n_date="发布日期：2026年12月6日", n_b1="计划中", n_title="Android 版的开发与发布计划",
        n_sum="RowPilot 正在开发 Android 版，计划于 2027 年初发布。介绍数据迁移的支持计划，以及目前已可通过 Team Web 在 Android 上使用的功能。",
        n_more="查看详情 →",
        f_cat="支持的设备与系统", f_q="有 Android 版应用吗？",
        f_p1="目前仅提供 iOS（iPhone）版。<strong>Android 版正在开发中，计划于 2027 年初发布。</strong>",
        f_p2="发布时间可能因开发进度和应用商店审核情况而有所变动。我们还计划在发布 Android 版的同时支持 iPhone 与 Android 之间的数据迁移。",
        f_p3='如果您所在的团队使用 Team 或 MAX 方案，目前也可以在 Android 设备的浏览器中打开 <a href="/teams/?lang=zh" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web 门户</a>，查看并汇总团队的训练记录。',
        f_link="Android 版的开发与发布计划（详情）→",
        f_restore="我们计划在 2027 年初发布 Android 版的同时，推出支持该功能的版本。",
        lang="zh",
    ),
    "ko": dict(
        title="Android 버전 개발 및 출시 예정 안내",
        desc="RowPilot Android 버전은 2027년 초 출시를 목표로 하고 있습니다. iPhone과 Android 간 데이터 이전, 팀 기능, 현재 Android에서 이용할 수 있는 기능을 안내합니다.",
        h1="Android 버전 개발 및 출시 예정 안내",
        lead="지금까지 iPhone과 iPad에서만 사용할 수 있었던 RowPilot이 2027년 초 Android를 지원할 예정입니다.",
        pub="게시일: 2026년 12월 6일",
        c1="제공 현황과 출시 예정",
        now="현재", now_v="iOS 버전만 제공 중",
        and_="Android 버전", and_v="2027년 초 출시 예정",
        c1p="개발 및 스토어 심사 상황에 따라 시기가 변경될 수 있습니다. 정식 일정이 확정되면 이 페이지와 공식 웹사이트를 통해 알려 드리겠습니다.",
        c2="Android 버전 지원 예정 내용",
        c2p="iPhone과 Android를 함께 사용하는 팀에서도 동일하게 사용할 수 있도록 준비하고 있습니다.",
        i1h="iPhone과의 데이터 이전", i1p="지금까지 지원하지 않았던 iPhone과 Android 간 데이터 이전을 지원합니다.",
        i2h="팀 기능 공통 이용", i2p="iOS 버전과 같은 팀에 참여하여 훈련 기록을 공유하고 팀을 관리할 수 있도록 합니다.",
        i3h="단계적 기능 지원", i3p="첫 출시에서는 일부 기능이 지원되지 않을 수 있습니다. 지원 현황은 출시 시점에 안내해 드리겠습니다.",
        c3="출시 전에도 Android에서 이용할 수 있는 기능",
        c3p1='Team·MAX 요금제의 팀에 소속되어 있다면 Android 브라우저에서 <a href="/teams/?lang=ko" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web 포털</a>을 열어 훈련 기록을 확인할 수 있습니다.',
        c3p2='자세한 내용은 <a href="../support/#faq-android" style="color: var(--accent); text-decoration: none; font-weight: 600;">지원 페이지의 FAQ</a>를 참고해 주세요.',
        contact="문의",
        contactp='Android 버전에 대한 질문이나 기능 요청은 지원 이메일 <a href="mailto:rowpilot.jp@gmail.com" style="color: #7dd3fc; text-decoration: underline;">rowpilot.jp@gmail.com</a>으로 문의해 주세요.',
        hero_badge="출시 예정", hero_text="Android 버전은 2027년 초 출시 예정",
        plans_note="* 현재는 iOS 버전만 지원합니다. Android 버전은 2027년 초 출시를 목표로 개발 중입니다.",
        n_date="게시일: 2026년 12월 6일", n_b1="출시 예정", n_title="Android 버전 개발 및 출시 예정 안내",
        n_sum="RowPilot Android 버전을 2027년 초 출시를 목표로 개발하고 있습니다. 데이터 이전 지원 예정과 현재 Team Web으로 Android에서 이용할 수 있는 기능을 안내합니다.",
        n_more="자세히 보기 →",
        f_cat="지원 기기 &amp; OS", f_q="Android 앱이 있나요?",
        f_p1="현재는 iOS(iPhone) 버전만 제공하고 있습니다. <strong>Android 버전은 2027년 초 출시를 목표로 개발 중입니다.</strong>",
        f_p2="개발 및 스토어 심사 상황에 따라 출시 시기가 변경될 수 있습니다. 또한 Android 버전 출시와 함께 iPhone과 Android 간 데이터 이전 기능도 지원할 예정입니다.",
        f_p3='Team·MAX 요금제의 팀에 소속되어 있다면 현재도 Android 기기의 브라우저에서 <a href="/teams/?lang=ko" style="color: var(--accent); text-decoration: none; font-weight: 600;">Team Web 포털</a>을 열어 팀의 훈련 기록을 열람하고 집계할 수 있습니다.',
        f_link="Android 버전 개발 및 출시 예정 안내 (자세히) →",
        f_restore="2027년 초로 예정된 Android 버전 출시에 맞춰 이 기능을 구현한 버전을 공개할 예정입니다.",
        lang="ko",
    ),
}


def read(p):
    with open(p, encoding="utf-8", newline="") as f:
        return f.read()


def write(p, s):
    with open(p, "w", encoding="utf-8", newline="") as f:
        f.write(s)


def patch_home(d, t):
    p = os.path.join(ROOT, d, "index.html")
    s = read(p)
    if "hero-android-note" in s:
        return "home: skip"
    m = re.search(r'<div class="hero-cta">.*?</div>', s, re.S)
    assert m, p
    note = (
        '\n    <a href="news/android-coming-soon.html" class="hero-platform-note" id="hero-android-note">\n'
        f'      <span class="hero-platform-badge">{t["hero_badge"]}</span>\n'
        f'      <span>{t["hero_text"]}</span>\n'
        '      <span class="hero-platform-arrow">→</span>\n'
        '    </a>'
    )
    s = s[:m.end()] + note + s[m.end():]
    m = re.search(r'([ \t]*)<p class="plans-note">.*?</p>', s, re.S)
    assert m, p
    ins = f'\n{m.group(1)}<p class="plans-note">{t["plans_note"]}</p>'
    s = s[:m.end()] + ins + s[m.end():]
    write(p, s)
    return "home: ok"


def patch_news_index(d, t):
    p = os.path.join(ROOT, d, "news", "index.html")
    s = read(p)
    if "android-coming-soon.html" in s:
        return "news idx: skip"
    marker = "<!-- News Item: v1.0.2 Update -->"
    i = s.index(marker)
    indent = re.search(r'([ \t]*)$', s[:i]).group(1)
    card = f'''<!-- News Item: Android Coming Soon -->
{indent}<div class="policy-permission-item" style="cursor: pointer;"
{indent}    onclick="location.href='android-coming-soon.html'">
{indent}    <div class="policy-permission-header"
{indent}        style="justify-content: space-between; align-items: center; width: 100%;">
{indent}        <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
{indent}            <span class="policy-updated" style="margin-right: 0.5rem; font-weight: 600;">{t["n_date"]}</span>
{indent}            <span class="policy-perm-badge policy-perm-badge-cloud"
{indent}                style="background: rgba(255, 179, 71, 0.12); color: var(--gold); border: 1px solid rgba(255, 179, 71, 0.25);">{t["n_b1"]}</span>
{indent}            <span class="policy-perm-badge policy-perm-badge-cloud"
{indent}                style="background: rgba(77, 203, 255, 0.12); color: var(--accent); border: 1px solid rgba(77, 203, 255, 0.25);">Android</span>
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
{indent}<!-- /News Item: Android Coming Soon -->

{indent}'''
    s = s[:i] + card + s[i:]
    write(p, s)
    return "news idx: ok"


def patch_support(d, t):
    p = os.path.join(ROOT, d, "support", "index.html")
    s = read(p)
    if 'id="faq-android"' in s:
        return "support: skip"
    m = re.search(r'([ \t]*)<!--[^\n]*-->\s*\n[ \t]*<div class="faq-category-label">', s)
    if m:
        start = m.start()
    else:
        m = re.search(r'([ \t]*)<div class="faq-category-label">', s)
        start = m.start()
    indent = m.group(1)
    block = f'''{indent}<div class="faq-category-label">{t["f_cat"]}</div>

{indent}<div class="faq-item" id="faq-android">
{indent}    <div class="faq-q">
{indent}        <span>{t["f_q"]}</span>
{indent}        <span class="faq-arrow">▼</span>
{indent}    </div>
{indent}    <div class="faq-a">
{indent}        <p>{t["f_p1"]}</p>
{indent}        <p>{t["f_p2"]}</p>
{indent}        <p>{t["f_p3"]}</p>
{indent}        <p><a href="../news/android-coming-soon.html"
{indent}                style="color: var(--accent); text-decoration: none; font-weight: 600;">{t["f_link"]}</a></p>
{indent}    </div>
{indent}</div>

'''
    s = s[:start] + block + s[start:]
    # faq-restore の最終段落を更新
    i = s.index('id="faq-restore"')
    j = s.index('</div>', s.index('class="faq-a"', i))
    seg = s[i:j]
    k = seg.rindex('<p>')
    e = seg.index('</p>', k)
    seg = seg[:k] + '<p>' + t["f_restore"] + seg[e:]
    s = s[:i] + seg + s[j:]
    write(p, s)
    return "support: ok"


def build_page(d, t):
    src = read(os.path.join(ROOT, d, "news", "v1-0-2-update.html"))
    s = src.replace("v1-0-2-update.html", "android-coming-soon.html")
    # head
    s = re.sub(r"<title>.*?</title>", f"<title>{t['title']} — RowPilot</title>", s, count=1, flags=re.S)
    s = re.sub(r'(<meta name="description"\s+content=")[^"]*(")', lambda m: m.group(1) + t["desc"] + m.group(2), s, count=1, flags=re.S)
    # extra css
    k = s.index("</style>")
    s = s[:k] + EXTRA_CSS + "    " + s[k:]
    # body
    a = s.index('<div class="policy-wrap"')
    b = s.index("<footer>")
    body = f'''<div class="policy-wrap" style="animation: fadeUp 0.7s both;">
        <div class="policy-hero">
            <div class="policy-badge">Roadmap / Coming Soon</div>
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
                        <span class="roadmap-meta-label">{t["now"]}</span>
                        <span class="roadmap-meta-value">{t["now_v"]}</span>
                    </div>
                    <div class="roadmap-meta-item">
                        <span class="roadmap-meta-label">{t["and_"]}</span>
                        <span class="roadmap-meta-value">{t["and_v"]}</span>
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
    write(os.path.join(ROOT, d, "news", "android-coming-soon.html"), s)
    return "page: ok"


if __name__ == "__main__":
    for d, t in T.items():
        print(d, patch_home(d, t), patch_news_index(d, t), patch_support(d, t), build_page(d, t))
