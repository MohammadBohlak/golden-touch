/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * e2e لإشعارات المدير عبر طبقة HTTP الكاملة مع Prisma وهمي — **لا يلمس أي قاعدة بيانات**.
 * العزل كما في portal.e2e-spec.ts: عنوان قاعدة ميت، وأي جدول غير معرَّف يرمي.
 */
process.env.DATABASE_URL = 'postgresql://e2e:e2e@127.0.0.1:1/e2e'
process.env.DIRECT_URL = 'postgresql://e2e:e2e@127.0.0.1:1/e2e'
process.env.KEEP_ALIVE_URL = 'http://127.0.0.1:9'
process.env.JWT_SECRET = 'e2e-secret-e2e-secret-e2e-secret-e2e-secret'
process.env.NODE_ENV = 'test'

import { randomUUID } from 'node:crypto'
import { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcrypt'
import request from 'supertest'
import { PERMISSIONS, STAFF_PERMISSIONS } from '../prisma/permissions'
import { AppModule } from '../src/app.module'
import { CustomerInboxPushService } from '../src/modules/customer-inbox/customer-inbox-push.service'
import { PrismaService } from '../src/prisma/prisma.service'
import { setupApp } from '../src/setup-app'

const PASSWORD = 'e2e-password-1'
const DAY_MS = 86_400_000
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

const person = (name: string, status: string | null = 'APPROVED', push = false) => ({
  id: randomUUID(),
  name,
  phone: '0991234567',
  status,
  push,
})
const freshDb = () => ({
  settings: { id: 1, timezone: 'Asia/Damascus' },
  customers: [
    person('سامر', 'APPROVED', true),
    person('ليث'),
    person('بلا حساب', null),
    person('موقوف', 'REVOKED'),
  ],
  announcements: [] as any[],
  notifications: [] as any[],
})
let db = freshDb()
/** المعاملات تتابع كما يفرضها قفل الصف */
let queue: Promise<unknown> = Promise.resolve()

/** يحترم select: حقل زائد يطلبه الكود يظهر في الاختبار */
const view = (a: any, select: object): any => {
  const row: any = {
    ...a,
    createdBy: users.find((u) => u.id === a.createdById) ?? null,
    _count: {
      notifications: db.notifications.filter((n) => n.announcementId === a.id && n.readAt).length,
    },
  }
  return Object.fromEntries(Object.keys(select).map((key) => [key, row[key]]))
}
const tables: Record<string, any> = {
  user: {
    findUnique: async ({ where }: any) =>
      users.find((u) => u.id === where.id || u.email === where.email) ?? null,
    update: async () => ({}),
  },
  shopSettings: { findUnique: async () => db.settings },
  customer: {
    findMany: async ({ where, select }: any) => {
      expect(where.registrations).toEqual({ some: { status: 'APPROVED' } })
      return db.customers
        .filter((c) => c.status === 'APPROVED' && (!where.id || where.id.in.includes(c.id)))
        .map(({ id, name, phone, push }) =>
          select.registrations
            ? { id, name, phone, registrations: push ? [{ id: 'r' }] : [] }
            : { id },
        )
    },
  },
  announcement: {
    findUnique: async ({ where, select }: any) => {
      const row = db.announcements.find((a) =>
        where.id ? a.id === where.id : a.requestId === where.requestId,
      )
      return row ? view(row, select) : null
    },
    findMany: async ({ skip, take, select }: any) =>
      [...db.announcements]
        .reverse()
        .slice(skip, skip + take)
        .map((a) => view(a, select)),
    count: async ({ where }: any = {}) =>
      db.announcements.filter((a) => !where || a.createdAt >= where.createdAt.gte).length,
    create: async ({ data, select }: any) => {
      const row = { id: randomUUID(), createdAt: new Date(), withdrawnAt: null, ...data }
      db.announcements.push(row)
      return view(row, select)
    },
    updateMany: async ({ where, data }: any) => {
      const rows = db.announcements.filter((a) => a.id === where.id && !a.withdrawnAt)
      rows.forEach((a) => Object.assign(a, data))
      return { count: rows.length }
    },
  },
  customerNotification: {
    createMany: async ({ data, skipDuplicates }: any) => {
      expect(skipDuplicates).toBe(true)
      db.notifications.push(...data.map((n: any) => ({ ...n, readAt: null })))
      return { count: data.length }
    },
    deleteMany: async ({ where }: any) => {
      db.notifications = db.notifications.filter((n) => n.announcementId !== where.announcementId)
    },
  },
  $queryRaw: async (sql: TemplateStringsArray) => {
    expect(sql.join('?')).toContain('FOR NO KEY UPDATE')
    return []
  },
  $transaction: (fn: any) => {
    const run = queue.then(async () => {
      const before = [[...db.announcements], [...db.notifications]]
      try {
        return await fn(tables)
      } catch (error) {
        ;[db.announcements, db.notifications] = before
        throw error
      }
    })
    queue = run.catch(() => {})
    return run
  },
}
const fakePrisma = new Proxy(
  {},
  {
    get: (_t, key) => {
      if (typeof key === 'symbol' || key === 'then' || /^on[A-Z]|^before/.test(key))
        return undefined
      if (tables[key]) return tables[key]
      throw new Error(`fake prisma: ${key} غير متوقع`)
    },
  },
)

let app: INestApplication
let pushed: jest.SpyInstance
const cookies: Record<string, string> = {}
const as = (who: string, method: 'get' | 'post', path = '', body?: object) => {
  const http = request(app.getHttpServer())
  return http[method](`/api/announcements${path}`).set('Cookie', cookies[who]).send(body)
}
const draft = (over: object = {}) => ({
  requestId: randomUUID(),
  title: 'عطلة',
  body: 'الصالون مغلق غداً.',
  audience: 'ALL',
  ...over,
})

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(fakePrisma)
    .compile()
  app = module.createNestApplication()
  setupApp(app as any)
  await app.init()
  for (const name of ['admin', 'staff']) {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: `${name}@e2e.test`, password: PASSWORD })
      .expect(200)
    cookies[name] = String(res.headers['set-cookie'][0]).split(';')[0]
  }
})
afterAll(() => app?.close())
beforeEach(() => {
  db = freshDb()
  pushed = jest.spyOn(app.get(CustomerInboxPushService), 'run').mockResolvedValue()
  pushed.mockClear()
})

