# ClientID и yclid: применение на старых и новых адресах

Подготовлено 01.12.2026 по поручению Катерины. Это порядок обновления уже работающего сервиса, **не повторная установка**. Проверенный код — ветка `codex/fix-client-id-field`, PR #3 репозитория `kolvika-jewelry/kolvika`; она включает исправления SQLite/504 и тегов из PR #2. Не заменять её старой main-версией сервиса.

## Что изменено

- Формы/квиз передают реальные `ym_client_id`, `yclid`, `ym_counter="112938684"`, прежние UTM, страницу и прежний `request_id`. Параметры — строки, без округления длинных ID.
- Счётчик ClientID уже установлен. Перед отправкой допускается до 400 мс ожидания его callback. Если Метрика недоступна, заявка отправляется без выдуманного ID. Поздний ответ не меняет тело повторного запроса.
- `yclid` хранится вместе с последним набором UTM в течение 30 дней. Новый рекламный вход заменяет набор целиком: старая метка Яндекса не приклеивается к новой рекламе другого источника. Ссылки между нашими старыми/новыми сайтами переносят UTM/yclid; персональный ClientID в ссылки не добавляется. Ошибка cookie не блокирует форму.
- На новых доменах используется прежний `/api/leads`. На старых адресах `/kolvika/`, `/kolvika/repair/`, `/kolvika/quiz/` запрос идёт явно в custom, repair или quiz соответственно. GitHub Pages собственного Python API не имеет.
- Приёмник поддерживает JSON preflight OPTIONS и точный CORS allowlist: три новых origin и `https://kolvika-jewelry.github.io`. Нет wildcard, credentials, чтения OAuth/health через этот CORS или новых доступов CRM.
- Для `kolvika.amocrm.ru` defaults: `ym_client_id→2839145`, `ym_counter→2839147`, `yclid→2839151`. Эти ID подтверждались каталогом аккаунта; клиентская CRM-команда должна сверить их перед применением. Явные значения `AMOCRM_LEAD_FIELD_IDS_JSON` приоритетнее и сохраняются. Если команда создала другие поля, заменить только соответствующие ID в существующем JSON, сохранив UTM/прочие ключи. Значения env не публиковать.
- ClientID, yclid и номер счётчика также остаются в примечании. Прежние записи очереди без новых ключей продолжают обрабатываться. Схема SQLite не меняется, старые строки не обновляются.
- UserID/PurchaseID не создаются из request_id/телефона/ID сделки. Для них нужны соответственно реальная собственная идентификация с setUserID и реальный заказ электронной коммерции. В этих формах таких источников пока нет.

## 1. Сверка и резервная копия — на VPS

Перед изменениями сверить действующий код с веткой PR и сохранить локальные доработки сервера. Проверить фактический путь SQLite из конфигурации **не выводя env в чат или логи**. Ниже показан стандартный путь; если он переопределён, использовать действующий. Никаких delete/reset, повторной OAuth-авторизации, пересоздания SQLite, массового backfill или изменения статусов старых лидов.

Создать root-only папку бэкапа и отдельную согласованную версию файлов кода/Nginx. Для базы использовать SQLite backup(), а не простую копию работающего WAL-файла:

```sh
sudo install -d -m 0700 /var/backups/kolvika-leads
# Имя бэкапа должно быть новым; существующий бэкап не перезаписывать.
sudo python3 - /var/lib/kolvika-leads/leads.sqlite3 /var/backups/kolvika-leads/before-tracking-20261201.sqlite3 <<'PY'
import os, sqlite3, sys
from contextlib import closing
from pathlib import Path
os.umask(0o077)
source, target = map(Path, sys.argv[1:])
if target.exists():
    raise SystemExit('Backup already exists: choose a new filename')
with closing(sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True)) as src, closing(sqlite3.connect(target)) as dst:
    src.backup(dst)
print('Consistent local backup created; do not upload it')
PY
```

Бэкап содержит приватные данные и возможно OAuth-состояние: он остаётся на этом же сервере с закрытыми правами. Не присылать его Катерине/в чат и не добавлять в Git.

## 2. Сначала обновить приёмник и Nginx

Установить проверенные `integrations/server/lead_service.py` и `verify_lead_preservation.py` из PR в `/opt/kolvika-leads/`, предварительно сохранив текущие файлы. Окружение, пользователя, unit, базу и очередь сохранить. В существующем location `/api/leads` каждого vhost разрешить **POST и OPTIONS** согласно `nginx-location.conf`; остальные location, SSL и DNS не менять. Нельзя просто добавить CORS на фронтенде — сервер и Nginx должны пропускать OPTIONS.

