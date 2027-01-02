/**
 * نسخة تجريبية كاملة على هذا الجهاز بقاعدة PostgreSQL محلية مستقلة (في .trial/، خارج Git).
 *
 *   npm run trial               بناء ثم تشغيل: http://localhost:3100
 *   npm run trial -- --no-build تشغيل آخر بناء
 *   npm run trial -- --lan      يفتحها لأجهزة الشبكة المحلية (هاتف على الواي فاي نفسه)
 *   npm run trial -- --reset    حذف القاعدة التجريبية والبدء من جديد
 *
 * **لا تصل إلى الإنتاج:** رابط القاعدة ثابت هنا (127.0.0.1) ولا يُقرأ من أي .env، والعمليات تعمل من
 * مجلد بلا .env وبمفاتيح إشعارات خاصة بها. تتطلب PostgreSQL مثبّتاً (initdb وpg_ctl في PATH).
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const flags = new Set(process.argv.slice(2))
const known = ['--no-build', '--lan', '--reset']
const unknown = [...flags].filter((flag) => !known.includes(flag))
if (unknown.length) fail(`خيار غير معروف: ${unknown.join(' ')}. المتاح: ${known.join(' ')}`)

const DB_PORT = 5433
const API_PORT = 4100
const WEB_PORT = 3100
const DATABASE_URL = `postgresql://trial@127.0.0.1:${DB_PORT}/postgres`
const ADMIN = { email: 'admin@trial.local', password: 'trial-admin-1' }
const STAFF = { email: 'staff@trial.local', password: 'trial-staff-1' }

const dir = join(root, '.trial')
const data = join(dir, 'db')
const cwd = join(dir, 'run') // بلا .env
const children = []
let stopping = false

function fail(message) {
  console.error(message)
  process.exit(1)
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', ...options })
  if (result.error?.code === 'ENOENT') fail(`${command} غير موجود: ثبّت PostgreSQL وأضفه إلى PATH`)
  return result.status === 0
}

const pgRunning = () => run('pg_ctl', ['-D', data, 'status'], { stdio: 'ignore' })
const stopDb = () => run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' })

function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM')
  stopDb()
  process.exit(code)
}

/** مفتاح الجلسات ومفتاحا الإشعارات: تُولَّد مرة وتبقى، كي لا يخرج الحساب ولا يسقط اشتراك الهاتف */
function secrets() {
  const file = join(dir, 'secrets.json')
  if (!existsSync(file)) {
    const { publicKey, privateKey } = require('web-push').generateVAPIDKeys()
    const jwt = randomBytes(32).toString('hex')
    writeFileSync(file, JSON.stringify({ jwt, publicKey, privateKey }), { mode: 0o600 })
  }
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** بيانات وهمية لأول تشغيل فقط */
async function seedDemo() {
  const { PrismaClient } = require('@prisma/client')
  const db = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } })
  try {
    if (await db.customer.count()) return
    for (const service of await db.service.findMany()) {
      await db.service.update({ where: { id: service.id }, data: { price: 50_000 } })
    }
    await db.customer.createMany({
      data: ['زبون أول', 'زبون ثانٍ', 'زبون ثالث'].map((name, i) => ({
        name,
        phone: `090000000${i + 1}`,
      })),
    })
    await db.shopSettings.update({
      where: { id: 1 },
      data: { shopName: 'صالون تجريبي', customerPortalEnabled: true },
    })
  } finally {
    await db.$disconnect()
  }
}

mkdirSync(cwd, { recursive: true })
if (flags.has('--reset') && existsSync(join(data, 'PG_VERSION'))) {
  if (pgRunning()) stopDb()
  rmSync(data, { recursive: true, force: true })
  console.log('حُذفت القاعدة التجريبية.')
}

if (!flags.has('--no-build')) {
  // npm run يضبط npm_execpath؛ تشغيله عبر Node يعمل على Windows أيضاً
  const npm = process.env.npm_execpath
  if (!npm) fail('شغّله عبر: npm run trial')
  if (!run(process.execPath, [npm, 'run', 'build'], { cwd: root })) fail('فشل البناء')
}

