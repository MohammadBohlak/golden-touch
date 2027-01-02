/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * e2e لبوابة الزبون عبر طبقة HTTP الكاملة مع Prisma وهمي في الذاكرة — **لا يلمس أي قاعدة بيانات**.
 * (docs/CUSTOMER_PORTAL_PLAN.md — المرحلة 2)
 *
 * عزل الإنتاج كما في staff.e2e-spec.ts: عنوان قاعدة ميت قبل استيراد التطبيق، وأي جدول غير معرَّف
 * في الوهمي يرمي خطأ.
 */
process.env.DATABASE_URL = 'postgresql://e2e:e2e@127.0.0.1:1/e2e'
process.env.DIRECT_URL = 'postgresql://e2e:e2e@127.0.0.1:1/e2e'
process.env.KEEP_ALIVE_URL = 'http://127.0.0.1:9'
process.env.JWT_SECRET = 'e2e-secret-e2e-secret-e2e-secret-e2e-secret'
process.env.NODE_ENV = 'test'
process.env.CONTACT_EMAIL = '' // لا تُقرأ من .env المحلي

import { randomUUID } from 'node:crypto'
import { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcrypt'
import request from 'supertest'
import { PERMISSIONS, STAFF_PERMISSIONS } from '../prisma/permissions'
import { AppModule } from '../src/app.module'
import { AppConfig } from '../src/config/app-config'
import { MAX_ACCOUNTS, PHONE_LIMIT } from '../src/modules/portal/customer-login.service'
import { MAX_PENDING } from '../src/modules/portal/portal.service'
import { MAX_SESSIONS } from '../src/modules/portal/portal-session.service'
import { DAY_MS, PORTAL_COOKIE, SESSION_MAX_IDLE_DAYS } from '../src/modules/portal/portal.session'
import { RequestWindow, UPSTREAM_LIMIT } from '../src/modules/portal/shop-route.calc'
import { ShopRouteService } from '../src/modules/portal/shop-route.service'
import { CustomerInboxPushService } from '../src/modules/customer-inbox/customer-inbox-push.service'
import { PAGE_SIZE } from '../src/modules/customer-inbox/customer-inbox.service'
import { CustomerNoticesService } from '../src/modules/customer-notices/customer-notices.service'
import { PushSenderService } from '../src/modules/push/push-sender.service'
import { generatePortalToken, hashPortalToken } from '../src/modules/portal/portal.token'
import { StaffEventPushService } from '../src/modules/staff-events/staff-event-push.service'
import { PrismaService } from '../src/prisma/prisma.service'
import { setupApp } from '../src/setup-app'

const PASSWORD = 'e2e-password-1'
const SECRET = 'my secret 12'
const REGISTERED = '0991234567'
const UNKNOWN = '0987654321'
const SHOP_WHATSAPP = '0955555555'

const passwordHash = bcrypt.hashSync(PASSWORD, 4)
const user = (name: string, keys: string[]) => ({
  id: randomUUID(),
  name,
  email: `${name}@e2e.test`,
  phone: null,
  passwordHash,
  isActive: true,
  roleId: 1,
  role: { id: 1, name, label: name, permissions: keys.map((key) => ({ key })) },
})
const users = [
  user(
    'admin',
    PERMISSIONS.map(([key]) => key),
  ),
  user('staff', STAFF_PERMISSIONS),
]

const SERVICE = randomUUID()
const HIDDEN = randomUUID()

const freshDb = () => ({
  settings: {
    id: 1,
    shopName: 'Golden Touch',
    openTime: '10:00',
    closeTime: '22:00',
    slotMinutes: 15,
    timezone: 'Asia/Damascus',
    daysOff: [] as number[],
    customerPortalEnabled: true,
    portalWhatsapp: null as string | null,
    customerBookingEnabled: true,
    customerReminderMinutes: 30,
    latitude: null as number | null,
    longitude: null as number | null,
    updatedAt: new Date(),
  },
  registrations: [] as any[],
  sessions: [] as any[],
  subs: [] as any[],
  services: [
    {
      id: SERVICE,
      name: 'شعر',
      price: 25000,
      durationMinutes: 30,
      isActive: true,
      archivedAt: null,
    },
    { id: HIDDEN, name: 'مخفية', price: 9, durationMinutes: 30, isActive: false, archivedAt: null },
  ] as any[],
  bookings: [] as any[],
  events: [] as any[],
  notifications: [] as any[],
  /** ترتيب ما جرى داخل معاملة الحجز */
  log: [] as string[],
})
let db = freshDb()

const defined = (data: object) =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))
const matches = (row: any, where: object) =>
  Object.entries(where).every(([key, value]): boolean => {
    if (key === 'OR') return value.some((part: object) => matches(row, part))
    if (value instanceof Date) return row[key].getTime() === value.getTime()
    if (!value || typeof value !== 'object') return row[key] === value
    return Object.entries(value as Record<string, any>).every(([op, arg]) => {
      if (op === 'not') return row[key] !== arg
      if (op === 'in') return arg.includes(row[key])
      if (op === 'gt') return row[key] > arg
      if (op === 'gte') return row[key] >= arg
      if (op === 'lt') return row[key] < arg
      if (op === 'lte') return row[key] <= arg
      throw new Error(`fake prisma: عامل غير مدعوم ${op}`)
    })
  })
/** يحترم select: حقل زائد يطلبه الكود يظهر في الاختبار */
const pick = (row: any, select?: object) =>
  select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])) : { ...row }

const booking = (over: Record<string, any> = {}): any => ({
  id: randomUUID(),
  customerId: randomUUID(),
  serviceId: SERVICE,
  serviceName: 'شعر',
  price: 25000,
  paidAmount: null,
  durationMinutes: 30,
  status: 'ACTIVE',
  notes: null,
  cancelReason: null,
  source: 'STAFF',
  clientRequestId: null,
  createdAt: new Date(),
  ...over,
  endAt: over.endAt ?? new Date(over.startAt.getTime() + 30 * 60_000),
})

const notification = (over: Record<string, any> = {}): any => ({
  id: randomUUID(),
  type: 'ANNOUNCEMENT',
  customerId: randomUUID(),
  title: 'عطلة',
  body: 'الصالون مغلق غداً.',
  url: '/book/notifications',
  tag: 'announcement-1',
  announcementId: randomUUID(),
  dedupeKey: null,
  readAt: null,
  expiresAt: new Date(Date.now() + DAY_MS),
  claimedBy: null,
  claimedAt: null,
  attempts: 0,
  pushedAt: null,
  createdAt: new Date(),
  ...over,
})

const registrationOf = (session: any) =>
  db.registrations.find((r) => r.id === session.registrationId)

