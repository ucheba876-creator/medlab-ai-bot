import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export const DEFAULT_LANG = "kk";
export const LANG_STORAGE_KEY = "medlab_lang";

// Строгий порядок языков во всех переключателях: ҚАЗ → РУС → ENG
export const LANG_OPTIONS = [
  { code: "kk", short: "ҚАЗ", native: "Қазақша" },
  { code: "ru", short: "РУС", native: "Русский" },
  { code: "en", short: "ENG", native: "English" },
];

export function normalizeLang(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "ru" || s.startsWith("ru-")) return "ru";
  if (s === "en" || s.startsWith("en-")) return "en";
  return "kk";
}

export function getInitialLang() {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "kk" || saved === "ru" || saved === "en") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_LANG;
}

export const TRANSLATIONS = {
  kk: {
    // Навигация и общие
    "nav.home": "Басты бет",
    "nav.labs": "Талдаулар",
    "nav.summary": "Қорытындылар",
    "nav.coach": "ЖИ-Ассистент",
    "nav.profile": "Профиль",

    "common.loading": "MedLab жүктелуде…",
    "common.save": "Сақтау",
    "common.saving": "Сақталуда…",
    "common.close": "Жабу",
    "common.cancel": "Болдырмау",
    "common.add": "Қосу",
    "common.delete": "Жою",
    "common.edit": "Өзгерту",
    "common.record": "Жазу",
    "common.hide": "Жасыру",
    "common.show": "Ашу",
    "common.copy": "Көшіру",
    "common.copied": "Көшірілді",
    "common.refresh": "Жаңарту",
    "common.reset": "Қалпына келтіру",
    "common.language": "Тіл",
    "common.theme": "Тақырып",
    "common.themeLight": "Жарық",
    "common.themeDark": "Қараңғы",
    "common.themeLightFull": "Жарық тақырып",
    "common.themeDarkFull": "Қараңғы тақырып",
    "common.toggleTheme": "Тақырыпты ауыстыру",
    "common.genderF": "Әйел",
    "common.genderM": "Ер",
    "common.genderFShort": "Әйел",
    "common.genderMShort": "Ер",
    "common.ageUnit": "жас",
    "common.yearsOld": "{age} жас",
    "common.bmiShort": "ДСИ",
    "common.bmiUnit": "кг/м²",
    "common.hoursShort": "сағ",
    "common.daysShort": "күн",
    "common.weeksShort": "апта",
    "common.minShort": "мин",
    "common.stepsShort": "қадам",
    "common.demo": "Демо",
    "common.demoData": "Демо-деректер",
    "common.demoProfile": "Демо-профиль",
    "common.personalProfile": "Жеке профиль",
    "common.footerDisclaimer":
      "Ақпараттық-білім беру мақсатында берілген, медициналық диагноз емес. Нәтижелерді дәрігермен талқылаңыз",
    "common.requestError": "Сұрау қатесі ({status})",
    "common.langSwitched": "Тіл ауыстырылды: {lang}",

    // ДСИ (ИМТ)
    "bmi.below": "Стандартты анықтамалық диапазоннан төмен (18,5–24,9 кг/м²)",
    "bmi.normal": "Стандартты анықтамалық диапазонда (18,5–24,9 кг/м²)",
    "bmi.above": "Стандартты анықтамалық диапазоннан жоғары (18,5–24,9 кг/м²)",

    // Ритм дня (fallback)
    "rhythm.gentle.title": "Жеңіл",
    "rhythm.gentle.subtitle": "Жұмсақ қалпына келу және баяу қарқын",
    "rhythm.standard.title": "Стандартты",
    "rhythm.standard.subtitle": "Күнделікті теңгерімді ырғақ",
    "rhythm.intensive.title": "Қарқынды",
    "rhythm.intensive.subtitle": "Тұрақты жаттығулар және жоғары сергектік",

    // Вход / регистрация (App.jsx)
    "auth.badge": "Ересектер нормасы 18–50 жас",
    "auth.heroTitle": "Күн сайынғы денсаулықтың байыпты бақылауы",
    "auth.heroSubtitle":
      "«Күн контексті» күнделігі, 37 зертханалық көрсеткішті талдау, кезең қорытындылары, NHANES бағалауы және ЖИ-Ассистент.",
    "auth.savedProfiles": "Құрылғыда сақталған профильдер",
    "auth.signIn": "Кіру",
    "auth.removeFromList": "Тізімнен алып тастау",
    "auth.demoHint":
      "Талдаулары мен бақылау тарихы толтырылған дайын мысал",
    "auth.demoMode": "Демо-режим",
    "auth.newProfile": "Жаңа жеке профиль",
    "auth.ageRangePill": "Жасы: {min}–{max} жас",
    "auth.nameLabel": "Аты-жөні",
    "auth.namePlaceholder": "Сіздің атыңыз",
    "auth.genderLabel": "Жынысы (нормалар)",
    "auth.ageLabel": "Жасы (18–50)",
    "auth.ageAria": "Жасы",
    "auth.heightLabel": "Бойы, см (міндетті емес)",
    "auth.heightPlaceholder": "Мыс., 168",
    "auth.weightLabel": "Салмағы, кг (міндетті емес)",
    "auth.weightPlaceholder": "Мыс., 60",
    "auth.showRhythm":
      "Күн ырғағын баптау (міндетті емес · әдепкі Стандартты)",
    "auth.hideRhythm": "Күн ырғағы баптауын жасыру",
    "auth.createBtn": "Жеке профиль ашу",
    "auth.creatingBtn": "Ашылуда…",
    "auth.dbLabel": "Дерекқор:",
    "auth.webPwa": "Веб / PWA",
    "auth.errEmptyName": "Профиль ашу үшін атыңызды енгізіңіз.",
    "auth.errAgeRange":
      "Қазір MedLab 18–50 жас аралығындағы ересектердің нормаларымен жұмыс істейді. Басқа жас топтары үшін бөлек медициналық референстер қажет — 50+ қолдауы алдағы жаңартуларда жоспарланған.",
    "auth.errMetrics":
      "Бойыңызды ({hMin}–{hMax} см) және салмағыңызды ({wMin}–{wMax} кг) дұрыс көрсетіңіз немесе бос қалдырыңыз.",
    "auth.toastCreated": "«{name}» профилі ашылды",
    "auth.toastSwitched": "Белсенді профиль: {name}",
    "auth.errSessionExpired": "Таңдалған профиль сессиясы аяқталды.",
    "auth.toastTgLogin": "Telegram арқылы кіру: {name}",
    "auth.toastDemoReset": "Демо-деректер қалпына келтірілді.",
    "auth.toastTzUpdated": "Уақыт белдеуі жаңартылды: {tz}",
    "auth.toastProfileSaved": "Профиль сақталды",
    "auth.toastRhythmUpdated": "Күн ырғағы жаңартылды",
    "auth.errProfileEmptyName": "Профиль аты бос болмауы тиіс.",
    "auth.toastSavedSphere": "{sphere}: сақталды",
    "auth.toastNutritionUnrec":
      "Тамақтану сақталды · танылмаған атаулар бар",

    // Боковая панель
    "sidebar.profile": "Профиль",
    "sidebar.rhythm": "Күн ырғағы",
    "sidebar.observationDays": "Бақылау күндері",

    // Главное: DisciplineBanner & HealthRings
    "home.rhythmPrefix": "Ырғақ:",
    "home.obsDaysOne": "{n} күн бақылау",
    "home.obsDaysMany": "{n} күн бақылау",
    "home.dailyFocusTitle": "Күн қорытындысы / бағдары",
    "home.dailyFocusFallback":
      "Төмендегі «Күн контексті» карточкаларының бірін толтырыңыз — бағдар бірден жаңарады.",
    "home.todayFactsPrefix": "Бүгін ескерілді:",
    "home.askCoachBtn": "ЖИ-Ассистентпен талқылау",
    "home.askCoachFallback":
      "Бүгінгі белгілерім мен талдауларымды ескере отырып, күннің қалған бөлігіне байыпты жоспар ұсын.",
    "home.panelBtn": "«{title}» панелі",

    "rings.title": "Күн контексті",
    "rings.allFilled": "Барлық 4 карточка толтырылды",
    "rings.filledCount": "Толтырылды: {count} / 4",
    "rings.sleep": "Ұйқы",
    "rings.nutrition": "Тамақтану",
    "rings.activity": "Қозғалыс",
    "rings.stress": "Стресс",
    "rings.sleepEmpty": "Ұзақтығын белгілеу үшін басыңыз",
    "rings.sleepNormal": "Бәрі қалыпты болды",
    "rings.recorded": "Жазылды",
    "rings.nutritionFluidOnly": "Сұйықтық белгіленді · ас мәзірі жазылмаған",
    "rings.nutritionEmpty": "Тамақ пен суды жазу үшін басыңыз",
    "rings.activityRecorded": "Бүгін белгіленді",
    "rings.activityEmpty": "Жүктеме деңгейін таңдау үшін басыңыз",
    "rings.stressRecorded": "Бүгін белгіленді",
    "rings.stressEmpty": "Күйіңізді белгілеу үшін басыңыз",
    "rings.unrecognizedPrefix": "Танылмады:",

    // CheckinModals
    "modal.sleepTitle": "Қалай ұйықтадыңыз?",
    "modal.nutritionTitle": "Тамақтану және сұйықтық",
    "modal.activityTitle": "Қозғалыс",
    "modal.stressTitle": "Стресс",
    "modal.sleepDuration": "Ұйқы ұзақтығы",
    "modal.sleepDurationAria": "Ұйқы ұзақтығы сағатпен",
    "modal.sleepZoneCritical": "Ауыр ұйқы жетіспеушілігі (< 5 сағ)",
    "modal.sleepZoneDeficit": "Ұйқы жетіспеушілігі (5–6,5 сағ)",
    "modal.sleepZoneNormal": "Қалыпты (7+ сағ)",
    "modal.sleepFeatures": "Ұйқы ерекшеліктері (бірнешеуін таңдауға болады)",
    "modal.sleepChip.ok": "Бәрі қалыпты болды",
    "modal.sleepChip.hard_to_fall_asleep": "Ұзақ ұйықтай алмадым",
    "modal.sleepChip.night_waking": "Түнде ояндым",
    "modal.sleepChip.late_bedtime": "Кеш жаттым",
    "modal.sleepChip.noise_environment": "Орта / шу кедергі болды",

    "modal.mealsLoggedToday": "Бүгін жазылды ({count}):",
    "modal.removeEntryAria": "Жазбаны жою",
    "modal.addMealLabel": "Тамақтану жазбасын қосу",
    "modal.addMealPlaceholder":
      "Мысалы: бананмен сұлы ботқасы немесе жасымық сорпасы",
    "modal.unrecognizedAlert":
      "Тану мүмкін болмады: «{items}» — атауын нақтылаңыз, әйтпесе статистикада ескерілмейді.",
    "modal.recentMeals": "Соңғы жазбалар (1 басумен қосу):",
    "modal.fluidTitle": "Бір күндік сұйықтық көлемі",
    "modal.fluidSubtitle": "су, шай, сорпалар — газдалған сусынсыз",
    "modal.hyd.under_1l": "1 л дейін",
    "modal.hyd.1_2l": "1–2 л",
    "modal.hyd.2_3l": "2–3 л",
    "modal.hyd.3l_plus": "3+ л",

    "modal.actLevelTitle": "Бүгінгі қозғалыс деңгейі",
    "modal.act.minimal.label": "Қозғалыс өте аз",
    "modal.act.minimal.guide": "негізінен отырып",
    "modal.act.short_walk.label": "Қысқа серуен",
    "modal.act.short_walk.guide": "15–25 мин жаяу",
    "modal.act.active_day.label": "Белсенді күн",
    "modal.act.active_day.guide": "көп жүру, 7 000+",
    "modal.act.workout.label": "Жаттығу",
    "modal.act.workout.guide": "спорт, зал, жүгіру",
    "modal.workoutQuestion": "Жаттығуда не істедіңіз?",
    "modal.workoutPlaceholder":
      "Мысалы: футбол, залдағы күштік жаттығу, жүгіру, бассейн",
    "modal.intensityTitle": "Жүктеме қарқындылығы",
    "modal.int.light": "Жеңіл",
    "modal.int.moderate": "Орташа",
    "modal.int.high": "Жоғары",
    "modal.noteOptional": "Ескертпе (міндетті емес)",
    "modal.actNotePlaceholder":
      "Мысалы: саябақта серуен, арқаға жаттығу",
    "modal.stepsLabel": "Бір күнгі қадамдар (міндетті емес):",
    "modal.stepsPlaceholder": "Мыс., 8500",

    "modal.stressStateTitle": "Бүгінгі күй",
    "modal.stress.calm": "Тыныш",
    "modal.stress.tension": "Орташа кернеу",
    "modal.stress.high_stress": "Жоғары стресс",
    "modal.stress.exhaustion": "Сарқылу",
    "modal.stressReasonLabel": "Неліктен? (міндетті емес)",
    "modal.stressReasonPlaceholder":
      "Мысалы: оқу, жұмыс, дедлайн, келіспеушілік, ұйқы жетіспеушілігі",

    // DoctorOrdersCard
    "orders.title": "Дәрігер тағайындаулары",
    "orders.subtitle": "Шектеулер және кесте бойынша жеке еске салғыштар",
    "orders.kindRegular": "Еске салғыш",
    "orders.kindRestriction": "Шектеу",
    "orders.placeholderRegular": "Мысалы: Арқаға 10 мин жаттығу",
    "orders.placeholderRestriction":
      "Мысалы: Кешке қант қосылған сусындарды шектеу",
    "orders.frequency": "Жиілігі:",
    "orders.everyDay": "Күн сайын",
    "orders.everyOtherDay": "Күнара",
    "orders.onceWeek": "Аптасына 1 рет",
    "orders.everyNDays": "Әр {n} күн сайын",
    "orders.customDays": "Басқа күн саны:",
    "orders.localTime": "Уақыты (жергілікті):",
    "orders.remindTelegram": "Telegram-да еске салу",
    "orders.privateNote":
      "Тек жеке еске салғыш ретінде жұмыс істейді және ЖИ-Ассистентке жіберілмейді.",
    "orders.restrictionNote":
      "Тамақтану мен күн тәртібі бойынша ЖИ-Ассистент ұсыныстарында ескеріледі.",
    "orders.restrictionsTitle": "Шектеулер жадынамасы",
    "orders.restrictionsSubtitle":
      "Тамақтану мен күн тәртібі бойынша ЖИ-Ассистент ұсыныстарында ескеріледі",
    "orders.removeRestrictionAria": "Шектеуді жою",
    "orders.noRestrictions": "Әзірге шектеулер қосылмаған.",
    "orders.regularListTitle": "Тағайындаулар мен еске салғыштар тізімі",
    "orders.privateBadge": "Жеке",
    "orders.regularListSubtitle":
      "Жеке еске салғыш (соның ішінде Telegram-да) · ЖИ-Ассистент промптына жіберілмейді",
    "orders.dueNow": "Орындау уақыты келді",
    "orders.done": "Орындалды",
    "orders.removeOrderAria": "Еске салғышты жою",
    "orders.reminderOn": "Еске салғыш қосулы",
    "orders.reminderOff": "Еске салғыш өшірулі",
    "orders.markDone": "Белгілеу",
    "orders.noRegular":
      "Әзірге еске салғыштар жоқ. Кесте қосу үшін «Қосу» батырмасын басыңыз.",
    "orders.fallbackDisclaimer":
      "Қосымша ем тағайындамайды және дәрігер кеңесін алмастырмайды.",

    // MlRisksCard
    "ml.loadingTitle": "Тапшылықтарды статистикалық бағалау (NHANES)",
    "ml.loadingText": "Профиль деректері бойынша есептелуде…",
    "ml.title": "Тапшылық ықтималдығын бағалау",
    "ml.tooltipAria": "NHANES статистикалық ықтималдығы туралы түсіндірме",
    "ml.tooltipFallback":
      "Пайыз — CDC NHANES популяциялық базасы бойынша статистикалық ықтималдық (зертханада нені тексеруге болатыны туралы бағдар), медициналық диагноз емес.",
    "ml.cohortSubtitle": "CDC NHANES 2017–2018 популяциялық іріктемесі",
    "ml.level.elevated": "Жоғары ықтималдық",
    "ml.level.moderate": "Орташа ықтималдық",
    "ml.level.low": "Төмен ықтималдық",
    "ml.thresholdLine":
      "Модельдегі зертханалық шек: {threshold} · іріктемедегі базалық жиілік: {baseline}",
    "ml.shapHeader": "Модель факторларының үлесі (Linear SHAP · ROC-AUC {auc}):",
    "ml.aboveBaseline": "Фоннан жоғары",
    "ml.belowBaseline": "Фоннан төмен",
    "ml.showFactors": "Факторлар үлесі",
    "ml.hideFactors": "Факторлар үлесін жасыру",
    "ml.toPanel": "«{title}» панеліне",
    "ml.panel.energy_iron": "Энергия және темір",
    "ml.panel.sleep_stress_thyroid": "Ұйқы, стресс және қалқанша без",
    "ml.ferritinMalePrefix": "Ферритин: ",
    "ml.ferritinMaleFallback":
      "NHANES 2017–2018 моделі тек әйелдер іріктемесінде (12–49 жас) тексерілген; ерлерде темір қоры тікелей қан талдауы арқылы бағаланады.",
    "ml.lifestyleTitle": "Өмір салты контексті",
    "ml.lifestyleSubtitle": "Күнделік пен профиль деректері (ML-ден бөлек)",
    "ml.methodNoteTitle": "Диагноз емес · NHANES әдістемесі",

    // LabsTab
    "labs.title": "Зертханалық талдаулар",
    "labs.normsBadge": "Нормалар: 18–50 жас",
    "labs.ethicalTitle": "Арнайы талдау тапсыру міндетті емес",
    "labs.ethicalText":
      "Қосымша 0 талдаумен де жұмыс істейді, ал кез келген 1 дайын бланк бағдарды нақтылайды. MedLab дәрігердің орнына талдау тағайындамайды.",
    "labs.uploadBtn": "Фото немесе PDF жүктеу",
    "labs.parsingBtn": "Өңделуде…",
    "labs.textBtn": "Мәтінмен",
    "labs.demo1": "Демо 1",
    "labs.demo2": "Демо 2",
    "labs.parsingNotice": "Бланк жедел жадта талдануда…",
    "labs.textPlaceholder":
      "Мысалы: ферритин 14, магний 0,62, ТТГ 4,8, D дәрумені 18",
    "labs.checkTextBtn": "Мәтінді тексеру",
    "labs.catalogBtn": "Анықтамалық ({count}) және дереккөздер",
    "labs.privacyNote":
      "Фото мен PDF дискіге жазылмай, жедел жадта өңделеді (Tietz, Henry's, NIH MedlinePlus, WHO, ҚР ДСМ).",
    "labs.fileTooLarge":
      "Файл тым үлкен (сурет — 10 МБ дейін, PDF — 15 МБ дейін).",
    "labs.fileReadError": "Таңдалған файлды оқу мүмкін болмады.",
    "labs.errInvalidNumber":
      "Көрсеткіштің сандық мәнін дұрыс енгізіңіз (мысалы: 24.5).",
    "labs.errNoMarkers": "Сақтау үшін кемінде бір сандық көрсеткіш енгізіңіз.",
    "labs.toastSaved": "Талдаулар сақталды ({count} көрсеткіш)",
    "labs.toastCopied": "Талдаулар түйіні көшірілді",
    "labs.toastRuleAdded": "Шектеу тағайындауларға қосылды",
    "labs.toastRetestSaved": "Бақылау қайта тапсыру күні жаңартылды",
    "labs.toastRetestReset": "Анықтамалық бақылау мерзімі қайтарылды",
    "labs.draftBadge": "Қолмен тексеру",
    "labs.draftTitle": "Сақтау алдында сандарды тексеріңіз",
    "labs.draftDateLabel": "Бланк тапсырылған күн:",
    "labs.draftEmpty": "Төмендегі тізімнен қажетті көрсеткіштерді қосыңыз.",
    "labs.normPrefix": "Норма:",
    "labs.removeMarkerAria": "Алып тастау",
    "labs.addManualLabel": "Анықтамалықтан көрсеткіш қосу:",
    "labs.loading": "Сақталған нәтижелер жүктелуде…",
    "labs.noLabsTitle": "Сақталған талдаулар әзірге жоқ",
    "labs.noLabsText":
      "Қолыңызда дайын бланк болғанда жүктеңіз немесе мысал үшін сол жақтан «Демо 1 / Демо 2» таңдаңыз.",
    "labs.panelsTitle": "4 өмірлік панель",
    "labs.panelsSubtitle": "Көрсеткіштер мен мағынасын ашу үшін панельді басыңыз",
    "labs.submittedTotal": "Тапсырылды: {count}",
    "labs.statusEmpty": "Тапсырылмаған",
    "labs.statusDeviations": "Ауытқулар: {count}",
    "labs.statusNormal": "Барлығы қалыпты",
    "labs.openMarkers": "Көрсеткіштер",
    "labs.collapse": "Жасыру",
    "labs.panelEmptyText":
      "Бұл панельден көрсеткіштер әзірге жүктелмеген. Арнайы тапсырудың қажеті жоқ — дайын бланкіңізде кездессе, жүйе автоматты түрде таниды.",
    "labs.roleLifestyle": "ЖИ-Ассистент",
    "labs.roleClinical": "Дәрігерге",
    "labs.scaleLow": "Төмен",
    "labs.scaleHigh": "Жоғары",
    "labs.retestShort": "қайта тексеру ~{weeks} апта",
    "labs.prevPrefix": "бұрын",
    "labs.src.pdf_text": "PDF",
    "labs.src.pdf_vision": "PDF скан",
    "labs.src.image": "Фото",
    "labs.src.text": "Мәтін",
    "labs.src.demo": "Демо",
    "labs.src.draft": "Жоба",
    "labs.drawerDoctorTitle": "Базалық чекап (дәрігер үшін)",
    "labs.drawerDoctorCount": "Тапсырылды: {submitted} / {total}",
    "labs.drawerDoctorSub": "Бауыр, бүйрек, ақуыз",
    "labs.drawerDoctorExplain":
      "Бауыр мен бүйрек сынамаларын, ақуыз алмасуын және тромбоциттерді дәрігер бетпе-бет бағалайды. ЖИ-Ассистент оларды тамақтанумен түзетпейді, ал ауытқу болса түйінге шығарады.",
    "labs.drawerDoctorEmpty": "Бұл блоктан көрсеткіштер әзірге жүктелмеген:",
    "labs.drawerCoachTitle": "Режим мен Ассистентте ескерілді",
    "labs.drawerCoachCount": "Белсенді бағдарлар: {count}",
    "labs.drawerCoachSub": "Өмір салты бойынша түйін",
    "labs.drawerCoachHeader": "Күнделікті режим мен ЖИ-Ассистентте не ескерілді",
    "labs.drawerCoachDesc":
      "Ассистент ұсыныстарында ескерілетін өмір салты көрсеткіштері.",
    "labs.drawerCoachEmptyWithLabs":
      "Өмір салты көрсеткіштері қалыпты — қазір ЖИ-Ассистент сіздің күн ырғағыңызға және күнделікті белгілеріңізге сүйенеді.",
    "labs.drawerCoachEmptyNoLabs":
      "Бланк сақталғаннан кейін темір, D дәрумені, магний, глюкоза немесе липидтер бойынша тұрмыстық бағдарлар осында пайда болады.",
    "labs.addRuleBtn": "Шектеулерге бекіту",
    "labs.ruleAddedBtn": "Жадынамаға қосылды",
    "labs.drawerCompareTitle": "Бұрын / Қазір",
    "labs.drawerCompareCount": "Динамикада: {count} көрс.",
    "labs.drawerCompareSub": "Күндер бойынша динамика",
    "labs.drawerCompareHeader": "Бұрын / Қазір — көрсеткіштер динамикасы",
    "labs.drawerCompareDesc":
      "Екі тапсыру күні арасында {total} көрсеткіштің {improved}-і жақсарды немесе нормаға жақындады.",
    "labs.drawerCompareEmpty":
      "Екі түрлі күні тапсырылған бланкілер сақталғаннан кейін динамиканы салыстыру осында шығады.",

    // Retest Tracker
    "retest.title": "Бақылау қайта тапсыруы",
    "retest.whyAria": "Неге осындай қайта тапсыру мерзімі",
    "retest.targetPrefix": "бағдар",
    "retest.doctorDateBadge": "(дәрігер белгілеген күн)",
    "retest.setDoctorDateBtn": "Дәрігер белгілеген күнді көрсету",
    "retest.doctorDateLabel": "Дәрігер күні ({scope}):",
    "retest.allScope": "барлық ауытқулар үшін",
    "retest.saveDateBtn": "Күнді сақтау",
    "retest.takenPrefix": "Тапсырылды",
    "retest.dateBtn": "Күні",
    "retest.whyTimingPrefix": "Неліктен ~{weeks} апта:",
    "retest.whyPurposePrefix": "Қайта тапсырудың маңызы:",
    "retest.prepTitle": "Талдау күнінен бергі режим динамикасы ({date})",
    "retest.prepSleep": "Ұйқы",
    "retest.prepCalmDays": "Тыныш күндер",
    "retest.prepActivity": "Қозғалыс",
    "retest.prepNutrition": "Тамақтану",
    "retest.clinicalTitle": "Клиникалық көрсеткіштер (дәрігермен талқылау үшін)",
    "retest.clinicalWhyAria": "Неге тұрмыстық жоспарлар өшірілген",
    "labs.pictureTitle": "Талдаулар бойынша түйін",
    "labs.pictureDatePrefix": "күні:",
    "labs.bottomCatalogBtn":
      "Барлық {count} көрсеткіш және клиникалық дереккөздер (18–50 жас)",

    // Catalog Modal
    "catalog.title": "Анықтамалық: {count} көрсеткіш және клиникалық дереккөздер",
    "catalog.adultBadge": "Ересектер: 18–50 жас",
    "catalog.refFallback":
      "Референстік диапазондар жынысты ескере отырып, 18–50 жас аралығындағы ересектерге арналған стандартты нормалар бойынша есептеледі.",
    "catalog.legendLifestyle": "— күн тәртібі мен ЖИ-Ассистентте ескеріледі",
    "catalog.legendClinical": "— тек дәрігерге арналған түйінге шығарылады",
    "catalog.sourcesTitle": "Клиникалық дереккөздер (18–50 жас, жыныс бойынша)",
    "catalog.profilePrefix": "Профиль:",
    "catalog.norm1850": "Норма (18–50):",
    "catalog.footerNote":
      "Барлық тізімді тапсыру міндетті емес — бланкідегі кез келген жолдар оқылады",
    "catalog.understoodBtn": "Түсінікті",

    // SummaryTab (Итоги)
    "summary.title": "Қорытындылар",
    "summary.copyAria": "Қорытындыларды көшіру",
    "summary.toastCopied": "Кезең қорытындылары көшірілді",
    "summary.period.7": "7 күн",
    "summary.period.30": "30 күн",
    "summary.period.90": "90 күн",
    "summary.period.180": "Жарты жыл",
    "summary.period.365": "Жыл",
    "summary.period.all": "Барлық уақыт",
    "summary.loading": "Кезең статистикасы жүктелуде…",
    "summary.emptyTitle": "Таңдалған кезеңде әзірге жазбалар жоқ",
    "summary.emptyText":
      "«Басты бет» бөлімінде ұйқы, тамақтану, қозғалыс және кернеуді белгілеңіз — алғашқы жазбалардан кейін графиктер мен заңдылықтар осында шығады.",
    "summary.stressCardTitle": "Кернеу және күндер теңгерімі",
    "summary.stressCardDesc":
      "4 кернеу деңгейі бойынша күндер үлесі және олардың күнтізбедегі үлестірімі.",
    "summary.daysRated": "Бағаланған күндер: {count}",
    "summary.stressTriggersTitle": "Кернеудің жиі факторлары",
    "summary.calendarTitle": "Бақылау күнтізбесі",
    "summary.calendarLastDays": "соңғы {count} күн",
    "summary.stressNoRating": "Стресс бағаланбаған",
    "summary.noRecord": "Жазба жоқ",
    "summary.sleepCardTitle": "Ұйқы",
    "summary.sleepCardDesc":
      "Күндер бойынша ұйқы ұзақтығы үш аймақта: қалыпты (7+ сағ), жетіспеушілік (5–6,5 сағ) және ауыр жетіспеушілік (< 5 сағ).",
    "summary.sleepAvg": "Орташа:",
    "summary.sleepCriticalPill": "Ауыр ұйқы жетіспеушілігі: {count} ({pct}%)",
    "summary.sleepSvgAria": "Үш аймақтағы күндер бойынша ұйқы ұзақтығы графигі",
    "summary.sleepFeaturesTitle": "Белгілер бойынша ұйқы ерекшеліктері",
    "summary.sleepNoDisruptions":
      "Ұйқы бұзылыстары белгіленбеді — «Бәрі қалыпты болды» ({count} түн).",
    "summary.sleepEmpty": "Бұл кезеңде ұйқы жазбалары әлі енгізілмеген.",
    "summary.nutritionCardTitle": "Тамақтану және сұйықтық",
    "summary.nutritionCardDesc":
      "Ас мәзірінде негізгі санаттар кездескен күндер саны және орташа сұйықтық көлемі.",
    "summary.fluidPill": "Сұйықтық: {val}",
    "summary.fluidByDays": "Күндер бойынша сұйықтық",
    "summary.frequentDishes": "Жиі кездесетін тағамдар:",
    "summary.activityCardTitle": "Қозғалыс және жаттығулар",
    "summary.activityCardDesc":
      "4 белсенділік деңгейі бойынша күндер үлестірімі және қарқындылық бойынша жаттығулар саны.",
    "summary.workoutsPill": "Жаттығулар: {count}",
    "summary.workoutsIntensity": "Қарқындылық бойынша жаттығулар",
    "summary.totalCount": "барлығы {count}",
    "summary.rhythmCardTitle": "Апта ырғағы",
    "summary.rhythmCardDesc":
      "Баған биіктігі — осы апта күніндегі орташа ұйқы сағаты, түсі — басым кернеу деңгейі.",
    "summary.rhythmTooltip":
      "{day}: орташа ұйқы {sleep} · {stress} ({count} күн)",
    "summary.rhythmNoData": "{day}: жазба жоқ",
    "summary.rhythmLegendHeight": "Биіктігі = орташа ұйқы",
    "summary.highlightsTitle": "Негізгі сәттер",
    "summary.highlightsSubtitle": "Таңдалған кезеңдегі жүйелі заңдылықтар",
    "summary.highlightsEmpty":
      "Жүйелі заңдылықтар 3–5 күн бақылаудан кейін пайда болады.",

    // CoachTab (ЖИ-Ассистент)
    "coach.title": "MedLab ЖИ-Ассистенті",
    "coach.subtitle":
      "Ұйқы, тамақтану, әдеттер, ББҚ-ның қауіпсіз формалары және талдауларды түсіндіру",
    "coach.contextBtn": "Профильден не ескерілді ({count})",
    "coach.startersTitle": "Сұрақ мысалдары:",
    "coach.clearBtn": "Диалогты тазарту",
    "coach.loading": "Тарих пен контекст жүктелуде…",
    "coach.welcomeTitle": "Сұрағыңызды өз сөзіңізбен қойыңыз",
    "coach.welcomeText":
      "Талдаулар бойынша ББҚ-ның қауіпсіз формалары, әдеттердің ұйқыға әсері, қалпына келу немесе қарапайым кешкі ас рецепті туралы сұрай аласыз.",
    "coach.emergencyBadge": "Жедел көмек · 103 / 112",
    "coach.offTopicBadge": "Тек денсаулық",
    "coach.profileBadge": "Профиліңіз бойынша",
    "coach.contextUsedPrefix": "Ескерілді:",
    "coach.typing": "ЖИ-Ассистент профиліңіз бойынша жауап дайындауда…",
    "coach.inputPlaceholder":
      "Ұйқы, тамақтану, ББҚ, әдеттер, талдаулар немесе рецепт…",
    "coach.sendBtn": "Жіберу",
    "coach.disclaimer":
      "ЖИ-Ассистент диагноз қоймайды және ем тағайындамайды",

    // ProfileTab
    "profile.personalTitle": "Жеке деректер және антропометрия",
    "profile.normsBadge": "Нормалар {min}–{max} жас",
    "profile.nameLabel": "Аты-жөні:",
    "profile.genderLabel": "Жынысы (референстер мен NHANES үшін):",
    "profile.ageLabel": "Жасы (18–50 жас):",
    "profile.heightLabel": "Бойы, см (міндетті емес):",
    "profile.weightLabel": "Салмағы, кг (міндетті емес):",
    "profile.bmiTitle": "Дене салмағының индексі (салмақ / бой²)",
    "profile.bmiEmptyHint":
      "ДСИ есептеу және талдаулар мен ЖИ-Ассистентте ескеру үшін бой мен салмақты көрсетіңіз.",
    "profile.allergiesLabel": "Аллергия немесе тағамдық шектеулер:",
    "profile.allergiesPlaceholder":
      "Мысалы: лактоза, жержаңғақ (немесе бос қалдырыңыз)",
    "profile.saveBtn": "Профильді сақтау",
    "profile.rhythmTitle": "Күн ырғағы",
    "profile.rhythmHint": "«Күн бағдарында» және Ассистентте ескеріледі",
    "profile.rhythmTarget":
      "{subtitle}. Қозғалыс бағдары: {min} мин немесе {steps} қадам.",
    "profile.themeLabel": "Оформление тақырыбы:",
    "profile.langLabel": "Қосымша, ЖИ-Ассистент және хабарламалар тілі:",
    "profile.tzLabel": "Уақыт белдеуі:",

    // Telegram Notifications block
    "notif.title": "Telegram хабарламалары",
    "notif.subtitle":
      "@{bot} арқылы профильдің жергілікті уақытымен келеді",
    "notif.linked": "Telegram байланған",
    "notif.notLinked": "Байланбаған",
    "notif.ordersTitle": "Дәрігер тағайындаулары",
    "notif.ordersSub": "Белгіленген кесте бойынша жеке еске салғыштар",
    "notif.ordersAria": "Дәрігер тағайындаулары туралы хабарламалар",
    "notif.ordersOn": "Тағайындау еске салғыштары қосылды",
    "notif.ordersOff": "Тағайындау еске салғыштары өшірілді",
    "notif.retestTitle": "Талдауларды қайта тапсыру",
    "notif.retestSub": "Бақылау күніне 3 күн қалғанда және сол күні автоматты түрде",
    "notif.retestAria": "Талдауларды қайта тапсыру хабарламалары",
    "notif.retestOn": "Қайта тапсыру еске салғыштары қосылды",
    "notif.retestOff": "Қайта тапсыру еске салғыштары өшірілді",
    "notif.eveningTitle": "Кешкі «Күн контексті»",
    "notif.eveningSub": "Бүгінгі чек-ин бос болса, жұмсақ еске салу",
    "notif.eveningAria": "Күн контексті туралы кешкі еске салу",
    "notif.eveningOn": "Кешкі еске салу қосылды",
    "notif.eveningOff": "Кешкі еске салу өшірілді",
    "notif.eveningTimeLabel": "Кешкі еске салу уақыты:",
    "notif.eveningTimeToast": "Еске салу уақыты: {time}",
    "notif.connectBtn": "Telegram хабарламаларын қосу",
    "notif.testBtn": "Сынақ хабарламасын жіберу",
    "notif.testSending": "Тексеру жіберілуде…",
    "notif.testOkFallback": "Сынақ хабарламасы Telegram-ға жіберілді.",
    "notif.testErrFallback":
      "Хабарлама жіберу мүмкін болмады. Ботты қосып, /start басыңыз.",
    "notif.helperNote":
      "Бот сізге жаза алуы үшін жоғарыдағы батырма арқылы оны ашып, «Іске қосу» (/start) басыңыз.",

    // Profiles & Data management
    "profile.accountsTitle": "Профильдер және Telegram арқылы кіру",
    "profile.newProfileBtn": "Жаңа профиль",
    "profile.newProfilePlaceholder": "Профиль аты",
    "profile.createAndSwitch": "Ашу және ауысу",
    "profile.quickSwitch": "Жылдам ауысу:",
    "profile.activeBadge": "Белсенді",
    "profile.selectBtn": "Таңдау",
    "profile.dataTitle": "Бақылау түйіні және деректерді басқару",
    "profile.obsLabel": "Бақылаулар",
    "profile.dbLabel": "Дерекқор",
    "profile.mlLabel": "Тәуекел моделі",
    "profile.mlLoading": "Жүктелуде…",
    "profile.resetDemo": "Демо-деректерді қалпына келтіру",
    "profile.openDemo": "Демо-профильді ашу",
    "profile.logout": "Профильді ауыстыру / Шығу",
    "profile.deleteBtn": "Профиль деректерін жою",
    "profile.deleteConfirmText":
      "Осы профильді, «Күн контексті» жазбаларын, ассистент тарихын, тағайындаулар мен талдауларды қайтарымсыз жою керек пе?",

    // TelegramLoginWidget
    "tg.loginHeader": "Telegram аккаунты арқылы кіру",
    "tg.noBotText":
      "Telegram Mini App ішінде кіру автоматты түрде орындалады. Қарапайым браузер арқылы кіру үшін доменді ботқа байлаңыз немесе құрылғыдағы жергілікті профильді пайдаланыңыз.",
    "tg.localText":
      "@{bot} кіру виджеті ашық HTTPS-доменде жұмыс істейді. Жергілікті мекенжайда жоғарыдағы профильді немесе демо-режимді пайдалану ыңғайлы.",
    "tg.loadBtn": "Telegram батырмасын жүктеу",
    "tg.widgetTitle": "Telegram арқылы кіру",
    "tg.scriptFailed":
      "Telegram виджеті қазір браузер желісінде қолжетімсіз. Жоғарыда профиль ашыңыз немесе қосымшаны Telegram-да ашыңыз.",
    "tg.syncNote": "Telegram ID арқылы бірыңғай профильді синхрондайды.",
  },

  ru: {
    "nav.home": "Главное",
    "nav.labs": "Анализы",
    "nav.summary": "Итоги",
    "nav.coach": "Ассистент",
    "nav.profile": "Профиль",

    "common.loading": "Загрузка MedLab…",
    "common.save": "Сохранить",
    "common.saving": "Сохранение…",
    "common.close": "Закрыть",
    "common.cancel": "Отмена",
    "common.add": "Добавить",
    "common.delete": "Удалить",
    "common.edit": "Изменить",
    "common.record": "Записать",
    "common.hide": "Скрыть",
    "common.show": "Показать",
    "common.copy": "Скопировать",
    "common.copied": "Скопировано",
    "common.refresh": "Обновить",
    "common.reset": "Сбросить",
    "common.language": "Язык",
    "common.theme": "Оформление",
    "common.themeLight": "Светлая",
    "common.themeDark": "Тёмная",
    "common.themeLightFull": "Светлая тема",
    "common.themeDarkFull": "Тёмная тема",
    "common.toggleTheme": "Переключить тему",
    "common.genderF": "Женский",
    "common.genderM": "Мужской",
    "common.genderFShort": "Жен.",
    "common.genderMShort": "Муж.",
    "common.ageUnit": "лет",
    "common.yearsOld": "{age} лет",
    "common.bmiShort": "ИМТ",
    "common.bmiUnit": "кг/м²",
    "common.hoursShort": "ч",
    "common.daysShort": "дн.",
    "common.weeksShort": "нед.",
    "common.minShort": "мин",
    "common.stepsShort": "шаг.",
    "common.demo": "Демо",
    "common.demoData": "Демо-данные",
    "common.demoProfile": "Демо-профиль",
    "common.personalProfile": "Личный профиль",
    "common.footerDisclaimer":
      "Образовательно-справочная информация, не является медицинским диагнозом. Обсудите результаты с врачом",
    "common.requestError": "Ошибка запроса ({status})",
    "common.langSwitched": "Язык: {lang}",

    "bmi.below": "Ниже стандартного референсного диапазона (18,5–24,9 кг/м²)",
    "bmi.normal": "В пределах стандартного референсного диапазона (18,5–24,9 кг/м²)",
    "bmi.above": "Выше стандартного референсного диапазона (18,5–24,9 кг/м²)",

    "rhythm.gentle.title": "Щадящий",
    "rhythm.gentle.subtitle": "Восстановление и мягкий темп",
    "rhythm.standard.title": "Стандартный",
    "rhythm.standard.subtitle": "Ровный ежедневный баланс",
    "rhythm.intensive.title": "Интенсивный",
    "rhythm.intensive.subtitle": "Регулярные тренировки и тонус",

    "auth.badge": "Взрослые нормы 18–50 лет",
    "auth.heroTitle": "Спокойный контроль здоровья каждый день",
    "auth.heroSubtitle":
      "Дневник «Контекст дня», разбор 37 лабораторных показателей, итоги по периодам, оценка NHANES и ИИ-Ассистент.",
    "auth.savedProfiles": "Сохранённые профили на устройстве",
    "auth.signIn": "Войти",
    "auth.removeFromList": "Убрать из списка",
    "auth.demoHint":
      "Готовый пример с заполненными анализами и историей наблюдений",
    "auth.demoMode": "Демо-режим",
    "auth.newProfile": "Новый личный профиль",
    "auth.ageRangePill": "Возраст: {min}–{max} лет",
    "auth.nameLabel": "Имя",
    "auth.namePlaceholder": "Ваше имя",
    "auth.genderLabel": "Пол (референсы)",
    "auth.ageLabel": "Возраст (18–50)",
    "auth.ageAria": "Возраст",
    "auth.heightLabel": "Рост, см (необязательно)",
    "auth.heightPlaceholder": "Напр. 168",
    "auth.weightLabel": "Вес, кг (необязательно)",
    "auth.weightPlaceholder": "Напр. 60",
    "auth.showRhythm":
      "Настроить ритм дня (необязательно · по умолчанию Стандартный)",
    "auth.hideRhythm": "Скрыть настройку ритма дня",
    "auth.createBtn": "Создать свой профиль",
    "auth.creatingBtn": "Создание…",
    "auth.dbLabel": "База:",
    "auth.webPwa": "Веб / PWA",
    "auth.errEmptyName": "Введите ваше имя для создания профиля.",
    "auth.errAgeRange":
      "Сейчас MedLab работает с возрастными нормами от 18 до 50 лет. Для других возрастов требуются отдельные медицинские референсы — поддержка аудитории 50+ запланирована в будущих обновлениях.",
    "auth.errMetrics":
      "Укажите корректный рост ({hMin}–{hMax} см) и вес ({wMin}–{wMax} кг) или оставьте поля пустыми.",
    "auth.toastCreated": "Профиль «{name}» создан",
    "auth.toastSwitched": "Активен профиль: {name}",
    "auth.errSessionExpired": "Сессия выбранного профиля истекла.",
    "auth.toastTgLogin": "Вход через Telegram: {name}",
    "auth.toastDemoReset": "Демо-данные восстановлены.",
    "auth.toastTzUpdated": "Часовой пояс обновлён: {tz}",
    "auth.toastProfileSaved": "Профиль сохранён",
    "auth.toastRhythmUpdated": "Ритм дня обновлён",
    "auth.errProfileEmptyName": "Имя профиля не может быть пустым.",
    "auth.toastSavedSphere": "{sphere}: сохранено",
    "auth.toastNutritionUnrec":
      "Питание сохранено · есть нераспознанные названия",

    "sidebar.profile": "Профиль",
    "sidebar.rhythm": "Ритм дня",
    "sidebar.observationDays": "Дни наблюдений",

    "home.rhythmPrefix": "Ритм:",
    "home.dailyFocusTitle": "Вывод / Фокус дня",
    "home.dailyFocusFallback":
      "Заполните любую карточку «Контекста дня» ниже — ориентир обновится сразу.",
    "home.todayFactsPrefix": "Учтено за сегодня:",
    "home.askCoachBtn": "Обсудить с ИИ-Ассистентом",
    "home.askCoachFallback":
      "Подскажи спокойный план на остаток дня с учётом моих отметок и анализов.",
    "home.panelBtn": "Панель «{title}»",

    "rings.title": "Контекст дня",
    "rings.allFilled": "Все 4 карточки заполнены",
    "rings.filledCount": "Заполнено: {count} из 4",
    "rings.sleep": "Сон",
    "rings.nutrition": "Питание",
    "rings.activity": "Движение",
    "rings.stress": "Стресс",
    "rings.sleepEmpty": "Нажмите, чтобы отметить длительность",
    "rings.sleepNormal": "Всё было нормально",
    "rings.recorded": "Записано",
    "rings.nutritionFluidOnly": "Жидкость отмечена · рацион не записан",
    "rings.nutritionEmpty": "Нажмите, чтобы записать еду и воду",
    "rings.activityRecorded": "Отмечено за сегодня",
    "rings.activityEmpty": "Нажмите, чтобы выбрать уровень нагрузки",
    "rings.stressRecorded": "Отмечено за сегодня",
    "rings.stressEmpty": "Нажмите, чтобы отметить состояние",
    "rings.unrecognizedPrefix": "Не распознано:",

    "modal.sleepTitle": "Как спалось?",
    "modal.nutritionTitle": "Питание и жидкость",
    "modal.activityTitle": "Движение",
    "modal.stressTitle": "Стресс",
    "modal.sleepDuration": "Длительность сна",
    "modal.sleepDurationAria": "Длительность сна в часах",
    "modal.sleepZoneCritical": "Критический недосып (< 5 ч)",
    "modal.sleepZoneDeficit": "Недосып (5–6,5 ч)",
    "modal.sleepZoneNormal": "Норма (7+ ч)",
    "modal.sleepFeatures": "Особенности сна (можно выбрать несколько)",
    "modal.sleepChip.ok": "Всё было нормально",
    "modal.sleepChip.hard_to_fall_asleep": "Долго засыпал",
    "modal.sleepChip.night_waking": "Просыпался ночью",
    "modal.sleepChip.late_bedtime": "Поздний отбой",
    "modal.sleepChip.noise_environment": "Мешала обстановка / шум",

    "modal.mealsLoggedToday": "Записано за сегодня ({count}):",
    "modal.removeEntryAria": "Удалить запись",
    "modal.addMealLabel": "Добавить приём пищи",
    "modal.addMealPlaceholder":
      "Например: овсянка с бананом или чечевичный суп",
    "modal.unrecognizedAlert":
      "Не удалось распознать: «{items}» — уточните название, иначе это не учтётся в статистике.",
    "modal.recentMeals": "Недавние записи (добавить в 1 нажатие):",
    "modal.fluidTitle": "Объём жидкости за день",
    "modal.fluidSubtitle": "вода, чай, супы — без газировки",
    "modal.hyd.under_1l": "До 1 л",
    "modal.hyd.1_2l": "1–2 л",
    "modal.hyd.2_3l": "2–3 л",
    "modal.hyd.3l_plus": "3+ л",

    "modal.actLevelTitle": "Уровень движения за сегодня",
    "modal.act.minimal.label": "Минимум движения",
    "modal.act.minimal.guide": "в основном сидя",
    "modal.act.short_walk.label": "Короткая прогулка",
    "modal.act.short_walk.guide": "15–25 мин пешком",
    "modal.act.active_day.label": "Активный день",
    "modal.act.active_day.guide": "много ходьбы, 7 000+",
    "modal.act.workout.label": "Тренировка",
    "modal.act.workout.guide": "спорт, зал, бег",
    "modal.workoutQuestion": "Что делали на тренировке?",
    "modal.workoutPlaceholder":
      "Например: футбол, силовая в зале, пробежка, бассейн",
    "modal.intensityTitle": "Интенсивность нагрузки",
    "modal.int.light": "Лёгкая",
    "modal.int.moderate": "Средняя",
    "modal.int.high": "Высокая",
    "modal.noteOptional": "Заметка (необязательно)",
    "modal.actNotePlaceholder":
      "Например: прогулка в парке, разминка для спины",
    "modal.stepsLabel": "Шаги за день (необязательно):",
    "modal.stepsPlaceholder": "Напр. 8500",

    "modal.stressStateTitle": "Состояние за сегодня",
    "modal.stress.calm": "Спокойно",
    "modal.stress.tension": "Умеренное напряжение",
    "modal.stress.high_stress": "Высокий стресс",
    "modal.stress.exhaustion": "Истощение",
    "modal.stressReasonLabel": "Из-за чего? (необязательно)",
    "modal.stressReasonPlaceholder":
      "Например: учёба, работа, дедлайн, ссоры, недосып",

    "orders.title": "Назначения врача",
    "orders.subtitle": "Ограничения и личные напоминания по расписанию",
    "orders.kindRegular": "Напоминание",
    "orders.kindRestriction": "Ограничение",
    "orders.placeholderRegular": "Например: Разминка грудного отдела 10 мин",
    "orders.placeholderRestriction":
      "Например: Ограничить добавленный сахар / алкоголь вечером",
    "orders.frequency": "Периодичность:",
    "orders.everyDay": "Каждый день",
    "orders.everyOtherDay": "Через день",
    "orders.onceWeek": "Раз в неделю",
    "orders.everyNDays": "Каждые {n} дн.",
    "orders.customDays": "Своё число дней:",
    "orders.localTime": "Время (локальное):",
    "orders.remindTelegram": "Напоминать в Telegram",
    "orders.privateNote":
      "Работает строго как личная напоминалка и не передаётся в ИИ-Ассистент.",
    "orders.restrictionNote":
      "Учитывается ИИ-Ассистентом в рекомендациях по питанию и режиму.",
    "orders.restrictionsTitle": "Памятка по ограничениям",
    "orders.restrictionsSubtitle":
      "Учитывается ИИ-Ассистентом в рекомендациях по питанию и режиму",
    "orders.removeRestrictionAria": "Удалить ограничение",
    "orders.noRestrictions": "Ограничений пока не добавлено.",
    "orders.regularListTitle": "Список назначений и напоминаний",
    "orders.privateBadge": "Личное",
    "orders.regularListSubtitle":
      "Личная напоминалка (в т.ч. в Telegram) · не передаётся в промпт ИИ-Ассистента",
    "orders.dueNow": "Пора выполнить",
    "orders.done": "Выполнено",
    "orders.removeOrderAria": "Удалить напоминание",
    "orders.reminderOn": "Напоминание вкл.",
    "orders.reminderOff": "Напоминание выкл.",
    "orders.markDone": "Отметить",
    "orders.noRegular":
      "Напоминаний пока нет. Нажмите «Добавить», чтобы задать расписание.",
    "orders.fallbackDisclaimer":
      "Приложение не назначает лечение и не заменяет консультацию врача.",

    "ml.loadingTitle": "Статистическая оценка дефицитов (NHANES)",
    "ml.loadingText": "Расчёт по данным профиля…",
    "ml.title": "Оценка вероятности дефицитов",
    "ml.tooltipAria": "Пояснение о статистической вероятности NHANES",
    "ml.tooltipFallback":
      "Процент — это статистическая вероятность по популяционной базе CDC NHANES (подсказка, что стоит проверить в лаборатории), а не медицинский диагноз.",
    "ml.cohortSubtitle": "Популяционная выборка CDC NHANES 2017–2018",
    "ml.level.elevated": "Повышенная вероятность",
    "ml.level.moderate": "Умеренная вероятность",
    "ml.level.low": "Низкая вероятность",
    "ml.thresholdLine":
      "Лабораторный порог в модели: {threshold} · базовая частота в выборке: {baseline}",
    "ml.shapHeader": "Вклад факторов модели (Linear SHAP · ROC-AUC {auc}):",
    "ml.aboveBaseline": "Выше фон",
    "ml.belowBaseline": "Ниже фон",
    "ml.showFactors": "Вклад факторов",
    "ml.hideFactors": "Скрыть вклад факторов",
    "ml.toPanel": "К панели «{title}»",
    "ml.panel.energy_iron": "Энергия и железо",
    "ml.panel.sleep_stress_thyroid": "Сон, стресс и щитовидка",
    "ml.ferritinMalePrefix": "Ферритин: ",
    "ml.ferritinMaleFallback":
      "модель NHANES 2017–2018 валидирована только для женской выборки (12–49 лет); для мужчин запас железа оценивается напрямую по анализу крови.",
    "ml.lifestyleTitle": "Контекст образа жизни",
    "ml.lifestyleSubtitle": "Факты дневника и профиля (отдельно от ML)",
    "ml.methodNoteTitle": "Не является диагнозом · методика NHANES",

    "labs.title": "Лабораторные анализы",
    "labs.normsBadge": "Нормы: 18–50 лет",
    "labs.ethicalTitle": "Сдавать все показатели не нужно",
    "labs.ethicalText":
      "Сервис работает и с 0 анализов, а 1 любой готовый бланк делает ориентиры точнее. MedLab не назначает анализы вместо врача.",
    "labs.uploadBtn": "Загрузить фото или PDF",
    "labs.parsingBtn": "Обработка…",
    "labs.textBtn": "Текстом",
    "labs.demo1": "Демо 1",
    "labs.demo2": "Демо 2",
    "labs.parsingNotice": "Разбираем показатели в оперативной памяти…",
    "labs.textPlaceholder":
      "Например: ферритин 14, магний 0,62, ТТГ 4,8, витамин D 18",
    "labs.checkTextBtn": "Проверить текст",
    "labs.catalogBtn": "Справочник {count} маркеров и источники",
    "labs.privacyNote":
      "Разбор строго в памяти без записи на диск. Источники норм 18–50 лет: Tietz, Henry's, NIH MedlinePlus, WHO, МЗ РК.",
    "labs.fileTooLarge":
      "Файл превышает допустимый размер (фото — до 10 МБ, PDF — до 15 МБ).",
    "labs.fileReadError": "Не удалось прочитать выбранный файл.",
    "labs.errInvalidNumber":
      "Введите корректное число для показателя (например: 24.5).",
    "labs.errNoMarkers":
      "Укажите хотя бы один корректный показатель перед сохранением.",
    "labs.toastSaved": "Анализы сохранены ({count} пок.)",
    "labs.toastCopied": "Выжимка по анализам скопирована",
    "labs.toastRuleAdded": "Правило добавлено в ограничения",
    "labs.toastRetestSaved": "Дата контрольной пересдачи обновлена",
    "labs.toastRetestReset": "Возвращён справочный интервал наблюдения",
    "labs.draftBadge": "Проверка значений",
    "labs.draftTitle": "Проверьте цифры перед сохранением",
    "labs.draftDateLabel": "Дата сдачи бланка:",
    "labs.draftEmpty": "Добавьте нужные показатели через список ниже.",
    "labs.normPrefix": "Норма:",
    "labs.removeMarkerAria": "Убрать",
    "labs.addManualLabel": "Добавить показатель из справочника:",
    "labs.loading": "Загрузка сохранённых результатов…",
    "labs.noLabsTitle": "Сохранённых анализов пока нет",
    "labs.noLabsText":
      "Загрузите готовый бланк или откройте «Демо 1 / Демо 2» слева для примера.",
    "labs.panelsTitle": "Четыре жизненные панели",
    "labs.panelsSubtitle":
      "Нажмите на карточку панели, чтобы раскрыть суть и показатели",
    "labs.submittedTotal": "Сдано показателей: {count}",
    "labs.statusEmpty": "Пока не сдано",
    "labs.statusDeviations": "Отклонений: {count}",
    "labs.statusNormal": "Все в норме",
    "labs.openMarkers": "Показатели",
    "labs.collapse": "Свернуть",
    "labs.panelEmptyText":
      "Показатели из этой панели пока не загружались. Сдавать их специально не требуется — система распознает их автоматически, если они встретятся в вашем готовом бланке.",
    "labs.roleLifestyle": "ИИ-Ассистент",
    "labs.roleClinical": "Для врача",
    "labs.scaleLow": "Ниже",
    "labs.scaleHigh": "Выше",
    "labs.retestShort": "контроль ~{weeks} нед.",
    "labs.prevPrefix": "было",
    "labs.src.pdf_text": "PDF",
    "labs.src.pdf_vision": "Скан PDF",
    "labs.src.image": "Фото",
    "labs.src.text": "Текст",
    "labs.src.demo": "Демо",
    "labs.src.draft": "Черновик",
    "labs.drawerDoctorTitle": "Базовый чекап (для врача)",
    "labs.drawerDoctorCount": "Сдано: {submitted} из {total}",
    "labs.drawerDoctorSub": "Печень, почки, белок",
    "labs.drawerDoctorExplain":
      "Печёночные и почечные пробы, белковый обмен и тромбоциты оценивает врач очно. ИИ-Ассистент не корректирует их едой, а при отклонениях выносит их в «Общую картину».",
    "labs.drawerDoctorEmpty": "Показатели этого блока пока не загружались:",
    "labs.drawerCoachTitle": "Учтено в режиме и Ассистенте",
    "labs.drawerCoachCount": "Активных акцентов: {count}",
    "labs.drawerCoachSub": "Сводка по образу жизни",
    "labs.drawerCoachHeader": "Что учтено в режиме дня и ИИ-Ассистенте",
    "labs.drawerCoachDesc":
      "Показатели образа жизни, которые учитываются в рекомендациях Ассистента.",
    "labs.drawerCoachEmptyWithLabs":
      "Сданные показатели образа жизни в норме — сейчас ИИ-Ассистент опирается на выбранный вами ритм дня и ежедневные отметки.",
    "labs.drawerCoachEmptyNoLabs":
      "После сохранения бланка здесь появятся персональные бытовые акценты (например, по железу, витамину D, магнию, сахару или липидам).",
    "labs.addRuleBtn": "Закрепить в ограничениях",
    "labs.ruleAddedBtn": "Добавлено в памятку",
    "labs.drawerCompareTitle": "Было / Стало",
    "labs.drawerCompareCount": "В динамике: {count} пок.",
    "labs.drawerCompareSub": "Динамика по датам",
    "labs.drawerCompareHeader": "Было / Стало — динамика показателей",
    "labs.drawerCompareDesc":
      "Между двумя датами сдачи улучшились или приблизились к норме {improved} из {total} показателей.",
    "labs.drawerCompareEmpty":
      "После сохранения бланков за две разные даты здесь появится сравнение динамики.",

    "retest.title": "Контрольная пересдача",
    "retest.whyAria": "Почему такой срок пересдачи",
    "retest.targetPrefix": "ориентир",
    "retest.doctorDateBadge": "(дата от врача)",
    "retest.setDoctorDateBtn": "Указать дату, назначенную врачом",
    "retest.doctorDateLabel": "Дата от врача ({scope}):",
    "retest.allScope": "для всех отклонений",
    "retest.saveDateBtn": "Сохранить дату",
    "retest.takenPrefix": "Сдано",
    "retest.dateBtn": "Дата",
    "retest.whyTimingPrefix": "Почему ~{weeks} нед.:",
    "retest.whyPurposePrefix": "Зачем пересдавать:",
    "retest.prepTitle": "Динамика режима с даты анализа ({date})",
    "retest.prepSleep": "Сон",
    "retest.prepCalmDays": "Спокойные дни",
    "retest.prepActivity": "Движение",
    "retest.prepNutrition": "Питание",
    "retest.clinicalTitle": "Клинические показатели (для обсуждения со специалистом)",
    "retest.clinicalWhyAria": "Почему отключены бытовые планы",
    "labs.pictureTitle": "Выжимка по анализам",
    "labs.pictureDatePrefix": "от",
    "labs.bottomCatalogBtn":
      "Все {count} маркеров и клинические источники (нормы 18–50 лет)",

    "catalog.title": "Справочник {count} маркеров и клинические источники",
    "catalog.adultBadge": "Взрослые нормы: 18–50 лет",
    "catalog.refFallback":
      "Расчёт референсных диапазонов ведётся по стандартным взрослым нормам для возраста 18–50 лет с учётом пола.",
    "catalog.legendLifestyle": "— учитывается в режиме дня и ИИ-Ассистенте",
    "catalog.legendClinical": "— выносится только в «Общую картину» для врача",
    "catalog.sourcesTitle":
      "Клинические источники референсов (18–50 лет, с учётом пола)",
    "catalog.profilePrefix": "Профиль:",
    "catalog.norm1850": "Норма (18–50):",
    "catalog.footerNote":
      "Сдавать весь список не нужно — читаются любые строки бланка",
    "catalog.understoodBtn": "Закрыть",

    "summary.title": "Итоги",
    "summary.copyAria": "Скопировать итоги",
    "summary.toastCopied": "Итоги периода скопированы",
    "summary.period.7": "7 дн",
    "summary.period.30": "30 дн",
    "summary.period.90": "90 дн",
    "summary.period.180": "Полгода",
    "summary.period.365": "Год",
    "summary.period.all": "Всё время",
    "summary.loading": "Загружаем статистику за период…",
    "summary.emptyTitle": "За выбранный период записей пока нет",
    "summary.emptyText":
      "Отмечайте сон, питание, движение и напряжение во вкладке «Главное» — после первых записей здесь появятся графики и закономерности.",
    "summary.stressCardTitle": "Напряжение и баланс дней",
    "summary.stressCardDesc":
      "Доля дней по 4 уровням напряжения и их распределение по датам в календаре.",
    "summary.daysRated": "Оценено дней: {count}",
    "summary.stressTriggersTitle": "Частые факторы напряжения",
    "summary.calendarTitle": "Календарь наблюдений",
    "summary.calendarLastDays": "последние {count} дн.",
    "summary.stressNoRating": "Без оценки стресса",
    "summary.noRecord": "Нет записи",
    "summary.sleepCardTitle": "Сон",
    "summary.sleepCardDesc":
      "Длительность сна по дням в трёх зонах: норма (7+ ч), недосып (5–6,5 ч) и критический недосып (< 5 ч).",
    "summary.sleepAvg": "Средний:",
    "summary.sleepCriticalPill": "Критический недосып: {count} ({pct}%)",
    "summary.sleepSvgAria": "График длительности сна по дням в трёх зонах",
    "summary.sleepFeaturesTitle": "Особенности сна по отметкам",
    "summary.sleepNoDisruptions":
      "Сбои сна не отмечались — «Всё было нормально» ({count} ноч.).",
    "summary.sleepEmpty": "Записи о сне за этот период пока не внесены.",
    "summary.nutritionCardTitle": "Питание и жидкость",
    "summary.nutritionCardDesc":
      "Сколько дней в рационе встречались ключевые категории и средний объём жидкости.",
    "summary.fluidPill": "Жидкость: {val}",
    "summary.fluidByDays": "Жидкость по дням",
    "summary.frequentDishes": "Частые блюда:",
    "summary.activityCardTitle": "Движение и тренировки",
    "summary.activityCardDesc":
      "Распределение дней по 4 уровням активности и число тренировок по интенсивности.",
    "summary.workoutsPill": "Тренировок: {count}",
    "summary.workoutsIntensity": "Тренировки по интенсивности",
    "summary.totalCount": "всего {count}",
    "summary.rhythmCardTitle": "Ритм недели",
    "summary.rhythmCardDesc":
      "Высота столбика — средние часы сна в этот день недели, цвет — преобладающий уровень напряжения.",
    "summary.rhythmTooltip":
      "{day}: средний сон {sleep} · {stress} ({count} дн.)",
    "summary.rhythmNoData": "{day}: нет записей",
    "summary.rhythmLegendHeight": "Высота = средний сон",
    "summary.highlightsTitle": "Ключевые моменты",
    "summary.highlightsSubtitle": "Системные закономерности за выбранный период",
    "summary.highlightsEmpty":
      "Системные закономерности появятся после 3–5 дней наблюдений.",

    "coach.title": "ИИ-Ассистент MedLab",
    "coach.subtitle":
      "Сон, питание, привычки, безопасные формы БАДов и расшифровка анализов",
    "coach.contextBtn": "Что учтено из профиля ({count})",
    "coach.startersTitle": "Примеры вопросов:",
    "coach.clearBtn": "Очистить диалог",
    "coach.loading": "Загрузка истории и контекста…",
    "coach.welcomeTitle": "Задайте вопрос своими словами",
    "coach.welcomeText":
      "Можно спросить про безопасные формы БАДов по анализам, влияние привычек на сон, восстановление или попросить простой рецепт ужина.",
    "coach.emergencyBadge": "Экстренная помощь · 103 / 112",
    "coach.offTopicBadge": "Только здоровье",
    "coach.profileBadge": "По вашему профилю",
    "coach.contextUsedPrefix": "Учтено:",
    "coach.typing": "ИИ-Ассистент готовит ответ по вашему профилю…",
    "coach.inputPlaceholder":
      "Сон, питание, БАДы, привычки, анализы или рецепт…",
    "coach.sendBtn": "Отправить",
    "coach.disclaimer":
      "ИИ-Ассистент не ставит диагнозы и не назначает лечение",

    "profile.personalTitle": "Личные данные и антропометрия",
    "profile.normsBadge": "Нормы {min}–{max} лет",
    "profile.nameLabel": "Имя:",
    "profile.genderLabel": "Пол (для референсов и NHANES):",
    "profile.ageLabel": "Возраст (18–50 лет):",
    "profile.heightLabel": "Рост, см (необязательно):",
    "profile.weightLabel": "Вес, кг (необязательно):",
    "profile.bmiTitle": "Индекс массы тела (вес / рост²)",
    "profile.bmiEmptyHint":
      "Укажите рост и вес для расчёта ИМТ и учёта в сводке анализов и ИИ-Ассистенте.",
    "profile.allergiesLabel": "Аллергии или пищевые ограничения:",
    "profile.allergiesPlaceholder":
      "Например: лактоза, арахис (или оставьте пустым)",
    "profile.saveBtn": "Сохранить профиль",
    "profile.rhythmTitle": "Ритм дня",
    "profile.rhythmHint": "Учитывается в «Фокусе дня» и Ассистенте",
    "profile.rhythmTarget":
      "{subtitle}. Ориентир движения: {min} мин или {steps} шагов.",
    "profile.themeLabel": "Тема оформления:",
    "profile.langLabel": "Язык приложения, ИИ-Ассистента и уведомлений:",
    "profile.tzLabel": "Часовой пояс:",

    "notif.title": "Уведомления в Telegram",
    "notif.subtitle":
      "Приходят через @{bot} по локальному времени профиля",
    "notif.linked": "Telegram привязан",
    "notif.notLinked": "Не привязан",
    "notif.ordersTitle": "Назначения врача",
    "notif.ordersSub": "Личные напоминания по заданному расписанию",
    "notif.ordersAria": "Уведомления о назначениях врача",
    "notif.ordersOn": "Напоминания о назначениях включены",
    "notif.ordersOff": "Напоминания о назначениях выключены",
    "notif.retestTitle": "Пересдача анализов",
    "notif.retestSub": "Автоматически за 3 дня и в день контрольной даты",
    "notif.retestAria": "Уведомления о пересдаче анализов",
    "notif.retestOn": "Напоминания о пересдаче включены",
    "notif.retestOff": "Напоминания о пересдаче выключены",
    "notif.eveningTitle": "Вечерний «Контекст дня»",
    "notif.eveningSub": "Мягкое напоминание, если сегодня чек-ин ещё пустой",
    "notif.eveningAria": "Вечернее напоминание о Контексте дня",
    "notif.eveningOn": "Вечернее напоминание включено",
    "notif.eveningOff": "Вечернее напоминание выключено",
    "notif.eveningTimeLabel": "Время вечернего напоминания:",
    "notif.eveningTimeToast": "Время напоминания: {time}",
    "notif.connectBtn": "Подключить уведомления в Telegram",
    "notif.testBtn": "Отправить тестовое уведомление",
    "notif.testSending": "Отправка проверки…",
    "notif.testOkFallback": "Тестовое уведомление отправлено в Telegram.",
    "notif.testErrFallback":
      "Не удалось отправить уведомление. Подключите бота и нажмите /start.",
    "notif.helperNote":
      "Чтобы бот мог писать вам, откройте его по кнопке выше и нажмите «Запустить» (/start).",

    "profile.accountsTitle": "Профили и вход через Telegram",
    "profile.newProfileBtn": "Новый профиль",
    "profile.newProfilePlaceholder": "Имя профиля",
    "profile.createAndSwitch": "Создать и переключиться",
    "profile.quickSwitch": "Быстрое переключение:",
    "profile.activeBadge": "Активен",
    "profile.selectBtn": "Выбрать",
    "profile.dataTitle": "Сводка наблюдений и управление данными",
    "profile.obsLabel": "Наблюдения",
    "profile.dbLabel": "База данных",
    "profile.mlLabel": "Модель рисков",
    "profile.mlLoading": "Загрузка…",
    "profile.resetDemo": "Сбросить демо",
    "profile.openDemo": "Открыть демо-профиль",
    "profile.logout": "Сменить профиль / Выйти",
    "profile.deleteBtn": "Удалить данные профиля",
    "profile.deleteConfirmText":
      "Удалить этот профиль, записи «Контекста дня», историю ассистента, назначения и анализы без возможности восстановления?",

    "tg.loginHeader": "Вход через аккаунт Telegram",
    "tg.noBotText":
      "Внутри Telegram Mini App вход выполняется автоматически. Для входа через обычный браузер привяжите домен к боту или используйте локальный профиль на устройстве.",
    "tg.localText":
      "Виджет входа @{bot} работает на публичном HTTPS-домене. На локальном адресе удобнее использовать профиль выше или демо-режим.",
    "tg.loadBtn": "Загрузить кнопку Telegram",
    "tg.widgetTitle": "Вход через Telegram",
    "tg.scriptFailed":
      "Виджет Telegram сейчас недоступен в сети браузера. Создайте профиль выше или откройте приложение в Telegram.",
    "tg.syncNote": "Синхронизирует единый профиль по вашему Telegram ID.",
  },

  en: {
    "nav.home": "Home",
    "nav.labs": "Labs",
    "nav.summary": "Summary",
    "nav.coach": "AI Assistant",
    "nav.profile": "Profile",

    "common.loading": "Loading MedLab…",
    "common.save": "Save",
    "common.saving": "Saving…",
    "common.close": "Close",
    "common.cancel": "Cancel",
    "common.add": "Add",
    "common.delete": "Delete",
    "common.edit": "Edit",
    "common.record": "Log",
    "common.hide": "Hide",
    "common.show": "Show",
    "common.copy": "Copy",
    "common.copied": "Copied",
    "common.refresh": "Refresh",
    "common.reset": "Reset",
    "common.language": "Language",
    "common.theme": "Appearance",
    "common.themeLight": "Light",
    "common.themeDark": "Dark",
    "common.themeLightFull": "Light theme",
    "common.themeDarkFull": "Dark theme",
    "common.toggleTheme": "Switch theme",
    "common.genderF": "Female",
    "common.genderM": "Male",
    "common.genderFShort": "F",
    "common.genderMShort": "M",
    "common.ageUnit": "y.o.",
    "common.yearsOld": "{age} y.o.",
    "common.bmiShort": "BMI",
    "common.bmiUnit": "kg/m²",
    "common.hoursShort": "h",
    "common.daysShort": "d",
    "common.weeksShort": "wk",
    "common.minShort": "min",
    "common.stepsShort": "steps",
    "common.demo": "Demo",
    "common.demoData": "Demo data",
    "common.demoProfile": "Demo profile",
    "common.personalProfile": "Personal profile",
    "common.footerDisclaimer":
      "Educational reference information only, not a medical diagnosis. Discuss results with your doctor",
    "common.requestError": "Request error ({status})",
    "common.langSwitched": "Language: {lang}",

    "bmi.below": "Below the standard reference range (18.5–24.9 kg/m²)",
    "bmi.normal": "Within the standard reference range (18.5–24.9 kg/m²)",
    "bmi.above": "Above the standard reference range (18.5–24.9 kg/m²)",

    "rhythm.gentle.title": "Gentle",
    "rhythm.gentle.subtitle": "Low-strain recovery and calm pace",
    "rhythm.standard.title": "Standard",
    "rhythm.standard.subtitle": "Steady everyday balance",
    "rhythm.intensive.title": "Intensive",
    "rhythm.intensive.subtitle": "Regular workouts and high energy",

    "auth.badge": "Adult reference ranges 18–50",
    "auth.heroTitle": "Calm everyday health tracking",
    "auth.heroSubtitle":
      "Daily Context log, 37-biomarker lab analysis, period summaries, NHANES risk estimates, and AI Assistant.",
    "auth.savedProfiles": "Saved profiles on this device",
    "auth.signIn": "Sign in",
    "auth.removeFromList": "Remove from list",
    "auth.demoHint":
      "Ready-to-explore sample with prefilled lab panels and daily history",
    "auth.demoMode": "Demo mode",
    "auth.newProfile": "New personal profile",
    "auth.ageRangePill": "Age: {min}–{max}",
    "auth.nameLabel": "Name",
    "auth.namePlaceholder": "Your name",
    "auth.genderLabel": "Sex (norms)",
    "auth.ageLabel": "Age (18–50)",
    "auth.ageAria": "Age",
    "auth.heightLabel": "Height, cm (optional)",
    "auth.heightPlaceholder": "e.g. 168",
    "auth.weightLabel": "Weight, kg (optional)",
    "auth.weightPlaceholder": "e.g. 60",
    "auth.showRhythm": "Customize daily rhythm (optional · Standard by default)",
    "auth.hideRhythm": "Hide daily rhythm settings",
    "auth.createBtn": "Create profile",
    "auth.creatingBtn": "Creating…",
    "auth.dbLabel": "Database:",
    "auth.webPwa": "Web / PWA",
    "auth.errEmptyName": "Enter your name to create a profile.",
    "auth.errAgeRange":
      "MedLab currently uses standard adult reference ranges for ages 18–50. Other age groups require dedicated clinical norms — 50+ support is planned for upcoming releases.",
    "auth.errMetrics":
      "Enter a valid height ({hMin}–{hMax} cm) and weight ({wMin}–{wMax} kg), or leave blank.",
    "auth.toastCreated": "Profile \"{name}\" created",
    "auth.toastSwitched": "Active profile: {name}",
    "auth.errSessionExpired": "Session for the selected profile has expired.",
    "auth.toastTgLogin": "Signed in via Telegram: {name}",
    "auth.toastDemoReset": "Demo data restored.",
    "auth.toastTzUpdated": "Timezone updated: {tz}",
    "auth.toastProfileSaved": "Profile saved",
    "auth.toastRhythmUpdated": "Daily rhythm updated",
    "auth.errProfileEmptyName": "Profile name cannot be empty.",
    "auth.toastSavedSphere": "{sphere}: saved",
    "auth.toastNutritionUnrec":
      "Nutrition saved · some items were not recognized",

    "sidebar.profile": "Profile",
    "sidebar.rhythm": "Daily rhythm",
    "sidebar.observationDays": "Tracked days",

    "home.rhythmPrefix": "Rhythm:",
    "home.dailyFocusTitle": "Daily Takeaway / Focus",
    "home.dailyFocusFallback":
      "Log any Daily Context card below — your daily takeaway updates right away.",
    "home.todayFactsPrefix": "Logged today:",
    "home.askCoachBtn": "Discuss with AI Assistant",
    "home.askCoachFallback":
      "Suggest a calm plan for the rest of today based on my check-ins and labs.",
    "home.panelBtn": "Panel \"{title}\"",

    "rings.title": "Daily Context",
    "rings.allFilled": "All 4 cards logged",
    "rings.filledCount": "Logged: {count} of 4",
    "rings.sleep": "Sleep",
    "rings.nutrition": "Nutrition",
    "rings.activity": "Movement",
    "rings.stress": "Stress",
    "rings.sleepEmpty": "Tap to log sleep duration",
    "rings.sleepNormal": "Slept well",
    "rings.recorded": "Logged",
    "rings.nutritionFluidOnly": "Fluids logged · meals not recorded",
    "rings.nutritionEmpty": "Tap to log meals and fluids",
    "rings.activityRecorded": "Logged today",
    "rings.activityEmpty": "Tap to select activity level",
    "rings.stressRecorded": "Logged today",
    "rings.stressEmpty": "Tap to log stress level",
    "rings.unrecognizedPrefix": "Not recognized:",

    "modal.sleepTitle": "How did you sleep?",
    "modal.nutritionTitle": "Nutrition & Fluids",
    "modal.activityTitle": "Movement",
    "modal.stressTitle": "Stress",
    "modal.sleepDuration": "Sleep duration",
    "modal.sleepDurationAria": "Sleep duration in hours",
    "modal.sleepZoneCritical": "Critical sleep deficit (< 5 h)",
    "modal.sleepZoneDeficit": "Short sleep (5–6.5 h)",
    "modal.sleepZoneNormal": "Normal (7+ h)",
    "modal.sleepFeatures": "Sleep notes (select any that apply)",
    "modal.sleepChip.ok": "Slept well",
    "modal.sleepChip.hard_to_fall_asleep": "Hard to fall asleep",
    "modal.sleepChip.night_waking": "Woke up at night",
    "modal.sleepChip.late_bedtime": "Late bedtime",
    "modal.sleepChip.noise_environment": "Noise / environment",

    "modal.mealsLoggedToday": "Logged today ({count}):",
    "modal.removeEntryAria": "Remove entry",
    "modal.addMealLabel": "Add a meal",
    "modal.addMealPlaceholder":
      "e.g. oatmeal with banana or lentil soup",
    "modal.unrecognizedAlert":
      "Could not recognize: \"{items}\" — please clarify the name so it counts in your summary.",
    "modal.recentMeals": "Recent entries (tap to add):",
    "modal.fluidTitle": "Daily fluid intake",
    "modal.fluidSubtitle": "water, tea, soups — excluding soda",
    "modal.hyd.under_1l": "Under 1 L",
    "modal.hyd.1_2l": "1–2 L",
    "modal.hyd.2_3l": "2–3 L",
    "modal.hyd.3l_plus": "3+ L",

    "modal.actLevelTitle": "Movement level today",
    "modal.act.minimal.label": "Minimal movement",
    "modal.act.minimal.guide": "mostly seated",
    "modal.act.short_walk.label": "Short walk",
    "modal.act.short_walk.guide": "15–25 min walking",
    "modal.act.active_day.label": "Active day",
    "modal.act.active_day.guide": "lots of walking, 7,000+",
    "modal.act.workout.label": "Workout",
    "modal.act.workout.guide": "sport, gym, running",
    "modal.workoutQuestion": "What did you do for your workout?",
    "modal.workoutPlaceholder":
      "e.g. football, strength training, run, swimming",
    "modal.intensityTitle": "Workout intensity",
    "modal.int.light": "Light",
    "modal.int.moderate": "Moderate",
    "modal.int.high": "High",
    "modal.noteOptional": "Note (optional)",
    "modal.actNotePlaceholder": "e.g. park walk, back mobility",
    "modal.stepsLabel": "Daily steps (optional):",
    "modal.stepsPlaceholder": "e.g. 8500",

    "modal.stressStateTitle": "How stressed were you today?",
    "modal.stress.calm": "Calm",
    "modal.stress.tension": "Moderate tension",
    "modal.stress.high_stress": "High stress",
    "modal.stress.exhaustion": "Exhaustion",
    "modal.stressReasonLabel": "What caused it? (optional)",
    "modal.stressReasonPlaceholder":
      "e.g. study, work, deadline, argument, short sleep",

    "orders.title": "Doctor's Orders",
    "orders.subtitle": "Restrictions and personal scheduled reminders",
    "orders.kindRegular": "Reminder",
    "orders.kindRestriction": "Restriction",
    "orders.placeholderRegular": "e.g. 10-min upper back stretch",
    "orders.placeholderRestriction":
      "e.g. Limit added sugar / alcohol in the evening",
    "orders.frequency": "Frequency:",
    "orders.everyDay": "Every day",
    "orders.everyOtherDay": "Every 2 days",
    "orders.onceWeek": "Once a week",
    "orders.everyNDays": "Every {n} days",
    "orders.customDays": "Custom days:",
    "orders.localTime": "Time (local):",
    "orders.remindTelegram": "Remind in Telegram",
    "orders.privateNote":
      "Works strictly as a personal reminder and is never sent to the AI Assistant.",
    "orders.restrictionNote":
      "Considered by the AI Assistant in nutrition and routine guidance.",
    "orders.restrictionsTitle": "Restrictions Memo",
    "orders.restrictionsSubtitle":
      "Considered by the AI Assistant in nutrition and routine guidance",
    "orders.removeRestrictionAria": "Remove restriction",
    "orders.noRestrictions": "No restrictions added yet.",
    "orders.regularListTitle": "Orders & Reminders List",
    "orders.privateBadge": "Private",
    "orders.regularListSubtitle":
      "Private reminder (including Telegram) · excluded from AI Assistant prompts",
    "orders.dueNow": "Due now",
    "orders.done": "Completed",
    "orders.removeOrderAria": "Remove reminder",
    "orders.reminderOn": "Reminder on",
    "orders.reminderOff": "Reminder off",
    "orders.markDone": "Mark done",
    "orders.noRegular":
      "No reminders yet. Click \"Add\" to set a schedule.",
    "orders.fallbackDisclaimer":
      "The app does not prescribe treatment and does not replace medical advice.",

    "ml.loadingTitle": "Statistical Deficiency Estimates (NHANES)",
    "ml.loadingText": "Calculating from profile data…",
    "ml.title": "Deficiency Probability Estimate",
    "ml.tooltipAria": "Explanation of NHANES statistical probability",
    "ml.tooltipFallback":
      "This percentage is a statistical probability from the CDC NHANES population dataset (a hint on what to check in a lab), not a medical diagnosis.",
    "ml.cohortSubtitle": "CDC NHANES 2017–2018 population cohort",
    "ml.level.elevated": "Elevated probability",
    "ml.level.moderate": "Moderate probability",
    "ml.level.low": "Low probability",
    "ml.thresholdLine":
      "Model lab threshold: {threshold} · cohort baseline rate: {baseline}",
    "ml.shapHeader": "Model factor contributions (Linear SHAP · ROC-AUC {auc}):",
    "ml.aboveBaseline": "Above baseline",
    "ml.belowBaseline": "Below baseline",
    "ml.showFactors": "Factor breakdown",
    "ml.hideFactors": "Hide breakdown",
    "ml.toPanel": "Go to \"{title}\"",
    "ml.panel.energy_iron": "Energy & Iron",
    "ml.panel.sleep_stress_thyroid": "Sleep, Stress & Thyroid",
    "ml.ferritinMalePrefix": "Ferritin: ",
    "ml.ferritinMaleFallback":
      "the NHANES 2017–2018 model is validated for female cohorts (ages 12–49) only; for men, iron stores are evaluated directly via blood testing.",
    "ml.lifestyleTitle": "Lifestyle Context",
    "ml.lifestyleSubtitle": "Diary & profile facts (separate from ML)",
    "ml.methodNoteTitle": "Not a diagnosis · NHANES methodology",

    "labs.title": "Lab Results",
    "labs.normsBadge": "Norms: 18–50 y.o.",
    "labs.ethicalTitle": "You don't need to test everything",
    "labs.ethicalText":
      "The app works even with 0 labs, and any single existing lab sheet makes your insights more precise. MedLab never orders tests instead of a doctor.",
    "labs.uploadBtn": "Upload photo or PDF",
    "labs.parsingBtn": "Processing…",
    "labs.textBtn": "Text",
    "labs.demo1": "Demo 1",
    "labs.demo2": "Demo 2",
    "labs.parsingNotice": "Parsing markers in memory…",
    "labs.textPlaceholder":
      "e.g. ferritin 14, magnesium 0.62, TSH 4.8, vitamin D 18",
    "labs.checkTextBtn": "Parse text",
    "labs.catalogBtn": "Reference ({count} markers) & sources",
    "labs.privacyNote":
      "Processed strictly in RAM with no files saved to disk. Reference sources (ages 18–50): Tietz, Henry's, NIH MedlinePlus, WHO, MoH RK.",
    "labs.fileTooLarge":
      "File exceeds size limit (images up to 10 MB, PDF up to 15 MB).",
    "labs.fileReadError": "Could not read the selected file.",
    "labs.errInvalidNumber":
      "Enter a valid numeric value for the marker (e.g. 24.5).",
    "labs.errNoMarkers": "Enter at least one valid marker value before saving.",
    "labs.toastSaved": "Labs saved ({count} markers)",
    "labs.toastCopied": "Lab summary copied",
    "labs.toastRuleAdded": "Added to restrictions memo",
    "labs.toastRetestSaved": "Follow-up retest date updated",
    "labs.toastRetestReset": "Reference observation interval restored",
    "labs.draftBadge": "Manual review",
    "labs.draftTitle": "Verify values before saving",
    "labs.draftDateLabel": "Test date:",
    "labs.draftEmpty": "Add the markers you need using the selector below.",
    "labs.normPrefix": "Ref:",
    "labs.removeMarkerAria": "Remove",
    "labs.addManualLabel": "Add a marker from reference list:",
    "labs.loading": "Loading saved lab results…",
    "labs.noLabsTitle": "No saved lab results yet",
    "labs.noLabsText":
      "Upload an existing lab sheet or try \"Demo 1 / Demo 2\" on the left to preview.",
    "labs.panelsTitle": "Four Life Panels",
    "labs.panelsSubtitle":
      "Click a panel card to expand its overview and biomarkers",
    "labs.submittedTotal": "Submitted: {count}",
    "labs.statusEmpty": "Not uploaded yet",
    "labs.statusDeviations": "Out of range: {count}",
    "labs.statusNormal": "All within range",
    "labs.openMarkers": "Markers",
    "labs.collapse": "Collapse",
    "labs.panelEmptyText":
      "No markers from this panel have been uploaded yet. No special test is required — the system recognizes them automatically if present on your lab sheet.",
    "labs.roleLifestyle": "AI Assistant",
    "labs.roleClinical": "For doctor",
    "labs.scaleLow": "Low",
    "labs.scaleHigh": "High",
    "labs.retestShort": "retest ~{weeks} wk",
    "labs.prevPrefix": "prev",
    "labs.src.pdf_text": "PDF",
    "labs.src.pdf_vision": "PDF scan",
    "labs.src.image": "Photo",
    "labs.src.text": "Text",
    "labs.src.demo": "Demo",
    "labs.src.draft": "Draft",
    "labs.drawerDoctorTitle": "Basic Checkup (for doctor)",
    "labs.drawerDoctorCount": "Logged: {submitted} of {total}",
    "labs.drawerDoctorSub": "Liver, kidneys, protein",
    "labs.drawerDoctorExplain":
      "Liver and kidney panels, protein metabolism, and platelets are evaluated by a physician in person. The AI Assistant never attempts dietary fixes for them and only surfaces deviations in your lab summary.",
    "labs.drawerDoctorEmpty": "No markers in this section yet:",
    "labs.drawerCoachTitle": "Used in Routine & Assistant",
    "labs.drawerCoachCount": "Active focuses: {count}",
    "labs.drawerCoachSub": "Lifestyle overview",
    "labs.drawerCoachHeader": "Active in Daily Routine & AI Assistant",
    "labs.drawerCoachDesc":
      "Lifestyle biomarkers that inform the AI Assistant's practical guidance.",
    "labs.drawerCoachEmptyWithLabs":
      "Your uploaded lifestyle markers are within range — the AI Assistant currently focuses on your daily rhythm and check-ins.",
    "labs.drawerCoachEmptyNoLabs":
      "Once you save a lab sheet, tailored lifestyle focuses (iron, vitamin D, magnesium, glucose, lipids) will appear here.",
    "labs.addRuleBtn": "Pin to restrictions",
    "labs.ruleAddedBtn": "Added to memo",
    "labs.drawerCompareTitle": "Before / After",
    "labs.drawerCompareCount": "Tracked: {count} markers",
    "labs.drawerCompareSub": "Trends over time",
    "labs.drawerCompareHeader": "Before / After — Marker Dynamics",
    "labs.drawerCompareDesc":
      "Between your two latest test dates, {improved} of {total} markers improved or moved closer to range.",
    "labs.drawerCompareEmpty":
      "Once you save lab results from two different dates, your comparison will appear here.",

    "retest.title": "Retest Tracker",
    "retest.whyAria": "Why this retest interval",
    "retest.targetPrefix": "target",
    "retest.doctorDateBadge": "(doctor's date)",
    "retest.setDoctorDateBtn": "Set doctor's retest date",
    "retest.doctorDateLabel": "Doctor's date ({scope}):",
    "retest.allScope": "all deviations",
    "retest.saveDateBtn": "Save date",
    "retest.takenPrefix": "Tested",
    "retest.dateBtn": "Date",
    "retest.whyTimingPrefix": "Why ~{weeks} wk:",
    "retest.whyPurposePrefix": "Why retest:",
    "retest.prepTitle": "Routine trends since test date ({date})",
    "retest.prepSleep": "Sleep",
    "retest.prepCalmDays": "Calm days",
    "retest.prepActivity": "Movement",
    "retest.prepNutrition": "Nutrition",
    "retest.clinicalTitle": "Clinical Markers (for doctor review)",
    "retest.clinicalWhyAria": "Why lifestyle plans are disabled here",
    "labs.pictureTitle": "Lab Summary",
    "labs.pictureDatePrefix": "from",
    "labs.bottomCatalogBtn":
      "All {count} markers & clinical sources (ages 18–50)",

    "catalog.title": "Reference: {count} Markers & Clinical Sources",
    "catalog.adultBadge": "Adult norms: 18–50",
    "catalog.refFallback":
      "Reference ranges are based on standard adult norms for ages 18–50, adjusted for biological sex.",
    "catalog.legendLifestyle": "— used in daily routine and AI Assistant",
    "catalog.legendClinical": "— included in doctor summary only",
    "catalog.sourcesTitle": "Clinical Reference Sources (ages 18–50, sex-specific)",
    "catalog.profilePrefix": "Profile:",
    "catalog.norm1850": "Ref (18–50):",
    "catalog.footerNote":
      "You don't need the full panel — any markers on your lab sheet are recognized",
    "catalog.understoodBtn": "Close",

    "summary.title": "Summary",
    "summary.copyAria": "Copy period summary",
    "summary.toastCopied": "Period summary copied",
    "summary.period.7": "7d",
    "summary.period.30": "30d",
    "summary.period.90": "90d",
    "summary.period.180": "6 mo",
    "summary.period.365": "1 yr",
    "summary.period.all": "All time",
    "summary.loading": "Loading period summary…",
    "summary.emptyTitle": "No records for this period yet",
    "summary.emptyText":
      "Log sleep, nutrition, movement, and stress on the Home tab — charts and patterns will appear here after your first entries.",
    "summary.stressCardTitle": "Stress & Day Balance",
    "summary.stressCardDesc":
      "Share of days across 4 stress levels and their calendar distribution.",
    "summary.daysRated": "Days rated: {count}",
    "summary.stressTriggersTitle": "Frequent stress triggers",
    "summary.calendarTitle": "Tracking Calendar",
    "summary.calendarLastDays": "last {count} d",
    "summary.stressNoRating": "No stress rating",
    "summary.noRecord": "No entry",
    "summary.sleepCardTitle": "Sleep",
    "summary.sleepCardDesc":
      "Daily sleep duration in three clinical zones: normal (7+ h), short sleep (5–6.5 h), and critical deficit (< 5 h).",
    "summary.sleepAvg": "Average:",
    "summary.sleepCriticalPill": "Critical deficit: {count} ({pct}%)",
    "summary.sleepSvgAria": "Daily sleep duration chart across three zones",
    "summary.sleepFeaturesTitle": "Sleep patterns from logs",
    "summary.sleepNoDisruptions":
      "No sleep disruptions logged — \"Slept well\" ({count} nights).",
    "summary.sleepEmpty": "No sleep entries recorded in this period.",
    "summary.nutritionCardTitle": "Nutrition & Fluids",
    "summary.nutritionCardDesc":
      "Days each food category appeared in your log and average daily fluid intake.",
    "summary.fluidPill": "Fluids: {val}",
    "summary.fluidByDays": "Fluids by day",
    "summary.frequentDishes": "Frequent meals:",
    "summary.activityCardTitle": "Movement & Workouts",
    "summary.activityCardDesc":
      "Day breakdown across 4 movement levels and workout counts by intensity.",
    "summary.workoutsPill": "Workouts: {count}",
    "summary.workoutsIntensity": "Workouts by intensity",
    "summary.totalCount": "total {count}",
    "summary.rhythmCardTitle": "Weekly Rhythm",
    "summary.rhythmCardDesc":
      "Bar height shows average sleep hours for each weekday; color shows the dominant stress level.",
    "summary.rhythmTooltip":
      "{day}: avg sleep {sleep} · {stress} ({count} d)",
    "summary.rhythmNoData": "{day}: no data",
    "summary.rhythmLegendHeight": "Height = avg sleep",
    "summary.highlightsTitle": "Key Highlights",
    "summary.highlightsSubtitle": "Systemic patterns for the selected period",
    "summary.highlightsEmpty":
      "Systemic patterns appear after 3–5 days of tracking.",

    "coach.title": "MedLab AI Assistant",
    "coach.subtitle":
      "Sleep, nutrition, habits, safe supplement forms, and lab overview",
    "coach.contextBtn": "Profile context used ({count})",
    "coach.startersTitle": "Quick prompts:",
    "coach.clearBtn": "Clear chat",
    "coach.loading": "Loading conversation & context…",
    "coach.welcomeTitle": "Ask in your own words",
    "coach.welcomeText":
      "Ask about safe supplement forms based on your labs, how habits affect sleep, recovery tips, or a simple home dinner recipe.",
    "coach.emergencyBadge": "Emergency · 103 / 112",
    "coach.offTopicBadge": "Health only",
    "coach.profileBadge": "Personalized",
    "coach.contextUsedPrefix": "Used:",
    "coach.typing": "AI Assistant is preparing a reply for your profile…",
    "coach.inputPlaceholder":
      "Sleep, nutrition, supplements, habits, labs, or a recipe…",
    "coach.sendBtn": "Send",
    "coach.disclaimer":
      "AI Assistant does not diagnose conditions or prescribe treatment",

    "profile.personalTitle": "Personal Details & Body Metrics",
    "profile.normsBadge": "Norms {min}–{max}",
    "profile.nameLabel": "Name:",
    "profile.genderLabel": "Sex (for lab norms & NHANES):",
    "profile.ageLabel": "Age (18–50):",
    "profile.heightLabel": "Height, cm (optional):",
    "profile.weightLabel": "Weight, kg (optional):",
    "profile.bmiTitle": "Body Mass Index (weight / height²)",
    "profile.bmiEmptyHint":
      "Add height and weight to calculate BMI for lab summaries and AI Assistant context.",
    "profile.allergiesLabel": "Allergies or dietary restrictions:",
    "profile.allergiesPlaceholder": "e.g. lactose, peanuts (or leave blank)",
    "profile.saveBtn": "Save profile",
    "profile.rhythmTitle": "Daily Rhythm",
    "profile.rhythmHint": "Used in Daily Focus and AI Assistant",
    "profile.rhythmTarget":
      "{subtitle}. Movement target: {min} min or {steps} steps.",
    "profile.themeLabel": "Theme:",
    "profile.langLabel": "App, AI Assistant & Notification Language:",
    "profile.tzLabel": "Timezone:",

    "notif.title": "Telegram Notifications",
    "notif.subtitle":
      "Delivered via @{bot} in your profile's local timezone",
    "notif.linked": "Telegram linked",
    "notif.notLinked": "Not linked",
    "notif.ordersTitle": "Doctor's orders",
    "notif.ordersSub": "Personal reminders on your chosen schedule",
    "notif.ordersAria": "Doctor's orders notifications",
    "notif.ordersOn": "Order reminders enabled",
    "notif.ordersOff": "Order reminders disabled",
    "notif.retestTitle": "Lab retest reminders",
    "notif.retestSub": "Automatically 3 days before and on the target date",
    "notif.retestAria": "Lab retest notifications",
    "notif.retestOn": "Retest reminders enabled",
    "notif.retestOff": "Retest reminders disabled",
    "notif.eveningTitle": "Evening Daily Context",
    "notif.eveningSub": "Gentle nudge if today's check-in is still empty",
    "notif.eveningAria": "Evening Daily Context reminder",
    "notif.eveningOn": "Evening reminder enabled",
    "notif.eveningOff": "Evening reminder disabled",
    "notif.eveningTimeLabel": "Evening reminder time:",
    "notif.eveningTimeToast": "Reminder time: {time}",
    "notif.connectBtn": "Connect Telegram Notifications",
    "notif.testBtn": "Send test notification",
    "notif.testSending": "Sending test…",
    "notif.testOkFallback": "Test notification sent to Telegram.",
    "notif.testErrFallback":
      "Could not send notification. Connect the bot and press /start.",
    "notif.helperNote":
      "To let the bot message you, open it using the button above and press Start (/start).",

    "profile.accountsTitle": "Profiles & Telegram Login",
    "profile.newProfileBtn": "New profile",
    "profile.newProfilePlaceholder": "Profile name",
    "profile.createAndSwitch": "Create & switch",
    "profile.quickSwitch": "Quick switch:",
    "profile.activeBadge": "Active",
    "profile.selectBtn": "Select",
    "profile.dataTitle": "Tracking Overview & Data Management",
    "profile.obsLabel": "Tracked",
    "profile.dbLabel": "Database",
    "profile.mlLabel": "Risk model",
    "profile.mlLoading": "Loading…",
    "profile.resetDemo": "Reset demo data",
    "profile.openDemo": "Open demo profile",
    "profile.logout": "Switch profile / Sign out",
    "profile.deleteBtn": "Delete profile data",
    "profile.deleteConfirmText":
      "Permanently delete this profile, Daily Context logs, AI Assistant history, orders, and lab results?",

    "tg.loginHeader": "Sign in with Telegram",
    "tg.noBotText":
      "Inside Telegram Mini App sign-in happens automatically. For regular browsers, link a domain to the bot or use a local profile on this device.",
    "tg.localText":
      "The @{bot} login widget works on a public HTTPS domain. On localhost, use a local profile above or Demo mode.",
    "tg.loadBtn": "Load Telegram button",
    "tg.widgetTitle": "Sign in with Telegram",
    "tg.scriptFailed":
      "Telegram widget is currently unreachable in this browser network. Create a profile above or open the app in Telegram.",
    "tg.syncNote": "Syncs one unified profile via your Telegram ID.",
  },
};

