#!/usr/bin/env python3
"""Rename the donor-branded feature «Волна/Wave/Dalga/...» to a neutral
«stream» naming across all 19 locales + hardcoded component strings + SEO
metadata. Ordered exact-string replacements; specials (inflected forms,
"Моя волна"→"Мой поток", share_texts with the donor app name) go first.
"""
import pathlib

ROOT = pathlib.Path("/home/z/my-project")

I18N = [
    # ru
    ('"Моя волна"', '"Мой поток"'),
    ('"Волна · сейчас играет"', '"Поток · сейчас играет"'),
    ('"Волна · прямой эфир"', '"Поток · прямой эфир"'),
    ('"Волна · превью 30 с"', '"Поток · превью 30 с"'),
    ('"Волна по треку"', '"Поток по треку"'),
    ('"Далее в волне"', '"Далее в потоке"'),
    ("собрать волну", "собрать поток"),
    ('"Лайк — волна заучит ваш вкус"', '"Лайк — поток заучит ваш вкус"'),
    ('"Скип — волна учтёт, что не понравилось"', '"Скип — поток учтёт, что не понравилось"'),
    ('"Волна"', '"Поток"'),
    # en
    ('"My wave"', '"My stream"'),
    ('"Wave · now playing"', '"Stream · now playing"'),
    ('"Wave · live"', '"Stream · live"'),
    ('"Wave · 30 s preview"', '"Stream · 30 s preview"'),
    ('"Track wave"', '"Track stream"'),
    ('"Up next on the wave"', '"Up next on the stream"'),
    ("build the wave", "build the stream"),
    ('"Like — the wave learns your taste"', '"Like — the stream learns your taste"'),
    ('"Skip — the wave takes note"', '"Skip — the stream takes note"'),
    ('"Wave"', '"Stream"'),
    # az
    ('"Mənim dalğam"', '"Mənim axınım"'),
    ('"Dalğa · indi çalır"', '"Axın · indi çalır"'),
    ('"Dalğa · canlı"', '"Axın · canlı"'),
    ('"Dalğa · 30 san predprosımotr"', '"Axın · 30 san predprosımotr"'),
    ('"Trek üzrə dalğa"', '"Trek üzrə axın"'),
    ('"Dalğada növbədə"', '"Axında növbədə"'),
    ("Dalğa yığılmadı", "Axın yığılmadı"),
    ('"Bəyən — dalğa zövqünuzu öyrənəcək"', '"Bəyən — axın zövqünuzu öyrənəcək"'),
    ('"Keç — dalğa nəzərə alacaq"', '"Keç — axın nəzərə alacaq"'),
    ('"Dalğa"', '"Axın"'),
]