const tables: Record<string, any> = {
  user: {
    findUnique: async ({ where }: any) => users.find((u) => matches(u, where)) ?? null,
    update: async () => ({}),
  },
  shopSettings: {
    findUnique: async () => db.settings,
    update: async ({ data }: any) => Object.assign(db.settings, defined(data)),
  },
  customerRegistration: {
    findUnique: async ({ where }: any) => {
      const row = db.registrations.find((r) => matches(r, where))
      return row ? { ...row } : null
    },
    count: async ({ where }: any) => db.registrations.filter((r) => matches(r, where)).length,
    create: async ({ data }: any) => {
      const row = {
        id: randomUUID(),
        status: 'PENDING',
        rejectReason: null,
        customerId: null,
        reviewedById: null,
        requestedAt: new Date(),
        ...data,
      }
      db.registrations.push(row)
      return { ...row }
    },
    findFirst: async ({ where }: any) => db.registrations.find((r) => matches(r, where)) ?? null,
    findMany: async ({ where, select }: any) =>
      db.registrations.filter((r) => matches(r, where)).map((r) => pick(r, select)),
    updateMany: async ({ where, data }: any) => {
      const rows = db.registrations.filter((r) => matches(r, where))
      rows.forEach((r) => Object.assign(r, defined(data)))
      return { count: rows.length }
    },
  },
  customerSession: {
    findUnique: async ({ where }: any) => {
      const row = db.sessions.find((s) => matches(s, where))
      return row ? { ...row, registration: { ...registrationOf(row) } } : null
    },
    create: async ({ data }: any) => {
      db.sessions.push({ id: randomUUID(), lastSeenAt: new Date(), ...data })
    },
    findMany: async ({ where, skip }: any) =>
      db.sessions
        .filter((s) => matches(s, where))
        .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
        .slice(skip),
    updateMany: async ({ where: { registration, ...where }, data }: any) => {
      const rows = db.sessions.filter(
        (s) => matches(s, where) && (!registration || matches(registrationOf(s), registration)),
      )
      rows.forEach((s) => Object.assign(s, data))
      return { count: rows.length }
    },
    /** كما في القاعدة: ON DELETE CASCADE على الاشتراكات */
    deleteMany: async ({ where }: any) => {
      const gone = db.sessions.filter((s) => matches(s, where)).map((s) => s.id)
      db.sessions = db.sessions.filter((s) => !gone.includes(s.id))
      db.subs = db.subs.filter((s) => !gone.includes(s.sessionId))
    },
  },
  customerPushSubscription: {
    upsert: async ({ where, create, update }: any) => {
      const row = db.subs.find((s) => matches(s, where))
      if (row) Object.assign(row, update)
      else db.subs.push({ ...create })
    },
    deleteMany: async ({ where }: any) => {
      db.subs = db.subs.filter((s) => !matches(s, where))
    },
  },
  customerNotification: {
    create: async ({ data }: any) => {
      db.notifications.push(notification(data))
    },
    findFirst: async ({ where }: any) => db.notifications.find((n) => matches(n, where)) ?? null,
    /** الأحدث أولاً ثم المعرّف، كما تطلبه صفحة الجرس */
    findMany: async ({ where, select, take }: any) =>
      db.notifications
        .filter((n) => matches(n, where))
        .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
        .slice(0, take)
        .map((n) => pick(n, select)),
    count: async ({ where }: any) => db.notifications.filter((n) => matches(n, where)).length,
    updateMany: async ({ where, data: { attempts, ...data } }: any) => {
      const rows = db.notifications.filter((n) => matches(n, where))
      for (const n of rows) {
        Object.assign(n, data)
        if (attempts) n.attempts += attempts.increment
      }
      return { count: rows.length }
    },
  },
  service: {
    findMany: async ({ where, select }: any) =>
      db.services.filter((s) => matches(s, where)).map((s) => pick(s, select)),
    findFirst: async ({ where }: any) => db.services.find((s) => matches(s, where)) ?? null,
  },
  booking: {
    findMany: async ({ where, select }: any) => {
      db.log.push('read')
      return db.bookings
        .filter((b) => matches(b, where))
        .sort((a, b) => a.startAt - b.startAt)
        .map((b) => pick(b, select))
    },
    findFirst: async ({ where, select }: any) => {
      const row = db.bookings.find((b) => matches(b, where))
      return row ? pick(row, select) : null
    },
    create: async ({ data, select }: any) => {
      const row = booking(data)
      db.bookings.push(row)
      return pick(row, select)
    },
    updateMany: async ({ where, data }: any) => {
      const rows = db.bookings.filter((b) => matches(b, where))
      rows.forEach((b) => Object.assign(b, data))
      return { count: rows.length }
    },
  },
  staffEvent: {
    create: async ({ data }: any) => {
      db.events.push(data)
    },
  },
  $queryRaw: async (sql: TemplateStringsArray) => {
    db.log.push(sql.join('?').includes('FOR NO KEY UPDATE') ? 'lock' : 'raw')
    return []
  },
  /** معاملة تتراجع فعلاً عند الخطأ */
  $transaction: async (arg: any) => {
    if (Array.isArray(arg)) return Promise.all(arg)
    const before = structuredClone([db.bookings, db.events])
    try {
      return await arg(tables)
    } catch (error) {
      ;[db.bookings, db.events] = before
      throw error
    }
  },
}
/** لا جدول زبائن هنا عمداً: لو بحثت البوابة عن الهاتف بين الزبائن لفشل الطلب بـ 500 */
const fakePrisma = new Proxy(
  {},
  {
    get: (_t, key) => {
      if (typeof key === 'symbol' || key === 'then' || /^on[A-Z]|^before/.test(key))
        return undefined
      if (tables[key]) return tables[key]
      throw new Error(`fake prisma: ${key} غير متوقع في مسارات البوابة`)
    },
  },
)

let app: INestApplication
let staffCookieName: string
let ip = 0

const http = () => request(app.getHttpServer())
/** عنوان جديد لكل طلب تسجيل كي لا تتداخل الاختبارات في حدّ المحاولات */
const register = (body: object, cookie?: string) => {
  const req = http()
    .post('/api/portal/registrations')
    .set('X-Forwarded-For', `10.1.${(ip >> 8) & 255}.${ip++ & 255}`)
  if (cookie) req.set('Cookie', cookie)
  return req.send(body)
}
const setCookies = (res: request.Response) =>
  (res.headers['set-cookie'] as unknown as string[] | undefined) ?? []
const portalCookie = (res: request.Response) =>
  setCookies(res)
    .find((c) => c.startsWith(`${PORTAL_COOKIE}=`))
    ?.split(';')[0]
const signUp = async (phone = UNKNOWN, password = SECRET) => {
  const res = await register({ name: 'أحمد', phone, password }).expect(200)
  return portalCookie(res)!
}
/** عنوان جديد لكل محاولة: يبقى حدّ الهاتف وحده */
const signIn = (body: object, cookie?: string) => {
  const req = http()
    .post('/api/portal/login')
    .set('X-Forwarded-For', `10.8.${(ip >> 8) & 255}.${ip++ & 255}`)
  if (cookie) req.set('Cookie', cookie)
  return req.send(body)
}
/** هاتف لا يتكرر بين الاختبارات فلا يتداخل حدّ محاولاته */
let line = 0
const newPhone = () => `0944${String(++line).padStart(6, '0')}`
const me = (cookie: string) => http().get('/api/portal/me').set('Cookie', cookie)
const login = async (name: string) => {
  const res = await http()
    .post('/api/auth/login')
    .set('X-Forwarded-For', `10.5.0.${ip++ & 255}`)
    .send({ email: `${name}@e2e.test`, password: PASSWORD })
    .expect(200)
  return { cookie: setCookies(res)[0].split(';')[0], jwt: res.body.accessToken as string }
}

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(fakePrisma)
    .compile()
  app = module.createNestApplication()
  setupApp(app as any)
  await app.init()
  staffCookieName = app.get(AppConfig).cookieName
})
afterAll(() => app?.close())
beforeEach(() => {
  db = freshDb()
})

