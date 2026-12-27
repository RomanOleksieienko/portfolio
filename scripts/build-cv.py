#!/usr/bin/env python3
"""One source for the resume. Writes cv/*.html, cv/*.pdf and the CV_I18N block in index.html.
Run from the site folder: python3 scripts/build-cv.py"""
import json, re, subprocess, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
COURSES = [('Google UX Design Certificate', 'Coursera, 2023'), ("User Experience: The Beginner's Guide", 'Interaction Design Foundation, 2023'),
           ('UX Research &amp; Usability Testing', 'Interaction Design Foundation, 2023'), ('Foundations of Project Management', 'Google, 2023'),
           ('Webflow Masterclass', 'Flux Academy, 2022'), ('Responsive Web Design', 'freeCodeCamp, 2022')]
SITE, FLIP = 'https://oleksieienko.com', 'https://coinflip-wallet.vercel.app'

RECS = [
  ['He turns rough ideas into clean, on-brand UX/UI and creatives … I keep coming back to him for new projects and recommend him without hesitation.', 'Davide Cervetto, Co-founder, Superteam Italia'],
  ['I can hand him a task and trust him to deliver quality work on time without needing to follow up.', 'Dmytro Mushtrenko, Product Designer, direct manager'],
]
CV = {
 'en': dict(
  name='Roman Oleksieienko', title='Product &amp; UI Designer', download='Download', hint='PDF · text-based, ATS-safe.',
  location='Ghent, Belgium', badge='Work permit for Belgium and the EU',
  labels=dict(summary='Summary', experience='Work experience', projects='Own projects', skills='Skills', education='Education', courses='Courses', recs='Recommendations', languages='Languages'),
  summary='Product and UI designer with 5+ years in fintech, SaaS and Web3. I came to Nexa Agency as a junior and became Lead Designer there. Now I design the Argentine site of YouHodler together with a second designer, from the first idea to the page in production. In my own projects I also build what I design, with AI tools. I live in Ghent, have a work permit for Belgium and the EU, and look for a role in Belgium. I am also open to remote work.',
  stats=[['2–3×', 'faster design production with AI tools and templates'], ['4 hours', 'for a Webflow landing page. It used to take 1 day'], ['~60%', 'less manual work for the acquisition team'], ['20M+', 'users of a Telegram Mini App I worked on']],
  experience=[
   dict(company='YouHodler', role='Web &amp; Graphic Designer', date='May 2024 – Present · Montenegro · Remote', about='Fintech platform for crypto loans and yield products.', bullets=[
    'Design youhodler.ar, the site for Argentina, together with a second designer: home, exchange, CVU and QR payment pages',
    'Worked on the previous youhodler.com in Webflow (CMS, blog, many languages), then took part in the move to custom code',
    'Design and A/B test ad banners for Meta and other channels, and follow the metrics with the acquisition team',
    'Make brand books and guidelines, and explain to contractors how to work with the design system',
    "Built Make and Zapier automations and a CMS bot that solved Webflow's import limits",
    'Designed landing and event pages, dashboards, app store screens, animations and 3D campaign art for the EU, LATAM and other markets']),
   dict(company='Nexa Agency', role='Lead Designer, joined as Junior', date='Jul 2021 – May 2024 · Germany · Remote', about='Software agency for Web3 and Telegram Mini Apps, a team of 10.', bullets=[
    'Joined as a junior and became Lead Designer. Led two junior designers: tasks, briefs, deadlines and training',
    'Worked on 12+ client products, from research and wireframes to UI and developer handoff',
    'Designed Telegram Mini Apps, one of which reached 20M+ users',
    'Designed a large onboarding flow, referral systems, SaaS dashboards, landing pages and marketing sites for the EU market'])],
  projects=[
   ['Homeletter, 2026', 'A tool for finding a rental home in Belgium: it writes the letter for each home and tracks the answers. Product, design direction, brand and website. Code written with Claude. Working build, before the public launch.', ''],
   ['CoinFlip, 2024 and 2026', 'A crypto wallet concept, rebuilt as a live web app with a 3D coin game, a note board and an admin page.', FLIP],
   ['Design Scout, 2026', 'A private library of 4,878 websites, collected automatically and sorted by subject, colour and style.', ''],
   ['Maison Vael, 2026', 'A concept fashion store: brand, art direction with AI photography, and a full Next.js storefront.', '']],
  skills=[
   ['Design', 'Product design, UX/UI, user flows, wireframes, prototypes, design systems, responsive design, usability testing, accessibility (WCAG), branding, app store and ad creatives'],
   ['Tools', 'Figma, Webflow, Framer, Photoshop, Illustrator, After Effects (basic), Blender (basic), Notion, Miro'],
   ['AI and automation', 'Claude Code, ChatGPT, Cursor, Midjourney, Make, Zapier, API workflows'],
   ['Development with AI tools', 'HTML, CSS, JavaScript, Next.js, Node.js, Vercel, Git']],
  education=dict(inst='Odessa National Maritime University', date='Sep 2020 – Mar 2024', major='Bachelor’s degree'),
  languages=['Ukrainian — Native', 'Russian — Native', 'English — B2, Upper-Intermediate', 'Norwegian — B1, Intermediate', 'Dutch — A1, learning']),
 'nl': dict(
  name='Roman Oleksieienko', title='Product &amp; UI Designer', download='Downloaden', hint='PDF · op tekst gebaseerd, ATS-veilig.',
  location='Gent, België', badge='Werkvergunning voor België en de EU',
  labels=dict(summary='Profiel', experience='Werkervaring', projects='Eigen projecten', skills='Vaardigheden en tools', education='Opleiding', courses='Cursussen', recs='Aanbevelingen', languages='Talen'),
  summary='Product- en UI-designer met 5+ jaar ervaring in fintech, SaaS en Web3. Ik begon bij Nexa Agency als junior en werd er Lead Designer. Nu ontwerp ik samen met een tweede designer de Argentijnse site van YouHodler, van het eerste idee tot de pagina in productie. In mijn eigen projecten bouw ik ook wat ik ontwerp, met AI-tools. Ik woon in Gent, heb een werkvergunning voor België en de EU en zoek een functie in België. Ik sta ook open voor remote werk.',
  stats=[['2–3×', 'snellere designproductie met AI-tools en templates'], ['4 uur', 'voor een landingspagina in Webflow. Vroeger 1 dag'], ['~60%', 'minder handmatig werk voor het acquisitieteam'], ['20M+', 'gebruikers van een Telegram Mini App waaraan ik werkte']],
  experience=[
   dict(company='YouHodler', role='Web &amp; Graphic Designer', date='Mei 2024 – Heden · Montenegro · Remote', about='Fintechplatform voor cryptoleningen en yield-producten.', bullets=[
    "Ontwerp samen met een tweede designer youhodler.ar, de site voor Argentinië: home, exchange, CVU en de pagina voor QR-betalingen",
    'Werkte aan de vorige youhodler.com in Webflow (CMS, blog, veel talen) en daarna mee aan de overstap naar eigen code',
    'Ontwerp en A/B-test advertentiebanners voor Meta en andere kanalen en volg de cijfers met het acquisitieteam',
    'Maak brandbooks en richtlijnen en leg externe partners uit hoe ze met het design system werken',
    'Bouwde automatiseringen in Make en Zapier en een CMS-bot die de importlimieten van Webflow oploste',
    "Ontwierp landings- en eventpagina's, dashboards, app-storebeelden, animaties en 3D-campagnebeelden voor de EU, LATAM en andere markten"]),
   dict(company='Nexa Agency', role='Lead Designer, begonnen als Junior', date='Jul 2021 – Mei 2024 · Duitsland · Remote', about='Softwarebureau voor Web3 en Telegram Mini Apps, een team van 10.', bullets=[
    'Begon als junior en werd Lead Designer. Begeleidde twee junior designers: taken, briefings, deadlines en training',
    'Werkte aan 12+ producten van klanten, van onderzoek en wireframes tot UI en overdracht aan developers',
    'Ontwierp Telegram Mini Apps, waarvan één 20M+ gebruikers bereikte',
    "Ontwierp een grote onboardingflow, referralsystemen, SaaS-dashboards, landingspagina's en marketingsites voor de EU-markt"])],
  projects=[
   ['Homeletter, 2026', 'Een tool om een huurwoning in België te vinden: hij schrijft de brief voor elke woning en volgt de antwoorden op. Product, designrichting, merk en website. Code geschreven met Claude. Werkende versie, vóór de publieke lancering.', ''],
   ['CoinFlip, 2024 en 2026', 'Een concept voor een cryptowallet, opnieuw gebouwd als live webapp met een 3D-muntspel, een notitiebord en een adminpagina.', FLIP],
   ['Design Scout, 2026', 'Een privébibliotheek van 4.878 websites, automatisch verzameld en gesorteerd op onderwerp, kleur en stijl.', ''],
   ['Maison Vael, 2026', 'Een conceptwinkel voor mode: merk, art direction met AI-fotografie en een volledige webshop in Next.js.', '']],
  skills=[
   ['Design', 'Productdesign, UX/UI, user flows, wireframes, prototypes, design systems, responsive design, usability testing, toegankelijkheid (WCAG), branding, beelden voor app stores en advertenties'],
   ['Tools', 'Figma, Webflow, Framer, Photoshop, Illustrator, After Effects (basis), Blender (basis), Notion, Miro'],
   ['AI en automatisering', 'Claude Code, ChatGPT, Cursor, Midjourney, Make, Zapier, API-workflows'],
   ['Development met AI-tools', 'HTML, CSS, JavaScript, Next.js, Node.js, Vercel, Git']],
  education=dict(inst='Odessa National Maritime University', date='Sep 2020 – Mrt 2024', major='Bachelordiploma'),
  languages=['Oekraïens — Moedertaal', 'Russisch — Moedertaal', 'Engels — B2', 'Noors — B1', 'Nederlands — A1, ik leer het nu']),
 'ru': dict(
  name='Роман Олексиенко', title='Продуктовый и UI-дизайнер', download='Скачать', hint='PDF · текстовый, совместим с ATS.',
  location='Гент, Бельгия', badge='Разрешение на работу в Бельгии и ЕС',
  labels=dict(summary='Профиль', experience='Опыт работы', projects='Свои проекты', skills='Навыки и инструменты', education='Образование', courses='Курсы', recs='Рекомендации', languages='Языки'),
  summary='Продуктовый и UI-дизайнер, 5+ лет в финтехе, SaaS и Web3. В Nexa Agency пришёл джуном и стал лид-дизайнером. Сейчас вместе со вторым дизайнером делаю аргентинский сайт YouHodler, от первой идеи до страницы в продакшене. В своих проектах не только рисую, но и собираю продукт с помощью AI-инструментов. Живу в Генте, есть разрешение на работу в Бельгии и ЕС, ищу работу в Бельгии, рассматриваю и удалёнку.',
  stats=[['2–3×', 'быстрее дизайн-производство с AI-инструментами и шаблонами'], ['4 часа', 'на лендинг в Webflow. Раньше уходил 1 день'], ['~60%', 'минус ручной работы у команды acquisition'], ['20M+', 'пользователей у Telegram Mini App, над которым я работал']],
  experience=[
   dict(company='YouHodler', role='Веб- и графический дизайнер', date='Май 2024 – по настоящее время · Черногория · Удалённо', about='Финтех-платформа: криптокредиты и доходные продукты.', bullets=[
    'Вместе со вторым дизайнером делаю youhodler.ar, сайт для Аргентины: главная, обмен, CVU и страница оплаты по QR',
    'Работал над прежним youhodler.com на Webflow (CMS, блог, много языков), потом участвовал в переезде на свой код',
    'Делаю рекламные баннеры для Meta и других каналов, провожу A/B-тесты и слежу за метриками вместе с командой acquisition',
    'Делаю брендбуки и гайдлайны, объясняю подрядчикам, как работать с дизайн-системой',
    'Собрал автоматизации в Make и Zapier и CMS-бота, который обошёл ограничения импорта Webflow',
    'Делал лендинги, страницы событий, дашборды, экраны для App Store, анимации и 3D-графику кампаний для ЕС, Латинской Америки и других рынков']),
   dict(company='Nexa Agency', role='Лид-дизайнер, начинал джуном', date='Июль 2021 – Май 2024 · Германия · Удалённо', about='Агентство разработки: Web3 и Telegram Mini Apps, команда из 10 человек.', bullets=[
    'Пришёл джуном и стал лид-дизайнером. Вёл двух джунов: задачи, ТЗ, сроки и обучение',
    'Работал над 12+ продуктами клиентов, от исследований и вайрфреймов до UI и передачи разработчикам',
    'Проектировал Telegram Mini Apps, аудитория одного из них 20M+ пользователей',
    'Делал большой онбординг, реферальные системы, SaaS-дашборды, лендинги и маркетинговые сайты для рынка ЕС'])],
  projects=[
   ['Homeletter, 2026', 'Сервис для поиска аренды в Бельгии: пишет письмо для каждого жилья и следит за ответами. Продукт, направление дизайна, бренд и сайт. Код написан вместе с Claude. Рабочая версия, до публичного запуска.', ''],
   ['CoinFlip, 2024 и 2026', 'Концепт криптокошелька, пересобранный в живое веб-приложение: 3D-игра с монетой, доска заметок и админка.', FLIP],
   ['Design Scout, 2026', 'Закрытая библиотека из 4 878 сайтов, которая собирается автоматически и сортируется по теме, цвету и стилю.', ''],
   ['Maison Vael, 2026', 'Концепт магазина одежды: бренд, арт-дирекшн с AI-фотографией и полноценная витрина на Next.js.', '']],
  skills=[
   ['Дизайн', 'Продуктовый дизайн, UX/UI, пользовательские сценарии, вайрфреймы, прототипы, дизайн-системы, адаптивный дизайн, юзабилити-тесты, доступность (WCAG), брендинг, графика для магазинов приложений и рекламы'],
   ['Инструменты', 'Figma, Webflow, Framer, Photoshop, Illustrator, After Effects (базово), Blender (базово), Notion, Miro'],
   ['AI и автоматизация', 'Claude Code, ChatGPT, Cursor, Midjourney, Make, Zapier, API-интеграции'],
   ['Разработка с AI-инструментами', 'HTML, CSS, JavaScript, Next.js, Node.js, Vercel, Git']],
  education=dict(inst='Одесский национальный морской университет', date='Сен 2020 – Март 2024', major='Бакалавр'),
  languages=['Украинский — родной', 'Русский — родной', 'Английский — B2', 'Норвежский — B1', 'Нидерландский — A1, учу']),
}