I18N_LANGS = [
    # uk (+ donor app name in share_text)
    ('"Моя хвиля"', '"Мій потік"'),
    ('"Хвиля · зараз грає"', '"Потік · зараз грає"'),
    ('"Хвиля · прямий ефір"', '"Потік · прямий ефір"'),
    ('"Хвиля · прев\'ю 30 с"', '"Потік · прев\'ю 30 с"'),
    ('"Хвиля за треком"', '"Потік за треком"'),
    ('"Далі у хвилі"', '"Далі у потоці"'),
    ("зібрати хвилю", "зібрати потік"),
    ('"Лайк — хвиля вивчить ваш смак"', '"Лайк — потік вивчить ваш смак"'),
    ('"Скіп — хвиля врахує, що не сподобалося"', '"Скіп — потік врахує, що не сподобалося"'),
    ("Слухай безкоштовно на ХВИЛІ", "Слухай безкоштовно на UPlayer"),
    ('"Хвиля"', '"Потік"'),
    # de
    ('"Meine Welle"', '"Mein Stream"'),
    ('"Track-Welle"', '"Track-Stream"'),
    ('"Als Nächstes in der Welle"', '"Als Nächstes im Stream"'),
    ('"Welle · läuft gerade"', '"Stream · läuft gerade"'),
    ('"Welle · live"', '"Stream · live"'),
    ('"Welle · 30-s-Vorschau"', '"Stream · 30-s-Vorschau"'),
    ("Welle konnte nicht erstellt", "Stream konnte nicht erstellt"),
    ('"Like — die Welle lernt deinen Geschmack"', '"Like — der Stream lernt deinen Geschmack"'),
    ('"Skip — die Welle merkt sich das"', '"Skip — der Stream merkt sich das"'),
    ('"Welle"', '"Stream"'),
    # fr
    ('"Mon onde"', '"Mon flux"'),
    ('"Onde du titre"', '"Flux du titre"'),
    ("sur l'onde", "sur le flux"),
    ('"Onde · en cours"', '"Flux · en cours"'),
    ('"Onde · direct"', '"Flux · direct"'),
    ('"Onde · extrait 30 s"', '"Flux · extrait 30 s"'),
    ("Onde impossible", "Flux impossible"),
    ("l'onde apprend votre goût", "le flux apprend votre goût"),
    ("l'onde le prend en note", "le flux le prend en note"),
    ('"Onde"', '"Flux"'),
    # es
    ('"Mi ola"', '"Mi flujo"'),
    ('"Ola de la canción"', '"Flujo de la canción"'),
    ("Después en la ola", "Después en el flujo"),
    ('"Ola · sonando"', '"Flujo · sonando"'),
    ('"Ola · directo"', '"Flujo · directo"'),
    ('"Ola · vista previa 30 s"', '"Flujo · vista previa 30 s"'),
    ("crear la ola", "crear el flujo"),
    ('"Me gusta — la ola aprende tu gusto"', '"Me gusta — el flujo aprende tu gusto"'),
    ('"Saltar — la ola lo toma nota"', '"Saltar — el flujo lo toma nota"'),
    ('"Ola"', '"Flujo"'),
    # it
    ('"La mia onda"', '"Il mio flusso"'),
    ('"Onda dal brano"', '"Flusso dal brano"'),
    ("Poi sull'onda", "Poi sul flusso"),
    ('"Onda · in riproduzione"', '"Flusso · in riproduzione"'),
    ('"Onda · diretta"', '"Flusso · diretta"'),
    ('"Onda · anteprima 30 s"', '"Flusso · anteprima 30 s"'),
    ("Onda non riuscita", "Flusso non riuscito"),
    ("l'onda impara il tuo gusto", "il flusso impara il tuo gusto"),
    ("l'onda se lo segna", "il flusso se lo segna"),
    ('"Onda"', '"Flusso"'),
    # tr (+ donor app name in share_text)
    ('"Benim dalgam"', '"Benim akışım"'),
    ('"Dalga · şimdi çalıyor"', '"Akış · şimdi çalıyor"'),
    ('"Dalga · canlı"', '"Akış · canlı"'),
    ('"Dalga · 30 sn önizleme"', '"Akış · 30 sn önizleme"'),
    ('"Parçadan dalga"', '"Parçadan akış"'),
    ('"Dalgada sırada"', '"Akışta sırada"'),
    ("Dalga kurulamadı", "Akış kurulamadı"),
    ('"Beğen — dalga zevkinizi öğrenir"', '"Beğen — akış zevkinizi öğrenir"'),
    ('"Atla — dalga bunu not alır"', '"Atla — akış bunu not alır"'),
    ("DALGA'da ücretsiz dinle", "UPlayer'da ücretsiz dinle"),
    ('"Dalga"', '"Akış"'),
]