describe('التسجيل', () => {
  it('يضع الرمز في كوكي httpOnly وحده ويخزّن بصمته', async () => {
    const res = await register({
      name: '  أحمد   العلي ',
      phone: '٠٩٨٧ ٦٥٤ ٣٢١',
      password: SECRET,
    }).expect(200)
    expect(res.body).toEqual({ name: 'أحمد العلي', phone: UNKNOWN, status: 'PENDING' })

    const raw = setCookies(res).find((c) => c.startsWith(PORTAL_COOKIE))!
    expect(raw).toMatch(/HttpOnly/i)
    expect(raw).toMatch(/SameSite=Lax/i)
    expect(raw).toMatch(/Path=\//)
    const token = portalCookie(res)!.split('=')[1]
    expect(db.sessions[0].tokenHash).toBe(hashPortalToken(token))
    expect(JSON.stringify([db.registrations, db.sessions])).not.toMatch(`${token}|${SECRET}`)
    expect(bcrypt.compareSync(SECRET, db.registrations[0].passwordHash)).toBe(true)
  })

  it('الرد متطابق لهاتف مسجّل وغير مسجّل', async () => {
    const [known, unknown] = [
      await register({ name: 'أحمد', phone: REGISTERED, password: SECRET }),
      await register({ name: 'أحمد', phone: UNKNOWN, password: SECRET }),
    ]
    expect(known.status).toBe(unknown.status)
    expect({ ...known.body, phone: '' }).toEqual({ ...unknown.body, phone: '' })
    const names = (r: request.Response) =>
      Object.keys(r.headers)
        .filter((h) => !h.startsWith('x-ratelimit'))
        .sort()
    expect(names(known)).toEqual(names(unknown))
  })

  it('جهاز له طلب لا يُنشئ ثانياً، والحقول الزائدة تُهمَل', async () => {
    const cookie = await signUp()
    const res = await register(
      {
        name: 'آخر',
        phone: REGISTERED,
        password: SECRET,
        status: 'APPROVED',
        customerId: randomUUID(),
      },
      cookie,
    ).expect(200)
    expect(res.body.name).toBe('أحمد')
    expect(db.registrations).toHaveLength(1)

    await register({
      name: 'سامر',
      phone: REGISTERED,
      password: SECRET,
      status: 'APPROVED',
      customerId: 'x',
    })
    expect(db.registrations[1]).toMatchObject({ status: 'PENDING', customerId: null })
  })

  it.each([
    [{ phone: UNKNOWN }, 'name'],
    [{ name: '123', phone: UNKNOWN }, 'name'],
    [{ name: 'http://x.co', phone: UNKNOWN }, 'name'],
    [{ name: 'أحمد\u202Eعلي', phone: UNKNOWN }, 'name'],
    [{ name: 'أحمد' }, 'phone'],
    [{ name: 'أحمد', phone: '991234567' }, 'phone'],
    [{ name: 'أحمد', phone: { a: 1 } }, 'phone'],
    [{ name: 'أحمد', phone: UNKNOWN, password: undefined }, 'password'],
    [{ name: 'أحمد', phone: UNKNOWN, password: '1234567' }, 'password'],
    [{ name: 'أحمد', phone: UNKNOWN, password: { length: 9 } }, 'password'],
    [{ name: 'أحمد', phone: UNKNOWN, password: '٠٩٨٧٦٥٤٣٢١' }, 'password'],
    [{ name: 'أحمد', phone: UNKNOWN, password: '+963 987 654 321' }, 'password'],
  ])('يرفض %j', async (body, field) => {
    const res = await register({ password: SECRET, ...body }).expect(400)
    expect(Object.keys(res.body.errors)).toEqual([field])
    expect(setCookies(res)).toEqual([])
    expect(db.registrations).toHaveLength(0)
  })

  it('جسم ضخم ← 413، وJSON تالف ← 400، برسالة عربية', async () => {
    const big = await register({
      name: 'ا'.repeat(200_000),
      phone: UNKNOWN,
      password: SECRET,
    }).expect(413)
    expect(big.body).toEqual({ statusCode: 413, message: 'حجم الطلب كبير جداً' })
    await http()
      .post('/api/portal/registrations')
      .set('X-Forwarded-For', '10.2.0.9')
      .set('Content-Type', 'application/json')
      .send('{"name":')
      .expect(400)
  })

  it('سقف الطلبات المعلّقة ← 503', async () => {
    db.registrations = Array.from({ length: MAX_PENDING }, () => ({ status: 'PENDING' }))
    await register({ name: 'أحمد', phone: UNKNOWN, password: SECRET }).expect(503)
    db.registrations[0].status = 'REJECTED'
    await register({ name: 'أحمد', phone: UNKNOWN, password: SECRET }).expect(200)
  })

  it('حدّ المحاولات لكل عنوان', async () => {
    const attempt = (from: string) =>
      http()
        .post('/api/portal/registrations')
        .set('X-Forwarded-For', from)
        .send({ name: 'أحمد', phone: UNKNOWN, password: SECRET })
    for (let i = 0; i < 10; i++) await attempt('10.9.9.9').expect(200)
    await attempt('10.9.9.9').expect(429)
    await attempt('10.9.9.8').expect(200)
  })
})

describe('حالة الطلب', () => {
  it('whatsapp للمعلّق مع رقم محدّد وحدهما، والسبب للمرفوض وحده', async () => {
    const cookie = await signUp()
    const row = db.registrations[0]
    row.rejectReason = 'الرقم غير صحيح'
    for (const number of [null, SHOP_WHATSAPP]) {
      for (const status of ['PENDING', 'APPROVED', 'REJECTED', 'REVOKED']) {
        db.settings.portalWhatsapp = number
        row.status = status
        row.customerId = status === 'APPROVED' ? randomUUID() : null
        const { body } = await me(cookie).expect(200)
        expect(body).toEqual({
          name: 'أحمد',
          phone: UNKNOWN,
          status,
          ...(status === 'PENDING' && number ? { whatsapp: number } : {}),
          ...(status === 'REJECTED' ? { rejectReason: 'الرقم غير صحيح' } : {}),
        })
      }
    }
  })

  it('رد التسجيل نفسه يحمل whatsapp فيظهر الزر فوراً', async () => {
    db.settings.portalWhatsapp = SHOP_WHATSAPP
    const res = await register({ name: 'أحمد', phone: UNKNOWN, password: SECRET }).expect(200)
    expect(res.body.whatsapp).toBe(SHOP_WHATSAPP)
  })

  it('تجدّد الكوكي، وتنتهي بعد مدة الخمول، ولا تكتب إلا مرة في اليوم', async () => {
    const cookie = await signUp()
    const row = db.sessions[0]
    const seen = row.lastSeenAt
    expect(portalCookie(await me(cookie).expect(200))).toBe(cookie)
    expect(row.lastSeenAt).toBe(seen)

    row.lastSeenAt = new Date(Date.now() - 2 * DAY_MS)
    await me(cookie).expect(200)
    expect(Date.now() - row.lastSeenAt.getTime()).toBeLessThan(DAY_MS)

    row.lastSeenAt = new Date(Date.now() - (SESSION_MAX_IDLE_DAYS + 1) * DAY_MS)
    await me(cookie).expect(401)
  })

  it('إعادة الإرسال للمرفوض وحده', async () => {
    const cookie = await signUp()
    const row = db.registrations[0]
    const resubmit = () =>
      http()
        .post('/api/portal/me/resubmit')
        .set('X-Forwarded-For', '10.2.0.1')
        .set('Cookie', cookie)
        .send({ name: 'أحمد العلي', phone: REGISTERED })
    for (const status of ['PENDING', 'APPROVED', 'REVOKED']) {
      row.status = status
      await resubmit().expect(409)
      expect(row).toMatchObject({ status, name: 'أحمد' })
    }
    Object.assign(row, { status: 'REJECTED', rejectReason: 'سبب' })
    const { body } = await resubmit().expect(200)
    expect(body).toEqual({ name: 'أحمد العلي', phone: REGISTERED, status: 'PENDING' })
    expect(row.rejectReason).toBe('سبب') // يبقى للمراجِع
  })

  it('الخروج يبطل الرمز نفسه لا الكوكي وحده', async () => {
    const cookie = await signUp()
    const res = await http().post('/api/portal/logout').set('Cookie', cookie).expect(200)
    expect(portalCookie(res)).toBe(`${PORTAL_COOKIE}=`)
    await me(cookie).expect(401)
    expect(db.registrations).toHaveLength(1)
  })
})

describe('الدخول بالهاتف وكلمة المرور', () => {
  const account = async (over: Record<string, any> = {}, password = SECRET) => {
    const row = {
      id: randomUUID(),
      name: 'أحمد',
      phone: newPhone(),
      status: 'APPROVED',
      rejectReason: null,
      customerId: randomUUID(),
      requestedAt: new Date(Date.now() + db.registrations.length),
      passwordHash: await bcrypt.hash(password, 4),
      ...over,
    }
    db.registrations.push(row)
    return row
  }

  it('من جهاز آخر وبأي صيغة للرقم، والتسجيل مغلق، ويبقى الجهاز الأول داخلاً', async () => {
    const phone = newPhone()
    const first = await signUp(phone, 'سري ١٢٣٤٥')
    db.settings.customerPortalEnabled = false
    for (const typed of [phone, `+963${phone.slice(1)}`, `00963 ${phone.slice(1)}`]) {
      const res = await signIn({ phone: typed, password: 'سري 12345' }).expect(200)
      expect(res.body).toEqual({ name: 'أحمد', phone, status: 'PENDING' })
      expect(setCookies(res)[0]).toMatch(/HttpOnly/i)
      expect(portalCookie(res)).not.toBe(first)
      await me(portalCookie(res)!).expect(200)
    }
    await me(first).expect(200)
    expect(db.registrations).toHaveLength(1)
  })

  it('الرد واحد لهاتف مجهول وكلمة خاطئة وحساب بلا كلمة مرور، بعدد المقارنات نفسه', async () => {
    const [known, bare] = [await account(), await account({ passwordHash: null })]
    const compare = jest.spyOn(bcrypt, 'compare')
    const seen = []
    for (const phone of [known.phone, bare.phone, newPhone()]) {
      compare.mockClear()
      const res = await signIn({ phone, password: 'wrong-password' }).expect(401)
      expect(setCookies(res)).toEqual([])
      seen.push([res.body, compare.mock.calls.length])
    }
    compare.mockRestore()
    const body = { statusCode: 401, message: 'رقم الهاتف أو كلمة المرور غير صحيحة' }
    expect(seen).toEqual(Array(3).fill([body, MAX_ACCOUNTS]))
  })

  it('هاتف واحد لأكثر من شخص: كلمة المرور تحدّد الحساب، والمقبول يسبق الموقوف', async () => {
    const phone = newPhone()
    await account({ phone, name: 'الأب' }, 'father-pass')
    await account({ phone: `+963${phone.slice(1)}`, name: 'الابن' }, 'son-password')
    await account({ phone, name: 'موقوف', status: 'REVOKED' }, 'son-password')
    const name = async (password: string) =>
      (await signIn({ phone, password }).expect(200)).body.name
    expect(await name('father-pass')).toBe('الأب')
    expect(await name('son-password')).toBe('الابن')
  })

  it('حدّ المحاولات للهاتف مهما تغيّر العنوان، ولو كان مجهولاً، ولا يمسّ الداخل', async () => {
    for (const phone of [(await account()).phone, newPhone()]) {
      for (let i = 0; i < PHONE_LIMIT.attempts; i++) {
        await signIn({ phone, password: 'wrong-password' }).expect(401)
      }
      const other = `+963${phone.slice(1)}` // صيغة أخرى للرقم نفسه
      await signIn({ phone: other, password: SECRET }).expect(429)
    }
    await signIn({ phone: (await account()).phone, password: SECRET }).expect(200)
  }, 20_000)

  it('حدّ لكل عنوان', async () => {
    const attempt = () =>
      http()
        .post('/api/portal/login')
        .set('X-Forwarded-For', '10.9.8.7')
        .send({ phone: newPhone(), password: 'x' })
    for (let i = 0; i < 10; i++) await attempt().expect(401)
    await attempt().expect(429)
  })

  it('يستبدل جلسة الجهاز نفسه، والأقدم استعمالاً يخرج فوق الحدّ', async () => {
    const { id, phone } = await account()
    const body = { phone, password: SECRET }
    const first = portalCookie(await signIn(body).expect(200))!
    const second = portalCookie(await signIn(body, first).expect(200))!
    await me(first).expect(401)
    await me(second).expect(200)

    db.sessions = Array.from({ length: MAX_SESSIONS }, (_, i) => ({
      id: `s${i}`,
      registrationId: id,
      tokenHash: `t${i}`,
      lastSeenAt: new Date(Date.now() - (i + 1) * 1000),
    }))
    await signIn(body).expect(200)
    expect(db.sessions).toHaveLength(MAX_SESSIONS)
    expect(db.sessions.map((s) => s.id)).not.toContain(`s${MAX_SESSIONS - 1}`)
  })

  it.each([
    [{ phone: 'name@example.com', password: SECRET }, 'phone'],
    [{ phone: UNKNOWN }, 'password'],
    [{ phone: UNKNOWN, password: '' }, 'password'],
    [{ phone: UNKNOWN, password: { a: 1 } }, 'password'],
  ])('يرفض %j', async (body, field) => {
    const res = await signIn(body).expect(400)
    expect(Object.keys(res.body.errors)).toEqual([field])
  })
})

describe('إشعار الطاقم بطلب جديد', () => {
  const TARGET = { endpoint: 'https://fcm.googleapis.com/x', p256dh: 'p', auth: 'a' }
  const findMany = jest.fn()
  let send: jest.SpyInstance
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30))

  beforeEach(() => {
    const sender = app.get(PushSenderService)
    findMany.mockReset().mockResolvedValue([TARGET])
    tables.pushSubscription = { findMany }
    jest.spyOn(sender, 'enabled', 'get').mockReturnValue(true)
    send = jest.spyOn(sender, 'send').mockResolvedValue({ sent: 1, removed: 0, failed: 0 })
  })
  afterEach(() => {
    jest.restoreAllMocks()
    delete tables.pushSubscription
  })

  it('الاسم بلا هاتف، لأصحاب registrations.review، عند التسجيل وإعادة الإرسال', async () => {
    const cookie = await signUp()
    await register({ name: 'أحمد', phone: UNKNOWN, password: SECRET }, cookie).expect(200) // جهاز له طلب: لا إشعار
    await settle()
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(
      [TARGET],
      { title: 'طلب تسجيل جديد', body: 'أحمد', tag: 'registrations', url: '/registrations' },
      expect.any(Number),
    )
    expect(findMany.mock.calls[0][0].where.user).toEqual({
      isActive: true,
      role: { permissions: { some: { key: 'registrations.review' } } },
    })

    db.registrations[0].status = 'REJECTED'
    await http()
      .post('/api/portal/me/resubmit')
      .set('X-Forwarded-For', '10.2.0.3')
      .set('Cookie', cookie)
      .send({ name: 'سامر', phone: UNKNOWN })
      .expect(200)
    await settle()
    expect(send.mock.calls[1][1].body).toBe('سامر')
  })

  it('فشل الإشعار أو تأخره لا يُفشل الطلب ولا يؤخّره', async () => {
    findMany.mockRejectedValueOnce(new Error('db down'))
    await signUp()
    send.mockRejectedValueOnce(new Error('push down'))
    await signUp()
    send.mockReturnValueOnce(new Promise(() => {}))
    await signUp()
    await settle()
    expect(db.registrations).toHaveLength(3)
  })
})

