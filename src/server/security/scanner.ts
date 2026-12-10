/**
 * Zaiflik skanerlari yo'llari (/wp-admin, /.env, /.git, *.php …) → middleware 404 qaytaradi (§12).
 * Node importlari YO'Q — Edge.
 */
const PATTERNS: RegExp[] = [
  /\/wp-(admin|login|content|includes|config|json|cron|signup|trackback)\b/,
  /\/xmlrpc\.php/,
  /\/wordpress(\/|$)/,
  /(^|\/)\.(env|git|svn|hg|bzr|ds_store|aws|ssh|htaccess|htpasswd|docker|dockerenv|npmrc|vscode|idea|bash_history|ftpconfig|sftp-config)(\/|\.|$|~)/,
  /\/(phpmyadmin|phpmyadmin\d*|pma|myadmin|mysqladmin|sqladmin|dbadmin|adminer|phpmy)(\/|\.|$)/,
  /\/vendor\/phpunit/,
  /\/(cgi-bin|boaform|hnap1|actuator|server-status|server-info|solr|telescope|_ignition|console\/login|manager\/html|jmx-console|owa\/auth|autodiscover\/autodiscover)(\/|\.|$)/,
  /\.(php\d?|phtml|asp|aspx|ashx|jsp|jspa|cgi|pl|cfm)$/,
  /\/(config|backup|db|database|dump|site|www)\.(sql|bak|zip|tar|tar\.gz|tgz|old|swp)$/,
  /\/(web\.config|wlwmanifest\.xml|sftp-config\.json|composer\.(json|lock)|package\.json)$/,
];

export function isScannerPath(pathname: string): boolean {
  if (!pathname || pathname.length > 2048) return false;
  const variants = new Set<string>([pathname.toLowerCase()]);
  try {
    variants.add(decodeURIComponent(pathname).toLowerCase());
  } catch {
    /* noto'g'ri kodlash — asl qiymat tekshiriladi */
  }
  for (const v of variants) {
    if (v.startsWith("/.well-known/")) continue;
    if (PATTERNS.some((re) => re.test(v))) return true;
  }
  return false;
}