I18N_MORE = [
    # pt
    ('"A minha onda"', '"O meu fluxo"'),
    ('"Onda da faixa"', '"Fluxo da faixa"'),
    ('"Onda · a tocar"', '"Fluxo · a tocar"'),
    ('"Onda · direto"', '"Fluxo · direto"'),
    ('"Onda · pré-escuta 30 s"', '"Fluxo · pré-escuta 30 s"'),
    ("A seguir na onda", "A seguir no fluxo"),
    ("criar a onda", "criar o fluxo"),
    ('"Gosto — a onda aprende o seu gosto"', '"Gosto — o fluxo aprende o seu gosto"'),
    ('"Saltar — a onda toma nota"', '"Saltar — o fluxo toma nota"'),
    ('"Onda"', '"Fluxo"'),
    # id
    ('"Gelombangku"', '"Aliranku"'),
    ('"Gelombang · sedang putar"', '"Aliran · sedang putar"'),
    ('"Gelombang · langsung"', '"Aliran · langsung"'),
    ('"Gelombang · pratinjau 30 dtk"', '"Aliran · pratinjau 30 dtk"'),
    ('"Gelombang lagu"', '"Aliran lagu"'),
    ("Berikutnya di gelombang", "Berikutnya di aliran"),
    ("menyusun gelombang", "menyusun aliran"),
    ('"Suka — gelombang mempelajari seleramu"', '"Suka — aliran mempelajari seleramu"'),
    ('"Lewati — gelombang mencatatnya"', '"Lewati — aliran mencatatnya"'),
    ('"Gelombang"', '"Aliran"'),
    # nl
    ('"Mijn golf"', '"Mijn stream"'),
    ('"Nummergolf"', '"Nummerstream"'),
    ('"Golf · nu aan het afspelen"', '"Stream · nu aan het afspelen"'),
    ('"Golf · live"', '"Stream · live"'),
    ('"Golf · 30 s voorbeeld"', '"Stream · 30 s voorbeeld"'),
    ("Hierna op de golf", "Hierna op de stream"),
    ("Kon de golf niet samenstellen", "Kon de stream niet samenstellen"),
    ('"Leuk — de golf leert je smaak"', '"Leuk — de stream leert je smaak"'),
    ('"Overslaan — de golf noteert het"', '"Overslaan — de stream noteert het"'),
    ('"Golf"', '"Stream"'),
    # pl
    ('"Moja fala"', '"Mój strumień"'),
    ('"Fala utworu"', '"Strumień utworu"'),
    ('"Fala · teraz gra"', '"Strumień · teraz gra"'),
    ('"Fala · na żywo"', '"Strumień · na żywo"'),
    ('"Fala · podgląd 30 s"', '"Strumień · podgląd 30 s"'),
    ('"Następne na fali"', '"Następne w strumieniu"'),
    ("ułożyć fali", "ułożyć strumienia"),
    ('"Lubię — fala uczy się Twoich gustów"', '"Lubię — strumień uczy się Twoich gustów"'),
    ('"Pomiń — fala to zanotuje"', '"Pomiń — strumień to zanotuje"'),
    ('"Fala"', '"Strumień"'),
    # ar
    ('"موجتي"', '"تدفقي"'),
    ('"موجة المقطوعة"', '"تدفق المقطوعة"'),
    ('"الموجة · قيد التشغيل"', '"التدفق · قيد التشغيل"'),
    ('"الموجة · مباشر"', '"التدفق · مباشر"'),
    ('"الموجة · معاينة 30 ث"', '"التدفق · معاينة 30 ث"'),
    ('"التالية في الموجة"', '"التالية في التدفق"'),
    ("إنشاء الموجة", "إنشاء التدفق"),
    ('"أعجبني — الموجة تتعلم ذوقك"', '"أعجبني — التدفق يتعلم ذوقك"'),
    ('"تخطَّ — الموجة تلاحظ"', '"تخطَّ — التدفق يلاحظ"'),
    ('"الموجة"', '"التدفق"'),
    # fa
    ('"موج من"', '"جریان من"'),
    ('"موج · در حال پخش"', '"جریان · در حال پخش"'),
    ('"موج · زنده"', '"جریان · زنده"'),
    ('"موج · پیش‌نمایش ۳۰ ثانیه"', '"جریان · پیش‌نمایش ۳۰ ثانیه"'),
    ('"موج آهنگ"', '"جریان آهنگ"'),
    ("بعدی در موج", "بعدی در جریان"),
    ("ساخت موج ناموفق", "ساخت جریان ناموفق"),
    ('"پسندیدم — موج سلیقه شما را می‌آموزد"', '"پسندیدم — جریان سلیقه شما را می‌آموزد"'),
    ('"رد — موج یادداشت می‌کند"', '"رد — جریان یادداشت می‌کند"'),
    ('"موج"', '"جریان"'),
    # ja
    ('"マイウェーブ"', '"マイストリーム"'),
    ('"曲のウェーブ"', '"曲のストリーム"'),
    ('"ウェーブ · 再生中"', '"ストリーム · 再生中"'),
    ('"ウェーブ · ライブ"', '"ストリーム · ライブ"'),
    ('"ウェーブ · 30秒プレビュー"', '"ストリーム · 30秒プレビュー"'),
    ("ウェーブの次の曲", "ストリームの次の曲"),
    ("ウェーブを作成できません", "ストリームを作成できません"),
    ('"いいね — ウェーブが好みを学習します"', '"いいね — ストリームが好みを学習します"'),
    ('"スキップ — ウェーブが記録します"', '"スキップ — ストリームが記録します"'),
    ('"ウェーブ"', '"ストリーム"'),
    # ko
    ('"나의 웨이브"', '"나의 스트림"'),
    ('"곡 웨이브"', '"곡 스트림"'),
    ('"웨이브 · 재생 중"', '"스트림 · 재생 중"'),
    ('"웨이브 · 라이브"', '"스트림 · 라이브"'),
    ('"웨이브 · 30초 미리듣기"', '"스트림 · 30초 미리듣기"'),
    ("웨이브의 다음 곡", "스트림의 다음 곡"),
    ("웨이브를 만들지 못했습니다", "스트림을 만들지 못했습니다"),
    ('"좋아요 — 웨이브가 취향을 학습합니다"', '"좋아요 — 스트림이 취향을 학습합니다"'),
    ('"건너뛰기 — 웨이브가 기록합니다"', '"건너뛰기 — 스트림이 기록합니다"'),
    ('"웨이브"', '"스트림"'),
    # hi
    ('"मेरी वेव"', '"मेरी स्ट्रीम"'),
    ('"ट्रैक वेव"', '"ट्रैक स्ट्रीम"'),
    ('"वेव · चल रहा है"', '"स्ट्रीम · चल रहा है"'),
    ('"वेव · लाइव"', '"स्ट्रीम · लाइव"'),
    ('"वेव · 30 से प्रीव्यू"', '"स्ट्रीम · 30 से प्रीव्यू"'),
    ("वेव में आगे", "स्ट्रीम में आगे"),
    ("वेव नहीं बना", "स्ट्रीम नहीं बना"),
    ('"पसंद — वेव आपकी पसंद सीखता है"', '"पसंद — स्ट्रीम आपकी पसंद सीखता है"'),
    ('"छोड़ें — वेव नोट करेगा"', '"छोड़ें — स्ट्रीम नोट करेगा"'),
    ('"वेव"', '"स्ट्रीम"'),
    # zh
    ('"我的电波"', '"我的电台"'),
    ('"歌曲电波"', '"歌曲电台"'),
    ('"电波 · 正在播放"', '"电台 · 正在播放"'),
    ('"电波 · 直播"', '"电台 · 直播"'),
    ('"电波 · 30秒试听"', '"电台 · 30秒试听"'),
    ("电波接下来", "电台接下来"),
    ("无法生成电波", "无法生成电台"),
    ('"喜欢 — 电波会学习你的口味"', '"喜欢 — 电台会学习你的口味"'),
    ('"跳过 — 电波会记住"', '"跳过 — 电台会记住"'),
    ('"电波"', '"电台"'),
]