CSS = '''
@page{size:A4;margin:13mm 15mm}
*{margin:0;padding:0;box-sizing:border-box}
body{font:15px/1.5 'Helvetica Neue',Helvetica,Arial,sans-serif;color:#1d1d1f;background:#fff;padding:48px 24px;font-variant-ligatures:none}
.resume{max-width:800px;margin:0 auto}
h1{font-size:38px;line-height:1.1;letter-spacing:-.03em;font-weight:650}
.title{font-size:18px;color:#515154;margin:6px 0 14px}
.contact{font-size:14px;line-height:1.6}
a{color:#0058b8;text-decoration:none}a:hover{text-decoration:underline}
section{margin-top:26px}h2{font-size:20px;letter-spacing:-.02em;font-weight:650;margin-bottom:8px;break-after:avoid}
ul.list{list-style:none}ul.list li{padding-left:16px;margin:3px 0;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='5' height='5'%3E%3Ccircle cx='2.5' cy='2.5' r='2.5' fill='%23a1a1a6'/%3E%3C/svg%3E") 2px .58em/5px 5px no-repeat}
.job{margin-top:14px;break-inside:avoid}.head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 16px}
h3{font-size:16px;font-weight:650}h3 span{font-weight:450;color:#515154}.date{font-size:13.5px;color:#6e6e73}.firm{color:#1d1d1f}.firm b{font-weight:600}.about{color:#6e6e73;margin-bottom:4px}
.rows{display:grid;grid-template-columns:170px 1fr;gap:7px 18px}.rows dt{font-weight:600}.rows>*{break-inside:avoid}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;margin-top:24px}.stats dt{font-size:28px;line-height:1.1;font-weight:600;letter-spacing:-.035em}.stats dd{margin-top:4px;font-size:13px;line-height:1.35;color:#515154}
@media(max-width:560px){.stats{grid-template-columns:1fr 1fr}body{padding:28px 18px}.rows{grid-template-columns:1fr;gap:2px}.rows dd{margin-bottom:9px}}
@media print{.stats{margin-top:12pt;gap:12pt}.stats dt{font-size:18pt}.stats dd{font-size:8.6pt}body{padding:0;font-size:9.6pt;line-height:1.42}h1{font-size:24pt}.title{font-size:12pt;margin:3px 0 8px}.contact{font-size:9pt}.contact a{white-space:nowrap}section{margin-top:13pt}h2{font-size:13pt;margin-bottom:4pt}h3{font-size:10.6pt}.date{font-size:8.8pt}.job{margin-top:8pt}ul.list li{margin:1.5pt 0}.rec{margin:0 0 7px;break-inside:avoid}.rec span{color:#666}section:has(.rows){break-inside:avoid}.rows{grid-template-columns:142px 1fr;gap:4pt 14pt}a{color:inherit}h1,h2,.stats dt{letter-spacing:0}h1,h2,h3,.rows dt,.stats dt{font-weight:700}h3 span{font-weight:400}}
'''

