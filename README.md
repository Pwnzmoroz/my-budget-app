# Мой бюджет

Семейный бюджет для iPhone. Приложение учитывает деньги на картах и наличными, помогает планировать расходы, следить за накоплениями и погашением кредита. Вход и синхронизация между устройствами работают через Supabase.

## 17.4.1 — исправление навигации

В меню «Ещё» оставлены финансы и курсы. Модуль продуктовых скидок исключён из сборки.

## 17.4.0 — бюджет, финансы и курсы

- **Бюджет.** Сводка месяца показывает план и фактические расходы. Для каждой категории видны лимит, потраченная сумма и полоса расходования. Лимит можно изменить прямо в строке. Расходы вне плана раскрываются отдельно.
- **Перенос лимита.** Выберите категорию со свободным остатком, категорию назначения и сумму. Перед подтверждением панель покажет оба будущих лимита. Общая сумма плана сохраняется.
- **Обязательные платежи.** Раскройте список, чтобы увидеть даты, суммы и отметки об оплате, добавить ежемесячный платёж или отметить внесённый. Ипотеки из одной категории делят доступный лимит. Оплаченный взнос по кредиту учитывается в прогнозе один раз.
- **Excel.** Импорт и шаблон собраны в раскрываемом блоке. Частичный импорт обновляет только указанные месяц и категории, сохраняя остальные лимиты.
- **Меню «Ещё».** В нижней панели два раздела с пояснениями — «Финансы» и «Курсы». Статистика открывается отдельной нижней вкладкой.
- **Финансы.** В карточке кредита выделен основной долг. Ниже видны дата расчёта, прогресс погашения и ближайший платёж. История и банковский график раскрываются на месте. Калькулятор моделирует сокращение срока и экономию при разовой или ежемесячной доплате. Ввод суммы создаёт только расчёт. Здесь же доступны копилки, портфель и резервная копия.
- **Курсы.** Сначала показаны десять криптовалют с изменением за 24 часа и переключением ₽/$. Кнопка «К валютам» переводит к валютным котировкам. Избранное и конвертер раскрываются по запросу.

## 17.3.0 — главная, операции и статистика

- **Главная.** Баланс объединяет деньги на счетах и наличные. Состав кошельков раскрывается по нажатию. Карточка бюджета сопоставляет план и расход, кольцо показывает долю потраченного, а сумма превышения выделяется при перерасходе. Ниже видны фактический прогресс цели и два ближайших неоплаченных платежа. Ожидаемые доходы участвуют только в прогнозе.
- **Быстрый ввод.** Кнопка «Операция» в карточке баланса открывает нижнюю панель с отдельными строками для расхода, дохода и перевода. Панель учитывает системную настройку уменьшения движения.
- **Операции.** В формах расхода и дохода первой вводится сумма. Затем можно выбрать частую категорию, дату, кошелёк и участника, добавить заметку. Кнопки «Сегодня» и «Вчера» ускоряют ввод. В переводе между кошельками направление меняется одним нажатием, общий баланс сохраняется.
- **История.** Поиск по категории, участнику, заметке и сумме расположен над записями. Рядом доступны фильтр по дню и сортировка по дате.
- **Статистика.** Список категорий показывает сумму и долю расходов цветом соответствующего сектора кольца. Выбор категории открывает операции. График группирует расходы по дням, неделям или месяцам. При выборе месяца видны записи и разница в рублях относительно предыдущего календарного месяца. Если данных для сравнения нет, приложение сообщает об этом.

## Публикация и проверка

Готовая сборка для Netlify состоит из двух файлов в корне репозитория. `index.html` содержит разметку, стили и скрипты, а `_headers` задаёт HTTP-заголовки. Для ручной публикации выберите оба файла. После статуса **Published** проверьте атрибут `data-version` страницы. Для этого релиза ожидается `17.4.1`.

Перед подготовкой релиза прошли пять наборов автоматических тестов и мобильные сценарии в WebKit на ширинах 320, 375, 390 и 430 px. На iPhone приложение можно добавить на экран «Домой» через меню «Поделиться» в Safari.

<details>
<summary>Архивная SQL-схема ранней версии</summary>

В ранней версии использовались следующие таблицы. Для развёртывания 17.4.0 дополнительно требуются, в частности, таблицы прогноза и капитала.

```sql
-- ==== операции (доходы/расходы/переводы) ====
create table public.budget_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  month text not null,
  type text not null check (type in ('income','expense')),
  category text not null,
  amount numeric not null,
  payment_method text check (payment_method in ('cash','card')),
  transfer_to_method text check (transfer_to_method in ('cash','card')),
  person text,
  note text,
  created_at timestamptz default now()
);
alter table public.budget_entries enable row level security;
create policy "own entries" on public.budget_entries for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
alter publication supabase_realtime add table budget_entries;

-- ==== настройки пользователя ====
create table public.budget_settings (
  user_id uuid primary key default auth.uid(),
  currency text default '₽',
  categories jsonb default '{"income":["Зарплата","Фриланс","Подарки","Другое"],"expense":["Еда","Транспорт","Жильё","Развлечения","Здоровье","Другое"]}'::jsonb,
  tickers jsonb default '["SBER","GAZP","LKOH","YDEX","GMKN"]'::jsonb,
  budget_categories jsonb default '["Ипотека","Кредит","Рассрочки","Коммунальные услуги","Еда","Машина","Маркетплейсы (Ozon, Wildberries)","Развлечения","Медицина","Одежда","Собака","Подписки","Инвестиции","Дни рождения","Новый год","Отпуск"]'::jsonb
);
alter table public.budget_settings enable row level security;
create policy "own settings" on public.budget_settings for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ==== план бюджета по категориям ====
create table public.budget_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  month text not null,
  category text not null,
  planned_amount numeric not null default 0,
  created_at timestamptz default now(),
  unique(user_id, month, category)
);
alter table public.budget_plans enable row level security;
create policy "own budget plans" on public.budget_plans for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ==== кредитки ====
create table public.credit_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  name text not null,
  balance numeric not null default 0,
  credit_limit numeric,
  statement_day integer check (statement_day between 1 and 31),
  grace_days integer not null default 55,
  owner_name text,
  created_at timestamptz default now()
);
alter table public.credit_cards enable row level security;
create policy "own credit cards" on public.credit_cards for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table public.credit_card_charges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  card_id uuid not null references public.credit_cards(id) on delete cascade,
  amount numeric not null,
  charge_date date not null default current_date,
  charge_type text not null default 'regular' check (charge_type in ('regular','installment')),
  due_date date,
  note text,
  created_at timestamptz default now()
);
alter table public.credit_card_charges enable row level security;
create policy "own credit card charges" on public.credit_card_charges for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
```

</details>