export function translate(lang, key, vars) {
  const lk = normalizeLang(lang);
  const dict = TRANSLATIONS[lk] || TRANSLATIONS.kk;
  let text = dict[key] ?? TRANSLATIONS.kk[key] ?? TRANSLATIONS.ru[key] ?? key;
  if (vars && typeof vars === "object") {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v ?? ""));
    }
  }
  return text;
}

export function formatDecimalByLang(val, lang) {
  if (val === null || val === undefined || val === "") return "—";
  const str = String(val);
  return normalizeLang(lang) === "en" ? str.replace(",", ".") : str.replace(".", ",");
}

export function formatObservationDaysByLang(days, lang) {
  const n = Math.max(0, Number(days) || 0);
  const lk = normalizeLang(lang);
  if (lk === "kk") {
    return `${n} күн бақылау`;
  }
  if (lk === "en") {
    return n === 1 ? "1 tracked day" : `${n} tracked days`;
  }
  const mod100 = n % 100;
  const mod10 = n % 10;
  let word = "дней наблюдений";
  if (mod100 < 11 || mod100 > 14) {
    if (mod10 === 1) word = "день наблюдений";
    else if (mod10 >= 2 && mod10 <= 4) word = "дня наблюдений";
  }
  return `${n} ${word}`;
}

