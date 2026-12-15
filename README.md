<p align="center"><a href="https://laravel.com" target="_blank"><img src="https://raw.githubusercontent.com/laravel/art/master/logo-lockup/5%20SVG/2%20CMYK/1%20Full%20Color/laravel-logolockup-cmyk-red.svg" width="400" alt="Laravel Logo"></a></p>

<p align="center">
<a href="https://github.com/laravel/framework/actions"><img src="https://github.com/laravel/framework/workflows/tests/badge.svg" alt="Build Status"></a>
<a href="https://packagist.org/packages/laravel/framework"><img src="https://img.shields.io/packagist/dt/laravel/framework" alt="Total Downloads"></a>
<a href="https://packagist.org/packages/laravel/framework"><img src="https://img.shields.io/packagist/v/laravel/framework" alt="Latest Stable Version"></a>
<a href="https://packagist.org/packages/laravel/framework"><img src="https://img.shields.io/packagist/l/laravel/framework" alt="License"></a>
</p>

## About Laravel

Laravel is a web application framework with expressive, elegant syntax. We believe development must be an enjoyable and creative experience to be truly fulfilling. Laravel takes the pain out of development by easing common tasks used in many web projects, such as:

- [Simple, fast routing engine](https://laravel.com/docs/routing).
- [Powerful dependency injection container](https://laravel.com/docs/container).
- Multiple back-ends for [session](https://laravel.com/docs/session) and [cache](https://laravel.com/docs/cache) storage.
- Expressive, intuitive [database ORM](https://laravel.com/docs/eloquent).
- Database agnostic [schema migrations](https://laravel.com/docs/migrations).
- [Robust background job processing](https://laravel.com/docs/queues).
- [Real-time event broadcasting](https://laravel.com/docs/broadcasting).

Laravel is accessible, powerful, and provides tools required for large, robust applications.

## Learning Laravel

Laravel has the most extensive and thorough [documentation](https://laravel.com/docs) and video tutorial library of all modern web application frameworks, making it a breeze to get started with the framework. You can also check out [Laravel Learn](https://laravel.com/learn), where you will be guided through building a modern Laravel application.

If you don't feel like reading, [Laracasts](https://laracasts.com) can help. Laracasts contains thousands of video tutorials on a range of topics including Laravel, modern PHP, unit testing, and JavaScript. Boost your skills by digging into our comprehensive video library.

## Laravel Sponsors

We would like to extend our thanks to the following sponsors for funding Laravel development. If you are interested in becoming a sponsor, please visit the [Laravel Partners program](https://partners.laravel.com).

### Premium Partners

- **[Vehikl](https://vehikl.com)**
- **[Tighten Co.](https://tighten.co)**
- **[Kirschbaum Development Group](https://kirschbaumdevelopment.com)**
- **[64 Robots](https://64robots.com)**
- **[Curotec](https://www.curotec.com/services/technologies/laravel)**
- **[DevSquad](https://devsquad.com/hire-laravel-developers)**
- **[Redberry](https://redberry.international/laravel-development)**
- **[Active Logic](https://activelogic.com)**

## Contributing

Thank you for considering contributing to the Laravel framework! The contribution guide can be found in the [Laravel documentation](https://laravel.com/docs/contributions).

## Code of Conduct

In order to ensure that the Laravel community is welcoming to all, please review and abide by the [Code of Conduct](https://laravel.com/docs/contributions#code-of-conduct).

## Security Vulnerabilities

If you discover a security vulnerability within Laravel, please send an e-mail to Taylor Otwell via [taylor@laravel.com](mailto:taylor@laravel.com). All security vulnerabilities will be promptly addressed.

## License

The Laravel framework is open-sourced software licensed under the [MIT license](https://opensource.org/licenses/MIT).
# Expense-tracker

## Expense tracker features

- Password recovery through emailed, expiring reset links. Resetting a password revokes existing API tokens.
- Transaction search with type, account, category, date range, and amount filters; paginated results and CSV export of all matching records.
- Monthly category budgets with in-app alerts at 80% and 100%. Overall monthly budget progress always uses the current calendar month, independently of the dashboard period.
- Bills and subscriptions: add, edit, delete, mark bills paid/unpaid, and pause/resume subscriptions.
- Recurring income and expenses: weekly, monthly, or yearly entries; edit, pause/resume, and delete rules.
- In-app reminders for overdue payments and payments due in the next seven days.
- Private JPG, PNG, and PDF receipt attachments, up to 5 MB each; upload, replace, download, and remove.

### Setup after updating

Requires PHP 8.2+ (with the extensions required by Composer) and Node.js 22.

```sh
composer install
php artisan migrate
npm ci
npm run build
php artisan test
```

Set `APP_URL` to your public URL. Configure `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, and `MAIL_FROM_ADDRESS` in the server environment for password reset emails. The default `log` mailer writes messages to the Laravel log and does not deliver emails.

Enable Laravel's scheduler on the hosting server:

```cron
* * * * * cd /path/to/Expense-tracker && php artisan schedule:run >> /dev/null 2>&1
```

The scheduler posts due recurring transactions daily. To process them immediately:

```sh
php artisan transactions:process-recurring
```

Past start dates backfill all due occurrences; processing again does not duplicate them. Paused rules keep their next due date, so resuming backfills missed occurrences. Monthly/yearly dates clamp at month end when necessary, then return to the original day when possible. Bills and subscriptions track payments; they do not create expense transactions. Edit their next dates after payment, or use a recurring transaction rule to automate expense recording. Reminders and budget alerts appear in the dashboard; they are not email or push notifications.

Persist the database and `storage/app/private` when deploying. Receipts stay on the private local disk and require an authenticated owner to download. No public storage symlink is required. Configure PHP `upload_max_filesize` to at least `5M` and `post_max_size` above `5M`. Never commit `.env` or receipt files.
