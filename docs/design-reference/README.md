# UI Design Reference (Totals Dark Theme -> Tamagui)

This directory stores reference screenshots of the Totals app UI and maps their design tokens, layout patterns, and components to **Tamagui** primitives for building Authentic's screens.

---

## Visual Design Tokens

| Role                     | Approximate Value          | Notes                                                                           |
| ------------------------ | -------------------------- | ------------------------------------------------------------------------------- |
| App Background           | `#111315`                  | Deep charcoal canvas                                                            |
| Card / Surface           | `#191C20`                  | Elevated cards, list items, inputs                                              |
| Sheet / Modal Surface    | `#1B1E22`                  | Bottom sheets & action menus                                                    |
| Border / Hairline        | `#2A2E35`                  | `1px` subtle card/input borders                                                 |
| Primary Text             | `#F1F3F5`                  | Headings, balances, active tab                                                  |
| Secondary Text           | `#8E95A0`                  | Subtitles, metadata, inactive tabs                                              |
| Muted / Disabled         | `#5A616B`                  | Disabled buttons/menu items                                                     |
| Primary CTA (Light Pill) | `#E5E7EB` (text `#111315`) | Primary action buttons (`Import Backup`, `Add Account`, `Reparse 2 selections`) |
| Income / Credit Accent   | `#22C55E` / `#2ECC71`      | `+ETB` amounts, income icon                                                     |
| Expense / Debit Accent   | `#EF4444` / `#E74C3C`      | `-ETB` amounts, expense icon, `Remove Account`                                  |
| Active Toggle / Check    | `#E5E7EB` / `#D1D5DB`      | Switch thumb & checked checkbox                                                 |

---

## Screenshot Catalog & Tamagui Component Mapping

### 1. Home Tab — Empty / Onboarding State

- **File:** [01-home-empty-state.jpg](./screenshots/01-home-empty-state.jpg)
- **Layout:**
  - `GET STARTED` card: uppercase tracked label, bold headline (`No bank accounts added yet.`), muted body copy, inline CTA link (`Open Accounts ->`).
  - `RESTORE FROM BACKUP` card: uppercase label, description, light pill `Button` (`Import Backup`).
  - Quick action row (`XStack` 2 equal `Card`s): `Expense` (red upload icon) and `Income` (green download icon).
  - `Today (0)` header (`XStack` with title, `See all` link, and square icon `Button` refresh).
  - Empty transactions card (`No transactions today`) + floating light-square FAB (`bottom-right`).
  - 5-tab bottom navigation (`Home`, `Money`, `Budget`, `Shared`, `You`) with active dot indicator.
- **Tamagui:** `YStack`, `XStack`, `Card`, `Text`/`Paragraph`, `Button`, `ScrollView`.

### 2. Money > Accounts — Bank Grid (Initial & After Adding Account)

- **Files:**
  - [02-money-accounts-grid-initial.jpg](./screenshots/02-money-accounts-grid-initial.jpg)
  - [06-money-accounts-grid-after-add.jpg](./screenshots/06-money-accounts-grid-after-add.jpg)
- **Layout:**
  - Top segmented underline tabs (`Activity` | `Accounts`).
  - Hero summary `Card`: `TOTAL BALANCE`, masked/visible `ETB ***` + eye toggle `Button`, subtitle `2 Banks | 2 Accounts | 18 Transactions`, `Separator`, `+ETB *** | -ETB ***`.
  - 2-column grid (`XStack` `flexWrap="wrap"` or `FlatList` `numColumns={2}`):
    - Configured cards (`Cash Wallet`, `CBE`) show circular logo, account count, masked balance `*****`.
    - Unconfigured bank cards (`Berhan`, `BOA`, `CBE Birr`, `Dashen`) show detected SMS count (`70 messages`) and `+ Tap to add` pill `Button`.

### 3. Add Account Bottom Sheet (Empty, Autofill, Filled)

