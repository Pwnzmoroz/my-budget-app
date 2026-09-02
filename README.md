# Мой бюджет

Личное приложение для учёта доходов/расходов, планирования бюджета и трекинга кредиток.
Фронтенд — чистый HTML/CSS/JS без сборки, база данных — Supabase (Postgres + Auth + Realtime).

## Структура проекта

```
index.html   — разметка
styles.css   — все стили
app.js       — вся логика приложения
```

Никакой сборки не требуется — это статический сайт из трёх файлов.

## Быстрый старт

### 1. Supabase-проект

1. https://supabase.com → **New project** (бесплатно, без карты).
2. **SQL Editor** → выполни целиком блок ниже — создаёт все таблицы сразу (актуальная схема со всеми обновлениями):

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

3. **Authentication → Providers** — убедись, что Email включён. Если не хочешь подтверждение почты письмом — отключи "Confirm email" в **Authentication → Settings**.
4. **Project Settings → API** — скопируй **Project URL** и **anon public key**.

### 2. Ключи Supabase

Открой `app.js`, найди в самом начале:

```js
const SUPABASE_URL = "";
const SUPABASE_ANON_KEY = "";
```

и вставь свои значения.

### 3. Деплой

Любой статический хостинг подойдёт (Netlify, Vercel, GitHub Pages, Cloudflare Pages) — просто три файла из корня репозитория, без сборки.

**Netlify:** перетащи папку с этими тремя файлами на app.netlify.com → Deploys.

**GitHub Pages:** Settings → Pages → Source: Deploy from branch → `main` / `/ (root)`.

### 4. Пользование

Открой ссылку с телефона и компьютера, зарегистрируй один аккаунт (email + пароль) — данные синхронизируются в реальном времени между устройствами.

На iPhone: Safari → «Поделиться» → «На экран «Домой»» — иконка как у обычного приложения.

## Возможности

- Доходы / расходы с категориями, наличные/карта, переводы между ними
- Переходящий остаток между месяцами (не сбрасывается 1-го числа)
- Планирование бюджета по категориям на месяц, импорт плана из Excel (.xlsx/.xls/.csv)
- Дашборд: круговая диаграмма по категориям, курс USD/RUB, цены акций Мосбиржи
- Статистика по расходам: по дням / неделям / месяцам, клик по дню — список трат
- Отчёт за месяц в PDF (через печать браузера)
- Кредитки: лимит, расчётная дата, покупки обычные и в рассрочку, подсветка сроков платежа
- Праздничная анимация (котики + фейерверк) при добавлении дохода
