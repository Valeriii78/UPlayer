// generate.js — UPlayer → Vercel deploy instruction (RU), docx skill pipeline
const {
  Document, Packer, Paragraph, TextRun, Header, Footer, PageNumber, NumberFormat,
  AlignmentType, HeadingLevel, SectionType, LevelFormat, TableOfContents, PageBreak,
} = require("docx");
const fs = require("fs");
const { P, F, buildCoverR1, h1, h2, p, step, note, codeBlock, tbl } = require("./gen-lib");

const OUT = "/home/z/my-project/download/UPlayer-инструкция-Vercel.docx";

// ── cover ──
const cover = buildCoverR1({
  palette: P,
  englishLabel: "UPLAYER DEPLOY GUIDE",
  title: "UPlayer: деплой на Vercel",
  subtitle: "Пошаговая инструкция: загрузка кода на GitHub, создание проекта на Vercel и подключение Telegram-бота @U_player_bot",
  metaLines: [
    "Проект: UPlayer — музыкальный Mini App для Telegram",
    "Платформа: Vercel, бесплатный план Hobby",
    "Понадобится: аккаунты GitHub и Vercel, 15–20 минут",
    "Файлы: UPlayer-vercel-src.zip (225 файлов, без секретов)",
  ],
  footerLeft: "UPlayer",
  footerRight: "инструкция · 24 ноября 2026",
});