describe('إشعار الزبون بنتيجة طلبه', () => {
  const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/a'
  const body = (endpoint = ENDPOINT) => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } })
  const push = (method: 'post' | 'delete', cookie: string, data: object = body()) => {
    const url = '/api/portal/push/subscriptions'
    return (method === 'post' ? http().post(url) : http().delete(url))
      .set('X-Forwarded-For', `10.6.0.${ip++ & 255}`)
      .set('Cookie', cookie)
      .send(data)
  }
  const key = (cookie: string) => http().get('/api/portal/push/public-key').set('Cookie', cookie)
  const endpoints = () => db.subs.map((s) => [s.sessionId, s.endpoint])
  let publicKey: jest.SpyInstance

  beforeEach(() => {
    publicKey = jest.spyOn(app.get(PushSenderService), 'publicKey', 'get').mockReturnValue('KEY')
  })
  afterEach(() => jest.restoreAllMocks())

  it('اشتراك واحد لكل جهاز، وينتقل إلى الحساب الأحدث عليه', async () => {
    const first = await signUp()
    expect((await key(first).expect(200)).body).toEqual({ publicKey: 'KEY' })
    await push('post', first).expect(200)
    await push('post', first, body(`${ENDPOINT}2`)).expect(200)
    expect(endpoints()).toEqual([[db.sessions[0].id, `${ENDPOINT}2`]])
    const second = await signUp()
    await push('post', second, body(`${ENDPOINT}2`)).expect(200)
    expect(endpoints()).toEqual([[db.sessions[1].id, `${ENDPOINT}2`]])
  })

  it('الإيقاف لاشتراك صاحبه وحده، والخروج يحذف اشتراكه', async () => {
    const [mine, other] = [await signUp(), await signUp()]
    await push('post', mine).expect(200)
    await push('delete', other, { endpoint: ENDPOINT }).expect(200)
    expect(db.subs).toHaveLength(1)
    await push('delete', mine, { endpoint: ENDPOINT }).expect(200)
    expect(db.subs).toHaveLength(0)

    await push('post', mine).expect(200)
    await push('post', other, body(`${ENDPOINT}2`)).expect(200)
    await http().post('/api/portal/logout').set('Cookie', mine).expect(200)
    expect(endpoints()).toEqual([[db.sessions[0].id, `${ENDPOINT}2`]])
    await push('post', mine).expect(401)
  })

  it('خروج يسبق حفظ الاشتراك بلحظة: 409 ولا يبقى اشتراك. والموقوف كذلك', async () => {
    const cookie = await signUp()
    const [session] = db.sessions
    const read = tables.shopSettings.findUnique
    // بين قراءة الجلسة وحفظ الاشتراك
    tables.shopSettings.findUnique = async () => {
      db.sessions = []
      return db.settings
    }
    try {
      await push('post', cookie).expect(409)
    } finally {
      tables.shopSettings.findUnique = read
    }
    db.sessions = [session]
    db.registrations[0].status = 'REVOKED'
    await push('post', cookie).expect(409)
    expect(db.subs).toHaveLength(0)
  })

  it('عنوان خارج خدمات Push المعروفة أو جسم ناقص ← 400', async () => {
    const cookie = await signUp()
    for (const bad of [
      body('https://evil.test/x'),
      body('http://127.0.0.1/x'),
      {},
      { ...body(), keys: undefined },
    ]) {
      await push('post', cookie, bad).expect(400)
    }
    expect(db.subs).toHaveLength(0)
  })

  it('رموز التحكّم في الاشتراك ← 400 لا 500', async () => {
    const cookie = await signUp()
    await push('post', cookie, body(`${ENDPOINT}\u0000`)).expect(400)
    await push('post', cookie, { ...body(), keys: { p256dh: 'p\u0000', auth: 'a' } }).expect(400)
    await push('delete', cookie, { endpoint: '\u0000' }).expect(400)
  })

  it('503 بلا مفاتيح أو والبوابة مغلقة، والإيقاف يبقى متاحاً', async () => {
    const cookie = await signUp()
    await push('post', cookie).expect(200)
    publicKey.mockReturnValue(undefined)
    await key(cookie).expect(503)
    await push('post', cookie).expect(503)
    publicKey.mockReturnValue('KEY')
    db.settings.customerPortalEnabled = false
    await key(cookie).expect(503)
    await push('post', cookie).expect(503)
    await push('delete', cookie, { endpoint: ENDPOINT }).expect(200)
    expect(db.subs).toHaveLength(0)
  })

  it('المقبول يشترك والتسجيل مغلق: مواعيده قائمة وقد يغيّرها الصالون', async () => {
    const cookie = await signUp()
    db.settings.customerPortalEnabled = false
    Object.assign(db.registrations[0], { status: 'APPROVED', customerId: randomUUID() })
    await key(cookie).expect(200)
    await push('post', cookie).expect(200)
    expect(db.subs).toHaveLength(1)
  })
})

describe('البوابة مغلقة', () => {
  it('503 للتسجيل وإعادة الإرسال، وتبقى info وme وlogout', async () => {
    const cookie = await signUp()
    db.registrations[0].status = 'REJECTED'
    db.settings.customerPortalEnabled = false

    const info = await http().get('/api/portal/info').expect(200)
    expect(info.body).toEqual({
      shopName: 'Golden Touch',
      enabled: false,
      location: null,
      contactEmail: null,
    })
    const closed = await register({ name: 'أحمد', phone: UNKNOWN, password: SECRET }).expect(503)
    expect(closed.body.message).toMatch(/متوقف/)
    await http()
      .post('/api/portal/me/resubmit')
      .set('X-Forwarded-For', '10.2.0.2')
      .set('Cookie', cookie)
      .send({ name: 'أحمد', phone: UNKNOWN })
      .expect(503)
    await me(cookie).expect(200)
    await http().post('/api/portal/logout').set('Cookie', cookie).expect(200)
  })
})