- **Files:**
  - [03-add-account-sheet-empty.jpg](./screenshots/03-add-account-sheet-empty.jpg)
  - [04-add-account-sheet-autofill.jpg](./screenshots/04-add-account-sheet-autofill.jpg)
  - [05-add-account-sheet-filled.jpg](./screenshots/05-add-account-sheet-filled.jpg)
- **Layout:**
  - `Sheet` with drag handle + header (`Add Account` + circular close `Button`).
  - Bank selector `Card` (circular bank logo, bank name, short code + `Tap to change`, chevron).
  - Floating-label outlined `Input` fields (`Account Number`, `Account Holder Name` with focused white border).
  - `Sync SMS History` toggle row (`Card` with icon, title/subtitle, `Switch`).
  - Footer `XStack`: `Cancel` (outlined dark `Button`) + `Add Account` (light `Button`, disabled muted state when empty).

### 4. Bank Detail View & Reparse Progress

- **Files:**
  - [10-money-cbe-detail-top.jpg](./screenshots/10-money-cbe-detail-top.jpg)
  - [12-money-cbe-detail-scrolled.jpg](./screenshots/12-money-cbe-detail-scrolled.jpg)
  - [09-money-accounts-cbe-reparsing-progress.jpg](./screenshots/09-money-accounts-cbe-reparsing-progress.jpg)
- **Layout:**
  - Bank balance summary `Card` (`CBE BALANCE`).
  - Horizontal bank switcher strip (`Card` containing circular bank avatars; active bank has white ring).
  - Account `Card`: logo, account number, holder name, `Default` badge pill, `⋮` overflow `Button`, `Separator`, 2-column metrics (`TRANSACTIONS` | `CREDIT & DEBIT`), and optional live progress bar (`88%`, `Reconciling 7/8 parsed messages...`) at card bottom.
  - `Other transactions` card for unassigned SMS (`?` avatar, `+` action `Button`, helper caption, and full-width `Reparse accounts` outlined `Button`).
  - Floating dark toast banner above bottom tabs during background reparse.

### 5. Reparse Accounts Modal / Sheet

- **Files:**
  - [07-reparse-accounts-sheet-top.jpg](./screenshots/07-reparse-accounts-sheet-top.jpg)
  - [08-reparse-accounts-sheet-bottom.jpg](./screenshots/08-reparse-accounts-sheet-bottom.jpg)
- **Layout:**
  - Full-height `Sheet` / modal: `Reparse accounts` + close `Button`, subtitle, bank selection summary pill (`2/2 selected`).
  - `Accounts` section with `Clear` link and selectable `Card` rows with `Checkbox` (`Matusala`, `Other transactions`).
  - `Actions` section: 4 `Switch` cards (`Refresh existing transactions`, `Import missed transactions`, `Apply auto-categorization`, `Repair legacy transaction directions`).
  - `Start date` picker row (`All available bank messages` + chevron).
  - Sticky footer `XStack`: `Cancel` + `Reparse 2 selections`.

### 6. Account Actions Bottom Sheet

- **File:** [11-account-actions-bottom-sheet.jpg](./screenshots/11-account-actions-bottom-sheet.jpg)
- **Layout:**
  - `Sheet` with drag handle, account number + holder subtitle.
  - Vertical `YStack` of icon + label list rows (`View transactions`, `Reparse transactions`, `Exclude from total balance`, `Mark account as dormant`, `Default account` disabled, `Generate bank statement`), `Separator`, and destructive red `Remove Account` row.

### 7. Account Transactions List

- **File:** [13-account-transactions-list.jpg](./screenshots/13-account-transactions-list.jpg)
- **Layout:**
  - Stack header: back arrow `Button` + `Matusala • 1000181714623`.
  - Search bar `XStack`: `Search Transactions` `Input` + square filter `Button`.
  - Summary metrics line: `Expenses -ETB 1k  Income +ETB 1k  2 transactions`.
  - Date-grouped sections (`Nov 1, 2026`).
  - Transaction `Card`s: left bank name + `Categorize` outlined pill `Button`; right colored amount (`- ETB 1,005.75` / `+ ETB 1,000.00`), counterparty name, and `HH:mm` timestamp.