```sh
sudo python3 -m py_compile /opt/kolvika-leads/lead_service.py
sudo nginx -t
# Только если обе проверки прошли:
sudo systemctl restart kolvika-leads
sudo systemctl is-active kolvika-leads
curl --fail http://127.0.0.1:3210/healthz
sudo systemctl reload nginx
sudo python3 /opt/kolvika-leads/verify_lead_preservation.py \
  /var/backups/kolvika-leads/before-tracking-20261201.sqlite3 \
  /var/lib/kolvika-leads/leads.sqlite3
```

Проверка сохранности читает обе базы, не пишет в них; сравнивает payload/ID/дату всех прежних строк. Новые строки и изменения статуса доставки допускаются. Не запускать её с живой WAL-базой в качестве первого аргумента: нужен закрытый snapshot, созданный backup(). При сбое остановить выпуск фронтенда, разобраться локально; не «исправлять» проблему очисткой базы.

## 3. Проверить сервер без создания лидов

Повторить для custom, repair и quiz:

```sh
curl -i -X OPTIONS https://custom.kolvika.jewelry/api/leads \
  -H 'Origin: https://kolvika-jewelry.github.io' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type'
```

Ожидается 204, `Access-Control-Allow-Origin: https://kolvika-jewelry.github.io`, метод POST и заголовок Content-Type. Origin `https://example.invalid` должен получить отказ без Allow-Origin. Нет `*` или Allow-Credentials. OPTIONS не создаёт строку/сделку. Дополнительный незаписывающий POST `{}` с разрешённым Origin должен получить 400 `invalid_request_id`, не `saved:true`.

## 4. Затем опубликовать frontend

После успешного шага 3 разместить соответствующие **три HTML и два JS** из того же PR на VPS, сохранив картинки и остальные ресурсы:

| Источник | Новый адрес / корень |
| --- | --- |
| `landings/custom-jewelry/dist/index.html` | custom.kolvika.jewelry |
| `landings/jewelry-repair/dist/index.html` | repair.kolvika.jewelry |
| `landings/custom-jewelry-quiz/dist/index.html` | quiz.kolvika.jewelry |

`landings/custom-jewelry/dist/assets/lead-analytics.js` и `utm-propagation.js` должны обслуживаться по путям assets, указанным в каждом HTML. Версии HTML: lead-analytics `v=6`, utm-propagation `v=2`.

Для старых страниц нужен выпуск тех же изменений в **main** GitHub и успешный workflow Pages. PR #3 сейчас направлен в ветку PR #2: сохранить оба изменения (слить #3 в #2, затем #2 в main либо перенести итоговую проверенную версию с сохранением истории). Сам PR/commit не обновляет VPS. Не сливать/публиковать frontend до готовности приёмника/CORS. Формы не направлять одновременно в VPS и Apps Script: это создаст две независимые заявки.

## 5. Итоговая проверка

Открыть все шесть адресов с тестовыми метками в обычном браузере. Перед реальной отправкой согласовать технические заявки и обработку их CRM-командой. Не использовать настоящие клиентские контакты и не создавать покупку. Проверить footer, callback и полный квиз, а не только одну форму.

Для каждого согласованного теста: Network payload содержит настоящий выданный Метрикой ClientID и yclid от рекламного перехода (или явно технический yclid, который не выдаётся за реальный клик и не загружается как конверсия); ответ `saved:true` с тем же request_id; затем одна сделка, поля `_ym_uid`, `_ym_counter`, `yclid` и примечание согласованы, UTM/теги/воронка сохранены. `saved:true` подтверждает очередь, а не саму доставку в amoCRM — её проверить отдельно. Двойной клик/повтор не создаёт дубль. В тестах без Метрики ClientID пустой и не мешает заявке. Технические сделки исключить из аналитики, судьбу их удаления согласовать отдельно.

При frontend-регрессии можно вернуть предыдущие HTML/JS, сохранив новый обратно совместимый приёмник. После приёма v6-запросов не откатывать сервер на старую нормализацию, отбрасывающую новые ключи: это может вызвать hash conflict у повторов. Очередь и сохранённые данные при любом откате сохранять.

## Что подтверждено этой работой

Локальные 33 Node-теста и 22 Python-теста прошли: шесть маршрутов, сохранение/замена меток, ошибки хранения/Метрики/сети/таймауты, повтор с тем же телом, точная запись ID в CRM-payload, CORS allow/deny/OPTIONS, старые строки/хэши/очередь в синтетической SQLite и проверка сохранности snapshot. Сеть и CRM-запросы заменены моками. Действующий VPS и CRM этим этапом не менялись; live-доставка после применения ещё не подтверждена.
