# AGENTS.md

Указания для ИИ-агентов и разработчиков. Начинать с [README.md](README.md), перед изменением блока прочитать его файл в `docs/`.

## Где вносить изменения

| Что | Где | Документ |
|---|---|---|
| Запуск, вкладки, свайп | `js/app.js`, `js/swipe.js` | [architecture](docs/architecture.md) |
| Модели, сохранение, кеш | `js/models.js`, `js/store.js`, `sw.js` | [data-and-storage](docs/data-and-storage.md) |
| Интервалы, статусы | `js/store.js`: `_scheduleNextReview`, `sessionRepeatGap`, `learningBucket` | [spaced-repetition](docs/spaced-repetition.md) |
| Тренировка | `js/views/training.js` | [training](docs/training.md) |
| Подборки и карточки | `js/views/wordbase.js`, `js/views/collectionFilter.js` | [word-base](docs/word-base.md) |
| Google Таблицы | `js/sheetSync.js`, `js/sheetWrite.js`, `js/store.js`: `syncSheet` | [word-base](docs/word-base.md) |
| Импорт, экспорт, настройки | `js/store.js`, `js/views/settings.js` | [csv-import-export](docs/csv-import-export.md) |
| Статистика | `js/views/statistics.js` | [statistics](docs/statistics.md) |
| Цвета, шрифты, отступы | `styles.css` | [design-system](docs/design-system.md) |

## Правила

- Статус слова получать только через `VocabStore.learningBucket`.
- Любое изменение слов, подборок и событий идёт через `VocabStore`: сброс кешей, оповещение экранов, сохранение.
- Старые данные в `localStorage` должны читаться после любого изменения моделей.
- В `sw.js`: новый файл добавить в `PRECACHE_URLS`, при изменении файлов поднять `CACHE_NAME`. Запросы к чужим доменам не кешировать.
- Без сборки и сторонних зависимостей.
- `README.md` и `docs/` — спецификация: при изменении логики сначала обновить документ.
- Push в `main` публикует сайт: только по просьбе владельца.
- Тестов и тестового раннера в репозитории нет.
