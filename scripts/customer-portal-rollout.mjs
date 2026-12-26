/**
 * تطبيق بوابة الزبون وحجزه (migrationان معاً) على الإنتاج — docs/CUSTOMER_PORTAL_ROLLOUT.md. يتطلب psql وpg_dump.
 *
 *   node scripts/customer-portal-rollout.mjs check              قراءة فقط (معاملة READ ONLY)
 *   node scripts/customer-portal-rollout.mjs backup             نسخة كاملة في ~/backups/golden-touch
 *   node scripts/customer-portal-rollout.mjs dry-run --confirm  التطبيق والتحقق ثم ROLLBACK (قاعدة محلية فقط)
 *   node scripts/customer-portal-rollout.mjs apply --confirm    التطبيق والتحقق ثم COMMIT
 *   node scripts/customer-portal-rollout.mjs rollback --confirm ملفا docs/CUSTOMER_{BOOKING,PORTAL}_ROLLBACK.sql
 *
 * الرابط من DATABASE_URL في البيئة، وإلا من apps/api/.env. يُمرَّر لـ psql في متغيرات البيئة لا في
 * سطر الأوامر، ولا يُطبع. المخرجات أعداد وبصمات فقط بلا أسماء ولا هواتف.
 */
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = join(root, 'apps/api/prisma/migrations')
/** بترتيب التطبيق. معاً أو لا شيء: الكود المنشور يقرأ أعمدة الاثنتين */
const MIGRATIONS = ['20261224000000_customer_portal', '20261224120000_customer_booking'].map(
  (name) => {
    const sql = readFileSync(join(dir, name, 'migration.sql'))
    return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') } // كما تحسبه Prisma
  },
)
const list = (names) => names.map((name) => `'${name}'`).join(', ')
const NEW = list(MIGRATIONS.map((m) => m.name))
/** كل ما في المستودع غير الاثنتين: يجب أن يكون مطبَّقاً، وإلا طبّقه Render عند النشر بلا فحص */
const previous = readdirSync(dir).filter(
  (n) => /^\d/.test(n) && !MIGRATIONS.some((m) => m.name === n),
)
const MODES = ['check', 'backup', 'dry-run', 'apply', 'rollback']
const [mode, flag] = process.argv.slice(2)

if (!MODES.includes(mode)) fail(`الاستعمال: ${MODES.join(' | ')}`)
if (['dry-run', 'apply', 'rollback'].includes(mode) && flag !== '--confirm') {
  fail(`${mode} يكتب على القاعدة: أعد الأمر مع --confirm بعد موافقة صاحب المشروع`)
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

/** `pooled`: منفذ المعاملات 6543 (5432 لا يعمل دائماً من خارج Render). pg_dump يحتاج جلسة: 5432 */
function connection(pooled) {
  const value =
    process.env.DATABASE_URL ??
    parseEnv(readFileSync(join(root, 'apps/api/.env'), 'utf8')).DATABASE_URL
  const url = new URL(value)
  const supabase = url.hostname.endsWith('.supabase.com')
  const host = url.searchParams.get('host') ?? url.hostname
  // قرار صاحب المشروع: لا تجريب على قاعدة الصالون، ولو أُلغي في آخره
  if (mode === 'dry-run' && !host.startsWith('/') && !['localhost', '127.0.0.1'].includes(host)) {
    fail('dry-run للقاعدة المحلية فقط: مرّر DATABASE_URL محلياً')
  }
  return {
    PGHOST: host,
    PGPORT: supabase ? (pooled ? '6543' : '5432') : url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1),
    PGCONNECT_TIMEOUT: '45',
    ...(supabase ? { PGSSLMODE: 'require' } : {}),
  }
}

function run(command, args, { input, pooled = true } = {}) {
  const result = spawnSync(command, args, {
    input,
    env: { ...process.env, ...connection(pooled), PGOPTIONS: '' },
    stdio: [input === undefined ? 'ignore' : 'pipe', 'inherit', 'inherit'],
  })
  if (result.error) fail(`تعذّر تشغيل ${command}: ${result.error.message}`)
  if (result.status !== 0) fail(`فشل ${mode}: لم يُحفظ شيء (${command} ${result.status})`)
}
const psql = (sql) =>
  run('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-P', 'pager=off'], { input: sql })