export function formatBmiNoteByLang(bmi, lang) {
  if (bmi === null || bmi === undefined || Number.isNaN(Number(bmi))) return "";
  const num = Number(bmi);
  if (num < 18.5) return translate(lang, "bmi.below");
  if (num < 25.0) return translate(lang, "bmi.normal");
  return translate(lang, "bmi.above");
}

export function formatIntervalLabelByLang(days, lang) {
  const n = Number(days) || 1;
  if (n === 1) return translate(lang, "orders.everyDay");
  if (n === 2) return translate(lang, "orders.everyOtherDay");
  if (n === 7) return translate(lang, "orders.onceWeek");
  return translate(lang, "orders.everyNDays", { n });
}

export function getLangNativeName(code) {
  const found = LANG_OPTIONS.find((item) => item.code === normalizeLang(code));
  return found ? found.native : "Қазақша";
}

const LangContext = createContext({
  lang: DEFAULT_LANG,
  setLang: () => {},
  t: (key, vars) => translate(DEFAULT_LANG, key, vars),
  formatDecimal: (val) => formatDecimalByLang(val, DEFAULT_LANG),
  formatObservationDays: (days) => formatObservationDaysByLang(days, DEFAULT_LANG),
  formatBmiNote: (bmi) => formatBmiNoteByLang(bmi, DEFAULT_LANG),
  formatIntervalLabel: (days) => formatIntervalLabelByLang(days, DEFAULT_LANG),
});

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(() => getInitialLang());

  const setLang = useCallback((nextLang) => {
    const normalized = normalizeLang(nextLang);
    setLangState(normalized);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, normalized);
    } catch {
      // ignore storage errors
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = normalized;
    }
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const value = useMemo(
    () => ({
      lang,
      setLang,
      t: (key, vars) => translate(lang, key, vars),
      formatDecimal: (val) => formatDecimalByLang(val, lang),
      formatObservationDays: (days) => formatObservationDaysByLang(days, lang),
      formatBmiNote: (bmi) => formatBmiNoteByLang(bmi, lang),
      formatIntervalLabel: (days) => formatIntervalLabelByLang(days, lang),
    }),
    [lang, setLang]
  );

  return React.createElement(LangContext.Provider, { value }, children);
}