describe('إشعارات المدير', () => {
  it('المشرف والزائر ممنوعان من كل المسارات', async () => {
    const routes = [
      ['get', ''],
      ['get', '/audience'],
      ['post', ''],
      ['post', `/${randomUUID()}/withdraw`],
    ] as const
    for (const [method, path] of routes) {
      await as('staff', method, path, draft()).expect(403)
      await request(app.getHttpServer())[method](`/api/announcements${path}`).expect(401)
    }
    expect(db.announcements).toEqual([])
  })

  it('الجمهور: أصحاب الحسابات المقبولة وحدهم، ومن له هاتف يستقبل', async () => {
    const { body } = await as('admin', 'get', '/audience').expect(200)
    expect(body).toEqual({
      customers: db.customers
        .slice(0, 2)
        .map(({ id, name, phone, push }) => ({ id, name, phone, push })),
      remainingToday: 3,
      dailyLimit: 3,
    })
  })

  it('لكل الزبائن: نسخة لكل حساب مقبول، ثم إلى الهواتف', async () => {
    const { body } = await as(
      'admin',
      'post',
      '',
      draft({ title: '  عطلة\n الخميس ', url: 'https://evil.example' }),
    ).expect(201)
    expect(body).toEqual({
      id: db.announcements[0].id,
      title: 'عطلة الخميس',
      body: 'الصالون مغلق غداً.',
      audience: 'ALL',
      recipients: 2,
      read: 0,
      withdrawnAt: null,
      createdAt: expect.any(String),
      createdBy: 'admin',
    })
    expect(db.notifications.map((n) => n.customerId)).toEqual(
      db.customers.slice(0, 2).map((c) => c.id),
    )
    expect(db.notifications[0]).toMatchObject({
      type: 'ANNOUNCEMENT',
      url: '/book/notifications',
      announcementId: body.id,
    })
    expect(pushed).toHaveBeenCalledTimes(1)
  })

  it('لزبائن محددين: من لا حساب مقبول له يُتخطّى ولا يُحسب', async () => {
    const customerIds = [db.customers[1].id, db.customers[2].id, db.customers[3].id]
    const { body } = await as(
      'admin',
      'post',
      '',
      draft({ audience: 'SELECTED', customerIds }),
    ).expect(201)
    expect(body.recipients).toBe(1)
    expect(db.notifications.map((n) => n.customerId)).toEqual([db.customers[1].id])
  })

  it('بلا مستلمين: 400 ولا يُستهلك من حد اليوم', async () => {
    const body = draft({ audience: 'SELECTED', customerIds: [db.customers[3].id] })
    const res = await as('admin', 'post', '', body).expect(400)
    expect(res.body.code).toBe('NO_RECIPIENTS')
    expect(db.announcements).toEqual([])
    expect(pushed).not.toHaveBeenCalled()
  })

  it('نقرتان متزامنتان وإعادة بعد انقطاع: إرسال واحد والرد نفسه', async () => {
    const body = draft()
    const both = await Promise.all([as('admin', 'post', '', body), as('admin', 'post', '', body)])
    const third = await as('admin', 'post', '', body).expect(201)
    expect(new Set([...both, third].map((r) => r.body.id)).size).toBe(1)
    expect(db.announcements).toHaveLength(1)
    expect(db.notifications).toHaveLength(2)
    expect(pushed).toHaveBeenCalledTimes(1)
  })

  it('حد اليوم: الرابع 409 ولو تزامنت، والمسحوب محسوب، وإرسال الأمس لا', async () => {
    db.announcements.push({
      id: randomUUID(),
      createdAt: new Date(Date.now() - DAY_MS),
      withdrawnAt: null,
      recipients: 1,
      createdById: null,
    })
    const results = await Promise.all([1, 2, 3, 4].map(() => as('admin', 'post', '', draft())))
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 201, 409])
    expect(results.find((r) => r.status === 409)!.body.code).toBe('DAILY_LIMIT')
    const sent = results.find((r) => r.status === 201)!.body
    await as('admin', 'post', `/${sent.id}/withdraw`).expect(200)
    await as('admin', 'post', '', draft()).expect(409)
    expect((await as('admin', 'get', '/audience')).body.remainingToday).toBe(0)
  })

  it('السحب: يُحذف من الجرس عند الجميع، وتكراره بلا أثر، والمجهول 404', async () => {
    const first = (await as('admin', 'post', '', draft())).body
    const other = (await as('admin', 'post', '', draft())).body
    db.notifications[0].readAt = new Date()
    expect((await as('admin', 'get').expect(200)).body.items.map((a: any) => a.read)).toEqual([
      0, 1,
    ])
    const { body } = await as('admin', 'post', `/${first.id}/withdraw`).expect(200)
    expect(body).toMatchObject({ id: first.id, recipients: 2, read: null })
    const again = await as('admin', 'post', `/${first.id}/withdraw`).expect(200)
    expect(again.body.withdrawnAt).toBe(body.withdrawnAt)
    expect(db.notifications.every((n) => n.announcementId === other.id)).toBe(true)
    await as('admin', 'post', `/${randomUUID()}/withdraw`).expect(404)
  })

  it('السجل: حقول مختارة، وبعد 90 يوماً لا يُعرف من قرأ', async () => {
    await as('admin', 'post', '', draft())
    db.announcements[0].createdAt = new Date(Date.now() - 91 * DAY_MS)
    const { body } = await as('admin', 'get').expect(200)
    expect(body).toMatchObject({ total: 1, page: 1 })
    expect(body.items[0].read).toBeNull()
  })

  it.each([
    [{ title: '   ' }, 'title'],
    [{ title: 'ا'.repeat(61) }, 'title'],
    [{ title: undefined }, 'title'],
    [{ body: '\n \n' }, 'body'],
    [{ body: 'ا'.repeat(301) }, 'body'],
    [{ body: { a: 1 } }, 'body'],
    [{ audience: 'STAFF' }, 'audience'],
    [{ audience: 'SELECTED' }, 'customerIds'],
    [{ audience: 'SELECTED', customerIds: [] }, 'customerIds'],
    [{ audience: 'SELECTED', customerIds: ['x'] }, 'customerIds'],
    [{ requestId: '1' }, 'requestId'],
  ])('يرفض %j', async (over, field) => {
    const res = await as('admin', 'post', '', draft(over)).expect(400)
    expect(Object.keys(res.body.errors)).toEqual([field])
    expect(db.announcements).toEqual([])
  })
})