const TABLES = [
  '_PermissionToRole',
  '_prisma_migrations',
  'bookings',
  'customers',
  'permissions',
  'push_subscriptions',
  'recurring_booking_services',
  'recurring_bookings',
  'roles',
  'services',
  'shop_settings',
  'users',
]
const NEW_COLUMNS = [
  'customerPortalEnabled',
  'portalWhatsapp',
  'customerBookingEnabled',
  'eventsSeenAt',
  'clientRequestId',
  'source',
]
/** عدد وبصمة كل جدول، بلا ما تضيفه الاثنتان: فالبصمتان قبل وبعد يجب أن تتطابقا حرفياً */
const FINGERPRINT = TABLES.map((table) => {
  const where = {
    _PermissionToRole: `WHERE t."A" NOT IN (SELECT "id" FROM "permissions" WHERE "key" = 'registrations.review')`,
    permissions: `WHERE t."key" <> 'registrations.review'`,
    _prisma_migrations: `WHERE t."migration_name" NOT IN (${NEW})`,
  }[table]
  const row = `(to_jsonb(t) - ARRAY[${list(NEW_COLUMNS)}])::text`
  return `SELECT '${table}' AS "table", count(*) AS "rows", md5(coalesce(string_agg(${row}, ',' ORDER BY ${row}), '')) AS "md5" FROM "${table}" t ${where ?? ''}`
}).join('\nUNION ALL ')

const CHECK = `
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
\\echo '— الـ migrations المسجَّلة'
SELECT "migration_name", "finished_at" IS NOT NULL AS "finished", "rolled_back_at" IS NOT NULL AS "rolled_back"
FROM "_prisma_migrations" ORDER BY "migration_name";
\\echo '— أسماء تتعارض مع الـ migration (يجب 0)'
SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND (relname LIKE 'customer\\_%' OR relname LIKE 'staff\\_events%'))
     + (SELECT count(*) FROM pg_type WHERE typname IN ('RegistrationStatus', 'BookingSource', 'StaffEventType'))
     + (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN (${list(NEW_COLUMNS)})) AS "conflicts";
\\echo '— قيد منع التداخل (يجب 1) والدوران admin وstaff (يجب 2)'
SELECT (SELECT count(*) FROM pg_constraint WHERE conname = 'bookings_no_overlap') AS "no_overlap",
       (SELECT count(*) FROM "roles" WHERE "name" IN ('admin', 'staff')) AS "roles";
\\echo '— RLS وصلاحيات Data API (المفتاح العام anon) لكل جدول'
SELECT c.relname AS "table", c.relrowsecurity AS "rls",
       (SELECT coalesce(string_agg(DISTINCT a.privilege_type, ',' ORDER BY a.privilege_type), '-')
        FROM aclexplode(c.relacl) a JOIN pg_roles r ON r.oid = a.grantee WHERE r.rolname = 'anon') AS "anon",
       (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) AS "policies"
FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY 1;
\\echo '— مالك الجداول هو مستخدم الاتصال (يلزم كي لا يحجبه RLS)'
SELECT bool_and(pg_get_userbyid(relowner) = current_user) AS "owner_is_me"
FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r';
\\echo '— زبائن بلا هاتف (لا تكتشفهم المطابقة عند المراجعة)'
SELECT count(*) FILTER (WHERE "phone" IS NULL) AS "without_phone", count(*) AS "customers" FROM "customers";
\\echo '— الأعداد والبصمات'
${FINGERPRINT}
ORDER BY 1;
ROLLBACK;
`

/** REPEATABLE READ: المقارنة قبل وبعد على لقطة واحدة، فلا يربكها موظف يعمل أثناء التطبيق */
const rollout = (end) => `
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" IN (${NEW})) THEN
    RAISE EXCEPTION 'migration مسجَّلة مسبقاً';
  END IF;
  IF (SELECT count(*) FROM "_prisma_migrations" WHERE "migration_name" IN (${list(previous)})
      AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL) <> ${previous.length} THEN
    RAISE EXCEPTION 'migration سابقة غير مطبَّقة';
  END IF;
  IF (SELECT count(*) FROM "roles" WHERE "name" IN ('admin', 'staff')) <> 2 THEN
    RAISE EXCEPTION 'الدوران admin وstaff غير موجودين';
  END IF;
END $$;
CREATE TEMP TABLE rollout_before ON COMMIT DROP AS ${FINGERPRINT};
${MIGRATIONS.map(
  ({ name, sql, checksum }) => `${sql}
INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "started_at", "applied_steps_count")
VALUES ('${randomUUID()}', '${checksum}', clock_timestamp(), '${name}', clock_timestamp(), 1);`,
).join('\n')}
CREATE TEMP TABLE rollout_after ON COMMIT DROP AS ${FINGERPRINT};
DO $$
DECLARE changed text;
BEGIN
  SELECT string_agg(b."table", ', ') INTO changed
  FROM rollout_before b JOIN rollout_after a USING ("table")
  WHERE (a."rows", a."md5") IS DISTINCT FROM (b."rows", b."md5");
  IF changed IS NOT NULL THEN RAISE EXCEPTION 'تغيّرت بيانات قائمة: %', changed; END IF;
  IF (SELECT count(*) FROM "_PermissionToRole" l JOIN "permissions" p ON p."id" = l."A"
      WHERE p."key" = 'registrations.review') <> 2 THEN RAISE EXCEPTION 'روابط الصلاحية ليست 2'; END IF;
  IF EXISTS (SELECT 1 FROM "shop_settings"
      WHERE "customerPortalEnabled" OR "customerBookingEnabled" OR "portalWhatsapp" IS DISTINCT FROM '+963988122608') THEN
    RAISE EXCEPTION 'التسجيل والحجز يجب أن يبقيا مغلقين والرقم هو الافتراضي';
  END IF;
  IF EXISTS (SELECT 1 FROM "bookings" WHERE "source" <> 'STAFF' OR "clientRequestId" IS NOT NULL) THEN
    RAISE EXCEPTION 'الحجوزات القائمة يجب أن تكون كلها STAFF';
  END IF;
  IF (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relrowsecurity
      AND relname IN ('customer_registrations', 'customer_sessions', 'customer_push_subscriptions', 'staff_events')) <> 4 THEN
    RAISE EXCEPTION 'RLS غير مفعَّلة على الجداول الجديدة';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap') THEN
    RAISE EXCEPTION 'bookings_no_overlap مفقود';
  END IF;
END $$;
\\echo '— كل التحققات نجحت، والبيانات القائمة مطابقة حرفياً'
SELECT "table", "rows", "md5" FROM rollout_after ORDER BY 1;
${end};
`

if (mode === 'check') {
  for (const { name, checksum } of MIGRATIONS) console.log(`${name} ${checksum}`)
  psql(CHECK)
} else if (mode === 'backup') {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '')
  const folder = join(homedir(), 'backups/golden-touch', `${stamp}Z-before-portal`)
  process.umask(0o077) // الملف يحوي بيانات زبائن: لصاحب الجهاز وحده
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'full.dump')
  run('pg_dump', ['-Fc', '-f', file], { pooled: false })
  run('pg_restore', ['-l', '-f', '/dev/null', file])
  console.log(`نسخة مقروءة: ${file}`)
} else if (mode === 'rollback') {
  // عكس ترتيب التطبيق، وفي معاملة واحدة بدل معاملة لكل ملف
  const files = ['CUSTOMER_BOOKING_ROLLBACK.sql', 'CUSTOMER_PORTAL_ROLLBACK.sql'].map((name) =>
    readFileSync(join(root, 'docs', name), 'utf8').replace(/^(BEGIN|COMMIT);$/gm, ''),
  )
  psql(`BEGIN;\nSET LOCAL lock_timeout = '5s';\n${files.join('\n')}\nCOMMIT;`)
  console.log('تم التراجع. أعد نشر الكود السابق.')
} else {
  psql(rollout(mode === 'apply' ? 'COMMIT' : 'ROLLBACK'))
  console.log(mode === 'apply' ? 'طُبِّقت وسُجِّلت.' : 'تجربة فقط: أُلغي كل شيء.')
}