// ── front matter: TOC ──
const tocChildren = [
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 480, after: 360 },
    children: [new TextRun({ text: "Содержание", bold: true, size: 32, color: P.primary, font: F })],
  }),
  new TableOfContents("Содержание", { hyperlink: true, headingStyleRange: "1-2" }),
  new Paragraph({
    spacing: { before: 200 },
    children: [new TextRun({
      text: "Примечание: оглавление построено на полях Word. После правок документа щёлкните по нему правой кнопкой мыши и выберите «Обновить поле», чтобы номера страниц пересчитались.",
      italics: true, size: 18, color: "888888", font: F,
    })],
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ── body ──
const body = [];

// 1
body.push(h1("1. Что получится в итоге"));
body.push(p("В конце этой инструкции приложение UPlayer будет жить по постоянному адресу вида https://uplayer-….vercel.app. По этой ссылке оно открывается в обычном браузере и прямо внутри Telegram — кнопкой меню бота @U_player_bot. При любых будущих правках кода Vercel будет пересобирать сайт автоматически: перезаливать файлы вручную не придётся."));
body.push(p([
  { t: "Часть работы уже сделана. Исходники адаптированы под ограничения серверлесс-платформы: кэш аудио переведён во временную папку " },
  { t: "/tmp", code: true },
  { t: ", для маршрутов подготовки полных треков задан лимит 60 секунд, двоичный yt-dlp включён в сборку. Из проекта собран чистый архив " },
  { t: "UPlayer-vercel-src.zip", b: true },
  { t: " — 225 файлов без зависимостей, кэша и секретов. Именно его содержимое мы загрузим на GitHub." },
]));
body.push(p("Если раньше вы не работали с GitHub или Vercel — не страшно: всё делается мышкой в браузере и в бесплатной программе GitHub Desktop. Терминал не понадобится (кроме необязательного варианта в разделе 3.4)."));

// 2
body.push(h1("2. Что понадобится"));
body.push(p("Подготовьте пять вещей — всё остальное уже в архиве:", { after: 80 }));
body.push(step("n-need", [{ t: "Архив ", b: false }, { t: "UPlayer-vercel-src.zip", b: true }, { t: " из папки download — распакуйте его в удобное место (например, в «Документы»). Внутри: исходный код (src), иконки (public), двоичный yt-dlp (bin), описание сборки (package.json)." }]));
body.push(step("n-need", "Аккаунт GitHub — создадим за две минуты на шаге 1."));
body.push(step("n-need", "Аккаунт Vercel — создадим на шаге 2, вход в один клик через GitHub."));
body.push(step("n-need", "Telegram с ботом @U_player_bot — токен уже сохранён в файле .env; на Vercel он понадобится только как необязательная переменная (раздел 4.2)."));
body.push(step("n-need", "15–20 минут времени."));
body.push(note([{ t: "Важно: файл .env", b: true }, { t: " (там секреты, включая токен бота) в архив не входит и на GitHub не загружается. Иконки для бота лежат в папке download/u-player — они пригодятся в разделе 5.3." }]));

// 3
body.push(h1("3. Шаг 1. Загружаем код на GitHub"));
body.push(p("GitHub — хостинг исходного кода. Vercel берёт код оттуда и собирает сайт, поэтому без этого шага никак. Рекомендуемый путь — программа GitHub Desktop: пара кликов вместо двух десятков команд."));

body.push(h2("3.1. Регистрация, если аккаунта ещё нет"));
body.push(step("n-gd", "Откройте github.com и нажмите Sign up."));
body.push(step("n-gd", "Введите e-mail, придумайте пароль и имя пользователя латиницей (например, ivan-uplayer)."));
body.push(step("n-gd", "Подтвердите почту кодом из письма — аккаунт готов."));

body.push(h2("3.2. GitHub Desktop — рекомендуемый способ"));
body.push(step("n-gd2", "Скачайте GitHub Desktop с desktop.github.com и установите его."));
body.push(step("n-gd2", "Запустите программу и на первом экране нажмите Sign in to GitHub.com, войдите под своим аккаунтом."));
body.push(step("n-gd2", [{ t: "File → Add Local Repository… → кнопка ", b: false }, { t: "choose…", code: true }, { t: " — выберите папку, в которую распаковали архив (в ней лежат папки src, public, bin и файл package.json)." }]));
body.push(step("n-gd2", [{ t: "Программа сообщит, что папка не является Git-репозиторием. Нажмите ", b: false }, { t: "Create and Add Repository", b: true }, { t: ". Имя не меняйте: файл .gitignore уже входит в комплект." }]));
body.push(step("n-gd2", [{ t: "Нажмите ", b: false }, { t: "Publish repository", b: true }, { t: ". В окне: Name — uplayer; галочку Keep this code private можно оставить включённой — Vercel бесплатно работает и с приватными репозиториями. Затем Publish." }]));
body.push(step("n-gd2", "Проверка: откройте github.com/ваш-ник/uplayer — должны быть видны папки src, public, prisma, bin и файл README.md."));

body.push(h2("3.3. Альтернатива: загрузка через браузер (без установки программ)"));
body.push(p("Сайт GitHub принимает файлы мышкой, но не более 100 файлов за одну загрузку, поэтому папку src придётся разбить на две порции. Способ рабочий, но более долгий."));
body.push(step("n-gw", [{ t: "Откройте ", b: false }, { t: "github.com/new", code: true }, { t: ": Repository name — uplayer, тип Public, кнопка Create repository." }]));
body.push(step("n-gw", "На странице репозитория нажмите ссылку uploading an existing file."));
body.push(step("n-gw", "Перетащите в окно папки bin, prisma и public целиком, а также все файлы из корня архива: package.json, next.config.ts, tsconfig.json, tailwind.config.ts, postcss.config.mjs, components.json, eslint.config.mjs, styles.css, next-env.d.ts, .gitignore, bun.lock, README.md."));
body.push(step("n-gw", "Нажмите Commit changes (текст сообщения можно не заполнять)."));
body.push(step("n-gw", "Снова uploading an existing file → перетащите папки src/app и src/components → Commit changes."));
body.push(step("n-gw", "Ещё раз → перетащите оставшиеся папки из src (lib и другие) → Commit changes."));

body.push(h2("3.4. Альтернатива для опытных: командная строка"));
body.push(p("Если удобнее терминал — из папки распакованного архива выполните:", { after: 60 }));
body.push(...codeBlock([
  "git init",
  "git add -A",
  "git commit -m \"UPlayer: initial deploy\"",
  "git branch -M main",
  "git remote add origin https://github.com/ВАШ_НИК/uplayer.git",
  "git push -u origin main",
]));

// 4
body.push(h1("4. Шаг 2. Создаём проект на Vercel"));
body.push(p("Vercel — платформа, на которой будет жить сайт. Бесплатного плана Hobby для проекта достаточно (ограничения — в разделе 7)."));

body.push(h2("4.1. Регистрация и импорт проекта"));
body.push(step("n-vercel", "Откройте vercel.com → Sign Up → Continue with GitHub → Authorize Vercel. Регистрация через GitHub связывает два аккаунта — это именно то, что нужно."));
body.push(step("n-vercel", "В дашборде нажмите Add New… → Project."));
body.push(step("n-vercel", "Найдите репозиторий uplayer в списке Import Git Repository → Import. Если репозитория нет в списке — нажмите Adjust GitHub App Permissions и выдайте Vercel доступ."));

body.push(h2("4.2. Настройка проекта и запуск"));
body.push(step("n-vercel2", "Framework Preset подставится сам (Next.js). Root Directory и Build/Output Settings не трогайте: команда сборки npm run build уже описана в package.json."));
body.push(step("n-vercel2", [{ t: "Environment Variables для запуска не обязательны. По желанию добавьте ", b: false }, { t: "TELEGRAM_BOT_TOKEN", b: true }, { t: " со значением — токеном от @BotFather (поле Name, поле Value, кнопка Add). Он пригодится, когда будем включать авторизацию Telegram." }]));
body.push(step("n-vercel2", [{ t: "Нажмите ", b: false }, { t: "Deploy", b: true }, { t: " и подождите 2–5 минут. Успех — экран «Congratulations!» и кнопка Continue to Dashboard." }]));
body.push(step("n-vercel2", "Адрес вида https://uplayer-….vercel.app показывается вверху дашборда — скопируйте его: он понадобится в шаге 3."));

body.push(h2("4.3. Проверка сайта"));
body.push(p("Откройте адрес в браузере: тёмная тема, в шапке — чёрный чип с жёлтой маркой U и заголовок UPlayer, поиск музыки отвечает. Если сборка упала (Build Failed): вкладка Deployments → клик на красный деплой → Runtime Logs покажет причину; чаще всего помогает кнопка Redeploy в том же меню."));

// 5
body.push(h1("5. Шаг 3. Подключаем бота @U_player_bot"));
body.push(p("Осталось сделать так, чтобы приложение открывалось прямо из Telegram. Адрес кнопки меняется через официального @BotFather — это займёт минуту."));

body.push(h2("5.1. Кнопка меню (Mini App)"));
body.push(step("n-bot", "Откройте t.me/BotFather → отправьте команду /mybots → выберите @U_player_bot."));
body.push(step("n-bot", [{ t: "Нажмите ", b: false }, { t: "Bot Settings", b: true }, { t: " → ", b: false }, { t: "Menu Button", b: true }, { t: " → ", b: false }, { t: "Configure menu button", b: true }, { t: "." }]));
body.push(step("n-bot", "Отправьте боту адрес приложения из шага 2: https://uplayer-….vercel.app"));
body.push(step("n-bot", "BotFather подтвердит сохранение — у бота появилась кнопка меню."));

body.push(h2("5.2. Проверка в Telegram"));
body.push(p("Откройте чат с @U_player_bot: слева в поле ввода появилась круглая кнопка меню — по ней UPlayer открывается прямо внутри Telegram, и на компьютере, и на телефоне. Ссылка https://uplayer-….vercel.app продолжает работать и как обычный сайт."));

body.push(h2("5.3. Имя, описание и превью (по желанию)"));
body.push(step("n-bot2", [{ t: "/setname", code: true }, { t: " → выбрать @U_player_bot → отправить UPlayer." }]));
body.push(step("n-bot2", [{ t: "/setdescription", code: true }, { t: " → отправить текст: «Бесплатная музыка в Telegram: поиск по всем источникам, чарты по странам, радио, релакс-мелодии и совместные плейлисты»." }]));
body.push(step("n-bot2", [{ t: "Полноценное превью: ", b: false }, { t: "/newapp", code: true }, { t: " → бот → адрес приложения → загрузите иконку icon-512.png из папки download/u-player → описание → фото и гифку можно пропустить." }]));
body.push(note("Если Bot API раньше отвечал ошибкой 429 (лимит запросов), имя и описание надёжнее задать именно через команды BotFather — это работает всегда."));

// 6
body.push(h1("6. Как обновлять приложение"));
body.push(step("n-upd", "Внесите правки в файлы проекта на своём компьютере (в папке репозитория)."));
body.push(step("n-upd", "GitHub Desktop: слева отметьте изменённые файлы, напишите короткое описание (summary) → Commit to main → кнопка Push origin."));
body.push(step("n-upd", "Через полминуты Vercel начнёт автоматическую пересборку — следите во вкладке Deployments. Адрес не меняется, BotFather трогать не нужно."));
body.push(p([
  { t: "Откат на прошлую версию: ", b: true },
  { t: "Deployments → найдите удачный деплой → меню ⋯ → Promote to Production. Прошлая сборка снова станет основной, ничего вручную перезаливать не надо." },
]));

// 7
body.push(h1("7. Ограничения бесплатного плана (Hobby)"));
body.push(p("Vercel запускает сайт на «бессерверных» функциях: контейнер живёт не дольше 60 секунд на один запрос, а файловая система между запросами не сохраняется. Проект под это адаптирован (кэш — во временной папке, лимиты времени заданы), но два сценария ведут себя иначе, чем на постоянном сервере."));
body.push(...tbl(
  "Таблица 1. Как работают функции на Vercel Hobby",
  ["Функция", "Статус", "Комментарий"],
  [30, 16, 54],
  [
    ["Поиск по всем источникам", "Полностью", "Jamendo, iTunes, Deezer, SoundCloud, Audius, Archive отвечают сразу"],
    ["Чарты по странам", "Полностью", "Apple-топы, 15 стран и «Мир»"],
    ["Радио", "Полностью", "Звук идёт напрямую от станции, сервер только подбирает станции"],
    ["Релакс-звуки", "Полностью", "Поток и кэш во временной папке"],
    ["Лайки, профиль, история", "Полностью", "Хранятся в браузере пользователя (localStorage)"],
    ["Тексты песен", "Полностью", "Серверные прокси-запросы"],
    ["Полные треки (yt-dlp)", "С оговорками", "Лимит 60 с на трек; кэш живёт до пересоздания инстанса; YouTube с датацентров иногда просит подтверждение — тогда срабатывает первый источник, SoundCloud"],
    ["Совместные комнаты и плейлисты", "Временно", "Состояние живёт в памяти инстанса и сбрасывается при холодном старте; для постоянной работы нужен внешний стор — отдельная задача"],
  ]
));
body.push(p("Квоты Hobby: примерно 100 ГБ трафика в месяц — этого хватает с запасом для компании друзей; при приближении к лимиту Vercel покажет предупреждение в дашборде. Переходить на платный план не требуется.", { before: 120 }));

// 8
body.push(h1("8. Частые проблемы и решения"));
body.push(...tbl(
  "Таблица 2. Что делать, если что-то пошло не так",
  ["Симптом", "Вероятная причина", "Решение"],
  [26, 26, 48],
  [
    ["Build Failed на шаге 2", "Сбой сети или установки зависимостей", "Deployments → Redeploy; если повторяется — откройте Runtime Logs и посмотрите последнюю строку ошибки"],
    ["Сайт открылся, поиск ничего не находит", "Внешний музыкальный API временно недоступен", "Подождите минуту и повторите; API-ключи не обязательны — встроенные фолбэки есть"],
    ["Полный трек не готовится", "Лимит 60 с или подтверждение YouTube", "Нажмите подготовку ещё раз — обычно срабатывает SoundCloud; на постоянном сервере ограничения нет"],
    ["Кнопка меню у бота не появилась", "BotFather не сохранил адрес", "Повторите раздел 5.1 целиком и проверьте адрес в ответе BotFather"],
    ["По адресу открывается страница Vercel, а не приложение", "Деплой ещё идёт или упал", "Deployments → дождитесь статуса Ready, затем обновите страницу"],
    ["Нужен свой домен вместо vercel.app", "Желание", "Settings → Domains → Add: домен покупается у любого регистратора и привязывается за пару минут"],
  ]
));
body.push(p([
  { t: "Итого: три шага — GitHub (код), Vercel (сборка и хостинг), BotFather (кнопка в Telegram) — и UPlayer доступен по постоянному адресу из любого чата. Если на промежуточном шаге что-то не сходится, сначала загляните в таблицу 2, затем — в раздел 7.", },
], { before: 160 }));

// ── footers/headers ──
function pageFooter() {
  return new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "888888", font: F })],
    })],
  });
}
function bodyHeader() {
  return new Header({
    children: [new Paragraph({
      alignment: AlignmentType.RIGHT,
      border: { bottom: { style: 1, size: 2, color: P.table.innerLine, space: 4 } },
      children: [new TextRun({ text: "UPlayer — деплой на Vercel", size: 16, color: "999999", font: F })],
    })],
  });
}