describe('حجز الزبون', () => {
  const HOUR = 3_600_000
  const fromNow = (hours: number) => new Date(Date.now() + hours * HOUR)
  /** زبون مقبول بسجلّ جديد، فلا يتداخل حدّ محاولاته بين الاختبارات */
  const approved = async (customerId = randomUUID()) => {
    const cookie = await signUp()
    Object.assign(db.registrations.at(-1), { status: 'APPROVED', customerId })
    const call = (method: 'get' | 'post', path: string, body?: object) => {
      const url = `/api/portal/${path}`
      return (method === 'get' ? http().get(url) : http().post(url))
        .set('X-Forwarded-For', `10.7.${(ip >> 8) & 255}.${ip++ & 255}`)
        .set('Cookie', cookie)
        .send(body)
    }
    const book = (startAt: string, over: object = {}) =>
      call('post', 'bookings', { requestId: randomUUID(), serviceId: SERVICE, startAt, ...over })
    const cancel = (id: string) => call('post', `bookings/${id}/cancel`)
    return { customerId, call, book, cancel, row: db.registrations.at(-1) }
  }
  type Customer = Awaited<ReturnType<typeof approved>>
  /** أوقات اليوم الرابع: بعيدة عن حدود المهلتين مهما كانت ساعة التشغيل */
  const times = async (c: Customer): Promise<string[]> => {
    const res = await c.call('get', `availability?serviceId=${SERVICE}`).expect(200)
    return res.body.days[3].times
  }

  it('إلغاء الزبون بنفسه لا يُشعره، ولو نقل الطاقم الموعد قبله بثوانٍ', async () => {
    const notices = app.get(CustomerNoticesService)
    const sender = app.get(PushSenderService)
    jest.spyOn(sender, 'enabled', 'get').mockReturnValue(true)
    const send = jest.spyOn(sender, 'send').mockResolvedValue({ sent: 1, removed: 0, failed: 0 })
    tables.customerPushSubscription.findMany = async ({ where }: any) =>
      where.session.registration.customerId.in.map((customerId: string) => ({
        endpoint: 'e',
        session: { registration: { customerId } },
      }))
    tables.booking.findUnique = tables.booking.findFirst
    try {
      const c = await approved()
      const [first, second] = await times(c)
      for (const time of [first, second]) {
        await c.book(new Date(time).toISOString()).expect(201)
        // حال الموعد قبل أن ينقله الطاقم إلى وقته الحالي
        notices.bookingChanged({ ...db.bookings.at(-1), startAt: fromNow(50) })
        if (time === first) await c.cancel(db.bookings[0].id).expect(200)
      }
      await notices.flush()
      await app.get(CustomerInboxPushService).run()
      expect(send.mock.calls.map(([, payload]) => payload.tag)).toEqual([
        `my-booking-${db.bookings[1].id}`,
      ])
    } finally {
      jest.restoreAllMocks()
      delete tables.customerPushSubscription.findMany
      delete tables.booking.findUnique
    }
  })

  it('الخدمات الفعّالة: الاسم والمدة فقط', async () => {
    const res = await (await approved()).call('get', 'services').expect(200)
    expect(res.body).toEqual([{ id: SERVICE, name: 'شعر', durationMinutes: 30 }])
  })

  it('الأوقات بلا أي شيء عن حجوزات غيره، والمحجوز يغيب', async () => {
    const c = await approved()
    const [first, second] = await times(c)
    const other = booking({ startAt: new Date(first), notes: 'سرّ' })
    db.bookings.push(other)
    const res = await c.call('get', `availability?serviceId=${SERVICE}`).expect(200)
    expect(Object.keys(res.body).sort()).toEqual([
      'cancelLeadMinutes',
      'days',
      'durationMinutes',
      'timezone',
    ])
    expect(Object.keys(res.body.days[3]).sort()).toEqual(['closed', 'date', 'times'])
    expect(res.body.days[3].times).not.toContain(first)
    expect(res.body.days[3].times).not.toContain(second) // 30 دقيقة على شبكة 15
    expect(res.text).not.toMatch(new RegExp(`${other.id}|سرّ|booked|conflict`))
  })

  it('يحجز: الزبون من الجلسة والسعر والمدة من الخدمة، ويُسجَّل الحدث في المعاملة نفسها', async () => {
    const c = await approved()
    const [startAt] = await times(c)
    const res = await c
      .book(startAt, {
        notes: '  أفضّل الهدوء ',
        customerId: randomUUID(),
        price: 1,
        durationMinutes: 5,
        status: 'COMPLETED',
        source: 'STAFF',
      })
      .expect(201)
    expect(res.body).toEqual({
      id: db.bookings[0].id,
      serviceName: 'شعر',
      startAt,
      endAt: new Date(Date.parse(startAt) + HOUR / 2).toISOString(),
      durationMinutes: 30,
      status: 'ACTIVE',
      canCancel: true,
    })
    expect(db.bookings).toHaveLength(1)
    expect(db.bookings[0]).toMatchObject({
      customerId: c.customerId,
      price: 25000,
      durationMinutes: 30,
      status: 'ACTIVE',
      source: 'CUSTOMER',
      notes: 'أفضّل الهدوء',
    })
    expect(db.bookings[0].createdById).toBeUndefined()
    expect(db.events).toEqual([{ type: 'CUSTOMER_BOOKING_CREATED', bookingId: res.body.id }])
  })

  it('صف الزبون يُقفل قبل قراءة حجوزاته، فلا يتجاوز طلبان متزامنان الحد', async () => {
    const c = await approved()
    const [startAt] = await times(c)
    db.log = []
    await c.book(startAt).expect(201)
    expect(db.log.slice(0, 2)).toEqual(['lock', 'read'])
  })

  it('requestId مكرر: الحجز نفسه وحدث واحد، ولو أُغلق الحجز بينهما', async () => {
    const c = await approved()
    const [startAt, , other] = await times(c)
    const requestId = randomUUID()
    const first = await c.book(startAt, { requestId }).expect(201)
    db.settings.customerBookingEnabled = false
    const again = await c.book(other, { requestId }).expect(201)
    expect(again.body).toEqual(first.body)
    expect([db.bookings.length, db.events.length]).toEqual([1, 1])
    // المعرّف نفسه من زبون آخر لا يكشف حجز الأول
    db.settings.customerBookingEnabled = true
    const stranger = await (await approved()).book(other, { requestId }).expect(201)
    expect(stranger.body.id).not.toBe(first.body.id)
  })

  it('فشل تسجيل الحدث يلغي الحجز معه', async () => {
    const c = await approved()
    const [startAt] = await times(c)
    const spy = jest.spyOn(tables.staffEvent, 'create').mockRejectedValueOnce(new Error('عطل'))
    await c.book(startAt).expect(500)
    expect(db.bookings).toHaveLength(0)
    spy.mockRestore()
  })

  it('الوقت المحجوز أو غير المعروض أو تعارض القاعدة ← SLOT_TAKEN بلا اسم صاحبه', async () => {
    const c = await approved()
    const [taken, , free] = await times(c)
    db.bookings.push(booking({ startAt: new Date(taken) }))
    const day = 24 * HOUR
    const bad = [
      taken,
      new Date(Date.parse(free) + 60_000).toISOString(), // خارج الشبكة
      new Date(Date.parse(free) + 30 * day).toISOString(), // أبعد من المدى
      new Date(Date.parse(free) - 10 * day).toISOString(), // مضى
    ]
    for (const startAt of bad) {
      const res = await c.book(startAt).expect(409)
      expect(res.body).toEqual({
        statusCode: 409,
        code: 'SLOT_TAKEN',
        message: 'هذا الوقت لم يعد متاحاً، اختر وقتاً آخر',
      })
    }
    // زبون آخر سبقه بين الفحص والإدراج: قيد القاعدة يحسم
    const spy = jest
      .spyOn(tables.booking, 'create')
      .mockRejectedValueOnce(new Error('violates exclusion constraint "bookings_no_overlap"'))
    expect((await c.book(free).expect(409)).body.code).toBe('SLOT_TAKEN')
    spy.mockRestore()
    expect(db.events).toHaveLength(0)
  })

  it('خدمة مخفية أو مؤرشفة أو غير موجودة ← 404', async () => {
    const c = await approved()
    const [startAt] = await times(c)
    for (const serviceId of [HIDDEN, randomUUID()]) {
      await c.book(startAt, { serviceId }).expect(404)
      await c.call('get', `availability?serviceId=${serviceId}`).expect(404)
    }
  })

  it('حد الموعدين، ومواعيد الصالون لا تُحسب منه', async () => {
    const c = await approved()
    const slots = await times(c)
    for (const h of [100, 200, 300])
      db.bookings.push(booking({ customerId: c.customerId, startAt: fromNow(h) }))
    await c.book(slots[0]).expect(201)
    expect((await c.call('get', 'bookings').expect(200)).body).not.toHaveProperty('blocked')
    await c.book(slots[4]).expect(201)
    const res = await c.book(slots[8]).expect(409)
    expect(res.body.code).toBe('BOOKING_LIMIT')
    const list = await c.call('get', 'bookings').expect(200)
    expect(list.body.blocked).toEqual({ code: 'BOOKING_LIMIT', message: res.body.message })
  })

  it('حجز وإلغاء متكرران: 5 حجوزات خلال 24 ساعة ثم DAILY_LIMIT', async () => {
    const c = await approved()
    const [startAt] = await times(c)
    for (let i = 0; i < 5; i++) {
      const { body } = await c.book(startAt).expect(201)
      await c.cancel(body.id).expect(200)
    }
    expect((await c.book(startAt).expect(409)).body.code).toBe('DAILY_LIMIT')
    db.bookings[0].createdAt = fromNow(-25)
    await c.book(startAt).expect(201)
  })

  it('حدّ المحاولات للحساب مهما تغيّر العنوان والجهاز، ولا يمسّ زبوناً آخر', async () => {
    const c = await approved()
    const phone2 = await approved(c.customerId)
    const invalid = (who: Customer) => who.book('x')
    for (let i = 0; i < 10; i++) {
      await invalid(c).expect(400)
      await invalid(phone2).expect(400)
    }
    const res = await invalid(phone2).expect(429)
    expect(res.body.message).toMatch(/محاولات كثيرة/)
    await invalid(await approved()).expect(400)
  })

  it('مواعيدي: القادمة وحدها بحقول مختارة، بلا مال ولا ملاحظات ولا مواعيد غيره', async () => {
    const c = await approved()
    const mine = (over: object) => booking({ customerId: c.customerId, notes: 'داخلي', ...over })
    db.bookings.push(
      mine({ startAt: fromNow(50) }),
      mine({ startAt: fromNow(30), source: 'CUSTOMER' }),
      mine({ startAt: fromNow(1.5), source: 'CUSTOMER' }),
      mine({ startAt: fromNow(-30), status: 'COMPLETED', paidAmount: 5 }),
      mine({ startAt: fromNow(60), status: 'CANCELLED', cancelReason: 'سبب داخلي' }),
      booking({ startAt: fromNow(40) }),
    )
    const res = await c.call('get', 'bookings').expect(200)
    expect(res.body.items.map((b: any) => b.canCancel)).toEqual([false, true, false])
    expect(res.body).toMatchObject({ timezone: 'Asia/Damascus', lastServiceId: SERVICE })
    for (const item of res.body.items) {
      expect(Object.keys(item).sort()).toEqual([
        'canCancel',
        'durationMinutes',
        'endAt',
        'id',
        'serviceName',
        'startAt',
        'status',
      ])
    }
    expect(res.text).not.toMatch(/داخلي|price|paid|source|clientRequestId/)
  })

  it('الإلغاء: يحرّر الموعد بحدث واحد، والضغطة الثانية لا تكرّره', async () => {
    const c = await approved()
    const [startAt] = await times(c)
    const { body } = await c.book(startAt).expect(201)
    db.settings.customerBookingEnabled = false // الإغلاق لا يمنع الإلغاء
    for (let i = 0; i < 2; i++) {
      const res = await c.cancel(body.id).expect(200)
      expect(res.body).toMatchObject({ id: body.id, status: 'CANCELLED', canCancel: false })
    }
    expect(db.bookings[0].cancelReason).toBe('ألغاه الزبون')
    expect(db.log.filter((entry) => entry === 'lock')).toHaveLength(3) // حجز وإلغاءان
    expect(db.events.map((e) => e.type)).toEqual([
      'CUSTOMER_BOOKING_CREATED',
      'CUSTOMER_BOOKING_CANCELLED',
    ])
  })

  it('لا يلغي بعد المهلة ولا ما سجّله الصالون، وموعد غيره 404 كأنه غير موجود', async () => {
    const c = await approved()
    const late = booking({ customerId: c.customerId, source: 'CUSTOMER', startAt: fromNow(1.9) })
    const byStaff = booking({ customerId: c.customerId, startAt: fromNow(50) })
    const others = booking({ source: 'CUSTOMER', startAt: fromNow(50) })
    db.bookings.push(late, byStaff, others)
    expect((await c.cancel(late.id).expect(409)).body.code).toBe('CANCEL_TOO_LATE')
    expect((await c.cancel(byStaff.id).expect(409)).body.code).toBe('NOT_CANCELLABLE')
    const foreign = await c.cancel(others.id).expect(404)
    const missing = await c.cancel(randomUUID()).expect(404)
    expect(foreign.body).toEqual(missing.body)
    expect(db.bookings.every((b) => b.status === 'ACTIVE')).toBe(true)
    expect(db.events).toHaveLength(0)
  })

  it('نقل الطاقم الموعد بين القراءة والكتابة: لا يُلغى الموعد الجديد', async () => {
    const c = await approved()
    const mine = booking({ customerId: c.customerId, source: 'CUSTOMER', startAt: fromNow(50) })
    db.bookings.push(mine)
    const read = tables.booking.findFirst
    const spy = jest.spyOn(tables.booking, 'findFirst').mockImplementationOnce(async (args) => {
      const found = await read(args)
      mine.startAt = fromNow(70)
      return found
    })
    expect((await c.cancel(mine.id).expect(409)).body.code).toBe('BOOKING_CHANGED')
    spy.mockRestore()
    expect(db.events).toHaveLength(0)
  })

  it('الحجز متوقف: 503 برمزه، ومواعيده تبقى ظاهرة', async () => {
    const c = await approved()
    const [startAt] = await times(c)
    db.settings.customerBookingEnabled = false
    const message = 'الحجز عبر الموقع متوقف حالياً، تواصل مع الصالون'
    const closed = { statusCode: 503, code: 'BOOKING_DISABLED', message }
    expect((await c.book(startAt).expect(503)).body).toEqual(closed)
    const times2 = await c.call('get', `availability?serviceId=${SERVICE}`).expect(503)
    expect(times2.body).toEqual(closed)
    const list = await c.call('get', 'bookings').expect(200)
    expect(list.body.blocked).toEqual({ code: 'BOOKING_DISABLED', message })
  })

  it('المقبول وحده، والإيقاف يسري من الطلب التالي', async () => {
    const c = await approved()
    const [startAt] = await times(c)
    for (const status of ['PENDING', 'REJECTED', 'REVOKED']) {
      c.row.status = status
      await c.call('get', 'services').expect(403)
      await c.call('get', `availability?serviceId=${SERVICE}`).expect(403)
      await c.call('get', 'bookings').expect(403)
      await c.book(startAt).expect(403)
      await c.cancel(randomUUID()).expect(403)
    }
    expect(db.bookings).toHaveLength(0)
  })

  it.each([
    [{ requestId: 'x' }, 'requestId'],
    [{ serviceId: 'x' }, 'serviceId'],
    [{ startAt: '2026-W52-1' }, 'startAt'],
    [{ startAt: '2026-12-28T11:00' }, 'startAt'],
    [{ startAt: 5 }, 'startAt'],
    [{ notes: 'ا'.repeat(301) }, 'notes'],
    [{ notes: 'a\u0000b' }, 'notes'],
    [{ notes: 'a\u202Eb' }, 'notes'],
    [{ notes: { a: 1 } }, 'notes'],
  ])('يرفض %j', async (over, field) => {
    const res = await (await approved()).book(fromNow(50).toISOString(), over).expect(400)
    expect(Object.keys(res.body.errors)).toEqual([field])
    expect(db.bookings).toHaveLength(0)
  })

  it('الإشعار لا يُنتظر ولا يُفشل الحجز، ولا يُطلق لحجز فاشل', async () => {
    const push = app.get(StaffEventPushService)
    const run = jest.spyOn(push, 'run').mockReturnValue(new Promise(() => {}))
    const c = await approved()
    const [startAt] = await times(c)
    await c.book(startAt).expect(201)
    await c.book(startAt).expect(409)
    expect(run).toHaveBeenCalledTimes(1)
    run.mockRestore()
  })
})