export function useLang() {
  return useContext(LangContext);
}

/**
 * Единый переключатель языков в строгом порядке: ҚАЗ · РУС · ENG (kk → ru → en).
 */
export function LanguageSwitcher({
  value,
  onChange,
  disabled = false,
  compact = false,
  fullWidth = false,
}) {
  const { lang, setLang } = useLang();
  const activeLang = normalizeLang(value || lang);

  function handleSelect(code) {
    if (disabled || code === activeLang) return;
    if (typeof onChange === "function") {
      onChange(code);
    } else {
      setLang(code);
    }
  }

  return React.createElement(
    "div",
    {
      role: "group",
      "aria-label": "ҚАЗ · РУС · ENG",
      className: `${
        fullWidth ? "grid grid-cols-3 w-full" : "inline-flex"
      } rounded-xl bg-app-subtle border border-app-line p-0.5 shrink-0`,
    },
    LANG_OPTIONS.map((opt) => {
      const active = activeLang === opt.code;
      return React.createElement(
        "button",
        {
          key: opt.code,
          type: "button",
          disabled,
          "aria-pressed": active,
          title: opt.native,
          onClick: () => handleSelect(opt.code),
          className: `tactile-btn rounded-lg font-semibold transition-colors ${
            compact ? "px-2 py-1 text-[10px]" : "px-2.5 py-1 text-[11px]"
          } ${
            active
              ? "bg-app-card text-brand border border-app-line shadow-sm"
              : "text-ink-muted hover:text-ink border border-transparent"
          }`,
        },
        opt.short
      );
    })
  );
}