---

### 8. Reparse Details Screen

- **Files:**
  - [14-reparse-details-top.jpg](./screenshots/14-reparse-details-top.jpg)
  - [15-reparse-details-bottom.jpg](./screenshots/15-reparse-details-bottom.jpg)
- **Layout:**
  - Stack header: back arrow `Button` + `Reparse details`.
  - Summary `Card`: outcome message (`Reparsed all 2 selections...`), `Account` & `Completed` metadata lines.
  - `Imported (15)` list of `Card`s: header row (`Transaction` / counterparty + amount), pill metadata chips (`DEBIT` / `CREDIT`, timestamp, `Balance ...`, `Owner ****4623` / `Acct 557`), and monospace-style `Reference` + `SMS source` lines.
  - `Removed duplicates (0)` empty state `Card`.

### 9. Home Tab — Populated Dashboard

- **Files:**
  - [16-home-populated-toast.jpg](./screenshots/16-home-populated-toast.jpg)
  - [17-home-populated-income-vs-expense.jpg](./screenshots/17-home-populated-income-vs-expense.jpg)
- **Layout:**
  - `TOTAL BALANCE` `Card`: large `ETB 332.82`, eye toggle `Button`, `How did I get here? ->` link, `Separator`, 2-column `Today` (`+ 0 | - 0`) & `This week` (`+ 2.2 K | - 1.4 K`).
  - `INSIGHT` `Card`: amber lightbulb icon badge + 2-line savings insight text.
  - `Expense` / `Income` quick action row, `Today (0)` section, `Income vs Expense` chart `Card` with `7D` / `30D` segmented toggle, and optional bottom toast with `Show` action.

### 10. Money > Activity — Financial Health, Transactions & Pagination

- **Files:**
  - [18-money-activity-transactions-top.jpg](./screenshots/18-money-activity-transactions-top.jpg)
  - [19-money-activity-transactions-pagination.jpg](./screenshots/19-money-activity-transactions-pagination.jpg)
- **Layout:**
  - `FINANCIAL HEALTH` `Card`: `55 / 100` score, `MONEY FLOW (90 DAYS)` (`+ETB 10.9k | -ETB 9.9k`), `Tap to see how this score works` info row, and circular progress ring (`55`) on the right.
  - 3-way segmented pill control (`Transactions` | `Analytics` | `Ledger`).
  - Search input + filter `Button`, summary metrics bar, date-grouped transaction `Card`s (with `Categorize` outline pill or `Self` muted badge for self-transfers), and bottom pagination bar (`< 1 2 3 4 >`).

### 11. Filter Transactions Bottom Sheet

- **File:** [20-filter-transactions-sheet.jpg](./screenshots/20-filter-transactions-sheet.jpg)
- **Layout:**
  - `Sheet` with drag handle, `Filter Transactions` + close `Button`.
  - Chip-group `XStack` (`flexWrap="wrap"`) sections: `TYPE`, `BANK`, `ACCOUNT`, `CATEGORY` (selected chip uses `#E5E7EB` fill with dark text; unselected uses dark outlined pill).
  - `AMOUNT RANGE` (`Min` / `Max` `Input`s) and `DATE RANGE` (`Start date` / `End date` `Input`s with calendar icon).
  - Footer `XStack`: `Clear All` + `Apply Filters`.

### 12. Transaction Details Bottom Sheet

- **File:** [21-transaction-details-sheet.jpg](./screenshots/21-transaction-details-sheet.jpg)
- **Layout:**
  - `Sheet` with drag handle, `Transaction Details` + close `Button`.
  - Centered large colored amount (`- ETB 1,005.75`) + `Tap to add recipient` subtext.
  - Key-value `YStack` rows separated by `Separator`s (`Reference`, `Bank`, `Account`, `Date & Time`, `Balance After`) and interactive chevron rows (`Source SMS`, `Categories`, `Reason` inline input, `Location`).
  - Full-width `Split with group` light `Button` + `Delete transaction` red outlined `Button`.