describe('إشعارات الزبون (الجرس)', () => {
  /** زبون مقبول، وما وصله بالترتيب من الأحدث */
  const approved = async (count = 0) => {
    const cookie = await signUp()
    const customerId = randomUUID()
    Object.assign(db.registrations.at(-1), { status: 'APPROVED', customerId })
    const mine = Array.from({ length: count }, (_, i) =>
      notification({
        customerId,
        title: `إشعار ${i}`,
        createdAt: new Date(Date.now() - (i + 1) * 60_000),
      }),
    )
    db.notifications.push(...mine)
    const call = (method: 'get' | 'post', path = '', body?: object) => {
      const url = `/api/portal/notifications${path}`
      return (method === 'get' ? http().get(url) : http().post(url))
        .set('X-Forwarded-For', `10.6.${(ip >> 8) & 255}.${ip++ & 255}`)
        .set('Cookie', cookie)
        .send(body)
    }
    return { customerId, mine, call, row: db.registrations.at(-1) }
  }
  const unread = async (c: Awaited<ReturnType<typeof approved>>) =>
    (await c.call('get', '/unread-count').expect(200)).body

  it('الأحدث أولاً بحقول مختارة، بلا إشعارات غيره ولا حال الإرسال', async () => {
    db.notifications.push(notification({ title: 'لغيره' }))
    const c = await approved(2)
    c.mine[1].readAt = new Date()
    const { body } = await c.call('get').expect(200)
    expect(body).toEqual({
      items: c.mine.map((n, i) => ({
        id: n.id,
        type: 'ANNOUNCEMENT',
        title: `إشعار ${i}`,
        body: n.body,
        url: '/book/notifications',
        createdAt: n.createdAt.toISOString(),
        read: i === 1,
      })),
      unread: 1,
      next: null,
    })
    expect(await unread(c)).toEqual({ unread: 1 })
  })

  it('الصفحات تغطي الكل مرة واحدة، ولو حُفظت كلها في اللحظة نفسها', async () => {
    const c = await approved(PAGE_SIZE * 2 + 3)
    for (const n of c.mine) n.createdAt = c.mine[0].createdAt
    const seen: string[] = []
    let next: string | null = ''
    for (let pages = 0; next !== null; pages++) {
      expect(pages).toBeLessThan(3)
      const query: string = next && `?before=${encodeURIComponent(next)}`
      const { body } = await c.call('get', query).expect(200)
      seen.push(...body.items.map((n: any) => n.id))
      next = body.next
    }
    expect(seen).toHaveLength(c.mine.length)
    expect(new Set(seen)).toEqual(new Set(c.mine.map((n) => n.id)))
  })

  it('صفحة ممتلئة بالضبط لا تعد بأقدم منها', async () => {
    const c = await approved(PAGE_SIZE)
    expect((await c.call('get').expect(200)).body.next).toBeNull()
  })

  it('التعليم: ينقص العدد، وتكراره بلا أثر، ولا يمسّ غيره', async () => {
    const c = await approved(3)
    const url = `/${c.mine[0].id}/read`
    expect((await c.call('post', url).expect(200)).body).toEqual({ unread: 2 })
    const first = c.mine[0].readAt
    expect((await c.call('post', url).expect(200)).body).toEqual({ unread: 2 })
    expect(c.mine[0].readAt).toBe(first)
  })

  it('إشعار زبون آخر 404 مطابق للمعدوم، ولا يصير مقروءاً', async () => {
    const other = notification()
    db.notifications.push(other)
    const c = await approved(1)
    const stolen = await c.call('post', `/${other.id}/read`).expect(404)
    const missing = await c.call('post', `/${randomUUID()}/read`).expect(404)
    expect(stolen.body).toEqual(missing.body)
    expect(other.readAt).toBeNull()
    await c.call('post', '/x/read').expect(400)
  })

  it('تعليم الكل: ما وصل بعد المعروض يبقى غير مقروء، وإشعارات غيره لا تُمسّ', async () => {
    const other = notification({ createdAt: new Date(0) })
    db.notifications.push(other)
    const c = await approved(3)
    const upTo = c.mine[1].createdAt.toISOString()
    const { body } = await c.call('post', '/read-all', { upTo }).expect(200)
    expect(body).toEqual({ unread: 1 })
    expect(c.mine.map((n) => n.readAt !== null)).toEqual([false, true, true])
    expect(other.readAt).toBeNull()
  })

  it.each([
    ['get', '?before=x', undefined, 'before'],
    ['get', `?before=2027-W01-1_${randomUUID()}`, undefined, 'before'],
    ['get', '?before=a&before=b', undefined, 'before'],
    ['post', '/read-all', {}, 'upTo'],
    ['post', '/read-all', { upTo: '2027-01-02' }, 'upTo'],
    ['post', '/read-all', { upTo: { gt: 0 } }, 'upTo'],
  ] as const)('%s %s يرفض %j', async (method, path, body, field) => {
    const c = await approved(1)
    const res = await c.call(method, path, body).expect(400)
    expect(Object.keys(res.body.errors)).toEqual([field])
    expect(await unread(c)).toEqual({ unread: 1 })
  })

  it('المقبول وحده، والإيقاف يسري من الطلب التالي. وإغلاق التسجيل والحجز لا يمسّه', async () => {
    const c = await approved(1)
    Object.assign(db.settings, { customerPortalEnabled: false, customerBookingEnabled: false })
    await c.call('get').expect(200)
    for (const status of ['PENDING', 'REJECTED', 'REVOKED']) {
      c.row.status = status
      await c.call('get').expect(403)
      await c.call('get', '/unread-count').expect(403)
      await c.call('post', `/${c.mine[0].id}/read`).expect(403)
      await c.call('post', '/read-all', { upTo: new Date().toISOString() }).expect(403)
    }
    expect(c.mine[0].readAt).toBeNull()
  })
})

