# EasyShopHaat — online store (React + Laravel + MySQL on cPanel)

Clean copy of the Zabely self-hosted project for its own business and domain (easyshophaat.com): storefront, admin
panel, landing pages, orders, couriers, SMS, WhatsApp, Meta tracking, reports. Fresh database, no Zabely data.

Deploy: GitHub Actions → "Deploy to cPanel" (input `domain`). Secrets: `CPANEL_HOST`, `CPANEL_USER`, `CPANEL_SSH_PORT`,
`CPANEL_SSH_KEY`, `CPANEL_SSH_PASSPHRASE` (if any), `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, and `ADMIN_EMAIL` +
`ADMIN_PASSWORD` (10+ chars; creates the first super admin once). Server folders: `easyshop-app`, `easyshop-incoming`.