if (!existsSync(join(data, 'PG_VERSION'))) {
  const args = ['-D', data, '-U', 'trial', '-A', 'trust', '-E', 'UTF8', '--no-locale']
  if (!run('initdb', args, { stdio: ['ignore', 'ignore', 'inherit'] })) fail('فشل إنشاء القاعدة')
}
process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())

const log = join(dir, 'postgres.log')
const options = `-p ${DB_PORT} -c listen_addresses=127.0.0.1 -c unix_socket_directories=`
if (
  !pgRunning() &&
  !run('pg_ctl', ['-D', data, '-l', log, '-o', options, '-w', 'start'], { stdio: 'ignore' })
) {
  fail(`لم تبدأ القاعدة. التفاصيل في ${log}`)
}

const { jwt, publicKey, privateKey } = secrets()
const env = {
  ...process.env,
  DATABASE_URL,
  DIRECT_URL: DATABASE_URL,
  // شبكة بطيئة: مهلة Node الافتراضية (250ms لكل عنوان) لا تكفي للوصول إلى خدمة الإشعارات
  NODE_OPTIONS: '--network-family-autoselection-attempt-timeout=2000',
  NODE_ENV: 'development', // كوكي بلا Secure كي يعمل على http
  JWT_SECRET: jwt,
  COOKIE_NAME: 'trial_token',
  KEEP_ALIVE_URL: `http://127.0.0.1:${API_PORT}`,
  VAPID_PUBLIC_KEY: publicKey,
  VAPID_PRIVATE_KEY: privateKey,
  VAPID_SUBJECT: 'https://trial.example',
  CONTACT_EMAIL: 'contact@trial.example',
  SEED_ADMIN_NAME: 'مدير تجريبي',
  SEED_ADMIN_EMAIL: ADMIN.email,
  SEED_ADMIN_PASSWORD: ADMIN.password,
  SEED_STAFF_NAME: 'مشرف تجريبي',
  SEED_STAFF_EMAIL: STAFF.email,
  SEED_STAFF_PASSWORD: STAFF.password,
}
const prisma = join(require.resolve('prisma/package.json'), '../build/index.js')
const schema = join(root, 'apps/api/prisma/schema.prisma')
const seed = join(root, 'apps/api/prisma/seed.ts')
const quiet = { env, stdio: ['ignore', 'ignore', 'inherit'] }
if (!run(process.execPath, [prisma, 'migrate', 'deploy', '--schema', schema], quiet)) stop(1)
if (!run(process.execPath, ['--no-warnings', seed], quiet)) stop(1)
await seedDemo()

const lan = flags.has('--lan')
const apps = [
  ['apps/api/dist/main.js', { PORT: String(API_PORT), API_HOST: '127.0.0.1' }],
  [
    'apps/web/.output/server/index.mjs',
    {
      PORT: String(WEB_PORT),
      HOST: lan ? '0.0.0.0' : '127.0.0.1',
      NUXT_API_BASE_URL: `http://127.0.0.1:${API_PORT}`,
    },
  ],
]
for (const [script, extra] of apps) {
  const out = openSync(join(dir, script.includes('api') ? 'api.log' : 'web.log'), 'w')
  const child = spawn(process.execPath, [join(root, script)], {
    cwd,
    env: { ...env, ...extra },
    stdio: ['ignore', out, out],
  })
  child.on('exit', (code) => {
    if (stopping) return
    console.error(`توقّف ${script} (${code}). السجل في .trial/`)
    stop(1)
  })
  children.push(child)
}

const lanUrls = Object.values(networkInterfaces())
  .flat()
  .filter((address) => address.family === 'IPv4' && !address.internal)
  .map((address) => `http://${address.address}:${WEB_PORT}`)
console.log(`
نسخة تجريبية — لا علاقة لها ببيانات الصالون
  الموقع:  http://localhost:${WEB_PORT}
  المدير:  ${ADMIN.email} / ${ADMIN.password}
  المشرف:  ${STAFF.email} / ${STAFF.password}
  هاتف مسجّل مسبقاً للتجربة: 0900000001${lan ? `\n  من الشبكة: ${lanUrls.join('  ')}` : ''}
السجل في .trial/api.log. Ctrl+C للإيقاف. البيانات تبقى للمرة القادمة.`)