describe('الفصل بين الطاقم والزبون', () => {
  /** كل المسارات المسجَّلة فعلاً في Express، فمسار جديد يدخل الفحص وحده */
  const allRoutes = (): { method: string; path: string }[] =>
    (app.getHttpAdapter().getInstance() as any).router.stack
      .filter((l: any) => l.route)
      .flatMap((l: any) =>
        Object.keys(l.route.methods).map((method) => ({
          method,
          path: (l.route.path as string).replace(/:\w+/g, randomUUID()),
        })),
      )

  it('كوكي الزبون ورمزه يُرفضان على كل مسار طاقم', async () => {
    const cookie = await signUp()
    db.registrations[0].status = 'APPROVED'
    const token = cookie.split('=')[1]
    const open = ['/api/health', '/api/auth/login', '/api/auth/logout']
    const staffRoutes = allRoutes().filter(
      (r) => !open.includes(r.path) && !r.path.startsWith('/api/portal'),
    )
    expect(staffRoutes.length).toBeGreaterThan(35)
    const accepted: string[] = []
    for (const [i, { method, path }] of staffRoutes.entries()) {
      const call = () =>
        (http() as any)[method](path).set('X-Forwarded-For', `10.3.0.${i}`) as request.Test
      const results = [
        await call().set('Cookie', cookie),
        await call().set('Cookie', `${staffCookieName}=${token}`),
        await call().set('Authorization', `Bearer ${token}`),
      ]
      if (results.some((r) => r.status !== 401)) accepted.push(`${method} ${path}`)
    }
    expect(accepted).toEqual([])
  })

  it('جلسة الطاقم تُرفض على مسارات الزبون، ولو وُضع JWT في كوكي الزبون', async () => {
    const { cookie, jwt } = await login('admin')
    const routes = [
      ['get', '/api/portal/me'],
      ['post', '/api/portal/me/resubmit'],
      ['post', '/api/portal/logout'],
      ['get', '/api/portal/push/public-key'],
      ['post', '/api/portal/push/subscriptions'],
      ['delete', '/api/portal/push/subscriptions'],
      ['get', '/api/portal/services'],
      ['get', '/api/portal/availability'],
      ['get', '/api/portal/bookings'],
      ['post', '/api/portal/bookings'],
      ['post', `/api/portal/bookings/${randomUUID()}/cancel`],
      ['get', '/api/portal/notifications'],
      ['get', '/api/portal/notifications/unread-count'],
      ['post', '/api/portal/notifications/read-all'],
      ['post', `/api/portal/notifications/${randomUUID()}/read`],
    ] as const
    for (const [method, path] of routes) {
      const call = () => http()[method](path).set('X-Forwarded-For', '10.4.0.1')
      await call().expect(401)
      await call().set('Cookie', cookie).expect(401)
      await call().set('Authorization', `Bearer ${jwt}`).expect(401)
      await call().set('Cookie', `${PORTAL_COOKIE}=${jwt}`).expect(401)
      await call().set('Cookie', `${PORTAL_COOKIE}=${generatePortalToken()}`).expect(401)
    }
  })

  it('الجلستان تجتمعان على جهاز واحد، وخروج الزبون لا يمسّ كوكي الطاقم', async () => {
    const staff = await login('staff')
    const both = `${staff.cookie}; ${await signUp()}`
    await http().get('/api/auth/me').set('Cookie', both).expect(200)
    await me(both).expect(200)
    const res = await http().post('/api/portal/logout').set('Cookie', both).expect(200)
    expect(setCookies(res).every((c) => c.startsWith(PORTAL_COOKIE))).toBe(true)
    await http().get('/api/auth/me').set('Cookie', both).expect(200)
  })
})