### 13. You (Settings), Profiles & Calendar Picker

- **Files:**
  - [22-you-settings-top.jpg](./screenshots/22-you-settings-top.jpg)
  - [23-you-settings-scrolled.jpg](./screenshots/23-you-settings-scrolled.jpg)
  - [24-you-profiles-screen.jpg](./screenshots/24-you-profiles-screen.jpg)
  - [25-you-calendar-bottom-sheet.jpg](./screenshots/25-you-calendar-bottom-sheet.jpg)
- **Layout:**
  - **You tab:** `Personal / Manage profiles` header `Card`, `PREFERENCES` & `DATA` grouped `Card` rows (tinted square icon badge, title + 2-line description, current value pill/text + chevron: `Theme`, `Display Size`, `Font`, `Language`, `Calendar`, `Categories`, `Notifications`, `Tools`, `Advanced`).
  - **Profiles screen:** `Manage your profiles` header, `Create New Profile` `Card` with `+` square button, profile `Card`s (`Business`, `Personal`) with circular initial avatar, `Active` pill badge, and `⋮` menu.
  - **Calendar sheet:** `Sheet` with `RadioGroup` (`Gregorian Calendar (GC)`, `Ethiopian Calendar (EC)`) and `Cancel` / `Apply` footer.

---

### 14. You (Settings) — Data & Support Sections

- **File:** [26-you-settings-data-support.jpg](./screenshots/26-you-settings-data-support.jpg)
- **Layout:**
  - `DATA` section: `Fetch SMS Patterns`, `Export Data`, `Import Data`, `Clear Data` (red trash badge) `Card` rows.
  - `SUPPORT` section: `Check for Updates`, `Discover Totals`, `About`, `Privacy Policy` `Card` rows.

### 15. Notifications Settings Screen

- **Files:**
  - [27-notifications-settings-top.jpg](./screenshots/27-notifications-settings-top.jpg)
  - [28-notifications-settings-mid.jpg](./screenshots/28-notifications-settings-mid.jpg)
  - [29-notifications-settings-bottom.jpg](./screenshots/29-notifications-settings-bottom.jpg)
- **Layout:**
  - Stack header: back arrow `Button` + `Notifications`.
  - `ALERTS`: `Switch` `Card` rows (`Transaction alerts`, `Failed parsing review`, `Budget alerts`, `Data Sync updates`, `Loan and debt reminders`, `Shared expenses`) + action row (`Test loan/debt reminders`).
  - `QUICK CATEGORIZE`: `Income categories` & `Expense categories` `Card`s displaying wrapped category chip badges (`Salary`, `Business`, `Side hustle`; `Groceries`, `Transport`, `Airtime`) + chevron.
  - `SPENDING SUMMARIES`: `Daily summary`, `Weekly summary`, `Monthly summary` `Switch` rows, `Summary time` (`8:00 PM`), and `Send test ... summary` action rows (muted when corresponding toggle is off).
  - `WIDGET` & `PERMISSIONS`: `Widget refresh time`, `Request permission`, `Battery optimization`.

### 16. Tools & Failed Parsings

- **Files:**
  - [30-tools-sheet-or-screen.jpg](./screenshots/30-tools-sheet-or-screen.jpg)
  - [31-failed-parsings-empty.jpg](./screenshots/31-failed-parsings-empty.jpg)
- **Layout:**
  - **Tools:** Header (`Tools` + subtitle `Handy utilities at your fingertips.`) + 4 navigation `Card` rows (`Web Dashboard`, `Quick Accounts`, `Verify Payments`, `Failed Parsings`) with tinted square icon badges and right chevrons.
  - **Failed Parsings:** Stack header with back arrow + `Failed Parsings` + right action `Button`s (refresh, delete/trash) and centered empty state (`No failed parsings` / `All transaction messages are being parsed.`).