COMPONENTS = [
    # hardcoded RU strings in wave-tab / full-player
    ('"Волна · эфир"', '"Поток · эфир"'),
    ('aria-label="Режим волны"', 'aria-label="Режим потока"'),
    ('aria-label="Текущий трек волны"', 'aria-label="Текущий трек потока"'),
    ('aria-label={liked ? "Убрать лайк" : "Лайк — волна заучит ваш вкус"}',
     'aria-label={liked ? "Убрать лайк" : "Лайк — поток заучит ваш вкус"}'),
    ('aria-label="Скип — волна учтёт, что не понравилось"',
     'aria-label="Скип — поток учтёт, что не понравилось"'),
    ('aria-label="Далее в волне"', 'aria-label="Далее в потоке"'),
    # hardcoded visible text under the up-next section
    ("Далее в волне", "Далее в потоке"),
    # comments mentioning the donor feature name
    ('the heart of "Моя волна"', 'the heart of "Мой поток"'),
    ('when "Моя волна" is launched', 'when "Мой поток" is launched'),
    ("Hero: Моя волна", "Hero: Мой поток"),
]

LAYOUT = [
    ("плеер, «Моя волна», чарты", "плеер, «Мой поток», чарты"),
    ('"волна", "плеер"', '"мой поток", "плеер"'),
    ("адаптивная «Моя волна»", "адаптивный «Мой поток»"),
]

FILES: list[tuple[pathlib.Path, list[tuple[str, str]]]] = [
    (ROOT / "src/lib/i18n.ts", I18N),
    (ROOT / "src/lib/i18n-langs.ts", I18N_LANGS),
    (ROOT / "src/lib/i18n-langs-more.ts", I18N_MORE),
    (ROOT / "src/components/volna/wave-tab.tsx", COMPONENTS),
    (ROOT / "src/components/volna/full-player.tsx", [('"Волна · эфир"', '"Поток · эфир"')]),
    (ROOT / "src/components/volna/home-tab.tsx", [("Hero: Моя волна", "Hero: Мой поток")]),
    (ROOT / "src/app/layout.tsx", LAYOUT),
]

failed = []
for path, pairs in FILES:
    text = path.read_text(encoding="utf-8")
    for old, new in pairs:
        n = text.count(old)
        if n == 0:
            if text.count(new) > 0:
                print(f"{path.name}: skip (already applied)  {old[:44]}")
                continue
            failed.append(f"{path.name}: NOT FOUND: {old[:60]}")
            continue
        text = text.replace(old, new)
        print(f"{path.name}: {n}x  {old[:52]} -> {new[:52]}")
    path.write_text(text, encoding="utf-8")

if failed:
    print("\nFAILURES:")
    for f in failed:
        print(" ", f)
    raise SystemExit(1)
print("\nOK — all replacements applied")