describe('إعدادات البوابة', () => {
  const patch = (cookie: string, body: object) =>
    http().patch('/api/settings').set('Cookie', cookie).send(body)

  it('المدير يحفظ الرقم ويفرّغه، والمشرف 403', async () => {
    const admin = (await login('admin')).cookie
    const staff = (await login('staff')).cookie
    const saved = await patch(admin, { portalWhatsapp: ' ٠٩٥٥ ٥٥٥ ٥٥٥ ' }).expect(200)
    expect(saved.body.portalWhatsapp).toBe(SHOP_WHATSAPP)
    await patch(admin, { shopName: 'صالون' }).expect(200)
    expect(db.settings.portalWhatsapp).toBe(SHOP_WHATSAPP) // حقل آخر لا يمسّه

    await patch(staff, { portalWhatsapp: UNKNOWN }).expect(403)
    await patch(staff, { customerPortalEnabled: false }).expect(403)
    await patch(staff, { customerBookingEnabled: false }).expect(403)
    await patch(staff, { customerReminderMinutes: 0 }).expect(403)
    for (const minutes of [0, 60]) {
      const { body } = await patch(admin, { customerReminderMinutes: minutes }).expect(200)
      expect(body.customerReminderMinutes).toBe(minutes)
    }
    expect(db.settings.customerBookingEnabled).toBe(true)
    const off = await patch(admin, { customerBookingEnabled: false }).expect(200)
    expect(off.body.customerBookingEnabled).toBe(false)
    expect(db.settings).toMatchObject({
      portalWhatsapp: SHOP_WHATSAPP,
      customerPortalEnabled: true,
    })

    for (const empty of ['', '   ', null]) {
      db.settings.portalWhatsapp = SHOP_WHATSAPP
      await patch(admin, { portalWhatsapp: empty }).expect(200)
      expect(db.settings.portalWhatsapp).toBeNull()
    }
  })

  it.each([
    [{ portalWhatsapp: '991234567' }, 'portalWhatsapp'],
    [{ portalWhatsapp: 5 }, 'portalWhatsapp'],
    [{ customerPortalEnabled: 'yes' }, 'customerPortalEnabled'],
    [{ customerBookingEnabled: 1 }, 'customerBookingEnabled'],
    [{ customerReminderMinutes: 45 }, 'customerReminderMinutes'],
    [{ customerReminderMinutes: '30' }, 'customerReminderMinutes'],
  ])('يرفض %j', async (body, field) => {
    const res = await patch((await login('admin')).cookie, body).expect(400)
    expect(Object.keys(res.body.errors)).toEqual([field])
  })
})

describe('موقع الصالون', () => {
  // ساحتان عامتان في دمشق، لا موقع الصالون
  const SHOP = { latitude: 33.5138, longitude: 36.2765 }
  const VISITOR = { latitude: 33.500123, longitude: 36.292456 }
  const OSRM = {
    code: 'Ok',
    routes: [
      {
        distance: 3127.6,
        duration: 223.4,
        geometry: {
          coordinates: [
            [36.292, 33.5],
            [36.2765, 33.5138],
          ],
        },
      },
    ],
  }
  const patch = (cookie: string, body: object) =>
    http().patch('/api/settings').set('Cookie', cookie).send(body)
  const route = (body: object, from = `10.8.0.${ip++ & 255}`) =>
    http().post('/api/portal/route').set('X-Forwarded-For', from).send(body)
  let upstream: jest.SpyInstance
  let email: jest.SpyInstance

  beforeEach(() => {
    upstream = jest
      .spyOn(global, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify(OSRM)))
    email = jest.spyOn(app.get(AppConfig), 'contactEmail', 'get').mockReturnValue('a@b.test')
    // السقف العام يبدأ فارغاً في كل اختبار
    Object.assign(app.get(ShopRouteService), { window: new RequestWindow(UPSTREAM_LIMIT) })
  })
  afterEach(() => jest.restoreAllMocks())

  it('المدير يحفظه ويزيله، ويراه الجميع بلا دخول، والمشرف 403', async () => {
    const admin = (await login('admin')).cookie
    const staff = (await login('staff')).cookie
    await patch(staff, { location: SHOP }).expect(403)
    const saved = await patch(admin, { location: { ...SHOP, latitude: 33.51380000049 } })
    expect(saved.status).toBe(200)
    expect(saved.body.location).toEqual(SHOP)
    expect(saved.body).not.toHaveProperty('latitude')
    await patch(admin, { shopName: 'صالون' }).expect(200)
    expect((await http().get('/api/portal/info').expect(200)).body).toEqual({
      shopName: 'صالون',
      enabled: true,
      location: SHOP,
      contactEmail: 'a@b.test',
    })
    expect((await patch(admin, { location: null }).expect(200)).body.location).toBeNull()
    expect(db.settings).toMatchObject({ latitude: null, longitude: null })
  })

  it.each([
    [{ latitude: 33.5 }, 'location.longitude'],
    [{ latitude: 91, longitude: 36 }, 'location.latitude'],
    [{ latitude: '33.5', longitude: 36 }, 'location.latitude'],
    [{ latitude: null, longitude: 36 }, 'location.latitude'],
    ['دمشق', 'location'],
    [[33.5, 36.2], 'location'],
  ])('يرفض الموقع %j', async (location, field) => {
    const res = await patch((await login('admin')).cookie, { location }).expect(400)
    expect(Object.keys(res.body.errors)).toContain(field)
    expect(db.settings.latitude).toBeNull()
  })

  it('الطريق بلا دخول، والوجهة موقع الصالون مهما أرسل الزائر', async () => {
    await route({ ...VISITOR, mode: 'foot' }).expect(404)
    Object.assign(db.settings, SHOP)
    const body = { ...VISITOR, mode: 'foot', destination: VISITOR, to: '1,1' }
    const res = await route(body).expect(200)
    expect(res.body).toEqual({
      distance: 3128,
      duration: 223,
      points: [
        [33.5, 36.292],
        [33.5138, 36.2765],
      ],
    })
    await route({ ...VISITOR, mode: 'car' }).expect(200)
    const urls = upstream.mock.calls.map(([url]) => String(url))
    expect(urls[0]).toContain('/routed-foot/route/v1/driving/36.292456,33.500123;36.2765,33.5138?')
    expect(urls[1]).toContain('/routed-car/')
  })

  it('يرفض وسيلة أو موضعاً غير صالح، والبعيد 422 بلا طلب للخدمة', async () => {
    Object.assign(db.settings, SHOP)
    await route({ ...VISITOR, mode: 'plane' }).expect(400)
    await route({ mode: 'foot' }).expect(400)
    await route({ latitude: 48.85, longitude: 2.35, mode: 'car' }).expect(422)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('لا طريق 422، والعطل والرد التالف وغياب البريد 503', async () => {
    Object.assign(db.settings, SHOP)
    const ask = () => route({ ...VISITOR, mode: 'foot' })
    upstream.mockResolvedValueOnce(new Response('{"code":"NoRoute"}', { status: 400 }))
    await ask().expect(422)
    upstream.mockResolvedValueOnce(new Response('<html>', { status: 502 }))
    await ask().expect(503)
    upstream.mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
    await ask().expect(503)
    email.mockReturnValue(undefined)
    upstream.mockClear()
    await ask().expect(503)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('سقف عام للموقع كله، وحدّ لكل عنوان', async () => {
    Object.assign(db.settings, SHOP)
    for (let i = 0; i < UPSTREAM_LIMIT.requests; i++) {
      await route({ ...VISITOR, mode: 'foot' }, '10.8.9.9').expect(200)
    }
    await route({ ...VISITOR, mode: 'foot' }, '10.8.9.9').expect(429)
    const busy = await route({ ...VISITOR, mode: 'foot' }).expect(503)
    expect(busy.body.message).toMatch(/بعد دقيقة/)
    expect(upstream).toHaveBeenCalledTimes(UPSTREAM_LIMIT.requests)
  })
})

it('الرمز وكلمة المرور لا يظهران في جسم أي استجابة ولا في السجل', async () => {
  let logged = ''
  const spies = [process.stdout, process.stderr].map((stream) =>
    jest.spyOn(stream, 'write').mockImplementation((chunk: any) => {
      logged += String(chunk)
      return true
    }),
  )
  // Logger يصمت في وضع الاختبار؛ نفعّله هنا كي يكون الفحص حقيقياً
  app.useLogger(['log', 'error', 'warn', 'debug', 'verbose'])
  try {
    const phone = newPhone()
    const res = await register({ name: 'أحمد', phone, password: SECRET })
    const cookie = portalCookie(res)!
    const token = cookie.split('=')[1]
    const bodies = [res.text, (await me(cookie)).text, (await register({}, cookie)).text]
    bodies.push((await signIn({ phone, password: SECRET })).text)
    // خطأ خادم أثناء طلب يحمل الكوكي: يُكتب مكدّسه في السجل
    const original = tables.shopSettings.findUnique
    tables.shopSettings.findUnique = async () => Promise.reject(new Error('عطل مفتعل'))
    bodies.push((await me(cookie).expect(500)).text)
    tables.shopSettings.findUnique = original
    bodies.push((await http().post('/api/portal/logout').set('Cookie', cookie)).text)

    expect(logged).toContain('عطل مفتعل')
    for (const text of [...bodies, logged]) {
      expect(text).not.toContain(token)
      expect(text).not.toContain(hashPortalToken(token))
      expect(text).not.toContain(SECRET)
      expect(text).not.toContain(db.registrations[0].passwordHash)
    }
  } finally {
    spies.forEach((s) => s.mockRestore())
    app.useLogger(false)
  }
})
