/**
 * تطبيق migration إشعارات الزبائن على الإنتاج — docs/CUSTOMER_NOTIFICATIONS_ROLLOUT.md. يتطلب psql وpg_dump.
 *
 *   node scripts/customer-notifications-rollout.mjs check              قراءة فقط (معاملة READ ONLY)
 *   node scripts/customer-notifications-rollout.mjs backup             نسخة كاملة في ~/backups/golden-touch
 *   node scripts/customer-notifications-rollout.mjs dry-run --confirm  التطبيق والتحقق ثم ROLLBACK (قاعدة محلية فقط)
 *   node scripts/customer-notifications-rollout.mjs apply --confirm    التطبيق والتحقق ثم COMMIT
 *   node scripts/customer-notifications-rollout.mjs rollback --confirm الملف docs/CUSTOMER_NOTIFICATIONS_ROLLBACK.sql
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
const NAME = '20270102000000_customer_notifications'
const sql = readFileSync(join(dir, NAME, 'migration.sql'))
const checksum = createHash('sha256').update(sql).digest('hex') // كما تحسبه Prisma
const list = (names) => names.map((name) => `'${name}'`).join(', ')
/** كل ما في المستودع غيرها: يجب أن يكون مطبَّقاً، وإلا طبّقه Render عند النشر بلا فحص */
const previous = readdirSync(dir).filter((name) => /^\d/.test(name) && name !== NAME)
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
  'customer_push_subscriptions',
  'customer_registrations',
  'customer_sessions',
  'customers',
  'permissions',
  'push_subscriptions',
  'recurring_booking_services',
  'recurring_bookings',
  'roles',
  'services',
  'shop_settings',
  'staff_events',
  'users',
]
const COLUMN = 'customerReminderMinutes'
const PERMISSION = 'announcements.manage'
/** عدد وبصمة كل جدول، بلا ما تضيفه الـ migration: فالبصمتان قبل وبعد يجب أن تتطابقا حرفياً */
const FINGERPRINT = TABLES.map((table) => {
  const where = {
    _PermissionToRole: `WHERE t."A" NOT IN (SELECT "id" FROM "permissions" WHERE "key" = '${PERMISSION}')`,
    permissions: `WHERE t."key" <> '${PERMISSION}'`,
    _prisma_migrations: `WHERE t."migration_name" <> '${NAME}'`,
  }[table]
  const row = `(to_jsonb(t) - '${COLUMN}')::text`
  return `SELECT '${table}' AS "table", count(*) AS "rows", md5(coalesce(string_agg(${row}, ',' ORDER BY ${row}), '')) AS "md5" FROM "${table}" t ${where ?? ''}`
}).join('\nUNION ALL ')

const CHECK = `
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
\\echo '— الـ migrations المسجَّلة'
SELECT "migration_name", "finished_at" IS NOT NULL AS "finished", "rolled_back_at" IS NOT NULL AS "rolled_back"
FROM "_prisma_migrations" ORDER BY "migration_name";
\\echo '— أسماء تتعارض مع الـ migration (يجب 0)'
SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND (relname LIKE 'customer\\_notifications%' OR relname LIKE 'announcements%'))
     + (SELECT count(*) FROM pg_type WHERE typname IN ('AnnouncementAudience', 'CustomerNotificationType'))
     + (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND column_name = '${COLUMN}') AS "conflicts";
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
\\echo '— حسابات مقبولة (يصلها الإشعار)، ومنها ما له هاتف يستقبل'
SELECT count(DISTINCT r."customerId") AS "accounts", count(DISTINCT r."customerId") FILTER (WHERE p."id" IS NOT NULL) AS "with_push"
FROM "customer_registrations" r
LEFT JOIN "customer_sessions" s ON s."registrationId" = r."id"
LEFT JOIN "customer_push_subscriptions" p ON p."sessionId" = s."id"
WHERE r."status" = 'APPROVED';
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
  IF EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '${NAME}') THEN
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
${sql}
INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "started_at", "applied_steps_count")
VALUES ('${randomUUID()}', '${checksum}', clock_timestamp(), '${NAME}', clock_timestamp(), 1);
CREATE TEMP TABLE rollout_after ON COMMIT DROP AS ${FINGERPRINT};
DO $$
DECLARE changed text;
BEGIN
  SELECT string_agg(b."table", ', ') INTO changed
  FROM rollout_before b JOIN rollout_after a USING ("table")
  WHERE (a."rows", a."md5") IS DISTINCT FROM (b."rows", b."md5");
  IF changed IS NOT NULL THEN RAISE EXCEPTION 'تغيّرت بيانات قائمة: %', changed; END IF;
  IF (SELECT array_agg(r."name") FROM "_PermissionToRole" l JOIN "permissions" p ON p."id" = l."A"
      JOIN "roles" r ON r."id" = l."B" WHERE p."key" = '${PERMISSION}') IS DISTINCT FROM ARRAY['admin'] THEN
    RAISE EXCEPTION 'الصلاحية يجب أن تكون للمدير وحده';
  END IF;
  IF (SELECT array_agg("${COLUMN}") FROM "shop_settings") IS DISTINCT FROM ARRAY[30] THEN
    RAISE EXCEPTION 'مدة التذكير يجب أن تكون 30';
  END IF;
  IF (SELECT count(*) FROM "announcements") + (SELECT count(*) FROM "customer_notifications") <> 0 THEN
    RAISE EXCEPTION 'الجدولان الجديدان ليسا فارغين';
  END IF;
  IF (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relrowsecurity
      AND relname IN ('announcements', 'customer_notifications')) <> 2 THEN
    RAISE EXCEPTION 'RLS غير مفعَّلة على الجدولين الجديدين';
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
  console.log(`${NAME} ${checksum}`)
  psql(CHECK)
} else if (mode === 'backup') {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '')
  const folder = join(homedir(), 'backups/golden-touch', `${stamp}Z-before-notifications`)
  process.umask(0o077) // الملف يحوي بيانات زبائن: لصاحب الجهاز وحده
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'full.dump')
  run('pg_dump', ['-Fc', '-f', file], { pooled: false })
  run('pg_restore', ['-l', '-f', '/dev/null', file])
  console.log(`نسخة مقروءة: ${file}`)
} else if (mode === 'rollback') {
  // فيه BEGIN وCOMMIT وتحققه
  psql(readFileSync(join(root, 'docs/CUSTOMER_NOTIFICATIONS_ROLLBACK.sql'), 'utf8'))
  console.log('تم التراجع. أعد نشر الكود السابق.')
} else {
  psql(rollout(mode === 'apply' ? 'COMMIT' : 'ROLLBACK'))
  console.log(mode === 'apply' ? 'طُبِّقت وسُجِّلت.' : 'تجربة فقط: أُلغي كل شيء.')
}