def page(lang, d):
    L = d['labels']; ul = lambda xs: '<ul class="list">' + ''.join(f'<li>{x}</li>' for x in xs) + '</ul>'
    rows = lambda xs: '<dl class="rows">' + ''.join(f'<dt>{a}&nbsp;</dt><dd>{b}&nbsp;</dd>' for a, b in xs) + '</dl>'
    # title, dates, then company and place: the order hiring software expects
    when = lambda j: j['date'].split(' · ', 1)
    jobs = ''.join(f'<article class="job"><div class="head"><h3>{j["role"]}</h3><div class="date">{when(j)[0]}</div></div><p class="firm"><b>{j["company"]}</b>, {when(j)[1].replace(" · ", ", ")}</p><p class="about">{j["about"]}</p>{ul(j["bullets"])}</article>' for j in d['experience'])
    link = lambda u: f' <a href="{u}">{u.split("//")[1]}</a>' if u else ''
    sec = lambda k, body: f'<section><h2>{L[k]}</h2>{body}</section>\n'
    e = d['education']
    stats = f'''<dl class="stats">{''.join(f'<div><dt>{n}&nbsp;</dt><dd>{t}&nbsp;</dd></div>' for n, t in d['stats'])}</dl>'''
    return f'''<!DOCTYPE html>
<html lang="{lang}">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{d['name']} — {d['title']}</title><link rel="icon" href="../favicon.ico?v=2" sizes="32x32"><link rel="icon" type="image/svg+xml" href="../icons/favicon.svg?v=2"><link rel="apple-touch-icon" href="../icons/apple-touch-icon.png?v=2">
<style>{CSS}</style>
</head>
<body><div class="resume">
<header><h1>{d['name']}</h1><p class="title">{d['title']}</p>
<p class="contact">{d['location']} &nbsp;|&nbsp; {d['badge']} &nbsp;|&nbsp; <a href="{SITE}">oleksieienko.com</a> &nbsp;|&nbsp; <a href="mailto:contact@oleksieienko.com">contact@oleksieienko.com</a> &nbsp;|&nbsp; <a href="tel:+32471782348">+32 471 78 23 48</a> &nbsp;|&nbsp; <a href="https://www.linkedin.com/in/roman-oleksieienko-b03606228/">linkedin.com/in/roman-oleksieienko-b03606228</a> &nbsp;|&nbsp; <a href="https://t.me/olexmar">t.me/olexmar</a></p></header>
<main>
{sec('summary', f"<p>{d['summary']}</p>" + stats)}{sec('experience', jobs)}{sec('projects', rows([(n, t + link(u)) for n, t, u in d['projects']]))}{sec('skills', rows(d['skills']))}{sec('languages', ul(d['languages']))}{sec('education', f'<div class="head"><h3>{e["inst"]}</h3><div class="date">{e["date"]}</div></div><p>{e["major"]}</p>')}{sec('courses', ul(f'{a} — {b}' for a, b in COURSES))}{sec('recs', ''.join(f'<p class="rec" lang="en">“{q}”<br><span>{n}</span></p>' for q, n in RECS))}</main>
</div></body></html>
'''