const pgSize = { width: 11906, height: 16838 };
const pgMargin = { top: 1440, bottom: 1440, left: 1701, right: 1417 };

const numberingConfig = ["n-need", "n-gd", "n-gd2", "n-gw", "n-vercel", "n-vercel2", "n-bot", "n-bot2", "n-upd"].map((ref) => ({
  reference: ref,
  levels: [{
    level: 0,
    format: LevelFormat.DECIMAL,
    text: "%1.",
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 640, hanging: 360 } } },
  }],
}));

const doc = new Document({
  styles: {
    default: {
      document: {
        run: { font: F, size: 24, color: P.body },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: F, size: 32, bold: true, color: P.primary },
        paragraph: { spacing: { before: 360, after: 160, line: 312 }, outlineLevel: 0 },
      },
      heading2: {
        run: { font: F, size: 27, bold: true, color: P.primary },
        paragraph: { spacing: { before: 240, after: 120, line: 312 }, outlineLevel: 1 },
      },
    },
  },
  numbering: { config: numberingConfig },
  sections: [
    { // Section 1: cover — margin 0, no footer, no pageNumbers
      properties: { page: { size: pgSize, margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: cover,
    },
    { // Section 2: front matter (TOC) — Roman
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: pgSize, margin: pgMargin, pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN } },
      },
      footers: { default: pageFooter() },
      children: tocChildren,
    },
    { // Section 3: body — Arabic, restart at 1
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: pgSize, margin: pgMargin, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } },
      },
      headers: { default: bodyHeader() },
      footers: { default: pageFooter() },
      children: body,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  console.log("written:", OUT, buf.length, "bytes");
});