for lang, d in CV.items():
    out = ROOT / f'cv/roman-oleksieienko-cv-{lang}.html'
    out.write_text(page(lang, d))
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', f'--user-data-dir={tmp}', '--no-pdf-header-footer', f'--print-to-pdf={out.with_suffix(".pdf")}', out.as_uri()], check=True, capture_output=True, timeout=40)

data = {}
for lang, d in CV.items():
    data[lang] = dict(recs=RECS, downloadFile=f'cv/roman-oleksieienko-cv-{lang}.pdf', downloadName=f'Roman-Oleksieienko-CV-{lang.upper()}.pdf', downloadLabel=d['download'],
                      **{k: d[k] for k in ('name', 'title', 'hint', 'location', 'badge', 'labels', 'summary', 'stats', 'experience', 'projects', 'skills', 'education', 'languages')})
index = ROOT / 'index.html'
block = '/* CV:START, written by scripts/build-cv.py */\nconst CV_I18N=' + json.dumps(data, ensure_ascii=False, indent=1).replace('</', '<\\/') + ';\n/* CV:END */'
html, n = re.subn(r'/\* CV:START.*?CV:END \*/', lambda m: block, index.read_text(), count=1, flags=re.S)
assert n == 1, 'CV block not found in index.html'
index.write_text(html)
